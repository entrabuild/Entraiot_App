// Login, MFA, sessions, invitations, password recovery.
const C = require('./crypto');
const { one, all, run, tx, setting } = require('./db');
const { HttpError, audit, roleDef } = require('./perms');
const { REGISTRY } = require('./modules');
const mail = require('./mailer');

const iso = (ms = Date.now()) => new Date(ms).toISOString();
const ipFails = new Map(); // ip -> [timestamps]

function rateLimit(ip) {
  const now = Date.now(); const list = (ipFails.get(ip) || []).filter((t) => now - t < 15 * 60000);
  ipFails.set(ip, list);
  if (list.length >= 20) throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again in 15 minutes.');
}

function createSession(ctx, user, mfaOk) {
  const t = C.token();
  const hours = Number(setting(ctx.db, 'session_hours', '12'));
  run(ctx.db, 'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen, mfa_ok, stepup_at, ip, user_agent) VALUES (?,?,?,?,?,?,?,?,?)',
    C.sha256(t), user.id, iso(), iso(Date.now() + hours * 3600e3), iso(), mfaOk ? 1 : 0, mfaOk ? iso() : null, ctx.ip, (ctx.ua || '').slice(0, 200));
  return t;
}

function authenticate(ctx) {
  const h = ctx.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!t) return;
  const s = one(ctx.db, 'SELECT * FROM sessions WHERE token_hash = ?', C.sha256(t));
  if (!s || s.revoked || Date.parse(s.expires_at) < Date.now()) return;
  const u = one(ctx.db, 'SELECT * FROM users WHERE id = ?', s.user_id);
  if (!u || u.status !== 'active') return;
  ctx.session = s; ctx.user = u;
  run(ctx.db, 'UPDATE sessions SET last_seen = ? WHERE id = ?', iso(), s.id);
}

function requireAuth(ctx, { allowPendingMfa = false } = {}) {
  if (!ctx.user) throw new HttpError(401, 'unauthenticated', 'Please sign in');
  if (!ctx.session.mfa_ok && !allowPendingMfa) throw new HttpError(401, 'mfa_required', 'MFA verification required');
}

function login(ctx, { email, password }) {
  rateLimit(ctx.ip);
  const u = one(ctx.db, 'SELECT * FROM users WHERE email = ?', String(email || '').trim());
  const fail = (why) => {
    (ipFails.get(ctx.ip) || ipFails.set(ctx.ip, []).get(ctx.ip)).push(Date.now());
    if (u) {
      const n = u.failed_logins + 1;
      run(ctx.db, 'UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?', n, n >= 5 ? iso(Date.now() + 15 * 60000) : u.locked_until, u.id);
    }
    audit(ctx, 'auth.login_failed', { actor: u?.id, result: 'denied', detail: { email: String(email || '').slice(0, 120), why } });
    throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect');
  };
  if (!u) { C.hashPassword('timing-equaliser-123'); return fail('no_user'); }
  if (u.locked_until && Date.parse(u.locked_until) > Date.now()) throw new HttpError(429, 'locked', 'Account temporarily locked after failed attempts. Try again in 15 minutes.');
  if (!C.verifyPassword(String(password || ''), u.password_hash)) return fail('bad_password');
  if (u.status !== 'active') { audit(ctx, 'auth.login_blocked', { actor: u.id, result: 'denied', detail: { status: u.status } }); throw new HttpError(403, 'account_inactive', 'This account is not active'); }
  run(ctx.db, 'UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', u.id);
  const needMfa = !!(u.is_founder || u.mfa_enabled);
  if (u.is_founder && !u.mfa_enabled) throw new HttpError(403, 'founder_mfa_missing', 'Founder account must have MFA configured (run npm run setup)');
  const t = createSession(ctx, u, !needMfa);
  audit(ctx, needMfa ? 'auth.password_ok_mfa_pending' : 'auth.login', { actor: u.id });
  return { token: t, mfa_required: needMfa };
}

function verifyMfa(ctx, { code }) {
  requireAuth(ctx, { allowPendingMfa: true });
  if (!C.verifyTotp(ctx.user.mfa_secret, code)) { audit(ctx, 'auth.mfa_failed', { result: 'denied' }); throw new HttpError(401, 'invalid_code', 'Authenticator code is incorrect'); }
  run(ctx.db, 'UPDATE sessions SET mfa_ok = 1, stepup_at = ? WHERE id = ?', iso(), ctx.session.id);
  audit(ctx, 'auth.login', { detail: { mfa: true } });
  return { ok: true };
}

function stepUp(ctx, { code }) {
  requireAuth(ctx);
  if (!ctx.user.mfa_enabled || !C.verifyTotp(ctx.user.mfa_secret, code)) { audit(ctx, 'auth.stepup_failed', { result: 'denied' }); throw new HttpError(401, 'invalid_code', 'Authenticator code is incorrect'); }
  run(ctx.db, 'UPDATE sessions SET stepup_at = ? WHERE id = ?', iso(), ctx.session.id);
  audit(ctx, 'auth.stepup');
  return { ok: true };
}

function logout(ctx) {
  if (ctx.session) { run(ctx.db, 'UPDATE sessions SET revoked = 1 WHERE id = ?', ctx.session.id); audit(ctx, 'auth.logout'); }
  return { ok: true };
}

function mfaSetup(ctx) {
  requireAuth(ctx);
  if (ctx.user.is_founder) throw new HttpError(400, 'founder_mfa_cli', 'Founder MFA is managed by the secure setup procedure');
  const secret = C.newTotpSecret();
  run(ctx.db, 'UPDATE users SET mfa_secret = ?, mfa_enabled = 0 WHERE id = ?', secret, ctx.user.id);
  return { secret, otpauth: `otpauth://totp/Entraiot:${encodeURIComponent(ctx.user.email)}?secret=${secret}&issuer=Entraiot` };
}
function mfaEnable(ctx, { code }) {
  requireAuth(ctx);
  const u = one(ctx.db, 'SELECT mfa_secret FROM users WHERE id = ?', ctx.user.id);
  if (!C.verifyTotp(u.mfa_secret, code)) throw new HttpError(400, 'invalid_code', 'Code did not match — try again');
  run(ctx.db, 'UPDATE users SET mfa_enabled = 1 WHERE id = ?', ctx.user.id);
  audit(ctx, 'security.mfa_enabled');
  return { ok: true };
}

function changePassword(ctx, { current, next }) {
  requireAuth(ctx);
  if (!C.verifyPassword(String(current || ''), ctx.user.password_hash)) throw new HttpError(400, 'bad_password', 'Current password is incorrect');
  const p = C.passwordProblem(next); if (p) throw new HttpError(400, 'weak_password', p);
  run(ctx.db, 'UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?', C.hashPassword(next), iso(), ctx.user.id);
  run(ctx.db, 'UPDATE sessions SET revoked = 1 WHERE user_id = ? AND id != ?', ctx.user.id, ctx.session.id);
  audit(ctx, 'security.password_changed');
  return { ok: true };
}

function listSessions(ctx) {
  requireAuth(ctx);
  return all(ctx.db, "SELECT id, created_at, last_seen, ip, user_agent, (id = ?) AS current FROM sessions WHERE user_id = ? AND revoked = 0 AND expires_at > ? ORDER BY last_seen DESC", ctx.session.id, ctx.user.id, iso());
}
function revokeSession(ctx, id) {
  requireAuth(ctx);
  const r = run(ctx.db, 'UPDATE sessions SET revoked = 1 WHERE id = ? AND user_id = ?', Number(id), ctx.user.id);
  audit(ctx, 'security.session_revoked', { id });
  return { ok: r.changes > 0 };
}

// ---------- invitations ----------
// Who may invite whom. Founder: anyone except a second Founder (that role does not exist in domains).
function invitePolicy(ctx, domain, role) {
  const def = roleDef(domain, role);
  if (!def || def.disabled) throw new HttpError(400, 'bad_role', 'That role is not available in this domain');
  if (ctx.user.is_founder) return;
  const m = one(ctx.db, 'SELECT role FROM domain_memberships WHERE user_id = ? AND domain = ? AND active = 1', ctx.user.id, domain);
  const allowed = { entraiot: { hr: ['manager', 'employee', 'intern'], ceo: ['hr', 'manager', 'employee', 'intern'] }, entrabuild: { ceo: Object.keys(REGISTRY.entrabuild.roles).filter((r) => r !== 'ceo'), delivery_head: Object.keys(REGISTRY.entrabuild.roles).filter((r) => !['ceo', 'delivery_head', 'accounts'].includes(r)) } };
  if (!m || !(allowed[domain]?.[m.role] || []).includes(role)) {
    audit(ctx, 'people.invite_denied', { domain, result: 'denied', detail: { role } });
    throw new HttpError(403, 'forbidden', 'You cannot invite someone with that role');
  }
}

function createInvite(ctx, b) {
  const domain = String(b.domain || ''), role = String(b.role || '');
  invitePolicy(ctx, domain, role);
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'bad_email', 'Enter a valid email');
  if (!b.name) throw new HttpError(400, 'bad_name', 'Name is required');
  const existing = one(ctx.db, 'SELECT u.id FROM users u JOIN domain_memberships m ON m.user_id = u.id WHERE u.email = ? AND m.domain = ?', email, domain);
  if (existing) throw new HttpError(409, 'already_member', 'This person is already a member of this domain');
  const t = C.token(24);
  run(ctx.db, 'INSERT INTO invitations (token_hash, email, name, domain, role, manager_id, department, designation, invited_by, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    C.sha256(t), email, String(b.name).slice(0, 120), domain, role, b.manager_id ? Number(b.manager_id) : null, b.department || null, b.designation || null, ctx.user.id, iso(Date.now() + 7 * 864e5));
  const link = `${process.env.PUBLIC_URL || ''}/#/accept/${t}`;
  mail.queue(ctx.db, { key: `invite:${C.sha256(t)}`, domain, event: 'invitation', to: email, subject: 'You are invited to Entraiot',
    body: `Hello ${b.name},\n\nYou have been invited to the ${domain.toUpperCase()} workspace as ${roleDef(domain, role).label}.\nAccept within 7 days: ${link}\n\n— EntraIoT Solutions` });
  audit(ctx, 'people.invited', { domain, resource: 'invitation', detail: { email, role } });
  return { ok: true, invite_token: t, link };
}

function inviteInfo(ctx, t) {
  const i = one(ctx.db, 'SELECT email, name, domain, role, expires_at, accepted_at, revoked FROM invitations WHERE token_hash = ?', C.sha256(String(t)));
  if (!i || i.revoked || i.accepted_at || Date.parse(i.expires_at) < Date.now()) throw new HttpError(404, 'invalid_invite', 'This invitation is invalid or has expired');
  const exists = !!one(ctx.db, 'SELECT id FROM users WHERE email = ?', i.email);
  return { email: i.email, name: i.name, domain: i.domain, role: roleDef(i.domain, i.role)?.label, existing_account: exists };
}

function acceptInvite(ctx, { token: t, password }) {
  const i = one(ctx.db, 'SELECT * FROM invitations WHERE token_hash = ?', C.sha256(String(t || '')));
  if (!i || i.revoked || i.accepted_at || Date.parse(i.expires_at) < Date.now()) throw new HttpError(404, 'invalid_invite', 'This invitation is invalid or has expired');
  return tx(ctx.db, () => {
    let u = one(ctx.db, 'SELECT * FROM users WHERE email = ?', i.email);
    if (u) {
      if (!C.verifyPassword(String(password || ''), u.password_hash)) throw new HttpError(401, 'invalid_credentials', 'Enter your existing Entraiot password to add this workspace');
    } else {
      const p = C.passwordProblem(password); if (p) throw new HttpError(400, 'weak_password', p);
      const r = run(ctx.db, 'INSERT INTO users (email, name, password_hash, password_changed_at) VALUES (?,?,?,?)', i.email, i.name, C.hashPassword(password), iso());
      u = { id: Number(r.lastInsertRowid) };
    }
    run(ctx.db, 'INSERT INTO domain_memberships (user_id, domain, role, manager_id, department, designation, joined_on) VALUES (?,?,?,?,?,?,date(\'now\'))',
      u.id, i.domain, i.role, i.manager_id, i.department, i.designation);
    run(ctx.db, 'UPDATE invitations SET accepted_at = ? WHERE id = ?', iso(), i.id);
    audit(ctx, 'people.invite_accepted', { actor: u.id, domain: i.domain, detail: { role: i.role } });
    return { ok: true };
  });
}

// ---------- password recovery ----------
function requestReset(ctx, { email }) {
  rateLimit(ctx.ip);
  const u = one(ctx.db, "SELECT * FROM users WHERE email = ? AND status = 'active'", String(email || '').trim());
  if (u) {
    const t = C.token(24);
    run(ctx.db, 'INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?,?,?)', C.sha256(t), u.id, iso(Date.now() + 30 * 60000));
    mail.queue(ctx.db, { key: `reset:${C.sha256(t)}`, event: 'password_reset', to: u.email, subject: 'Reset your Entraiot password',
      body: `A password reset was requested. Link valid for 30 minutes: ${process.env.PUBLIC_URL || ''}/#/reset/${t}\nIf this wasn't you, ignore this email.` });
    audit(ctx, 'auth.reset_requested', { actor: u.id });
  }
  return { ok: true, message: 'If that email exists, a reset link has been sent.' };
}
function doReset(ctx, { token: t, password }) {
  const r = one(ctx.db, 'SELECT * FROM password_resets WHERE token_hash = ?', C.sha256(String(t || '')));
  if (!r || r.used || Date.parse(r.expires_at) < Date.now()) throw new HttpError(400, 'invalid_token', 'Reset link is invalid or expired');
  const p = C.passwordProblem(password); if (p) throw new HttpError(400, 'weak_password', p);
  run(ctx.db, 'UPDATE users SET password_hash = ?, password_changed_at = ?, failed_logins = 0, locked_until = NULL WHERE id = ?', C.hashPassword(password), iso(), r.user_id);
  run(ctx.db, 'UPDATE password_resets SET used = 1 WHERE token_hash = ?', r.token_hash);
  run(ctx.db, 'UPDATE sessions SET revoked = 1 WHERE user_id = ?', r.user_id);
  audit(ctx, 'security.password_reset', { actor: r.user_id });
  return { ok: true };
}

module.exports = { authenticate, requireAuth, login, verifyMfa, stepUp, logout, mfaSetup, mfaEnable, changePassword, listSessions, revokeSession,
  createInvite, inviteInfo, acceptInvite, requestReset, doReset, createSession };
