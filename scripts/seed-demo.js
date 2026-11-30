// Demo data for the real company team ONLY — Salvin Jones, Shalini L, Balamurugan.
// Writes to a SEPARATE database (data/demo.db). Never run against production.
// Usage:  npm run demo   then   npm run start:demo
const path = require('node:path');
const fs = require('node:fs');
const DB = require('../server/db');
const C = require('../server/crypto');

const TEAM = [
  // key, name, demo email, founder?, memberships [domain, role, managerKey, department, designation]
  ['salvin', 'Salvin Jones', 'salvin@entraiot.test', true, []],
  ['shalini', 'Shalini L', 'shalini@entraiot.test', false, [['entraiot', 'ceo', null, 'Leadership', 'CEO & MD'], ['entrabuild', 'ceo', null, 'Leadership', 'CEO & MD']]],
  ['bala', 'Balamurugan', 'balamurugan@entraiot.test', false, [['entraiot', 'employee', 'shalini', 'Engineering', 'Deep ASI Developer'], ['entrabuild', 'developer', 'shalini', 'Delivery', 'Deep ASI Developer']]],
];

function seedDemo(db, password = 'Entraiot2026demo') {
  const ids = {}; const founderSecret = C.newTotpSecret(); const hash = C.hashPassword(password);
  for (const [k, name, email, founder] of TEAM) {
    ids[k] = Number(DB.run(db, 'INSERT INTO users (email, name, password_hash, is_founder, mfa_secret, mfa_enabled) VALUES (?,?,?,?,?,?)', email, name, hash, founder ? 1 : 0, founder ? founderSecret : null, founder ? 1 : 0).lastInsertRowid);
  }
  for (const [k, , , , mems] of TEAM) for (const [d, role, mgr, dept, desig] of mems)
    DB.run(db, "INSERT INTO domain_memberships (user_id, domain, role, manager_id, department, designation, joined_on) VALUES (?,?,?,?,?,?,date('now','-120 days'))", ids[k], d, role, mgr ? ids[mgr] : null, dept, desig);

  const today = new Date(); const d = (n) => { const x = new Date(today); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  const ins = (t, o) => { const k = Object.keys(o); return Number(DB.run(db, `INSERT INTO ${t} (${k}) VALUES (${k.map(() => '?')})`, ...Object.values(o)).lastInsertRowid); };
  const S = ids.shalini, B = ids.bala;

  // ENTRAIOT
  const p1 = ins('ei_projects', { name: 'Entraiot Business OS', code: 'EI-OS', description: 'Internal multi-domain platform', lead_id: B, start_date: d(-30), end_date: d(60), status: 'active', created_by: S });
  ins('ei_tasks', { title: 'Founder audit screen polish', owner_id: B, project_ref: p1, due_date: d(3), status: 'in_progress', priority: 'high', created_by: S });
  ins('ei_tasks', { title: 'Android build on Dell laptop', owner_id: B, project_ref: p1, due_date: d(-1), status: 'todo', priority: 'medium', created_by: S });
  for (let i = 1; i <= 5; i++) ins('ei_attendance', { owner_id: B, date: d(-i), check_in: `${d(-i)}T03:45:00.000Z`, check_out: `${d(-i)}T12:40:00.000Z`, minutes: 535, flags: '', created_by: B });
  ins('ei_daily_reports', { owner_id: B, date: d(-1), project_ref: p1, completed: 'Domain selector and Founder corner screens', progress: 60, next_plan: 'Android packaging', status: 'submitted', created_by: B });
  ins('ei_holidays', { name: 'Pongal', date: `${today.getFullYear() + 1}-01-15`, type: 'public', created_by: S });
  ins('ei_announcements', { title: 'Welcome to the Entraiot app', body: 'Attendance, tasks, leave and daily reports now live here. Submit your daily report before 7 PM.', category: 'company', priority: 'important', created_by: S });

  // ENTRABUILD
  const c1 = ins('eb_clients', { name: 'Zivira Labs', industry: 'Pharma', city: 'Chennai', status: 'active', created_by: S });
  const b1 = ins('eb_projects', { name: 'Pharma SFA Platform', code: 'EB-ZIV', client_id: c1, project_type: 'saas', budget_hours: 900, start_date: d(-40), planned_end: d(50), pm_id: S, lead_id: B, status: 'active', created_by: S });
  DB.run(db, 'INSERT OR IGNORE INTO eb_project_members (project_id, user_id, added_by) VALUES (?,?,?)', b1, S, S);
  ins('eb_team', { project_id: b1, member_id: B, role: 'developer', allocation_pct: 100, status: 'active', created_by: S });
  DB.run(db, 'INSERT OR IGNORE INTO eb_project_members (project_id, user_id, added_by) VALUES (?,?,?)', b1, B, S);
  for (let i = 1; i <= 3; i++) ins('eb_timesheets', { owner_id: B, project_id: b1, date: d(-i), hours: 7, task: 'Feature development', billable: 1, status: 'submitted', created_by: B });
  ins('eb_issues', { project_id: b1, kind: 'bug', title: 'Sync duplicates visit on retry', severity: 'high', responsible_id: B, due_date: d(2), status: 'open', created_by: S });
  return { ids, founderSecret, password };
}

if (require.main === module) {
  const file = process.env.ENTRAIOT_DB || path.join(__dirname, '..', 'data', 'demo.db');
  for (const ext of ['', '-wal', '-shm']) { try { fs.unlinkSync(file + ext); } catch {} }
  const db = DB.open(file);
  const r = seedDemo(db, process.env.DEMO_PASSWORD || 'Entraiot2026demo');
  console.log(`Demo database: ${file}\nPassword for every demo login: ${r.password}\n`);
  for (const [, name, email, f, mem] of TEAM) console.log(`  ${email.padEnd(28)} ${name.padEnd(14)} ${f ? 'FOUNDER (needs authenticator code)' : mem.map((m) => `${m[0]}:${m[1]}`).join(', ')}`);
  console.log(`\nFounder authenticator key (demo only): ${r.founderSecret}`);
  console.log('Get a code without a phone:  node scripts/totp.js ' + r.founderSecret);
}
module.exports = { seedDemo, TEAM };
