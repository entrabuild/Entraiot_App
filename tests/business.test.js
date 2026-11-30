// Business workflow tests — PART 21 acceptance simulation.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./helpers');

let T;
test.before(async () => { T = await boot(); });
test.after(async () => { await T.close(); });
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

test('Entraiot daily work reporting: employee submits → manager reviews → closing summary routes upward', async () => {
  const r = await T.api('employee', 'POST', '/api/d/entraiot/m/daily_reports', { date: today(), project_ref: 1, completed: 'Built X', next_plan: 'Build Y' });
  assert.equal(r.status, 200);
  assert.equal(T.DB.one(T.db, 'SELECT status FROM ei_daily_reports WHERE id = ?', r.body.id).status, 'draft');
  assert.equal((await T.api('employee', 'POST', `/api/d/entraiot/m/daily_reports/${r.body.id}/actions/approve`)).status, 403, 'no self-approval');
  assert.equal((await T.api('employee', 'POST', `/api/d/entraiot/m/daily_reports/${r.body.id}/actions/submit`)).status, 200);
  assert.ok(T.DB.one(T.db, "SELECT 1 FROM notifications WHERE user_id = ? AND kind = 'approval'", T.seed.ids.manager), 'manager notified');
  assert.equal((await T.api('hr', 'POST', `/api/d/entraiot/m/daily_reports/${r.body.id}/actions/approve`)).status, 404, 'HR is not the reviewer of daily work (record not even visible)');
  assert.equal((await T.api('manager', 'POST', `/api/d/entraiot/m/daily_reports/${r.body.id}/actions/return`, {})).status, 400, 'return needs a comment');
  assert.equal((await T.api('manager', 'POST', `/api/d/entraiot/m/daily_reports/${r.body.id}/actions/approve`, { comment: 'Good' })).status, 200);
  assert.equal((await T.api('employee', 'PATCH', `/api/d/entraiot/m/daily_reports/${r.body.id}`, { completed: 'edit after approval' })).status, 403);
  const hist = await T.api('employee', 'GET', `/api/d/entraiot/m/daily_reports/${r.body.id}`);
  assert.deepEqual(hist.body.approvals.map((a) => a.decision), ['submitted', 'approved']);
});

test('Employee cannot view another employee’s restricted records; intern sees only own', async () => {
  const other = await T.api('intern', 'GET', '/api/d/entraiot/m/daily_reports');
  assert.ok(other.body.rows.every((r) => r.owner_id === T.seed.ids.intern));
  const empReport = T.DB.one(T.db, 'SELECT id FROM ei_daily_reports WHERE owner_id = ?', T.seed.ids.employee).id;
  assert.equal((await T.api('intern', 'GET', `/api/d/entraiot/m/daily_reports/${empReport}`)).status, 404);
  assert.equal((await T.api('intern', 'GET', '/api/d/entraiot/analytics')).status, 403);
  assert.equal((await T.api('intern', 'GET', '/api/d/entraiot/people')).status, 403);
  const docs = await T.api('employee', 'GET', '/api/d/entraiot/m/documents');
  assert.ok(docs.body.rows.every((d) => d.visibility === 'everyone'));
});

test('Leave: working-day calculation, balance enforcement, team approval, deduction', async () => {
  const bad = await T.api('employee', 'POST', '/api/d/entraiot/m/leave', { leave_type: 'casual', from_date: '2027-03-01', to_date: '2027-03-31', reason: 'long trip' });
  assert.equal(bad.status, 400); assert.match(bad.body.error.message, /Insufficient/);
  const r = await T.api('employee', 'POST', '/api/d/entraiot/m/leave', { leave_type: 'casual', from_date: '2027-03-01', to_date: '2027-03-03', reason: 'family' });
  assert.equal(r.status, 200);
  const row = T.DB.one(T.db, 'SELECT * FROM ei_leave WHERE id = ?', r.body.id);
  assert.equal(row.days, 3); assert.equal(row.status, 'submitted');
  const overlap = await T.api('employee', 'POST', '/api/d/entraiot/m/leave', { leave_type: 'sick', from_date: '2027-03-02', to_date: '2027-03-02', reason: 'x' });
  assert.equal(overlap.status, 400);
  assert.equal((await T.api('manager', 'POST', `/api/d/entraiot/m/leave/${r.body.id}/actions/reject`, {})).status, 400);
  assert.equal((await T.api('manager', 'POST', `/api/d/entraiot/m/leave/${r.body.id}/actions/approve`)).status, 200);
  assert.equal(T.DB.one(T.db, "SELECT used FROM leave_balances WHERE user_id = ? AND leave_type = 'casual' AND year = 2027", T.seed.ids.employee).used, 3);
});

test('Manager cannot see or approve outside their team', async () => {
  const mine = await T.api('hr', 'POST', '/api/d/entraiot/m/leave', { leave_type: 'sick', from_date: '2027-04-05', to_date: '2027-04-05', reason: 'doctor' });
  assert.equal(mine.status, 200);
  assert.equal((await T.api('manager', 'GET', `/api/d/entraiot/m/leave/${mine.body.id}`)).status, 404);
  assert.equal((await T.api('manager', 'POST', `/api/d/entraiot/m/leave/${mine.body.id}/actions/approve`)).status, 404);
  assert.equal((await T.api('ceo', 'POST', `/api/d/entraiot/m/leave/${mine.body.id}/actions/approve`)).status, 200);
});

test('Tasks: manager assigns to team, employee can only change status/blocker', async () => {
  const t = await T.api('manager', 'POST', '/api/d/entraiot/m/tasks', { title: 'Ship v1', owner_id: T.seed.ids.employee, priority: 'high' });
  assert.equal(t.status, 200);
  assert.equal((await T.api('manager', 'POST', '/api/d/entraiot/m/tasks', { title: 'x', owner_id: T.seed.ids.hr })).status, 403, 'HR is not in manager team');
  await T.api('employee', 'PATCH', `/api/d/entraiot/m/tasks/${t.body.id}`, { status: 'done', title: 'Renamed', priority: 'low' });
  const row = T.DB.one(T.db, 'SELECT * FROM ei_tasks WHERE id = ?', t.body.id);
  assert.equal(row.status, 'done'); assert.equal(row.title, 'Ship v1'); assert.equal(row.priority, 'high');
});

test('Attendance: server-authoritative check-in/out, no double check-in, corrections via approval', async () => {
  assert.equal((await T.api('intern', 'POST', '/api/d/entraiot/m/attendance/actions/checkin')).status, 200);
  assert.equal((await T.api('intern', 'POST', '/api/d/entraiot/m/attendance/actions/checkin')).status, 400);
  assert.equal((await T.api('intern', 'POST', '/api/d/entraiot/m/attendance', { date: today() })).status, 403, 'cannot create attendance rows directly');
  const c = await T.api('intern', 'POST', '/api/d/entraiot/m/corrections', { date: '2026-11-20', check_in: '09:15', check_out: '18:05', reason: 'forgot' });
  assert.equal(c.status, 200);
  assert.equal((await T.api('manager', 'POST', `/api/d/entraiot/m/corrections/${c.body.id}/actions/approve`)).status, 200);
  const a = T.DB.one(T.db, "SELECT * FROM ei_attendance WHERE owner_id = ? AND date = '2026-11-20'", T.seed.ids.intern);
  assert.equal(a.minutes, 530); assert.equal(a.flags, 'corrected');
});

test('Entrabuild: estimate amount is calculated by the server, not trusted from the client', async () => {
  const r = await T.api('manager', 'POST', '/api/d/entrabuild/m/estimates', { project_id: 1, item: 'API', role: 'developer', hours: 10, rate: 1000, tax_pct: 18, amount: 1 });
  assert.equal(r.status, 200);
  assert.equal(T.DB.one(T.db, 'SELECT amount FROM eb_estimates WHERE id = ?', r.body.id).amount, 11800);
});

test('Entrabuild: daily update → PM approval; timesheets capped at 16h/day; developer cannot approve own', async () => {
  const u = await T.api('employee', 'POST', '/api/d/entrabuild/m/daily_updates', { project_id: 1, date: today(), done: 'Sync fix', _submit: true });
  assert.equal(u.status, 200);
  assert.equal((await T.api('employee', 'POST', `/api/d/entrabuild/m/daily_updates/${u.body.id}/actions/approve`)).status, 403);
  assert.equal((await T.api('manager', 'POST', `/api/d/entrabuild/m/daily_updates/${u.body.id}/actions/approve`)).status, 200);
  assert.equal((await T.api('employee', 'POST', '/api/d/entrabuild/m/timesheets', { project_id: 1, date: today(), hours: 10, task: 'a' })).status, 200);
  const over = await T.api('employee', 'POST', '/api/d/entrabuild/m/timesheets', { project_id: 1, date: today(), hours: 7, task: 'b' });
  assert.equal(over.status, 400);
});

test('Entrabuild: spec revisions — an older revision can never replace the approved current one', async () => {
  const mk = (rev) => T.api('manager', 'POST', '/api/d/entrabuild/m/specs', { project_id: 1, doc_no: 'API-1', title: 'API spec', discipline: 'api', revision: rev, _submit: true });
  const r2 = await mk(2); const r1 = await mk(1);
  assert.equal((await T.api('ceo', 'POST', `/api/d/entrabuild/m/specs/${r2.body.id}/actions/approve`)).status, 200);
  const old = await T.api('ceo', 'POST', `/api/d/entrabuild/m/specs/${r1.body.id}/actions/approve`);
  assert.equal(old.status, 400);
  const r3 = await mk(3);
  assert.equal((await T.api('ceo', 'POST', `/api/d/entrabuild/m/specs/${r3.body.id}/actions/approve`)).status, 200);
  const rows = T.DB.all(T.db, "SELECT revision, current, status FROM eb_specs WHERE doc_no = 'API-1' ORDER BY revision");
  assert.deepEqual(rows.map((r) => [r.revision, r.current]), [[1, 0], [2, 0], [3, 1]]);
});

test('Entrabuild procurement: requisition → approval → PO → received', async () => {
  const pr = await T.api('employee', 'POST', '/api/d/entrabuild/m/procurement', { project_id: 1, item: 'Test devices', quantity: 2, justification: 'QA', _submit: true });
  assert.equal(pr.status, 200);
  assert.equal((await T.api('employee', 'POST', `/api/d/entrabuild/m/procurement/${pr.body.id}/actions/order`, { vendor_id: 1, po_number: 'PO1', po_amount: 1 })).status, 403);
  assert.equal((await T.api('accounts', 'POST', `/api/d/entrabuild/m/procurement/${pr.body.id}/actions/approve`)).status, 200);
  assert.equal((await T.api('accounts', 'POST', `/api/d/entrabuild/m/procurement/${pr.body.id}/actions/order`, { vendor_id: 1, po_number: 'PO-77', po_amount: 52000 })).status, 200);
  assert.equal((await T.api('employee', 'POST', `/api/d/entrabuild/m/procurement/${pr.body.id}/actions/receive`)).status, 200);
  assert.equal(T.DB.one(T.db, 'SELECT status FROM eb_procurement WHERE id = ?', pr.body.id).status, 'received');
});

test('Invitation → acceptance → user lands with the correct role only in that domain', async () => {
  const inv = await T.api('hr', 'POST', '/api/d/entraiot/people/invite', { email: 'new.joiner@entraiot.test', name: 'New Joiner', role: 'employee', manager_id: T.seed.ids.manager });
  assert.equal(inv.status, 200);
  assert.equal((await T.api('hr', 'POST', '/api/d/entraiot/people/invite', { email: 'boss@entraiot.test', name: 'B', role: 'ceo' })).status, 403);
  assert.equal((await T.call(null, 'POST', '/api/auth/accept', { token: inv.body.invite_token, password: 'short' })).status, 400);
  assert.equal((await T.call(null, 'POST', '/api/auth/accept', { token: inv.body.invite_token, password: 'Welcome2026now' })).status, 200);
  assert.equal((await T.call(null, 'POST', '/api/auth/accept', { token: inv.body.invite_token, password: 'Welcome2026now' })).status, 404, 'single use');
  const login = await T.call(null, 'POST', '/api/auth/login', { email: 'new.joiner@entraiot.test', password: 'Welcome2026now' });
  const d = await T.call(login.body.token, 'GET', '/api/domains');
  assert.deepEqual(d.body.domains.filter((x) => x.access === 'member').map((x) => x.key), ['entraiot']);
});

test('CSV export is permission-aware, labelled and formula-injection safe', async () => {
  await T.api('employee', 'POST', '/api/d/entraiot/m/tasks', { title: '=HYPERLINK("http://evil")' });
  const r = await fetch(T.base + '/api/d/entraiot/m/tasks/export.csv', { headers: { Authorization: `Bearer ${await T.as('employee')}` } });
  const csv = await r.text();
  assert.match(csv, /^# Tasks export/);
  assert.ok(csv.includes(`"'=HYPERLINK`), 'formula neutralised');
  assert.ok(!csv.includes('Leave policy draft'), 'HR task not exported to employee');
});

test('Dashboards differ by role', async () => {
  const emp = await T.api('employee', 'GET', '/api/d/entraiot/dashboard');
  const ceo = await T.api('ceo', 'GET', '/api/d/entraiot/dashboard');
  const intern = await T.api('intern', 'GET', '/api/d/entraiot/dashboard');
  assert.ok(!emp.body.kpis.some((k) => k.label === 'Company headcount'));
  assert.ok(ceo.body.kpis.some((k) => k.label === 'Company headcount'));
  assert.ok(intern.body.lists.some((l) => l.title === 'My supervisor'));
  const dev = await T.api('employee', 'GET', '/api/d/entrabuild/dashboard');
  assert.ok(!dev.body.kpis.some((k) => k.label === 'Receivables outstanding'));
});
