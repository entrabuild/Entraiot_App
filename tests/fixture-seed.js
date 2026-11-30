// TEST-ONLY fixture: synthetic accounts for every role so the security tests can prove each role is blocked.
// These people are NOT in the company app. They exist only inside temporary test databases.

const DB = require('../server/db');
const C = require('../server/crypto');

const PEOPLE = [
  // key, name, email, founder?, memberships [domain, role, managerKey, department, designation]
  ['founder', 'Test Founder', 'founder@entraiot.test', true, []],
  ['shalini', 'Test CEO', 'shalini@entraiot.test', false, [['entraiot', 'ceo', null, 'Leadership', 'CEO & MD'], ['entrabuild', 'ceo', null, 'Leadership', 'CEO & MD']]],
  ['hr', 'Test HR', 'hr@entraiot.test', false, [['entraiot', 'hr', 'shalini', 'People Ops', 'HR Executive']]],
  ['manager', 'Test Manager', 'manager@entraiot.test', false, [['entraiot', 'manager', 'shalini', 'Engineering', 'Engineering Manager'], ['entrabuild', 'project_manager', 'shalini', 'Delivery', 'Project Manager']]],
  ['employee', 'Test Employee', 'employee@entraiot.test', false, [['entraiot', 'employee', 'manager', 'Engineering', 'Software Engineer'], ['entrabuild', 'developer', 'manager', 'Delivery', 'Developer']]],
  ['intern', 'Test Intern', 'intern@entraiot.test', false, [['entraiot', 'intern', 'manager', 'Engineering', 'Intern']]],
  ['intern2', 'Test Intern Two', 'intern2@entraiot.test', false, [['entraiot', 'intern', 'manager', 'IoT Lab', 'IoT Intern']]],
  ['qa', 'Test QA', 'qa@entraiot.test', false, [['entrabuild', 'qa_engineer', 'manager', 'Delivery', 'QA Engineer']]],
  ['accounts', 'Test Accounts', 'accounts@entraiot.test', false, [['entrabuild', 'accounts', 'shalini', 'Finance', 'Accounts']]],
];

function seedDemo(db, password = 'Entraiot2026demo') {
  const ids = {}; const founderSecret = C.newTotpSecret(); const hash = C.hashPassword(password);
  for (const [k, name, email, founder] of PEOPLE) {
    const r = DB.run(db, 'INSERT INTO users (email, name, password_hash, is_founder, mfa_secret, mfa_enabled) VALUES (?,?,?,?,?,?)', email, name, hash, founder ? 1 : 0, founder ? founderSecret : null, founder ? 1 : 0);
    ids[k] = Number(r.lastInsertRowid);
  }
  for (const [k, , , , mems] of PEOPLE) for (const [d, role, mgr, dept, desig] of mems)
    DB.run(db, "INSERT INTO domain_memberships (user_id, domain, role, manager_id, department, designation, joined_on) VALUES (?,?,?,?,?,?,date('now','-120 days'))", ids[k], d, role, mgr ? ids[mgr] : null, dept, desig);

  const by = ids.shalini; const today = new Date(); const d = (n) => { const x = new Date(today); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  const ins = (t, o) => { const k = Object.keys(o); return Number(DB.run(db, `INSERT INTO ${t} (${k}) VALUES (${k.map(() => '?')})`, ...Object.values(o)).lastInsertRowid); };

  // ENTRAIOT
  const p1 = ins('ei_projects', { name: 'Entraiot Business OS', code: 'EI-OS', description: 'Internal multi-domain platform', lead_id: ids.manager, start_date: d(-30), end_date: d(60), status: 'active', created_by: by });
  const p2 = ins('ei_projects', { name: 'Room Guardian IoT', code: 'EI-RG', description: 'ESP32 home monitor product', lead_id: ids.manager, start_date: d(-10), end_date: d(45), status: 'active', created_by: by });
  [['Design domain selector', ids.employee, 1, 'in_progress', 'high'], ['Founder audit screen', ids.employee, 3, 'todo', 'medium'], ['Sensor calibration notes', ids.intern, -1, 'todo', 'medium'],
    ['Leave policy draft', ids.hr, 5, 'in_progress', 'low'], ['Telegram alert flow', ids.intern2, 2, 'review', 'high']]
    .forEach(([title, o, due, status, pr], i) => ins('ei_tasks', { title, owner_id: o, project_ref: i % 2 ? p2 : p1, due_date: d(due), status, priority: pr, created_by: ids.manager }));
  for (let i = 1; i <= 6; i++) for (const u of ['employee', 'intern', 'intern2', 'hr', 'manager']) {
    if ((i + u.length) % 5 === 0) continue;
    const late = (i + u.length) % 4 === 0;
    ins('ei_attendance', { owner_id: ids[u], date: d(-i), check_in: `${d(-i)}T0${late ? 4 : 3}:${late ? 30 : 45}:00.000Z`, check_out: `${d(-i)}T12:40:00.000Z`, minutes: late ? 490 : 535, flags: late ? 'late' : '', created_by: ids[u] });
  }
  ins('ei_daily_reports', { owner_id: ids.employee, date: d(-1), project_ref: p1, completed: 'Domain selector UI and API wiring', work_performed: 'Built cards, access states', progress: 60, pending: 'Founder entry polish', next_plan: 'Founder corner screens', status: 'submitted', created_by: ids.employee });
  ins('ei_daily_reports', { owner_id: ids.intern, date: d(-1), project_ref: p2, completed: 'DHT22 readings logged', progress: 30, blockers: 'Need second ESP32 board', status: 'submitted', created_by: ids.intern });
  ins('ei_leave', { owner_id: ids.employee, leave_type: 'casual', from_date: d(7), to_date: d(7), days: 1, reason: 'Family function', status: 'submitted', created_by: ids.employee });
  ins('ei_holidays', { name: 'Pongal', date: `${today.getFullYear() + 1}-01-15`, type: 'public', created_by: ids.hr });
  ins('ei_holidays', { name: 'Republic Day', date: `${today.getFullYear() + 1}-01-26`, type: 'public', created_by: ids.hr });
  ins('ei_announcements', { title: 'Welcome to the new Entraiot app', body: 'All attendance, tasks, leave and daily reports now live here. Submit your daily report before 7 PM.', category: 'company', priority: 'important', created_by: by });
  ins('ei_documents', { title: 'Employee Handbook 2026', category: 'handbook', visibility: 'everyone', version: '1.0', requires_ack: 1, created_by: ids.hr });

  // ENTRABUILD
  const c1 = ins('eb_clients', { name: 'Zivira Labs', industry: 'Pharma', contact_person: 'Marketing team', city: 'Chennai', status: 'active', created_by: by });
  const c2 = ins('eb_clients', { name: 'Nordic Affairs Media', industry: 'Media', city: 'Stockholm', status: 'active', created_by: by });
  const b1 = ins('eb_projects', { name: 'Pharma SFA Platform', code: 'EB-ZIV', client_id: c1, project_type: 'saas', tech_stack: 'React, Node, Postgres', contract_value: 850000, budget_hours: 900, start_date: d(-40), planned_end: d(50), pm_id: ids.manager, lead_id: ids.employee, status: 'active', created_by: by });
  const b2 = ins('eb_projects', { name: 'Ticketing Website', code: 'EB-NAM', client_id: c2, project_type: 'website', tech_stack: 'Next.js', contract_value: 320000, budget_hours: 300, start_date: d(-20), planned_end: d(-2), pm_id: ids.manager, status: 'uat', created_by: by });
  for (const [p, u] of [[b1, 'manager'], [b1, 'employee'], [b1, 'qa'], [b2, 'manager'], [b2, 'employee']]) {
    DB.run(db, 'INSERT OR IGNORE INTO eb_project_members (project_id, user_id, added_by) VALUES (?,?,?)', p, ids[u], by);
    ins('eb_team', { project_id: p, member_id: ids[u], role: u === 'manager' ? 'pm' : u === 'qa' ? 'qa' : 'developer', allocation_pct: 50, bill_rate: 1500, status: 'active', created_by: by });
  }
  for (let i = 1; i <= 5; i++) {
    ins('eb_timesheets', { owner_id: ids.employee, project_id: i % 2 ? b1 : b2, date: d(-i), hours: 7, task: 'Feature development', billable: 1, status: i > 2 ? 'approved' : 'submitted', created_by: ids.employee });
    ins('eb_timesheets', { owner_id: ids.qa, project_id: b1, date: d(-i), hours: 6, task: 'Regression testing', billable: 1, status: 'approved', created_by: ids.qa });
  }
  ins('eb_estimates', { project_id: b1, item: 'Field-force mobile app', role: 'developer', hours: 320, rate: 1200, tax_pct: 18, amount: 453120, status: 'approved', created_by: ids.manager });
  ins('eb_daily_updates', { project_id: b1, date: d(-1), done: 'Visit-plan API + offline sync', blockers: 'Waiting on client SSO details', progress: 55, status: 'submitted', created_by: ids.employee });
  ins('eb_issues', { project_id: b1, kind: 'bug', title: 'Sync duplicates visit on retry', severity: 'high', responsible_id: ids.employee, due_date: d(2), status: 'open', created_by: ids.qa });
  ins('eb_issues', { project_id: b2, kind: 'change_request', title: 'Add Swedish language toggle', severity: 'medium', responsible_id: ids.employee, due_date: d(6), status: 'in_progress', created_by: ids.manager });
  ins('eb_billing', { project_id: b1, entry_type: 'invoice', amount: 250000, entry_date: d(-15), reference: 'INV-EB-0001', due_date: d(15), created_by: ids.accounts });
  ins('eb_billing', { project_id: b1, entry_type: 'payment_received', amount: 150000, entry_date: d(-5), reference: 'UTR 4471', created_by: ids.accounts });
  ins('eb_vendors', { name: 'AWS India', vendor_type: 'cloud', category: 'Hosting', status: 'active', created_by: ids.accounts });
  ins('eb_assets', { code: 'LT-001', name: 'Dell Latitude', asset_type: 'laptop', assigned_to: ids.employee, cost: 68000, status: 'in_use', created_by: ids.accounts });
  return { ids, founderSecret, password };
}

module.exports = { seedDemo, PEOPLE };
