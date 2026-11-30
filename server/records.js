// Generic, permission-checked record engine + per-module business rules.
const { one, all, run, tx, setting } = require('./db');
const { tableName, getModule } = require('./modules');
const P = require('./perms');
const { HttpError, deny, audit } = P;

const bad = (msg) => new HttpError(400, 'validation', msg);
const nowIso = () => new Date().toISOString();

// ----- time helpers (Asia/Kolkata by default) -----
function localParts(db, d = new Date()) {
  const tz = setting(db, 'timezone', 'Asia/Kolkata');
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

function notify(db, userId, domain, kind, title, body = '', link = '', dedupe = null) {
  if (!userId) return;
  run(db, 'INSERT OR IGNORE INTO notifications (user_id, domain, kind, title, body, link, dedupe_key) VALUES (?,?,?,?,?,?,?)', userId, domain, kind, title, body, link, dedupe);
}
const managerOf = (db, domain, uid) => one(db, 'SELECT manager_id FROM domain_memberships WHERE user_id = ? AND domain = ? AND active = 1', uid, domain)?.manager_id;

function mod(ctx, domain, key) {
  P.requireDomain(ctx, domain);
  const m = getModule(domain, key);
  if (!m) throw new HttpError(404, 'unknown_module', 'Unknown module');
  const lvl = P.level(ctx, domain, key);
  if (lvl === 'n') { audit(ctx, 'access.denied', { domain, resource: key, result: 'denied' }); throw deny(); }
  return { m, lvl, t: tableName(domain, key) };
}

// ----- output shaping -----
function strip(ctx, m, lvl, row) {
  const out = { ...row };
  for (const fd of m.fields) if (fd.sensitive && lvl !== 'a') delete out[fd.name];
  return out;
}

function labels(ctx, domain, m, rows) {
  const L = {};
  const userIds = new Set(), refs = {};
  for (const r of rows) for (const fd of m.fields) {
    if (r[fd.name] == null) continue;
    if (fd.type === 'user') userIds.add(r[fd.name]);
    if (fd.type === 'ref') (refs[fd.ref] ||= new Set()).add(r[fd.name]);
  }
  if (m.kind === 'personal') rows.forEach((r) => userIds.add(r.owner_id));
  if (userIds.size) for (const u of all(ctx.db, `SELECT id, name FROM users WHERE id IN (${[...userIds].map(Number).join(',')})`)) L[`user:${u.id}`] = u.name;
  for (const [rk, ids] of Object.entries(refs)) {
    const rm = getModule(domain, rk); const disp = rm.fields.find((x) => ['name', 'title', 'code'].includes(x.name))?.name || 'id';
    const code = rm.fields.find((x) => x.name === 'code' || x.name === 'doc_no')?.name;
    for (const r of all(ctx.db, `SELECT id, ${disp} AS d${code ? `, ${code} AS c` : ''} FROM ${tableName(domain, rk)} WHERE id IN (${[...ids].map(Number).join(',')})`))
      L[`${rk}:${r.id}`] = code && code !== disp ? `${r.c} · ${r.d}` : r.d;
  }
  return L;
}

function computed(ctx, domain, m, rows) {
  if (m.readTracking && rows.length) {
    const read = new Set(all(ctx.db, `SELECT announcement_id FROM announcement_reads WHERE user_id = ?`, ctx.user.id).map((r) => r.announcement_id));
    rows.forEach((r) => { r._read = read.has(r.id); });
  }
  if (m.key === 'documents' && rows.length) {
    const ack = new Set(all(ctx.db, 'SELECT document_id FROM document_acks WHERE user_id = ?', ctx.user.id).map((r) => r.document_id));
    rows.forEach((r) => { r._acked = ack.has(r.id); });
  }
}

// ----- list / get -----
function list(ctx, domain, key, q = {}) {
  const { m, lvl, t } = mod(ctx, domain, key);
  const where = [P.scopeSql(ctx, domain, m, lvl)]; const params = [];
  const cols = new Set(m.fields.map((x) => x.name).concat(['status', 'owner_id', 'project_id']));
  for (const [k, v] of Object.entries(q)) if (cols.has(k) && v !== '' && v != null && ['status', 'owner_id', 'project_id', 'client_id', 'member_id', 'kind', 'category', 'date', 'leave_type', 'entry_type', 'discipline', 'asset_type', 'role', 'priority'].includes(k)) { where.push(`${k} = ?`); params.push(v); }
  if (q.from && cols.has('date')) { where.push('date >= ?'); params.push(q.from); }
  if (q.to && cols.has('date')) { where.push('date <= ?'); params.push(q.to); }
  if (q.q) {
    const tf = m.fields.filter((x) => ['text', 'longtext'].includes(x.type) && !x.sensitive).map((x) => x.name);
    if (tf.length) { where.push(`(${tf.map((c) => `${c} LIKE ?`).join(' OR ')})`); tf.forEach(() => params.push(`%${q.q}%`)); }
  }
  const order = cols.has('date') ? 'date DESC, id DESC' : 'id DESC';
  const limit = Math.min(Number(q.limit) || 50, 200), offset = Math.max(Number(q.offset) || 0, 0);
  const W = where.join(' AND ');
  const total = one(ctx.db, `SELECT COUNT(*) n FROM ${t} WHERE ${W}`, ...params).n;
  const rows = all(ctx.db, `SELECT * FROM ${t} WHERE ${W} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`, ...params).map((r) => strip(ctx, m, lvl, r));
  computed(ctx, domain, m, rows);
  return { rows, total, limit, offset, labels: labels(ctx, domain, m, rows), can: { create: P.canCreate(lvl) && !m.readonly && !(m.immutable && lvl === 'r') }, level: lvl };
}

function load(ctx, domain, m, lvl, t, id) {
  const row = one(ctx.db, `SELECT * FROM ${t} WHERE id = ?`, Number(id));
  if (!P.canSee(ctx, domain, m, lvl, row)) throw new HttpError(404, 'not_found', 'Record not found');
  return row;
}

function availableActions(ctx, domain, m, lvl, row) {
  const a = [];
  const mine = (m.kind === 'personal' ? row.owner_id : row.created_by) === ctx.user.id;
  if (m.approval) {
    if (mine && ['draft', 'returned'].includes(row.status)) a.push('submit');
    if (row.status === 'submitted' && P.canApprove(ctx, domain, m, lvl, row)) a.push('approve', ['leave', 'corrections', 'procurement'].includes(m.key) ? 'reject' : 'return');
    if (mine && ['submitted', 'draft'].includes(row.status) && ['leave', 'corrections', 'procurement'].includes(m.key)) a.push('cancel');
  }
  if (m.key === 'procurement' && row.status === 'approved' && lvl === 'a') a.push('order');
  if (m.key === 'procurement' && row.status === 'ordered' && P.canCreate(lvl)) a.push('receive');
  if (m.key === 'documents' && row.requires_ack && !one(ctx.db, 'SELECT 1 FROM document_acks WHERE document_id = ? AND user_id = ?', row.id, ctx.user.id)) a.push('acknowledge');
  return a;
}

function get(ctx, domain, key, id) {
  const { m, lvl, t } = mod(ctx, domain, key);
  const row = strip(ctx, m, lvl, load(ctx, domain, m, lvl, t, id));
  computed(ctx, domain, m, [row]);
  if (m.readTracking) run(ctx.db, 'INSERT OR IGNORE INTO announcement_reads (announcement_id, user_id) VALUES (?,?)', row.id, ctx.user.id);
  const editable = !m.readonly && !m.immutable && P.canEdit(ctx, domain, m, lvl, row) && (!m.approval || ['draft', 'returned'].includes(row.status));
  return {
    row, labels: labels(ctx, domain, m, [row]), level: lvl,
    can: { edit: editable, archive: lvl === 'a' && !m.immutable, actions: availableActions(ctx, domain, m, lvl, row) },
    approvals: all(ctx.db, 'SELECT a.decision, a.comment, a.at, u.name actor FROM approval_records a JOIN users u ON u.id = a.actor_id WHERE domain = ? AND module = ? AND record_id = ? ORDER BY a.id', domain, key, row.id),
    files: m.files ? all(ctx.db, 'SELECT id, name, mime, size, created_at FROM files WHERE domain = ? AND module = ? AND record_id = ?', domain, key, row.id) : [],
    members: m.projectRoot ? all(ctx.db, 'SELECT u.id, u.name, dm.role FROM eb_project_members pm JOIN users u ON u.id = pm.user_id LEFT JOIN domain_memberships dm ON dm.user_id = u.id AND dm.domain = ? WHERE pm.project_id = ?', domain, row.id) : undefined,
  };
}

// ----- validation -----
function isMember(db, domain, uid) { return !!one(db, 'SELECT 1 FROM domain_memberships WHERE user_id = ? AND domain = ? AND active = 1', uid, domain); }

function clean(ctx, domain, m, lvl, body, existing) {
  const out = {};
  for (const fd of m.fields) {
    if (fd.computed || fd.name === 'owner_id') continue;
    let v = body[fd.name];
    if (v === undefined) { if (!existing && fd.default !== undefined) out[fd.name] = fd.default; continue; }
    if (v === '' || v === null) v = null;
    if (v !== null) {
      if (['number', 'money'].includes(fd.type)) { v = Number(v); if (!Number.isFinite(v)) throw bad(`${fd.label} must be a number`); if (fd.min != null && v < fd.min) throw bad(`${fd.label} must be at least ${fd.min}`); if (fd.max != null && v > fd.max) throw bad(`${fd.label} must be at most ${fd.max}`); if (fd.type === 'money') v = Math.round(v * 100) / 100; }
      else if (fd.type === 'bool') v = v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
      else if (fd.type === 'date') { if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v))) throw bad(`${fd.label} must be a date (YYYY-MM-DD)`); }
      else if (fd.type === 'select') { if (!fd.options.includes(v)) throw bad(`${fd.label}: invalid option`); }
      else if (fd.type === 'user') { v = Number(v); if (!isMember(ctx.db, domain, v)) throw bad(`${fd.label} must be a member of this domain`); }
      else if (fd.type === 'ref') {
        v = Number(v); const rm = getModule(domain, fd.ref);
        const rrow = one(ctx.db, `SELECT * FROM ${tableName(domain, fd.ref)} WHERE id = ?`, v);
        if (!rrow || !P.canSee(ctx, domain, rm, P.level(ctx, domain, fd.ref) === 'n' ? 'r' : P.level(ctx, domain, fd.ref), rrow)) throw bad(`${fd.label}: not found or not accessible`);
        const pj = out.project_id ?? existing?.project_id ?? body.project_id;
        if (fd.ref === 'sites' && pj != null && rrow.project_id !== Number(pj)) throw bad(`${fd.label} does not belong to the selected project`);
      } else { v = String(v).slice(0, fd.type === 'longtext' ? 8000 : 300); if (fd.pattern && !new RegExp(fd.pattern).test(v)) throw bad(`${fd.label} has an invalid format`); }
    }
    out[fd.name] = v;
  }
  const merged = { ...(existing || {}), ...out };
  for (const fd of m.fields) if (fd.required && !fd.computed && fd.name !== 'owner_id' && (merged[fd.name] == null || merged[fd.name] === '')) throw bad(`${fd.label} is required`);
  // project membership for Entrabuild writes
  if (domain === 'entrabuild' && (m.kind === 'shared' || m.kind === 'personal') && !m.projectRoot && merged.project_id && !P.allProjects(ctx, domain) && !P.memberProjects(ctx).includes(merged.project_id))
    throw deny('You are not a member of that project');
  return out;
}

function resolveOwner(ctx, domain, m, lvl, body) {
  if (m.kind !== 'personal') return undefined;
  const want = body.owner_id ? Number(body.owner_id) : ctx.user.id;
  if (want === ctx.user.id) return want;
  if (lvl === 'a' && isMember(ctx.db, domain, want)) return want;
  if (lvl === 't' && P.teamIds(ctx, domain).includes(want)) return want;
  throw deny('You can only create this record for yourself' + (lvl === 't' ? ' or your team' : ''));
}

// ----- business rules -----
function workingDays(db, from, to) {
  const ww = setting(db, 'entraiot.workweek', '1,2,3,4,5,6').split(',').map(Number);
  const hol = new Set(all(db, 'SELECT date FROM ei_holidays WHERE archived = 0 AND date BETWEEN ? AND ? AND type != ?', from, to, 'optional').map((r) => r.date));
  let n = 0;
  for (let d = new Date(from + 'T00:00:00Z'); d <= new Date(to + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (ww.includes(d.getUTCDay()) && !hol.has(iso)) n++;
  }
  return n;
}

function leaveBalance(db, uid, type, year) {
  let b = one(db, 'SELECT * FROM leave_balances WHERE user_id = ? AND leave_type = ? AND year = ?', uid, type, year);
  if (!b) {
    const allot = JSON.parse(setting(db, 'leave.allotment', '{}'))[type] || 0;
    run(db, 'INSERT INTO leave_balances (user_id, leave_type, year, allotted) VALUES (?,?,?,?)', uid, type, year, allot);
    b = { allotted: allot, used: 0 };
  }
  return b;
}

function beforeSave(ctx, domain, m, row, existing) {
  const today = localParts(ctx.db).date;
  if (domain === 'entraiot' && m.key === 'leave') {
    if (row.from_date > row.to_date) throw bad('From date must be on or before To date');
    row.days = workingDays(ctx.db, row.from_date, row.to_date);
    if (row.days <= 0) throw bad('Selected dates contain no working days');
    const clash = one(ctx.db, "SELECT id FROM ei_leave WHERE owner_id = ? AND archived = 0 AND status IN ('submitted','approved') AND id != ? AND NOT (to_date < ? OR from_date > ?)",
      row.owner_id, existing?.id || 0, row.from_date, row.to_date);
    if (clash) throw bad('This overlaps an existing leave request');
    if (row.leave_type !== 'unpaid') {
      const b = leaveBalance(ctx.db, row.owner_id, row.leave_type, Number(row.from_date.slice(0, 4)));
      if (b.allotted - b.used < row.days) throw bad(`Insufficient ${row.leave_type} leave balance (${b.allotted - b.used} left)`);
    }
  }
  if (domain === 'entraiot' && m.key === 'daily_reports' && row.date > today) throw bad('Daily report date cannot be in the future');
  if (domain === 'entraiot' && m.key === 'corrections' && row.date > today) throw bad('Cannot correct a future date');
  if (domain === 'entrabuild' && m.key === 'estimates') row.amount = Math.round(row.hours * row.rate * (1 + (row.tax_pct || 0) / 100) * 100) / 100;
  if (domain === 'entrabuild' && m.key === 'specs' && !existing) row.current = 0;
  if (domain === 'entrabuild' && m.key === 'timesheets') {
    if (row.date > today) throw bad('Cannot log time for a future date');
    const day = one(ctx.db, "SELECT COALESCE(SUM(hours),0) h FROM eb_timesheets WHERE owner_id = ? AND date = ? AND archived = 0 AND status != 'cancelled' AND id != ?", row.owner_id, row.date, existing?.id || 0).h;
    if (day + row.hours > 16) throw bad(`That would make ${day + row.hours} hours on ${row.date} (maximum 16)`);
  }
}

function insert(db, t, obj) {
  const k = Object.keys(obj);
  const r = run(db, `INSERT INTO ${t} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`, ...k.map((x) => obj[x]));
  return Number(r.lastInsertRowid);
}
function update(db, t, id, obj) {
  const k = Object.keys(obj); if (!k.length) return;
  run(db, `UPDATE ${t} SET ${k.map((x) => `${x} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...k.map((x) => obj[x]), nowIso(), id);
}

function initialStatus(m, body) {
  if (m.approval) return m.draftable && body._submit !== true ? 'draft' : 'submitted';
  const sf = m.fields.find((x) => x.name === 'status');
  return body.status && sf?.options?.includes(body.status) ? body.status : sf?.default || 'active';
}

function create(ctx, domain, key, body = {}) {
  const { m, lvl, t } = mod(ctx, domain, key);
  if (m.readonly || !P.canCreate(lvl)) throw deny();
  return tx(ctx.db, () => {
    const row = clean(ctx, domain, m, lvl, body);
    if (m.kind === 'personal') row.owner_id = resolveOwner(ctx, domain, m, lvl, body);
    row.status = initialStatus(m, body);
    row.created_by = ctx.user.id;
    beforeSave(ctx, domain, m, row);
    let id;
    try { id = insert(ctx.db, t, row); } catch (e) { if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'duplicate', 'A record with these details already exists'); throw e; }
    if (m.projectRoot) run(ctx.db, 'INSERT OR IGNORE INTO eb_project_members (project_id, user_id, added_by) VALUES (?,?,?)', id, ctx.user.id, ctx.user.id);
    if (domain === 'entrabuild' && key === 'team') run(ctx.db, 'INSERT OR IGNORE INTO eb_project_members (project_id, user_id, added_by) VALUES (?,?,?)', row.project_id, row.member_id, ctx.user.id);
    audit(ctx, `${key}.created`, { domain, resource: key, id });
    afterCreate(ctx, domain, m, { ...row, id });
    return { id };
  });
}

function afterCreate(ctx, domain, m, row) {
  const link = `#/d/${domain}/${m.key}/${row.id}`;
  if (m.kind === 'personal' && row.owner_id !== ctx.user.id) notify(ctx.db, row.owner_id, domain, 'assignment', `New ${m.label.replace(/s$/, '').toLowerCase()} assigned`, row.title || '', link);
  if (m.approval && row.status === 'submitted') submittedNotice(ctx, domain, m, row);
}
function submittedNotice(ctx, domain, m, row) {
  const author = m.kind === 'personal' ? row.owner_id : row.created_by;
  const mgr = managerOf(ctx.db, domain, author);
  if (mgr) notify(ctx.db, mgr, domain, 'approval', `${m.label}: approval needed`, `Submitted by ${ctx.user.name}`, `#/d/${domain}/${m.key}/${row.id}`);
  if (domain === 'entraiot' && m.key === 'leave' && mgr) {
    const rule = one(ctx.db, "SELECT * FROM email_rules WHERE domain = 'entraiot' AND event = 'leave_request' AND enabled = 1");
    const to = one(ctx.db, 'SELECT email FROM users WHERE id = ?', mgr)?.email;
    if (rule?.include_manager && to) require('./mailer').queue(ctx.db, { key: `leave:${row.id}:submitted`, domain, event: 'leave_request', to, subject: `Leave request from ${ctx.user.name}`, body: `${ctx.user.name} requested ${row.leave_type} leave ${row.from_date} → ${row.to_date} (${row.days} day(s)).\nReason: ${row.reason}` });
  }
}

function patch(ctx, domain, key, id, body = {}) {
  const { m, lvl, t } = mod(ctx, domain, key);
  if (m.readonly || m.immutable) throw deny('This record cannot be edited');
  return tx(ctx.db, () => {
    const row = load(ctx, domain, m, lvl, t, id);
    if (!P.canEdit(ctx, domain, m, lvl, row)) throw deny();
    if (m.approval && !['draft', 'returned'].includes(row.status)) throw deny('Only draft or returned records can be edited');
    let input = body;
    if (m.ownerEditable && row.owner_id === ctx.user.id && row.created_by !== ctx.user.id && lvl === 'w')
      input = Object.fromEntries(Object.entries(body).filter(([k]) => m.ownerEditable.includes(k)));
    const ch = clean(ctx, domain, m, lvl, input, row);
    if (m.kind === 'personal' && body.owner_id && Number(body.owner_id) !== row.owner_id && lvl !== 'w') ch.owner_id = resolveOwner(ctx, domain, m, lvl, body);
    const merged = { ...row, ...ch };
    beforeSave(ctx, domain, m, merged, row);
    for (const fd of m.fields) if (fd.computed && merged[fd.name] !== row[fd.name]) ch[fd.name] = merged[fd.name];
    try { update(ctx.db, t, row.id, ch); } catch (e) { if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'duplicate', 'A record with these details already exists'); throw e; }
    audit(ctx, `${key}.updated`, { domain, resource: key, id: row.id, detail: { fields: Object.keys(ch) } });
    if (ch.owner_id && ch.owner_id !== ctx.user.id) notify(ctx.db, ch.owner_id, domain, 'assignment', `${m.label}: assigned to you`, merged.title || '', `#/d/${domain}/${key}/${row.id}`);
    return { ok: true };
  });
}

function archive(ctx, domain, key, id) {
  const { m, lvl, t } = mod(ctx, domain, key);
  if (lvl !== 'a' || m.immutable) throw deny();
  const row = load(ctx, domain, m, lvl, t, id);
  run(ctx.db, `UPDATE ${t} SET archived = 1, updated_at = ? WHERE id = ?`, nowIso(), row.id);
  audit(ctx, `${key}.archived`, { domain, resource: key, id: row.id });
  return { ok: true };
}

// ----- actions -----
function action(ctx, domain, key, id, act, body = {}) {
  const { m, lvl, t } = mod(ctx, domain, key);
  if (domain === 'entraiot' && key === 'attendance') return attendanceAction(ctx, act, lvl);
  return tx(ctx.db, () => {
    const row = load(ctx, domain, m, lvl, t, id);
    if (!availableActions(ctx, domain, m, lvl, row).includes(act)) { audit(ctx, `${key}.${act}_denied`, { domain, resource: key, id, result: 'denied' }); throw deny('That action is not available'); }
    const comment = body.comment ? String(body.comment).slice(0, 1000) : null;
    const link = `#/d/${domain}/${key}/${row.id}`;
    const author = m.kind === 'personal' ? row.owner_id : row.created_by;
    const record = (decision) => run(ctx.db, 'INSERT INTO approval_records (domain, module, record_id, actor_id, decision, comment) VALUES (?,?,?,?,?,?)', domain, key, row.id, ctx.user.id, decision, comment);
    switch (act) {
      case 'submit': update(ctx.db, t, row.id, { status: 'submitted' }); record('submitted'); submittedNotice(ctx, domain, m, row); break;
      case 'cancel': update(ctx.db, t, row.id, { status: 'cancelled' }); record('cancelled'); break;
      case 'approve': onApprove(ctx, domain, m, t, row); update(ctx.db, t, row.id, { status: 'approved' }); record('approved'); notify(ctx.db, author, domain, 'decision', `${m.label} approved`, comment || '', link); break;
      case 'reject': if (!comment) throw bad('A reason is required to reject'); update(ctx.db, t, row.id, { status: 'rejected' }); record('rejected'); notify(ctx.db, author, domain, 'decision', `${m.label} rejected`, comment, link); break;
      case 'return': if (!comment) throw bad('Add a comment explaining the correction needed'); update(ctx.db, t, row.id, { status: 'returned' }); record('returned'); notify(ctx.db, author, domain, 'decision', `${m.label} returned for correction`, comment, link); break;
      case 'order': {
        const vendor = Number(body.vendor_id); const po = String(body.po_number || '').trim(); const amt = Number(body.po_amount);
        if (!one(ctx.db, "SELECT 1 FROM eb_vendors WHERE id = ? AND archived = 0 AND status = 'active'", vendor)) throw bad('Choose an active vendor');
        if (!po) throw bad('PO number is required'); if (!(amt >= 0)) throw bad('PO amount is required');
        update(ctx.db, t, row.id, { status: 'ordered', vendor_id: vendor, po_number: po.slice(0, 60), po_amount: Math.round(amt * 100) / 100 }); record('ordered'); break;
      }
      case 'receive': update(ctx.db, t, row.id, { status: 'received' }); record('received'); break;
      case 'acknowledge': run(ctx.db, 'INSERT OR IGNORE INTO document_acks (document_id, user_id) VALUES (?,?)', row.id, ctx.user.id); break;
      default: throw bad('Unknown action');
    }
    audit(ctx, `${key}.${act}`, { domain, resource: key, id: row.id, detail: comment ? { comment } : undefined });
    return { ok: true };
  });
}

function onApprove(ctx, domain, m, t, row) {
  if (domain === 'entraiot' && m.key === 'leave' && row.leave_type !== 'unpaid') {
    const y = Number(row.from_date.slice(0, 4)); const b = leaveBalance(ctx.db, row.owner_id, row.leave_type, y);
    if (b.allotted - b.used < row.days) throw bad('Employee no longer has enough balance');
    run(ctx.db, 'UPDATE leave_balances SET used = used + ? WHERE user_id = ? AND leave_type = ? AND year = ?', row.days, row.owner_id, row.leave_type, y);
  }
  if (domain === 'entraiot' && m.key === 'corrections') {
    const ci = `${row.date}T${row.check_in}:00+05:30`, co = row.check_out ? `${row.date}T${row.check_out}:00+05:30` : null;
    const mins = co ? Math.max(0, Math.round((Date.parse(co) - Date.parse(ci)) / 60000)) : null;
    const ex = one(ctx.db, 'SELECT id FROM ei_attendance WHERE owner_id = ? AND date = ?', row.owner_id, row.date);
    if (ex) update(ctx.db, 'ei_attendance', ex.id, { check_in: new Date(ci).toISOString(), check_out: co && new Date(co).toISOString(), minutes: mins, flags: 'corrected' });
    else insert(ctx.db, 'ei_attendance', { owner_id: row.owner_id, date: row.date, check_in: new Date(ci).toISOString(), check_out: co && new Date(co).toISOString(), minutes: mins, flags: 'corrected', status: 'active', created_by: ctx.user.id });
  }
  if (domain === 'entrabuild' && m.key === 'specs') {
    const cur = one(ctx.db, 'SELECT id, revision FROM eb_specs WHERE project_id = ? AND doc_no = ? AND current = 1 AND archived = 0', row.project_id, row.doc_no);
    if (cur && cur.revision >= row.revision) throw bad(`Revision ${row.revision} cannot replace the approved current revision ${cur.revision}`);
    run(ctx.db, "UPDATE eb_specs SET current = 0, status = 'superseded', updated_at = ? WHERE project_id = ? AND doc_no = ? AND current = 1", nowIso(), row.project_id, row.doc_no);
    update(ctx.db, t, row.id, { current: 1 });
  }
}

function attendanceAction(ctx, act, lvl) {
  if (!['checkin', 'checkout'].includes(act) || lvl === 'n') throw deny();
  const { date } = localParts(ctx.db); const now = new Date();
  const ex = one(ctx.db, 'SELECT * FROM ei_attendance WHERE owner_id = ? AND date = ?', ctx.user.id, date);
  const { time } = localParts(ctx.db, now);
  if (act === 'checkin') {
    if (ex) throw bad('Already checked in today');
    const late = time > setting(ctx.db, 'entraiot.shift_start', '09:30');
    insert(ctx.db, 'ei_attendance', { owner_id: ctx.user.id, date, check_in: now.toISOString(), flags: late ? 'late' : '', status: 'active', created_by: ctx.user.id });
  } else {
    if (!ex) throw bad('You have not checked in today'); if (ex.check_out) throw bad('Already checked out today');
    const mins = Math.round((now - Date.parse(ex.check_in)) / 60000);
    const early = time < setting(ctx.db, 'entraiot.shift_end', '18:00');
    update(ctx.db, 'ei_attendance', ex.id, { check_out: now.toISOString(), minutes: mins, flags: [ex.flags, early ? 'early' : ''].filter(Boolean).join(',') });
  }
  audit(ctx, `attendance.${act}`, { domain: 'entraiot', resource: 'attendance' });
  return { ok: true, server_time: now.toISOString(), date };
}

// ----- files -----
const FILE_TYPES = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx' };
const MAX_FILE = 5 * 1024 * 1024;
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const UPLOADS = () => process.env.ENTRAIOT_UPLOADS || path.join(__dirname, '..', 'data', 'uploads');

function upload(ctx, domain, key, id, { name, mime, data }) {
  const { m, lvl, t } = mod(ctx, domain, key);
  if (!m.files) throw bad('This module does not accept files');
  const row = load(ctx, domain, m, lvl, t, id);
  if (!P.canEdit(ctx, domain, m, lvl, row) && !(m.approval && P.canApprove(ctx, domain, m, lvl, row))) throw deny();
  if (!FILE_TYPES[mime]) throw bad('File type not allowed (PDF, images, CSV, DOCX, XLSX only)');
  const buf = Buffer.from(String(data || ''), 'base64');
  if (!buf.length || buf.length > MAX_FILE) throw bad('File must be between 1 byte and 5 MB');
  const magic = buf.subarray(0, 4).toString('hex');
  const okMagic = { pdf: '25504446', png: '89504e47', jpg: 'ffd8ff', docx: '504b0304', xlsx: '504b0304' }[FILE_TYPES[mime]];
  if (okMagic && !magic.startsWith(okMagic)) throw bad('File content does not match its type');
  const stored = `${crypto.randomUUID()}.${FILE_TYPES[mime]}`;
  fs.mkdirSync(UPLOADS(), { recursive: true });
  fs.writeFileSync(path.join(UPLOADS(), stored), buf);
  const fid = insert(ctx.db, 'files', { domain, module: key, record_id: row.id, name: String(name || 'file').replace(/[^\w.\- ]/g, '_').slice(0, 120), mime, size: buf.length, stored_as: stored, uploaded_by: ctx.user.id });
  audit(ctx, 'file.uploaded', { domain, resource: key, id: row.id, detail: { file: fid } });
  return { id: fid };
}

function download(ctx, fileId) {
  const f = one(ctx.db, 'SELECT * FROM files WHERE id = ?', Number(fileId));
  if (!f) throw new HttpError(404, 'not_found', 'File not found');
  const { m, lvl, t } = mod(ctx, f.domain, f.module);
  load(ctx, f.domain, m, lvl, t, f.record_id); // authorises via the parent record
  audit(ctx, 'file.downloaded', { domain: f.domain, resource: f.module, id: f.record_id, detail: { file: f.id } });
  return { file: f, buf: fs.readFileSync(path.join(UPLOADS(), f.stored_as)) };
}

module.exports = { list, get, create, patch, archive, action, upload, download, localParts, notify, workingDays, leaveBalance, mod, managerOf };
