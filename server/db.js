// Database: SQLite (built into Node 22). Schema is plain SQL so it ports to PostgreSQL later.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const { REGISTRY, DOMAINS, tableName } = require('./modules');

const CORE = `
CREATE TABLE IF NOT EXISTS organizations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, phone TEXT,
  password_hash TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deactivated')),
  is_founder INTEGER NOT NULL DEFAULT 0, mfa_secret TEXT, mfa_enabled INTEGER NOT NULL DEFAULT 0,
  failed_logins INTEGER NOT NULL DEFAULT 0, locked_until TEXT, password_changed_at TEXT, created_at TEXT DEFAULT (datetime('now')));
CREATE UNIQUE INDEX IF NOT EXISTS one_founder ON users(is_founder) WHERE is_founder = 1;
CREATE TABLE IF NOT EXISTS domains (key TEXT PRIMARY KEY, active INTEGER NOT NULL DEFAULT 0, changed_at TEXT, changed_by INTEGER);
CREATE TABLE IF NOT EXISTS domain_memberships (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), domain TEXT NOT NULL REFERENCES domains(key),
  role TEXT NOT NULL, manager_id INTEGER REFERENCES users(id), department TEXT, designation TEXT, location TEXT,
  employment_status TEXT DEFAULT 'active', joined_on TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (user_id, domain));
CREATE INDEX IF NOT EXISTS dm_manager ON domain_memberships(domain, manager_id);
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, last_seen TEXT, mfa_ok INTEGER NOT NULL DEFAULT 0, stepup_at TEXT,
  revoked INTEGER NOT NULL DEFAULT 0, ip TEXT, user_agent TEXT);
CREATE TABLE IF NOT EXISTS invitations (
  id INTEGER PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, email TEXT NOT NULL COLLATE NOCASE, name TEXT NOT NULL,
  domain TEXT NOT NULL, role TEXT NOT NULL, manager_id INTEGER, department TEXT, designation TEXT,
  invited_by INTEGER NOT NULL, created_at TEXT DEFAULT (datetime('now')), expires_at TEXT NOT NULL, accepted_at TEXT, revoked INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS password_resets (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL, used INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), actor_id INTEGER, action TEXT NOT NULL,
  domain TEXT, resource TEXT, resource_id TEXT, result TEXT NOT NULL DEFAULT 'ok', ip TEXT, correlation_id TEXT, detail TEXT);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, domain TEXT, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT, link TEXT,
  read_at TEXT, created_at TEXT DEFAULT (datetime('now')), dedupe_key TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS email_rules (
  id INTEGER PRIMARY KEY, domain TEXT NOT NULL, event TEXT NOT NULL, recipient_roles TEXT NOT NULL DEFAULT '',
  include_manager INTEGER DEFAULT 0, include_founder INTEGER DEFAULT 0, cc_roles TEXT DEFAULT '', enabled INTEGER DEFAULT 1,
  updated_by INTEGER, updated_at TEXT, UNIQUE(domain, event));
CREATE TABLE IF NOT EXISTS email_outbox (
  id INTEGER PRIMARY KEY, dedupe_key TEXT NOT NULL UNIQUE, domain TEXT, event TEXT, to_email TEXT NOT NULL, cc TEXT, subject TEXT NOT NULL, body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','not_configured','accepted','failed','retrying')),
  attempts INTEGER DEFAULT 0, last_error TEXT, provider_id TEXT, next_attempt_at TEXT, created_at TEXT DEFAULT (datetime('now')), accepted_at TEXT);
CREATE TABLE IF NOT EXISTS job_runs (
  id INTEGER PRIMARY KEY, job TEXT NOT NULL, domain TEXT NOT NULL, run_date TEXT NOT NULL, started_at TEXT, finished_at TEXT, result TEXT,
  UNIQUE (job, domain, run_date));
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT, updated_by INTEGER, updated_at TEXT);
CREATE TABLE IF NOT EXISTS feature_flags (domain TEXT NOT NULL, module TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (domain, module));
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY, domain TEXT NOT NULL, module TEXT NOT NULL, record_id INTEGER NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL,
  size INTEGER NOT NULL, stored_as TEXT NOT NULL UNIQUE, uploaded_by INTEGER NOT NULL, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS approval_records (
  id INTEGER PRIMARY KEY, domain TEXT NOT NULL, module TEXT NOT NULL, record_id INTEGER NOT NULL, actor_id INTEGER NOT NULL,
  decision TEXT NOT NULL, comment TEXT, at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS leave_balances (user_id INTEGER NOT NULL, leave_type TEXT NOT NULL, year INTEGER NOT NULL,
  allotted REAL NOT NULL DEFAULT 0, used REAL NOT NULL DEFAULT 0, PRIMARY KEY (user_id, leave_type, year));
CREATE TABLE IF NOT EXISTS announcement_reads (announcement_id INTEGER, user_id INTEGER, read_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (announcement_id, user_id));
CREATE TABLE IF NOT EXISTS document_acks (document_id INTEGER, user_id INTEGER, at TEXT DEFAULT (datetime('now')), PRIMARY KEY (document_id, user_id));
CREATE TABLE IF NOT EXISTS eb_project_members (project_id INTEGER NOT NULL, user_id INTEGER NOT NULL, added_by INTEGER, added_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (project_id, user_id));
CREATE TABLE IF NOT EXISTS support_requests (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, domain TEXT, subject TEXT NOT NULL, body TEXT NOT NULL,
  status TEXT DEFAULT 'open', created_at TEXT DEFAULT (datetime('now')));
`;

const SQLTYPE = { number: 'REAL', money: 'REAL', bool: 'INTEGER', user: 'INTEGER', ref: 'INTEGER' };

function moduleDDL(domain, m) {
  const t = tableName(domain, m.key);
  const cols = new Map([['id', 'INTEGER PRIMARY KEY']]);
  for (const fd of m.fields) cols.set(fd.name, SQLTYPE[fd.type] || 'TEXT');
  if (m.kind === 'personal') cols.set('owner_id', 'INTEGER NOT NULL REFERENCES users(id)');
  cols.set('status', "TEXT NOT NULL DEFAULT 'active'");
  cols.set('created_by', 'INTEGER NOT NULL REFERENCES users(id)');
  cols.set('created_at', "TEXT NOT NULL DEFAULT (datetime('now'))");
  cols.set('updated_at', 'TEXT');
  cols.set('archived', 'INTEGER NOT NULL DEFAULT 0');
  const body = [...cols].map(([k, v]) => `${k} ${v}`);
  for (const fd of m.fields) if (fd.unique) body.push(`UNIQUE (${fd.name})`);
  if (m.unique) body.push(`UNIQUE (${m.unique.join(', ')})`);
  if (m.key === 'attendance') body.push('UNIQUE (owner_id, date)');
  const idx = [];
  if (cols.has('owner_id')) idx.push(`CREATE INDEX IF NOT EXISTS ${t}_owner ON ${t}(owner_id);`);
  if (cols.has('project_id') && !m.projectRoot) idx.push(`CREATE INDEX IF NOT EXISTS ${t}_project ON ${t}(project_id);`);
  return `CREATE TABLE IF NOT EXISTS ${t} (${body.join(', ')});\n${idx.join('\n')}`;
}

function open(file = process.env.ENTRAIOT_DB || path.join(__dirname, '..', 'data', 'entraiot.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(CORE);
  for (const [domain, reg] of Object.entries(REGISTRY)) for (const m of reg.modules) db.exec(moduleDDL(domain, m));
  db.prepare("INSERT OR IGNORE INTO organizations (id, name) VALUES (1, 'EntraIoT Solutions Private Limited')").run();
  for (const d of Object.values(DOMAINS)) db.prepare('INSERT OR IGNORE INTO domains (key, active) VALUES (?, ?)').run(d.key, d.defaultActive ? 1 : 0);
  const defaults = {
    timezone: 'Asia/Kolkata', 'entraiot.closing_time': '19:00', 'entrabuild.closing_time': '20:00',
    'entraiot.workweek': '1,2,3,4,5,6', session_hours: '12', founder_stepup_minutes: '10', geofencing: 'off',
    'leave.allotment': JSON.stringify({ casual: 12, sick: 12, earned: 15, annual: 0, permission: 24, unpaid: 0 }),
  };
  for (const [k, v] of Object.entries(defaults)) db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(k, v);
  const rules = [
    ['entraiot', 'daily_summary', 'ceo,manager', 0, 1], ['entraiot', 'missing_report', '', 1, 0], ['entraiot', 'leave_request', '', 1, 0],
    ['entrabuild', 'daily_summary', 'ceo,delivery_head', 0, 1], ['entrabuild', 'missing_report', '', 1, 0],
  ];
  for (const r of rules) db.prepare('INSERT OR IGNORE INTO email_rules (domain, event, recipient_roles, include_manager, include_founder) VALUES (?,?,?,?,?)').run(...r);
  return db;
}

// small helpers
const one = (db, sql, ...p) => db.prepare(sql).get(...p);
const all = (db, sql, ...p) => db.prepare(sql).all(...p);
const run = (db, sql, ...p) => db.prepare(sql).run(...p);
function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
const setting = (db, key, fallback = null) => one(db, 'SELECT value FROM settings WHERE key = ?', key)?.value ?? fallback;

module.exports = { open, one, all, run, tx, setting };
