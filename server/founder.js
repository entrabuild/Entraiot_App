// Founder's Corner — global command centre. Every handler starts with requireFounder().
// Non-founders receive 404 (the API does not reveal that it exists) and the attempt is audited.
const fs = require('node:fs');
const path = require('node:path');
const { one, all, run, setting } = require('./db');
const { DOMAINS, REGISTRY } = require('./modules');
const P = require('./perms');
const A = require('./auth');
const mail = require('./mailer');
const { HttpError, audit, requireFounder } = P;

const bad = (m) => new HttpError(400, 'validation', m);
const dirSize = (d) => { try { return fs.readdirSync(d).reduce((s, f) => s + fs.statSync(path.join(d, f)).size, 0); } catch { return 0; } };

function overview(ctx) {
  requireFounder(ctx);
  const db = ctx.db; const since = new Date(Date.now() - 864e5).toISOString();
  return {
    users: one(db, "SELECT COUNT(*) n, SUM(status = 'active') active, SUM(status != 'active') inactive FROM users").n,
    domains: all(db, 'SELECT d.key, d.active, (SELECT COUNT(*) FROM domain_memberships m WHERE m.domain = d.key AND m.active = 1) members FROM domains d')
      .map((d) => ({ ...d, name: DOMAINS[d.key].name, accent: DOMAINS[d.key].accent })),
    sessions_active: one(db, 'SELECT COUNT(*) n FROM sessions WHERE revoked = 0 AND expires_at > ?', new Date().toISOString()).n,
    invites_pending: one(db, 'SELECT COUNT(*) n FROM invitations WHERE accepted_at IS NULL AND revoked = 0 AND expires_at > ?', new Date().toISOString()).n,
    failed_logins_24h: one(db, "SELECT COUNT(*) n FROM audit_logs WHERE action = 'auth.login_failed' AND at > ?", since).n,
    denied_24h: one(db, "SELECT COUNT(*) n FROM audit_logs WHERE result = 'denied' AND at > ?", since).n,
    leadership: all(db, "SELECT u.name, dm.domain, dm.role FROM domain_memberships dm JOIN users u ON u.id = dm.user_id WHERE dm.active = 1 AND dm.role IN ('ceo','hr','delivery_head') ORDER BY dm.domain")
      .map((r) => ({ ...r, role_label: P.roleDef(r.domain, r.role)?.label })),
    recent: all(db, 'SELECT a.at, a.action, a.domain, a.result, u.name actor FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.id DESC LIMIT 12'),
    health: health(ctx, true),
  };
}

function health(ctx, inner = false) {
  if (!inner) requireFounder(ctx);
  const db = ctx.db; let dbOk = true;
  try { one(db, 'SELECT 1'); } catch { dbOk = false; }
  const dbFile = process.env.ENTRAIOT_DB || path.join(__dirname, '..', 'data', 'entraiot.db');
  let dbSize = 0; try { dbSize = fs.statSync(dbFile).size; } catch {}
  return {
    backend: 'up', uptime_s: Math.round(process.uptime()), node: process.version, database: dbOk ? 'ok' : 'error', db_bytes: dbSize,
    uploads_bytes: dirSize(process.env.ENTRAIOT_UPLOADS || path.join(__dirname, '..', 'data', 'uploads')),
    email_provider: mail.provider() || 'not configured', email: mail.stats(db),
    push_provider: process.env.FCM_PROJECT_ID ? 'configured' : 'not configured (in-app notifications only)',
    jobs: all(db, 'SELECT job, domain, run_date, finished_at, result FROM job_runs ORDER BY id DESC LIMIT 10'),
    last_backup: setting(db, 'backup.last_success') || 'never — see docs/OPERATIONS.md',
    errors_24h: one(db, "SELECT COUNT(*) n FROM audit_logs WHERE action = 'server.error' AND at > ?", new Date(Date.now() - 864e5).toISOString()).n,
  };
}

function users(ctx, q = {}) {
  requireFounder(ctx);
  const us = all(ctx.db, `SELECT id, name, email, phone, status, is_founder, mfa_enabled, created_at FROM users ${q.q ? 'WHERE name LIKE ? OR email LIKE ?' : ''} ORDER BY name`, ...(q.q ? [`%${q.q}%`, `%${q.q}%`] : []));
  const mem = all(ctx.db, 'SELECT user_id, domain, role, active, manager_id, department, designation FROM domain_memberships');
  return {
    rows: us.map((u) => ({ ...u, memberships: mem.filter((m) => m.user_id === u.id).map((m) => ({ ...m, role_label: P.roleDef(m.domain, m.role)?.label })) })),
    roles: Object.fromEntries(Object.entries(REGISTRY).map(([d, r]) => [d, Object.values(r.roles).map((x) => ({ key: x.key, label: x.label, disabled: !!x.disabled }))])),
  };
}

const notFounder = (db, uid) => {
  const u = one(db, 'SELECT * FROM users WHERE id = ?', Number(uid));
  if (!u) throw new HttpError(404, 'not_found', 'User not found');
  if (u.is_founder) throw new HttpError(403, 'forbidden', 'The Founder account cannot be modified through user management');
  return u;
};

function invite(ctx, b) { requireFounder(ctx, { stepup: true }); return A.createInvite(ctx, b); }

function setMembership(ctx, b) {
  requireFounder(ctx, { stepup: true });
  const u = notFounder(ctx.db, b.user_id); const domain = String(b.domain); const def = P.roleDef(domain, b.role);
  if (!DOMAINS[domain]) throw bad('Unknown domain'); if (!def || def.disabled) throw bad('That role is not enabled');
  const ex = one(ctx.db, 'SELECT id, role FROM domain_memberships WHERE user_id = ? AND domain = ?', u.id, domain);
  const mgr = b.manager_id ? Number(b.manager_id) : null;
  if (ex) run(ctx.db, 'UPDATE domain_memberships SET role = ?, manager_id = COALESCE(?, manager_id), department = COALESCE(?, department), designation = COALESCE(?, designation), active = 1 WHERE id = ?', b.role, mgr, b.department || null, b.designation || null, ex.id);
  else run(ctx.db, "INSERT INTO domain_memberships (user_id, domain, role, manager_id, department, designation, joined_on) VALUES (?,?,?,?,?,?,date('now'))", u.id, domain, b.role, mgr, b.department || null, b.designation || null);
  audit(ctx, 'founder.membership_set', { domain, resource: 'membership', id: u.id, detail: { from: ex?.role || null, to: b.role } });
  return { ok: true };
}

function removeMembership(ctx, b) {
  requireFounder(ctx, { stepup: true });
  const u = notFounder(ctx.db, b.user_id);
  run(ctx.db, 'UPDATE domain_memberships SET active = 0 WHERE user_id = ? AND domain = ?', u.id, String(b.domain));
  audit(ctx, 'founder.membership_removed', { domain: b.domain, resource: 'membership', id: u.id });
  return { ok: true };
}

function setUserStatus(ctx, uid, b) {
  requireFounder(ctx, { stepup: true });
  const u = notFounder(ctx.db, uid);
  if (!['active', 'suspended', 'deactivated'].includes(b.status)) throw bad('Invalid status');
  run(ctx.db, 'UPDATE users SET status = ? WHERE id = ?', b.status, u.id);
  if (b.status !== 'active') run(ctx.db, 'UPDATE sessions SET revoked = 1 WHERE user_id = ?', u.id);
  audit(ctx, `founder.user_${b.status}`, { resource: 'user', id: u.id });
  return { ok: true };
}

function revokeUserSessions(ctx, uid) {
  requireFounder(ctx);
  const u = notFounder(ctx.db, uid);
  const r = run(ctx.db, 'UPDATE sessions SET revoked = 1 WHERE user_id = ? AND revoked = 0', u.id);
  audit(ctx, 'founder.sessions_revoked', { resource: 'user', id: u.id, detail: { count: r.changes } });
  return { revoked: r.changes };
}

function domainsList(ctx) {
  requireFounder(ctx);
  return all(ctx.db, 'SELECT * FROM domains').map((d) => ({ ...d, ...DOMAINS[d.key], modules: REGISTRY[d.key].modules.length,
    flags: REGISTRY[d.key].modules.map((m) => ({ module: m.key, label: m.label, enabled: one(ctx.db, 'SELECT enabled FROM feature_flags WHERE domain = ? AND module = ?', d.key, m.key)?.enabled ?? 1 })) }));
}

function setDomain(ctx, key, b) {
  requireFounder(ctx, { stepup: true });
  if (!DOMAINS[key]) throw bad('Unknown domain');
  if (b.active && !REGISTRY[key].modules.length) throw bad(`${DOMAINS[key].name} has no modules built yet — define its requirements first, then activate.`);
  run(ctx.db, 'UPDATE domains SET active = ?, changed_at = ?, changed_by = ? WHERE key = ?', b.active ? 1 : 0, new Date().toISOString(), ctx.user.id, key);
  audit(ctx, 'founder.domain_activation', { domain: key, detail: { active: !!b.active } });
  return { ok: true };
}

function setFlag(ctx, b) {
  requireFounder(ctx, { stepup: true });
  if (!REGISTRY[b.domain]?.modules.find((m) => m.key === b.module)) throw bad('Unknown module');
  run(ctx.db, 'INSERT INTO feature_flags (domain, module, enabled) VALUES (?,?,?) ON CONFLICT(domain, module) DO UPDATE SET enabled = excluded.enabled', b.domain, b.module, b.enabled ? 1 : 0);
  audit(ctx, 'founder.feature_flag', { domain: b.domain, resource: b.module, detail: { enabled: !!b.enabled } });
  return { ok: true };
}

function auditLog(ctx, q = {}) {
  requireFounder(ctx);
  const w = [], p = [];
  if (q.action) { w.push('a.action LIKE ?'); p.push(`%${q.action}%`); }
  if (q.domain) { w.push('a.domain = ?'); p.push(q.domain); }
  if (q.result) { w.push('a.result = ?'); p.push(q.result); }
  if (q.actor) { w.push('u.name LIKE ?'); p.push(`%${q.actor}%`); }
  const lim = Math.min(Number(q.limit) || 100, 500), off = Number(q.offset) || 0;
  return all(ctx.db, `SELECT a.*, u.name actor FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY a.id DESC LIMIT ${lim} OFFSET ${off}`, ...p);
}

function emailRules(ctx) { requireFounder(ctx); return { rules: all(ctx.db, 'SELECT * FROM email_rules ORDER BY domain, event'), outbox: all(ctx.db, 'SELECT id, domain, event, to_email, subject, status, attempts, last_error, created_at, accepted_at FROM email_outbox ORDER BY id DESC LIMIT 50'), provider: mail.provider() || 'not configured' }; }
function saveEmailRule(ctx, b) {
  requireFounder(ctx, { stepup: true });
  if (!DOMAINS[b.domain] || !b.event) throw bad('Domain and event are required');
  const roles = String(b.recipient_roles || '').split(',').map((x) => x.trim()).filter(Boolean);
  for (const r of roles) if (!P.roleDef(b.domain, r)) throw bad(`Unknown role ${r}`);
  run(ctx.db, `INSERT INTO email_rules (domain, event, recipient_roles, include_manager, include_founder, cc_roles, enabled, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(domain, event) DO UPDATE SET recipient_roles = excluded.recipient_roles, include_manager = excluded.include_manager, include_founder = excluded.include_founder,
    cc_roles = excluded.cc_roles, enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
  b.domain, b.event, roles.join(','), b.include_manager ? 1 : 0, b.include_founder ? 1 : 0, b.cc_roles || '', b.enabled === false ? 0 : 1, ctx.user.id, new Date().toISOString());
  audit(ctx, 'founder.email_rule_saved', { domain: b.domain, resource: b.event });
  return { ok: true };
}

const EDITABLE = ['timezone', 'entraiot.closing_time', 'entrabuild.closing_time', 'entraiot.shift_start', 'entraiot.shift_end', 'entraiot.workweek', 'session_hours', 'founder_stepup_minutes', 'leave.allotment', 'geofencing'];
function settings(ctx) { requireFounder(ctx); return Object.fromEntries(EDITABLE.map((k) => [k, setting(ctx.db, k, k === 'entraiot.shift_start' ? '09:30' : k === 'entraiot.shift_end' ? '18:00' : '')])); }
function saveSettings(ctx, b) {
  requireFounder(ctx, { stepup: true });
  for (const [k, v] of Object.entries(b)) {
    if (!EDITABLE.includes(k)) throw bad(`Setting ${k} cannot be changed here`);
    if (/closing_time|shift_/.test(k) && !/^\d{2}:\d{2}$/.test(v)) throw bad(`${k} must be HH:MM`);
    if (k === 'leave.allotment') JSON.parse(v);
    run(ctx.db, 'INSERT INTO settings (key, value, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at', k, String(v), ctx.user.id, new Date().toISOString());
  }
  audit(ctx, 'founder.settings_changed', { detail: { keys: Object.keys(b) } });
  return { ok: true };
}

function invitations(ctx) { requireFounder(ctx); return all(ctx.db, 'SELECT i.id, i.email, i.name, i.domain, i.role, i.created_at, i.expires_at, i.accepted_at, i.revoked, u.name invited_by FROM invitations i LEFT JOIN users u ON u.id = i.invited_by ORDER BY i.id DESC LIMIT 100'); }
function revokeInvite(ctx, id) { requireFounder(ctx); run(ctx.db, 'UPDATE invitations SET revoked = 1 WHERE id = ? AND accepted_at IS NULL', Number(id)); audit(ctx, 'founder.invite_revoked', { id }); return { ok: true }; }

function runClosing(ctx, b) {
  requireFounder(ctx);
  const r = require('./jobs').dailyClosing(ctx.db, String(b.domain), b.date || require('./records').localParts(ctx.db).date);
  audit(ctx, 'founder.closing_run', { domain: b.domain, detail: r });
  return r;
}

module.exports = { overview, health, users, invite, setMembership, removeMembership, setUserStatus, revokeUserSessions, domainsList, setDomain, setFlag,
  auditLog, emailRules, saveEmailRule, settings, saveSettings, invitations, revokeInvite, runClosing };
