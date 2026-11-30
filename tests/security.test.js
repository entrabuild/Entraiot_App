// Security acceptance tests — PART 17 of the master prompt (items numbered as in the prompt).
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./helpers');

let T;
test.before(async () => { T = await boot(); });
test.after(async () => { await T.close(); });

const ROLES = ['employee', 'ceo', 'hr', 'manager', 'intern'];
const FOUNDER_APIS = [['GET', '/api/founder/overview'], ['GET', '/api/founder/users'], ['GET', '/api/founder/audit'], ['POST', '/api/founder/domains/entrafood', { active: true }],
  ['POST', '/api/founder/memberships', { user_id: 2, domain: 'entraiot', role: 'ceo' }], ['POST', '/api/founder/settings', { session_hours: '999' }], ['POST', '/api/founder/invite', { email: 'x@y.z', name: 'X', domain: 'entraiot', role: 'ceo' }]];

for (const [i, role] of ROLES.entries()) {
  test(`${i + 1}. ${role} cannot see or open Founder's Corner (UI flag + every Founder API)`, async () => {
    const d = await T.api(role, 'GET', '/api/domains');
    assert.equal(d.body.founder_corner, false);
    for (const [m, url, body] of FOUNDER_APIS) {
      const r = await T.api(role, m, url, body);
      assert.equal(r.status, 404, `${role} ${m} ${url} → ${r.status}`);
    }
  });
}

test('6. Direct API calls cannot bypass: denied Founder calls are audited and no state changed', async () => {
  const denied = T.DB.one(T.db, "SELECT COUNT(*) n FROM audit_logs WHERE action = 'founder.access_denied'").n;
  assert.ok(denied >= ROLES.length * FOUNDER_APIS.length);
  assert.equal(T.DB.one(T.db, "SELECT active FROM domains WHERE key = 'entrafood'").active, 0);
  assert.equal(T.DB.one(T.db, "SELECT value FROM settings WHERE key = 'session_hours'").value, '12');
  const noAuth = await T.call(null, 'GET', '/api/founder/overview');
  assert.equal(noAuth.status, 401);
});

test('Founder: password alone is not enough — MFA is required before any access', async () => {
  const r = await T.call(null, 'POST', '/api/auth/login', { email: 'founder@entraiot.test', password: 'Testpass2026x' });
  assert.equal(r.body.mfa_required, true);
  assert.equal((await T.call(r.body.token, 'GET', '/api/domains')).body.error.code, 'mfa_required');
  assert.equal((await T.call(r.body.token, 'GET', '/api/founder/overview')).status, 401);
  assert.equal((await T.call(r.body.token, 'POST', '/api/auth/mfa', { code: '000000' })).status, 401);
});

test('Founder: critical actions require fresh step-up re-authentication', async () => {
  const tok = await T.as('founder');
  T.DB.run(T.db, 'UPDATE sessions SET stepup_at = ? WHERE token_hash = ?', '2000-01-01T00:00:00Z', require('../server/crypto').sha256(tok));
  const r = await T.api('founder', 'POST', '/api/founder/domains/entraiot', { active: true });
  assert.equal(r.body.error.code, 'stepup_required');
  assert.equal((await T.stepup()).status, 200);
  assert.equal((await T.api('founder', 'POST', '/api/founder/domains/entraiot', { active: true })).status, 200);
  assert.equal((await T.api('founder', 'GET', '/api/domains')).body.founder_corner, true);
});

test('7. Entraiot-only user cannot access Entrabuild records', async () => {
  for (const url of ['/api/d/entrabuild/meta', '/api/d/entrabuild/m/projects', '/api/d/entrabuild/m/billing', '/api/d/entrabuild/dashboard', '/api/d/entrabuild/m/projects/1'])
    assert.equal((await T.api('intern', 'GET', url)).status, 403, url);
});

test('8. Entrabuild-only user cannot access Entraiot records', async () => {
  for (const url of ['/api/d/entraiot/meta', '/api/d/entraiot/m/daily_reports', '/api/d/entraiot/people', '/api/d/entraiot/m/leave/1'])
    assert.equal((await T.api('qa', 'GET', url)).status, 403, url);
});

test('Same identity, different roles per domain (Employee in Entraiot, Developer in Entrabuild)', async () => {
  const a = await T.api('employee', 'GET', '/api/d/entraiot/meta'); const b = await T.api('employee', 'GET', '/api/d/entrabuild/meta');
  assert.equal(a.body.role.key, 'employee'); assert.equal(b.body.role.key, 'developer');
});

test('Future domains are locked for everyone and cannot be activated without modules', async () => {
  assert.equal((await T.api('ceo', 'GET', '/api/d/entrafood/meta')).body.error.code, 'domain_inactive');
  await T.stepup();
  const r = await T.api('founder', 'POST', '/api/founder/domains/entracore', { active: true });
  assert.equal(r.status, 400);
});

test('9. A suspended/deactivated account cannot access protected resources', async () => {
  const tok = await T.as('intern2');
  assert.equal((await T.call(tok, 'GET', '/api/me')).status, 200);
  await T.stepup();
  assert.equal((await T.api('founder', 'POST', `/api/founder/users/${T.seed.ids.intern2}/status`, { status: 'deactivated' })).status, 200);
  assert.equal((await T.call(tok, 'GET', '/api/me')).status, 401);
  const relog = await T.call(null, 'POST', '/api/auth/login', { email: 'intern2@entraiot.test', password: 'Testpass2026x' });
  assert.equal(relog.status, 403);
});

test('10. An expired or revoked session cannot keep using the API', async () => {
  const r = await T.call(null, 'POST', '/api/auth/login', { email: 'hr@entraiot.test', password: 'Testpass2026x' });
  await T.call(r.body.token, 'POST', '/api/auth/logout');
  assert.equal((await T.call(r.body.token, 'GET', '/api/me')).status, 401);
  const r2 = await T.call(null, 'POST', '/api/auth/login', { email: 'hr@entraiot.test', password: 'Testpass2026x' });
  T.DB.run(T.db, 'UPDATE sessions SET expires_at = ? WHERE token_hash = ?', '2001-01-01T00:00:00Z', require('../server/crypto').sha256(r2.body.token));
  assert.equal((await T.call(r2.body.token, 'GET', '/api/me')).status, 401);
});

test('11. An employee cannot grant themselves administrative permissions', async () => {
  const me = T.seed.ids.employee;
  assert.equal((await T.api('employee', 'PATCH', `/api/d/entraiot/people/${me}`, { role: 'hr' })).status, 403);
  assert.equal((await T.api('employee', 'POST', '/api/d/entraiot/people/invite', { email: 'alt@x.io', name: 'Alt', role: 'ceo' })).status, 403);
  assert.equal((await T.api('employee', 'POST', '/api/d/entraiot/m/leave', { leave_type: 'casual', from_date: '2030-01-07', to_date: '2030-01-07', reason: 'x', owner_id: T.seed.ids.manager })).status, 403);
  assert.equal(T.DB.one(T.db, "SELECT role FROM domain_memberships WHERE user_id = ? AND domain = 'entraiot'", me).role, 'employee');
  // client-sent role values are ignored
  const r = await T.call(await T.as('employee'), 'GET', '/api/founder/overview');
  assert.equal(r.status, 404);
});

test('12. A CEO cannot modify Founder ownership; the Founder cannot be changed via user management', async () => {
  const f = T.seed.ids.founder;
  assert.equal((await T.api('ceo', 'PATCH', `/api/d/entraiot/people/${f}`, { role: 'employee' })).status, 404);
  assert.equal((await T.api('ceo', 'POST', `/api/founder/users/${f}/status`, { status: 'suspended' })).status, 404);
  await T.stepup();
  assert.equal((await T.api('founder', 'POST', `/api/founder/users/${f}/status`, { status: 'suspended' })).status, 403);
  assert.equal((await T.api('founder', 'POST', '/api/founder/memberships', { user_id: f, domain: 'entraiot', role: 'ceo' })).status, 403);
  assert.throws(() => T.DB.run(T.db, 'UPDATE users SET is_founder = 1 WHERE id = ?', T.seed.ids.shalini), /UNIQUE/);
  // HR cannot touch the CEO; CEO can manage HR
  assert.equal((await T.api('hr', 'PATCH', `/api/d/entraiot/people/${T.seed.ids.shalini}`, { designation: 'x' })).status, 403);
});

test('13. A non-member cannot see a private project or its documents', async () => {
  const p = await T.api('ceo', 'POST', '/api/d/entrabuild/m/projects', { name: 'Secret Bid', code: 'EB-SEC', client_id: 1, status: 'discovery' });
  assert.equal(p.status, 200);
  const s = await T.api('ceo', 'POST', '/api/d/entrabuild/m/specs', { project_id: p.body.id, doc_no: 'SEC-1', title: 'Architecture', discipline: 'architecture', revision: 0 });
  assert.equal(s.status, 200);
  assert.equal((await T.api('employee', 'GET', `/api/d/entrabuild/m/projects/${p.body.id}`)).status, 404);
  assert.equal((await T.api('employee', 'GET', `/api/d/entrabuild/m/specs/${s.body.id}`)).status, 404);
  const list = await T.api('employee', 'GET', '/api/d/entrabuild/m/specs');
  assert.ok(!list.body.rows.some((r) => r.project_id === p.body.id));
  assert.ok([400, 403].includes((await T.api('employee', 'POST', '/api/d/entrabuild/m/issues', { project_id: p.body.id, kind: 'bug', title: 'x' })).status));
  T.secret = { project: p.body.id, spec: s.body.id };
});

test('14. Unauthorised users cannot modify assets or financial records', async () => {
  assert.equal((await T.api('employee', 'POST', '/api/d/entrabuild/m/billing', { project_id: 1, entry_type: 'invoice', amount: 1, entry_date: '2026-01-01' })).status, 403);
  assert.equal((await T.api('qa', 'PATCH', '/api/d/entrabuild/m/assets/1', { cost: 1 })).status, 403);
  assert.equal((await T.api('employee', 'GET', '/api/d/entrabuild/m/billing')).status, 403);
  const proj = await T.api('employee', 'GET', '/api/d/entrabuild/m/projects/1');
  assert.equal(proj.body.row.contract_value, undefined, 'sensitive contract value hidden from developer');
});

test('15. File access is validated by the backend through the parent record', async () => {
  const pdf = Buffer.from('%PDF-1.4\n% test\n').toString('base64');
  const up = await T.api('ceo', 'POST', `/api/d/entrabuild/m/specs/${T.secret.spec}/files`, { name: 'arch.pdf', mime: 'application/pdf', data: pdf });
  assert.equal(up.status, 200);
  assert.equal((await T.api('employee', 'GET', `/api/files/${up.body.id}`)).status, 404);
  assert.equal((await T.api('ceo', 'GET', `/api/files/${up.body.id}`)).status, 200);
  const fake = await T.api('ceo', 'POST', `/api/d/entrabuild/m/specs/${T.secret.spec}/files`, { name: 'x.pdf', mime: 'application/pdf', data: Buffer.from('MZ evil').toString('base64') });
  assert.equal(fake.status, 400);
  const exe = await T.api('ceo', 'POST', `/api/d/entrabuild/m/specs/${T.secret.spec}/files`, { name: 'x.exe', mime: 'application/x-msdownload', data: pdf });
  assert.equal(exe.status, 400);
});

test('16. Audit logs cannot be modified or erased', () => {
  assert.throws(() => T.DB.run(T.db, "UPDATE audit_logs SET action = 'x'"), /append-only/);
  assert.throws(() => T.DB.run(T.db, 'DELETE FROM audit_logs'), /append-only/);
  assert.ok(T.DB.one(T.db, 'SELECT COUNT(*) n FROM audit_logs').n > 10);
});

test('17. Re-running the daily closing job never duplicates reports, notifications or emails', async () => {
  const J = require('../server/jobs');
  const date = '2026-11-27'; // a Friday (working day)
  const first = J.dailyClosing(T.db, 'entraiot', date);
  const count = () => [T.DB.one(T.db, 'SELECT COUNT(*) n FROM email_outbox').n, T.DB.one(T.db, 'SELECT COUNT(*) n FROM notifications').n];
  const before = count();
  const again = J.dailyClosing(T.db, 'entraiot', date);
  assert.equal(first.status, 'ran'); assert.equal(again.status, 'already_ran');
  assert.deepEqual(count(), before);
  assert.ok(first.expected >= 1);
  // emails are never marked delivered without a provider
  assert.equal(T.DB.one(T.db, "SELECT COUNT(*) n FROM email_outbox WHERE status = 'accepted'").n, 0);
});

test('Login brute force: account locks after 5 wrong passwords', async () => {
  for (let i = 0; i < 5; i++) await T.call(null, 'POST', '/api/auth/login', { email: 'accounts@entraiot.test', password: 'wrong-password-1' });
  const r = await T.call(null, 'POST', '/api/auth/login', { email: 'accounts@entraiot.test', password: 'Testpass2026x' });
  assert.equal(r.status, 429);
});

test('Security headers and no secrets in the web bundle', async () => {
  const r = await fetch(T.base + '/');
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  const js = await (await fetch(T.base + '/app.js')).text();
  assert.ok(!/RESEND_API_KEY|password_hash|mfa_secret/.test(js));
});
