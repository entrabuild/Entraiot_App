// Permission engine. Every API decision goes through here; the UI only mirrors it.
const { REGISTRY, DOMAINS, getModule } = require('./modules');
const { one, all, run } = require('./db');

class HttpError extends Error { constructor(status, code, msg) { super(msg || code); this.status = status; this.code = code; } }
const deny = (msg = 'You do not have permission for this action') => new HttpError(403, 'forbidden', msg);

function audit(ctx, action, o = {}) {
  run(ctx.db, 'INSERT INTO audit_logs (actor_id, action, domain, resource, resource_id, result, ip, correlation_id, detail) VALUES (?,?,?,?,?,?,?,?,?)',
    ctx.user?.id ?? o.actor ?? null, action, o.domain ?? null, o.resource ?? null, o.id != null ? String(o.id) : null,
    o.result ?? 'ok', ctx.ip ?? null, ctx.cid ?? null, o.detail ? JSON.stringify(o.detail) : null);
}

function domainActive(db, domain) { return !!one(db, 'SELECT active FROM domains WHERE key = ?', domain)?.active; }

function membership(ctx, domain) {
  const k = `m:${domain}`;
  if (!(k in ctx.cache)) ctx.cache[k] = one(ctx.db, 'SELECT * FROM domain_memberships WHERE user_id = ? AND domain = ? AND active = 1', ctx.user.id, domain) || null;
  return ctx.cache[k];
}

function roleDef(domain, role) { return REGISTRY[domain]?.roles?.[role]; }

// Throws unless the user may enter this domain at all.
function requireDomain(ctx, domain) {
  if (!DOMAINS[domain]) throw new HttpError(404, 'unknown_domain', 'Unknown domain');
  if (!domainActive(ctx.db, domain)) throw new HttpError(403, 'domain_inactive', 'This domain is not yet activated');
  if (ctx.user.is_founder) return { role: 'founder', founder: true };
  const m = membership(ctx, domain);
  if (!m) throw deny('You are not a member of this domain');
  const r = roleDef(domain, m.role);
  if (!r || r.disabled) throw deny('Your role in this domain is not enabled');
  return m;
}

function flagEnabled(db, domain, mod) {
  const r = one(db, 'SELECT enabled FROM feature_flags WHERE domain = ? AND module = ?', domain, mod);
  return r ? !!r.enabled : true;
}

function level(ctx, domain, mod) {
  if (!flagEnabled(ctx.db, domain, mod)) return 'n';
  if (ctx.user.is_founder) return 'a';
  const m = membership(ctx, domain); if (!m) return 'n';
  const r = roleDef(domain, m.role); if (!r || r.disabled) return 'n';
  return r.access[mod] || 'n';
}

function allProjects(ctx, domain) {
  if (ctx.user.is_founder) return true;
  const m = membership(ctx, domain);
  return !!(m && roleDef(domain, m.role)?.allProjects);
}

// Everyone who reports (directly or indirectly) to managerId in a domain.
function teamIds(ctx, domain, managerId = ctx.user.id) {
  const k = `t:${domain}:${managerId}`;
  if (!(k in ctx.cache)) {
    ctx.cache[k] = all(ctx.db, `WITH RECURSIVE t(id) AS (
        SELECT user_id FROM domain_memberships WHERE domain = ? AND manager_id = ? AND active = 1
        UNION SELECT dm.user_id FROM domain_memberships dm JOIN t ON dm.manager_id = t.id WHERE dm.domain = ? AND dm.active = 1)
      SELECT id FROM t`, domain, managerId, domain).map((r) => r.id);
  }
  return ctx.cache[k];
}

function memberProjects(ctx) {
  if (!('mp' in ctx.cache)) ctx.cache.mp = all(ctx.db, 'SELECT project_id FROM eb_project_members WHERE user_id = ?', ctx.user.id).map((r) => r.project_id);
  return ctx.cache.mp;
}

const inList = (ids) => (ids.length ? ids.map(Number).join(',') : 'NULL');

// SQL fragment limiting which rows a user can read.
function scopeSql(ctx, domain, m, lvl) {
  const me = Number(ctx.user.id);
  const parts = ['archived = 0'];
  if (m.kind === 'personal') {
    if (lvl === 'r' || lvl === 'w') parts.push(m.key === 'tasks' ? `(owner_id = ${me} OR created_by = ${me})` : `owner_id = ${me}`);
    else if (lvl === 't') parts.push(`(owner_id IN (${inList([me, ...teamIds(ctx, domain)])}) OR created_by = ${me})`);
  }
  if (domain === 'entrabuild' && m.kind === 'shared' && !allProjects(ctx, domain)) {
    parts.push(`${m.projectRoot ? 'id' : 'project_id'} IN (${inList(memberProjects(ctx))})`);
  }
  if (m.key === 'documents' && lvl !== 'a') parts.push(`visibility = 'everyone'`);
  return parts.join(' AND ');
}

function canSee(ctx, domain, m, lvl, row) {
  if (!row || row.archived || lvl === 'n') return false;
  const me = ctx.user.id;
  if (m.kind === 'personal') {
    if (lvl === 'r' || lvl === 'w') return row.owner_id === me || (m.key === 'tasks' && row.created_by === me);
    if (lvl === 't') return row.owner_id === me || row.created_by === me || teamIds(ctx, domain).includes(row.owner_id);
  }
  if (domain === 'entrabuild' && m.kind === 'shared' && !allProjects(ctx, domain)) {
    if (!memberProjects(ctx).includes(m.projectRoot ? row.id : row.project_id)) return false;
  }
  if (m.key === 'documents' && lvl !== 'a' && row.visibility !== 'everyone') return false;
  return true;
}

function canEdit(ctx, domain, m, lvl, row) {
  if (!canSee(ctx, domain, m, lvl, row)) return false;
  if (lvl === 'a') return true;
  const me = ctx.user.id;
  if (m.kind === 'personal') {
    if (lvl === 't') return row.owner_id === me || row.created_by === me || teamIds(ctx, domain).includes(row.owner_id);
    if (lvl === 'w') return row.owner_id === me || row.created_by === me;
    return false;
  }
  return lvl === 'w' && row.created_by === me;
}

// Approvals: never your own record; team level only for your reports.
function canApprove(ctx, domain, m, lvl, row) {
  if (!canSee(ctx, domain, m, lvl, row)) return false;
  const me = ctx.user.id;
  const author = m.kind === 'personal' ? row.owner_id : row.created_by;
  if (author === me) return false;
  if (lvl === 'a') return true;
  if (lvl === 't' && m.kind === 'personal') return teamIds(ctx, domain).includes(row.owner_id);
  return false;
}

function canCreate(lvl) { return ['w', 't', 'a'].includes(lvl); }

function requireFounder(ctx, { stepup = false } = {}) {
  if (!ctx.user?.is_founder) {
    audit(ctx, 'founder.access_denied', { result: 'denied', resource: ctx.path });
    throw new HttpError(404, 'not_found', 'Not found'); // do not reveal the Founder API exists
  }
  if (!ctx.session.mfa_ok) throw new HttpError(401, 'mfa_required', 'MFA verification required');
  if (stepup) {
    const mins = Number(require('./db').setting(ctx.db, 'founder_stepup_minutes', '10'));
    const at = ctx.session.stepup_at ? Date.parse(ctx.session.stepup_at) : 0;
    if (Date.now() - at > mins * 60000) throw new HttpError(401, 'stepup_required', 'Re-enter your authenticator code to confirm this critical action');
  }
}

module.exports = { HttpError, deny, audit, requireDomain, membership, roleDef, level, allProjects, teamIds, memberProjects,
  scopeSql, canSee, canEdit, canApprove, canCreate, requireFounder, domainActive, getModule };
