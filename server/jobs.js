// Scheduled backend jobs: daily closing + email delivery. Runs on the server, never on the phone.
const { one, all, run, setting } = require('./db');
const { notify, localParts } = require('./records');
const P = require('./perms');
const mail = require('./mailer');

function recipients(db, domain, rule) {
  if (!rule || !rule.enabled) return [];
  const roles = rule.recipient_roles.split(',').filter(Boolean);
  const list = roles.length ? all(db, `SELECT DISTINCT u.id, u.email, u.name FROM domain_memberships dm JOIN users u ON u.id = dm.user_id
    WHERE dm.domain = ? AND dm.active = 1 AND u.status = 'active' AND dm.role IN (${roles.map(() => '?').join(',')})`, domain, ...roles) : [];
  if (rule.include_founder) { const f = one(db, "SELECT id, email, name FROM users WHERE is_founder = 1 AND status = 'active'"); if (f) list.push(f); }
  const seen = new Set(); return list.filter((u) => !seen.has(u.id) && seen.add(u.id));
}

function isWorkday(db, date) {
  const ww = setting(db, 'entraiot.workweek', '1,2,3,4,5,6').split(',').map(Number);
  const dow = new Date(date + 'T00:00:00Z').getUTCDay();
  return ww.includes(dow) && !one(db, "SELECT 1 FROM ei_holidays WHERE date = ? AND archived = 0 AND type != 'optional' AND (location IS NULL OR location = '')", date);
}

// Idempotent: the UNIQUE(job, domain, run_date) row is claimed first; a second call returns 'already_ran'.
function dailyClosing(db, domain, date) {
  const claim = run(db, 'INSERT OR IGNORE INTO job_runs (job, domain, run_date, started_at) VALUES (?,?,?,?)', 'daily_closing', domain, date, new Date().toISOString());
  if (!claim.changes) return { status: 'already_ran', domain, date };
  let result;
  try {
    if (domain === 'entraiot') result = closeEntraiot(db, date);
    else if (domain === 'entrabuild') result = closeEntrabuild(db, date);
    else result = { skipped: 'no reporting configured' };
  } catch (e) {
    result = { error: e.message };
  }
  run(db, 'UPDATE job_runs SET finished_at = ?, result = ? WHERE job = ? AND domain = ? AND run_date = ?', new Date().toISOString(), JSON.stringify(result), 'daily_closing', domain, date);
  return { status: 'ran', domain, date, ...result };
}

function closeEntraiot(db, date) {
  if (!isWorkday(db, date)) return { skipped: 'not a working day' };
  const expected = all(db, `SELECT u.id, u.name, u.email, dm.manager_id FROM domain_memberships dm JOIN users u ON u.id = dm.user_id
    WHERE dm.domain = 'entraiot' AND dm.active = 1 AND u.status = 'active' AND dm.role IN ('manager','employee','intern','hr')
    AND NOT EXISTS (SELECT 1 FROM ei_leave l WHERE l.owner_id = u.id AND l.status = 'approved' AND l.archived = 0 AND ? BETWEEN l.from_date AND l.to_date)`, date);
  const reports = all(db, `SELECT r.*, u.name FROM ei_daily_reports r JOIN users u ON u.id = r.owner_id WHERE r.date = ? AND r.archived = 0 AND r.status IN ('submitted','approved','returned')`, date);
  const got = new Set(reports.map((r) => r.owner_id));
  const missing = expected.filter((e) => !got.has(e.id));
  const ruleMissing = one(db, "SELECT * FROM email_rules WHERE domain = 'entraiot' AND event = 'missing_report'");
  const byMgr = {};
  for (const m of missing) if (m.manager_id) (byMgr[m.manager_id] ||= []).push(m.name);
  for (const [mgr, names] of Object.entries(byMgr)) {
    notify(db, Number(mgr), 'entraiot', 'missing_report', `${names.length} daily report(s) missing for ${date}`, names.join(', '), '#/d/entraiot/daily_reports', `missing:entraiot:${date}:${mgr}`);
    const to = one(db, 'SELECT email FROM users WHERE id = ?', Number(mgr))?.email;
    if (ruleMissing?.enabled && ruleMissing.include_manager && to) mail.queue(db, { key: `missing:entraiot:${date}:${mgr}`, domain: 'entraiot', event: 'missing_report', to, subject: `Missing daily reports — ${date}`, body: `Not yet submitted:\n- ${names.join('\n- ')}` });
  }
  const summary = [`ENTRAIOT daily closing — ${date}`, `Expected: ${expected.length} · Submitted: ${reports.length} · Missing: ${missing.length}`, '',
    ...reports.map((r) => `• ${r.name}: ${String(r.completed).slice(0, 200)}${r.blockers ? `\n   Blockers: ${String(r.blockers).slice(0, 200)}` : ''}`),
    missing.length ? `\nMissing: ${missing.map((m) => m.name).join(', ')}` : ''].join('\n');
  const rule = one(db, "SELECT * FROM email_rules WHERE domain = 'entraiot' AND event = 'daily_summary'");
  const to = recipients(db, 'entraiot', rule);
  for (const u of to) {
    mail.queue(db, { key: `summary:entraiot:${date}:${u.id}`, domain: 'entraiot', event: 'daily_summary', to: u.email, subject: `Daily work summary — ${date}`, body: summary });
    notify(db, u.id, 'entraiot', 'summary', `Daily summary ${date}: ${reports.length}/${expected.length} reports`, missing.length ? `${missing.length} missing` : 'All in', '#/d/entraiot/daily_reports', `summary:entraiot:${date}:${u.id}`);
  }
  return { expected: expected.length, submitted: reports.length, missing: missing.length, summary_recipients: to.length };
}

function closeEntrabuild(db, date) {
  const projects = all(db, "SELECT id, code, name, pm_id FROM eb_projects WHERE archived = 0 AND status IN ('active','uat')");
  const ups = all(db, "SELECT d.*, p.code FROM eb_daily_updates d JOIN eb_projects p ON p.id = d.project_id WHERE d.date = ? AND d.archived = 0 AND d.status IN ('submitted','approved','returned')", date);
  const got = new Set(ups.map((u) => u.project_id));
  const missing = projects.filter((p) => !got.has(p.id));
  const ruleMissing = one(db, "SELECT * FROM email_rules WHERE domain = 'entrabuild' AND event = 'missing_report'");
  for (const p of missing) if (p.pm_id) {
    notify(db, p.pm_id, 'entrabuild', 'missing_report', `No daily update for ${p.code} on ${date}`, p.name, '#/d/entrabuild/daily_updates', `missing:entrabuild:${date}:${p.id}`);
    const to = one(db, 'SELECT email FROM users WHERE id = ?', p.pm_id)?.email;
    if (ruleMissing?.enabled && ruleMissing.include_manager && to) mail.queue(db, { key: `missing:entrabuild:${date}:${p.id}`, domain: 'entrabuild', event: 'missing_report', to, subject: `No daily update — ${p.code} ${date}`, body: `Project ${p.code} · ${p.name} has no daily update for ${date}.` });
  }
  const sum = [`ENTRABUILD daily closing — ${date}`, `Active projects: ${projects.length} · Updates: ${ups.length} · Missing: ${missing.length}`, '',
    ...ups.map((u) => `• ${u.code}: ${String(u.done).slice(0, 200)}${u.blockers ? `\n   Blockers: ${String(u.blockers).slice(0, 200)}` : ''}`)].join('\n');
  const to = recipients(db, 'entrabuild', one(db, "SELECT * FROM email_rules WHERE domain = 'entrabuild' AND event = 'daily_summary'"));
  for (const u of to) mail.queue(db, { key: `summary:entrabuild:${date}:${u.id}`, domain: 'entrabuild', event: 'daily_summary', to: u.email, subject: `Project delivery summary — ${date}`, body: sum });
  return { active_projects: projects.length, updates: ups.length, missing: missing.length, summary_recipients: to.length };
}

function tick(db) {
  const { date, time } = localParts(db);
  for (const domain of ['entraiot', 'entrabuild']) {
    if (!P.domainActive(db, domain)) continue;
    const closing = setting(db, `${domain}.closing_time`, '19:00');
    if (time >= closing && !one(db, 'SELECT 1 FROM job_runs WHERE job = ? AND domain = ? AND run_date = ?', 'daily_closing', domain, date)) dailyClosing(db, domain, date);
  }
  return mail.processOutbox(db);
}

function start(db) {
  const t = setInterval(() => { try { tick(db).catch((e) => console.error('[jobs]', e.message)); } catch (e) { console.error('[jobs]', e.message); } }, 60000);
  t.unref();
  return t;
}

module.exports = { dailyClosing, tick, start, isWorkday };
