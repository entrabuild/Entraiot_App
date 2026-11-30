// Dashboards, people directory, analytics, reports, domain list, profile.
const { one, all, run, setting } = require('./db');
const { DOMAINS, REGISTRY } = require('./modules');
const P = require('./perms');
const R = require('./records');
const { HttpError, deny, audit } = P;

const days = (db, n) => { const out = []; const base = new Date(R.localParts(db).date + 'T00:00:00Z'); for (let i = n - 1; i >= 0; i--) { const d = new Date(base); d.setUTCDate(d.getUTCDate() - i); out.push(d.toISOString().slice(0, 10)); } return out; };
const ids = (a) => (a.length ? a.map(Number).join(',') : 'NULL');

// ---------- domain selection ----------
function domains(ctx) {
  const active = Object.fromEntries(all(ctx.db, 'SELECT key, active FROM domains').map((r) => [r.key, !!r.active]));
  const mem = Object.fromEntries(all(ctx.db, 'SELECT domain, role FROM domain_memberships WHERE user_id = ? AND active = 1', ctx.user.id).map((r) => [r.domain, r.role]));
  const unread = Object.fromEntries(all(ctx.db, 'SELECT domain, COUNT(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL GROUP BY domain', ctx.user.id).map((r) => [r.domain, r.n]));
  const list = Object.values(DOMAINS).map((d) => {
    const role = ctx.user.is_founder ? 'founder' : mem[d.key];
    const def = role && role !== 'founder' ? P.roleDef(d.key, role) : null;
    return { key: d.key, name: d.name, tagline: d.tagline, accent: d.accent, icon: d.icon, active: active[d.key],
      access: !active[d.key] ? 'not_activated' : ctx.user.is_founder ? 'founder' : def && !def.disabled ? 'member' : 'no_access',
      role_label: role === 'founder' ? 'Founder' : def?.label || null, unread: unread[d.key] || 0 };
  });
  // Founder's Corner entry is returned ONLY for the verified Founder session.
  return { domains: list, founder_corner: !!(ctx.user.is_founder && ctx.session.mfa_ok) };
}

function meta(ctx, domain) {
  const m = P.requireDomain(ctx, domain);
  const reg = REGISTRY[domain];
  const nav = [];
  for (const key of reg.nav) {
    const def = reg.modules.find((x) => x.key === key) || reg.virtual.find((x) => x.key === key);
    if (!def) continue;
    const lvl = ['home', 'profile', 'settings'].includes(key) ? 'r' : key === 'people' ? peopleLevel(ctx, domain) : P.level(ctx, domain, key);
    if (lvl === 'n') continue;
    nav.push({ key, label: def.label, icon: def.icon, primary: !!def.primary, virtual: !!def.virtual, level: lvl, group: def.group || null,
      fields: def.fields?.filter((fd) => !(fd.sensitive && lvl !== 'a')), list: def.list, approval: !!def.approval, draftable: !!def.draftable,
      immutable: !!def.immutable, readonly: !!def.readonly, files: !!def.files, kind: def.kind, actions: def.actions || [] });
  }
  const role = m.founder ? { key: 'founder', label: 'Founder' } : { key: m.role, label: P.roleDef(domain, m.role).label };
  const members = all(ctx.db, 'SELECT u.id, u.name FROM domain_memberships dm JOIN users u ON u.id = dm.user_id WHERE dm.domain = ? AND dm.active = 1 AND u.status = ? ORDER BY u.name', domain, 'active');
  const team = m.founder ? [] : P.teamIds(ctx, domain);
  return { domain: DOMAINS[domain], role, nav, members, team, me: { id: ctx.user.id, name: ctx.user.name }, closing_time: setting(ctx.db, `${domain}.closing_time`) };
}

// ---------- dashboards ----------
function dashboard(ctx, domain) {
  P.requireDomain(ctx, domain);
  return domain === 'entraiot' ? eiDash(ctx) : domain === 'entrabuild' ? ebDash(ctx) : { kpis: [], lists: [] };
}

function pendingApprovals(ctx, domain, keys) {
  let n = 0; const items = [];
  for (const k of keys) {
    const lvl = P.level(ctx, domain, k); if (!['t', 'a'].includes(lvl)) continue;
    const { rows, labels } = R.list(ctx, domain, k, { status: 'submitted', limit: 20 });
    const mine = rows.filter((r) => (r.owner_id ?? r.created_by) !== ctx.user.id);
    n += mine.length;
    for (const r of mine.slice(0, 5)) items.push({ title: `${REGISTRY[domain].modules.find((x) => x.key === k).label}`, sub: labels[`user:${r.owner_id ?? r.created_by}`] || '', link: `#/d/${domain}/${k}/${r.id}` });
  }
  return { n, items };
}

function eiDash(ctx) {
  const db = ctx.db, me = ctx.user.id, today = R.localParts(db).date;
  const role = ctx.user.is_founder ? 'founder' : P.membership(ctx, 'entraiot').role;
  const att = one(db, 'SELECT * FROM ei_attendance WHERE owner_id = ? AND date = ?', me, today);
  const myTasks = all(db, "SELECT id, title, due_date, priority, status FROM ei_tasks WHERE owner_id = ? AND archived = 0 AND status NOT IN ('done','archived') ORDER BY COALESCE(due_date,'9999') LIMIT 6", me);
  const rep = one(db, 'SELECT status FROM ei_daily_reports WHERE owner_id = ? AND date = ? AND archived = 0', me, today);
  const year = Number(today.slice(0, 4));
  const bal = ['casual', 'sick', 'earned'].map((t) => { const b = R.leaveBalance(db, me, t, year); return `${t[0].toUpperCase()}${t.slice(1)} ${b.allotted - b.used}`; });
  const unread = one(db, 'SELECT COUNT(*) n FROM ei_announcements a WHERE archived = 0 AND NOT EXISTS (SELECT 1 FROM announcement_reads r WHERE r.announcement_id = a.id AND r.user_id = ?)', me).n;
  const hol = all(db, 'SELECT name, date FROM ei_holidays WHERE archived = 0 AND date >= ? ORDER BY date LIMIT 3', today);
  const kpis = [
    { label: 'Today', value: att ? (att.check_out ? 'Checked out' : 'Checked in') : 'Not checked in', tone: att ? 'good' : 'warn', action: att?.check_out ? null : att ? 'checkout' : 'checkin' },
    { label: 'My open tasks', value: myTasks.length, link: '#/d/entraiot/tasks' },
    { label: "Today's report", value: rep ? rep.status : 'not started', tone: rep && rep.status !== 'draft' ? 'good' : 'warn', link: '#/d/entraiot/daily_reports' },
    { label: 'Leave balance', value: bal.join(' · '), small: true, link: '#/d/entraiot/leave' },
  ];
  const lists = [{ title: 'My tasks', items: myTasks.map((t) => ({ title: t.title, sub: `${t.priority} · ${t.status}${t.due_date ? ` · due ${t.due_date}` : ''}`, link: `#/d/entraiot/tasks/${t.id}`, tone: t.due_date && t.due_date < today ? 'bad' : '' })) },
    { title: 'Upcoming holidays', items: hol.map((h) => ({ title: h.name, sub: h.date })) }];
  if (unread) kpis.push({ label: 'Unread announcements', value: unread, link: '#/d/entraiot/announcements', tone: 'info' });
  let chart = null;
  const lead = ['founder', 'ceo', 'hr'].includes(role), mgr = role === 'manager';
  if (lead || mgr) {
    const scope = lead ? all(db, "SELECT user_id id FROM domain_memberships WHERE domain = 'entraiot' AND active = 1").map((r) => r.id) : P.teamIds(ctx, 'entraiot');
    const present = one(db, `SELECT COUNT(*) n FROM ei_attendance WHERE date = ? AND owner_id IN (${ids(scope)})`, today).n;
    const onLeave = one(db, `SELECT COUNT(*) n FROM ei_leave WHERE status = 'approved' AND archived = 0 AND ? BETWEEN from_date AND to_date AND owner_id IN (${ids(scope)})`, today).n;
    const overdue = one(db, `SELECT COUNT(*) n FROM ei_tasks WHERE archived = 0 AND status NOT IN ('done','archived') AND due_date < ? AND owner_id IN (${ids(scope)})`, today).n;
    const submitted = one(db, `SELECT COUNT(*) n FROM ei_daily_reports WHERE date = ? AND status != 'draft' AND archived = 0 AND owner_id IN (${ids(scope)})`, today).n;
    const ap = pendingApprovals(ctx, 'entraiot', ['daily_reports', 'leave', 'corrections']);
    kpis.unshift({ label: lead ? 'Company headcount' : 'My team', value: scope.length }, { label: 'Present today', value: `${present} / ${scope.length}`, tone: 'good' },
      { label: 'On leave today', value: onLeave }, { label: 'Reports in today', value: `${submitted} / ${scope.length}` },
      { label: 'Awaiting my approval', value: ap.n, tone: ap.n ? 'warn' : 'good' }, { label: 'Overdue tasks', value: overdue, tone: overdue ? 'bad' : 'good' });
    lists.unshift({ title: 'Approval queue', items: ap.items });
    const d = days(db, 7);
    const per = Object.fromEntries(all(db, `SELECT date, COUNT(*) n FROM ei_attendance WHERE date >= ? AND owner_id IN (${ids(scope)}) GROUP BY date`, d[0]).map((r) => [r.date, r.n]));
    chart = { title: 'Attendance — last 7 days', unit: 'people', series: d.map((x) => ({ label: x.slice(5), value: per[x] || 0 })) };
    if (lead) {
      const ps = all(db, "SELECT status, COUNT(*) n FROM ei_projects WHERE archived = 0 GROUP BY status");
      lists.push({ title: 'Projects by status', items: ps.map((p) => ({ title: p.status, sub: `${p.n} project(s)` })) });
    }
  }
  if (role === 'intern') {
    const sup = one(db, "SELECT u.name, u.email, dm.designation FROM domain_memberships m JOIN users u ON u.id = m.manager_id LEFT JOIN domain_memberships dm ON dm.user_id = u.id AND dm.domain = 'entraiot' WHERE m.user_id = ? AND m.domain = 'entraiot'", me);
    lists.push({ title: 'My supervisor', items: sup ? [{ title: sup.name, sub: [sup.designation, sup.email].filter(Boolean).join(' · ') }] : [] });
  }
  return { greeting: greet(ctx), role, kpis, chart, lists };
}

function ebDash(ctx) {
  const db = ctx.db, me = ctx.user.id, today = R.localParts(db).date, wk = days(db, 7)[0];
  const role = ctx.user.is_founder ? 'founder' : P.membership(ctx, 'entrabuild').role;
  const all_ = P.allProjects(ctx, 'entrabuild');
  const pids = all_ ? all(db, 'SELECT id FROM eb_projects WHERE archived = 0').map((r) => r.id) : P.memberProjects(ctx);
  const myHours = one(db, 'SELECT COALESCE(SUM(hours),0) h FROM eb_timesheets WHERE owner_id = ? AND date >= ? AND archived = 0', me, wk).h;
  const myIssues = all(db, `SELECT id, title, severity, status FROM eb_issues WHERE responsible_id = ? AND archived = 0 AND status NOT IN ('resolved','closed') LIMIT 6`, me);
  const ts = one(db, 'SELECT COUNT(*) n FROM eb_timesheets WHERE owner_id = ? AND date = ? AND archived = 0', me, today).n;
  const projects = all(db, `SELECT id, code, name, status, planned_end FROM eb_projects WHERE archived = 0 AND id IN (${ids(pids)}) ORDER BY planned_end LIMIT 8`);
  const kpis = [
    { label: 'My hours (7 days)', value: Math.round(myHours * 10) / 10, link: '#/d/entrabuild/timesheets' },
    { label: "Today's timesheet", value: ts ? 'Logged' : 'Not logged', tone: ts ? 'good' : 'warn', link: '#/d/entrabuild/timesheets' },
    { label: 'My open issues', value: myIssues.length, tone: myIssues.some((i) => i.severity === 'critical') ? 'bad' : '', link: '#/d/entrabuild/issues' },
    { label: 'My projects', value: projects.length, link: '#/d/entrabuild/projects' },
  ];
  const lists = [
    { title: 'Projects', items: projects.map((p) => ({ title: `${p.code} · ${p.name}`, sub: `${p.status}${p.planned_end ? ` · delivery ${p.planned_end}` : ''}`, link: `#/d/entrabuild/projects/${p.id}`, tone: p.planned_end && p.planned_end < today && !['delivered', 'closed', 'maintenance'].includes(p.status) ? 'bad' : '' })) },
    { title: 'Issues assigned to me', items: myIssues.map((i) => ({ title: i.title, sub: `${i.severity} · ${i.status}`, link: `#/d/entrabuild/issues/${i.id}`, tone: i.severity === 'critical' ? 'bad' : '' })) },
  ];
  let chart = null;
  if (all_ || ['project_manager', 'tech_lead'].includes(role)) {
    const active = one(db, `SELECT COUNT(*) n FROM eb_projects WHERE archived = 0 AND status IN ('active','uat') AND id IN (${ids(pids)})`).n;
    const hrs = one(db, `SELECT COALESCE(SUM(hours),0) h, COALESCE(SUM(CASE WHEN billable = 1 THEN hours END),0) b FROM eb_timesheets WHERE archived = 0 AND date >= ? AND project_id IN (${ids(pids)})`, wk);
    const crit = one(db, `SELECT COUNT(*) n FROM eb_issues WHERE archived = 0 AND severity IN ('high','critical') AND status NOT IN ('resolved','closed') AND project_id IN (${ids(pids)})`).n;
    const ap = pendingApprovals(ctx, 'entrabuild', ['timesheets', 'daily_updates', 'estimates', 'contracts', 'procurement', 'specs']);
    kpis.unshift({ label: 'Active projects', value: active }, { label: 'Team hours (7 days)', value: `${Math.round(hrs.h)} h`, hint: `${Math.round(hrs.b)} h billable` },
      { label: 'High / critical issues', value: crit, tone: crit ? 'bad' : 'good' }, { label: 'Awaiting my approval', value: ap.n, tone: ap.n ? 'warn' : 'good' });
    if (P.level(ctx, 'entrabuild', 'billing') !== 'n') {
      const b = one(db, `SELECT COALESCE(SUM(CASE WHEN entry_type='invoice' THEN amount END),0) inv, COALESCE(SUM(CASE WHEN entry_type IN ('payment_received','credit_note') THEN amount END),0) rec FROM eb_billing WHERE archived = 0 AND project_id IN (${ids(pids)})`);
      kpis.push({ label: 'Receivables outstanding', value: `₹${Math.round(b.inv - b.rec).toLocaleString('en-IN')}`, tone: b.inv - b.rec > 0 ? 'warn' : 'good', link: '#/d/entrabuild/billing' });
    }
    lists.unshift({ title: 'Approval queue', items: ap.items });
    const per = all(db, `SELECT p.code label, ROUND(SUM(t.hours),1) value FROM eb_timesheets t JOIN eb_projects p ON p.id = t.project_id WHERE t.archived = 0 AND t.date >= ? AND t.project_id IN (${ids(pids)}) GROUP BY p.code ORDER BY value DESC LIMIT 8`, wk);
    chart = { title: 'Hours by project — last 7 days', unit: 'h', series: per };
  }
  return { greeting: greet(ctx), role, kpis, chart, lists };
}

function greet(ctx) {
  const h = Number(R.localParts(ctx.db).time.slice(0, 2));
  return `${h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}, ${ctx.user.name.split(' ')[0]}`;
}

// ---------- people ----------
function peopleLevel(ctx, domain) {
  if (domain !== 'entrabuild') return P.level(ctx, domain, 'people');
  if (ctx.user.is_founder) return 'a';
  const m = P.membership(ctx, domain);
  return ['ceo', 'delivery_head'].includes(m?.role) ? 'a' : m?.role === 'project_manager' ? 't' : 'r';
}
function people(ctx, domain, q = {}) {
  P.requireDomain(ctx, domain);
  const lvl = peopleLevel(ctx, domain);
  if (lvl === 'n') throw deny();
  const rows = all(ctx.db, `SELECT u.id, u.name, u.email, u.phone, u.status account_status, dm.role, dm.department, dm.designation, dm.location, dm.manager_id, dm.employment_status, dm.joined_on, dm.active
    FROM domain_memberships dm JOIN users u ON u.id = dm.user_id WHERE dm.domain = ? ${q.include_inactive && lvl === 'a' ? '' : 'AND dm.active = 1'} ORDER BY u.name`, domain);
  const team = new Set(P.teamIds(ctx, domain));
  const names = Object.fromEntries(rows.map((r) => [r.id, r.name]));
  const out = rows.filter((r) => !q.q || `${r.name} ${r.department} ${r.designation}`.toLowerCase().includes(String(q.q).toLowerCase())).map((r) => {
    const full = lvl === 'a' || r.id === ctx.user.id || (lvl === 't' && team.has(r.id));
    const base = { id: r.id, name: r.name, email: r.email, department: r.department, designation: r.designation, manager_id: r.manager_id, manager: names[r.manager_id] || null, role_label: P.roleDef(domain, r.role)?.label };
    return full ? { ...base, phone: r.phone, role: r.role, location: r.location, employment_status: r.employment_status, joined_on: r.joined_on, account_status: r.account_status, active: r.active } : base;
  });
  return { rows: out, level: lvl, can: { invite: lvl === 'a', edit: lvl === 'a' }, roles: lvl === 'a' ? Object.values(REGISTRY[domain].roles).filter((r) => !r.disabled).map((r) => ({ key: r.key, label: r.label })) : [] };
}

function updatePerson(ctx, domain, uid, b) {
  P.requireDomain(ctx, domain);
  if (peopleLevel(ctx, domain) !== 'a') throw deny();
  uid = Number(uid);
  const target = one(ctx.db, 'SELECT u.is_founder, dm.* FROM domain_memberships dm JOIN users u ON u.id = dm.user_id WHERE dm.user_id = ? AND dm.domain = ?', uid, domain);
  if (!target) throw new HttpError(404, 'not_found', 'Person not found');
  if (target.is_founder) throw deny('Founder records cannot be changed here');
  if (uid === ctx.user.id && !ctx.user.is_founder) throw deny('You cannot change your own employment record');
  const myRole = ctx.user.is_founder ? 'founder' : P.membership(ctx, domain)?.role;
  const guard = (role) => role === 'ceo' ? ['founder'] : ['hr', 'delivery_head'].includes(role) ? ['founder', 'ceo'] : null;
  for (const r of [target.role, b.role]) if (r && guard(r) && !guard(r).includes(myRole)) throw deny('Only the Founder (or CEO for HR / Delivery Head) can change leadership roles');
  const ch = {};
  for (const k of ['department', 'designation', 'location', 'employment_status']) if (b[k] !== undefined) ch[k] = b[k] ? String(b[k]).slice(0, 120) : null;
  if (b.manager_id !== undefined) {
    const mid = b.manager_id ? Number(b.manager_id) : null;
    if (mid === uid) throw new HttpError(400, 'validation', 'A person cannot report to themselves');
    if (mid && !one(ctx.db, 'SELECT 1 FROM domain_memberships WHERE user_id = ? AND domain = ? AND active = 1', mid, domain)) throw new HttpError(400, 'validation', 'Manager must be a member');
    if (mid && P.teamIds(ctx, domain, uid).includes(mid)) throw new HttpError(400, 'validation', 'That would create a reporting loop');
    ch.manager_id = mid;
  }
  if (b.role !== undefined) { const d = P.roleDef(domain, b.role); if (!d || d.disabled) throw new HttpError(400, 'validation', 'Invalid role'); ch.role = b.role; }
  if (b.active !== undefined) ch.active = b.active ? 1 : 0;
  const k = Object.keys(ch); if (!k.length) return { ok: true };
  run(ctx.db, `UPDATE domain_memberships SET ${k.map((x) => `${x} = ?`).join(', ')} WHERE id = ?`, ...k.map((x) => ch[x]), target.id);
  audit(ctx, ch.role ? 'people.role_changed' : ch.active === 0 ? 'people.offboarded' : 'people.updated', { domain, resource: 'membership', id: uid, detail: ch });
  return { ok: true };
}

// ---------- analytics / reports ----------
function analytics(ctx, domain) {
  P.requireDomain(ctx, domain);
  if (domain === 'entrabuild') return ebReports(ctx);
  const lvl = P.level(ctx, 'entraiot', 'analytics'); if (lvl === 'n') throw deny();
  const db = ctx.db;
  const scope = lvl === 'a' ? all(db, "SELECT user_id id FROM domain_memberships WHERE domain = 'entraiot' AND active = 1").map((r) => r.id) : [ctx.user.id, ...P.teamIds(ctx, 'entraiot')];
  const S = ids(scope); const d30 = days(db, 30), d7 = days(db, 7);
  const att = Object.fromEntries(all(db, `SELECT date, COUNT(*) n, SUM(CASE WHEN flags LIKE '%late%' THEN 1 ELSE 0 END) late FROM ei_attendance WHERE date >= ? AND owner_id IN (${S}) GROUP BY date`, d30[0]).map((r) => [r.date, r]));
  const reps = Object.fromEntries(all(db, `SELECT date, COUNT(*) n FROM ei_daily_reports WHERE date >= ? AND status != 'draft' AND archived = 0 AND owner_id IN (${S}) GROUP BY date`, d7[0]).map((r) => [r.date, r.n]));
  return {
    scope: lvl === 'a' ? 'Company' : 'My team', headcount: scope.length,
    charts: [
      { title: 'Attendance — 30 days', unit: 'people', series: d30.map((x) => ({ label: x.slice(5), value: att[x]?.n || 0 })) },
      { title: 'Daily reports submitted — 7 days', unit: 'reports', series: d7.map((x) => ({ label: x.slice(5), value: reps[x] || 0 })) },
      { title: 'Tasks by status', series: all(db, `SELECT status label, COUNT(*) value FROM ei_tasks WHERE archived = 0 AND owner_id IN (${S}) GROUP BY status`) },
      { title: 'Leave days by type (this year)', series: all(db, `SELECT leave_type label, SUM(days) value FROM ei_leave WHERE status = 'approved' AND archived = 0 AND substr(from_date,1,4) = ? AND owner_id IN (${S}) GROUP BY leave_type`, d7[6].slice(0, 4)) },
    ],
    tables: [
      { title: 'Late arrivals — 30 days', columns: ['Employee', 'Late days'], rows: all(db, `SELECT u.name, COUNT(*) n FROM ei_attendance a JOIN users u ON u.id = a.owner_id WHERE a.date >= ? AND a.flags LIKE '%late%' AND a.owner_id IN (${S}) GROUP BY u.name ORDER BY n DESC LIMIT 10`, d30[0]).map((r) => [r.name, r.n]) },
      { title: 'Overdue tasks', columns: ['Task', 'Assignee', 'Due'], rows: all(db, `SELECT t.title, u.name, t.due_date FROM ei_tasks t JOIN users u ON u.id = t.owner_id WHERE t.archived = 0 AND t.status NOT IN ('done','archived') AND t.due_date < ? AND t.owner_id IN (${S}) ORDER BY t.due_date LIMIT 20`, d7[6]).map((r) => [r.title, r.name, r.due_date]) },
    ],
  };
}

function ebReports(ctx) {
  const lvl = P.level(ctx, 'entrabuild', 'reports'); if (lvl === 'n') throw deny();
  const db = ctx.db; const pids = P.allProjects(ctx, 'entrabuild') ? all(db, 'SELECT id FROM eb_projects WHERE archived = 0').map((r) => r.id) : P.memberProjects(ctx);
  const money = P.level(ctx, 'entrabuild', 'billing') !== 'n';
  const rows = all(db, `SELECT p.id, p.code, p.name, p.status, p.budget_hours,
      (SELECT COALESCE(SUM(hours),0) FROM eb_timesheets t WHERE t.project_id = p.id AND t.archived = 0 AND t.status != 'cancelled') hours,
      (SELECT COALESCE(SUM(amount),0) FROM eb_estimates e WHERE e.project_id = p.id AND e.archived = 0 AND e.status = 'approved') estimate,
      (SELECT COALESCE(SUM(amount),0) FROM eb_billing b WHERE b.project_id = p.id AND b.archived = 0 AND b.entry_type = 'invoice') invoiced,
      (SELECT COALESCE(SUM(amount),0) FROM eb_billing b WHERE b.project_id = p.id AND b.archived = 0 AND b.entry_type IN ('payment_received','credit_note')) received,
      (SELECT COALESCE(SUM(amount),0) FROM eb_billing b WHERE b.project_id = p.id AND b.archived = 0 AND b.entry_type IN ('cost','committed_cost')) cost,
      (SELECT COUNT(*) FROM eb_issues i WHERE i.project_id = p.id AND i.archived = 0 AND i.status NOT IN ('resolved','closed')) open_issues
    FROM eb_projects p WHERE p.archived = 0 AND p.id IN (${ids(pids)}) ORDER BY p.code`);
  const cols = ['Project', 'Status', 'Hours used', 'Budget h', 'Open issues'].concat(money ? ['Approved estimate ₹', 'Invoiced ₹', 'Received ₹', 'Outstanding ₹', 'Costs ₹'] : []);
  const inr = (n) => Math.round(n).toLocaleString('en-IN');
  return {
    scope: P.allProjects(ctx, 'entrabuild') ? 'All projects' : 'My projects',
    charts: [{ title: 'Hours used vs budget', unit: 'h', series: rows.map((r) => ({ label: r.code, value: Math.round(r.hours), target: r.budget_hours || 0 })) },
      { title: 'Open issues by severity', series: all(db, `SELECT severity label, COUNT(*) value FROM eb_issues WHERE archived = 0 AND status NOT IN ('resolved','closed') AND project_id IN (${ids(pids)}) GROUP BY severity`) }],
    tables: [{ title: 'Project performance', columns: cols, rows: rows.map((r) => [`${r.code} · ${r.name}`, r.status, Math.round(r.hours * 10) / 10, r.budget_hours ?? '—', r.open_issues]
      .concat(money ? [inr(r.estimate), inr(r.invoiced), inr(r.received), inr(r.invoiced - r.received), inr(r.cost)] : [])) }],
  };
}

function exportCsv(ctx, domain, key, q) {
  const r = R.list(ctx, domain, key, { ...q, limit: 200 });
  let rows = r.rows; let off = 200;
  while (rows.length < r.total && off < 5000) { rows = rows.concat(R.list(ctx, domain, key, { ...q, limit: 200, offset: off }).rows); off += 200; }
  const m = REGISTRY[domain].modules.find((x) => x.key === key);
  const fields = m.fields.filter((fd) => !(fd.sensitive && r.level !== 'a')).map((fd) => fd.name).concat(['status', 'created_at']);
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };
  const lbl = (fd, v) => { const d = m.fields.find((x) => x.name === fd); return d?.type === 'user' ? r.labels[`user:${v}`] ?? v : d?.type === 'ref' ? r.labels[`${d.ref}:${v}`] ?? v : v; };
  audit(ctx, 'data.exported', { domain, resource: key, detail: { rows: rows.length } });
  const head = `# ${m.label} export, ${domain}, generated ${new Date().toISOString()}, filters: ${JSON.stringify(q)}\n`;
  return head + [[...new Set(fields)].join(','), ...rows.map((row) => [...new Set(fields)].map((fd) => esc(lbl(fd, row[fd]))).join(','))].join('\n');
}

// ---------- me ----------
function me(ctx) {
  const u = ctx.user;
  const leave = all(ctx.db, 'SELECT leave_type, allotted, used FROM leave_balances WHERE user_id = ? AND year = ?', u.id, Number(R.localParts(ctx.db).date.slice(0, 4)));
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, is_founder: !!u.is_founder, mfa_enabled: !!u.mfa_enabled, mfa_ok: !!ctx.session.mfa_ok, leave,
    memberships: all(ctx.db, 'SELECT domain, role, department, designation FROM domain_memberships WHERE user_id = ? AND active = 1', u.id).map((m) => ({ ...m, role_label: P.roleDef(m.domain, m.role)?.label })) };
}
function notifications(ctx, q = {}) {
  return all(ctx.db, `SELECT * FROM notifications WHERE user_id = ? ${q.domain ? 'AND domain = ?' : ''} ORDER BY id DESC LIMIT 50`, ...[ctx.user.id, q.domain].filter(Boolean));
}
function readNotifications(ctx, b = {}) {
  if (b.id) run(ctx.db, 'UPDATE notifications SET read_at = datetime(\'now\') WHERE id = ? AND user_id = ?', Number(b.id), ctx.user.id);
  else run(ctx.db, 'UPDATE notifications SET read_at = datetime(\'now\') WHERE user_id = ? AND read_at IS NULL', ctx.user.id);
  return { ok: true };
}
function support(ctx, b) {
  if (!b.subject || !b.body) throw new HttpError(400, 'validation', 'Subject and message are required');
  const r = run(ctx.db, 'INSERT INTO support_requests (user_id, domain, subject, body) VALUES (?,?,?,?)', ctx.user.id, b.domain || null, String(b.subject).slice(0, 200), String(b.body).slice(0, 4000));
  return { id: Number(r.lastInsertRowid) };
}
const mySupport = (ctx) => all(ctx.db, 'SELECT id, subject, status, created_at FROM support_requests WHERE user_id = ? ORDER BY id DESC', ctx.user.id);

function domainSettings(ctx, domain) {
  P.requireDomain(ctx, domain);
  return { closing_time: setting(ctx.db, `${domain}.closing_time`), timezone: setting(ctx.db, 'timezone'), email_rules: all(ctx.db, 'SELECT event, recipient_roles, include_manager, include_founder, enabled FROM email_rules WHERE domain = ?', domain),
    note: 'Domain-wide settings are controlled by the Founder from Founder\'s Corner.' };
}

module.exports = { domains, meta, dashboard, people, updatePerson, analytics, exportCsv, me, notifications, readNotifications, support, mySupport, domainSettings };
