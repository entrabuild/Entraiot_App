// Domain + module + role definitions. This one file drives database tables,
// API validation, permission checks and the generated UI screens.
//
// Access levels per role per module:
//   n = no access
//   r = read            (personal modules: own rows only; shared modules: all rows in scope)
//   w = read + create + edit own rows
//   t = team: read own + direct reports' rows, approve team rows, create for team
//   a = all: read/create/edit/approve every row in scope (never your own approval)

const f = (name, label, type = 'text', extra = {}) => ({ name, label, type, ...extra });

const DOMAINS = {
  entraiot: { key: 'entraiot', name: 'ENTRAIOT', tagline: 'IT & IoT company — people, work and administration', accent: '#5f8ab4', icon: 'grid', defaultActive: true },
  entrabuild: { key: 'entrabuild', name: 'ENTRABUILD', tagline: 'Software studio — client projects, delivery and billing', accent: '#d9825f', icon: 'code', defaultActive: true },
  entrafood: { key: 'entrafood', name: 'ENTRAFOOD', tagline: 'Food & beverage business', accent: '#c9a27a', icon: 'leaf', defaultActive: false },
  entracore: { key: 'entracore', name: 'ENTRACORE', tagline: 'Manufacturing operations', accent: '#7d93aa', icon: 'factory', defaultActive: false },
};

const LEAVE_TYPES = ['casual', 'sick', 'earned', 'annual', 'unpaid', 'permission'];

// ---------------- ENTRAIOT ----------------
const ENTRAIOT_MODULES = [
  { key: 'attendance', label: 'Attendance', icon: 'clock', kind: 'personal', readonly: true, primary: true,
    fields: [f('owner_id', 'Employee', 'user'), f('date', 'Date', 'date'), f('check_in', 'Check-in', 'datetime'), f('check_out', 'Check-out', 'datetime'),
      f('minutes', 'Minutes worked', 'number'), f('flags', 'Flags')],
    actions: ['checkin', 'checkout'], list: ['date', 'owner_id', 'check_in', 'check_out', 'minutes', 'flags'] },
  { key: 'corrections', label: 'Attendance Corrections', icon: 'edit', kind: 'personal', approval: true, group: 'attendance',
    fields: [f('owner_id', 'Employee', 'user'), f('date', 'Date', 'date', { required: true }), f('check_in', 'Correct check-in (HH:MM)', 'text', { required: true, pattern: '^\\d{2}:\\d{2}$' }),
      f('check_out', 'Correct check-out (HH:MM)', 'text', { pattern: '^\\d{2}:\\d{2}$' }), f('reason', 'Reason', 'longtext', { required: true })],
    list: ['date', 'owner_id', 'check_in', 'check_out', 'status'] },
  { key: 'tasks', label: 'Tasks', icon: 'check', kind: 'personal', primary: true,
    fields: [f('title', 'Title', 'text', { required: true }), f('description', 'Description', 'longtext'), f('project_ref', 'Project', 'ref', { ref: 'projects' }),
      f('owner_id', 'Assignee', 'user'), f('due_date', 'Due date', 'date'), f('priority', 'Priority', 'select', { options: ['low', 'medium', 'high', 'critical'], default: 'medium' }),
      f('status', 'Status', 'select', { options: ['todo', 'in_progress', 'blocked', 'review', 'done', 'archived'], default: 'todo' }), f('blocker', 'Blocker', 'longtext')],
    ownerEditable: ['status', 'blocker'], list: ['title', 'owner_id', 'due_date', 'priority', 'status'] },
  { key: 'projects', label: 'Projects', icon: 'folder', kind: 'shared',
    fields: [f('name', 'Name', 'text', { required: true }), f('code', 'Code', 'text', { required: true, unique: true }), f('description', 'Description', 'longtext'),
      f('lead_id', 'Project owner', 'user'), f('start_date', 'Start', 'date'), f('end_date', 'End', 'date'),
      f('status', 'Status', 'select', { options: ['planned', 'active', 'on_hold', 'completed', 'archived'], default: 'planned' })],
    list: ['code', 'name', 'lead_id', 'end_date', 'status'] },
  { key: 'daily_reports', label: 'Daily Reports', icon: 'report', kind: 'personal', approval: true, draftable: true, primary: true,
    fields: [f('owner_id', 'Employee', 'user'), f('date', 'Date', 'date', { required: true }), f('project_ref', 'Project', 'ref', { ref: 'projects' }),
      f('completed', 'Completed tasks', 'longtext', { required: true }), f('work_performed', 'Work performed', 'longtext'), f('progress', 'Progress %', 'number', { min: 0, max: 100 }),
      f('pending', 'Pending work', 'longtext'), f('blockers', 'Blockers', 'longtext'), f('next_plan', 'Next working day plan', 'longtext'), f('remarks', 'Remarks', 'longtext')],
    unique: ['owner_id', 'date'], list: ['date', 'owner_id', 'project_ref', 'progress', 'status'] },
  { key: 'leave', label: 'Leave', icon: 'plane', kind: 'personal', approval: true,
    fields: [f('owner_id', 'Employee', 'user'), f('leave_type', 'Leave type', 'select', { options: LEAVE_TYPES, required: true }), f('from_date', 'From', 'date', { required: true }),
      f('to_date', 'To', 'date', { required: true }), f('days', 'Working days', 'number', { computed: true }), f('reason', 'Reason', 'longtext', { required: true })],
    list: ['owner_id', 'leave_type', 'from_date', 'to_date', 'days', 'status'] },
  { key: 'holidays', label: 'Holidays', icon: 'sun', kind: 'shared',
    fields: [f('name', 'Holiday', 'text', { required: true }), f('date', 'Date', 'date', { required: true }), f('type', 'Type', 'select', { options: ['public', 'company', 'optional'], default: 'company' }),
      f('location', 'Location (blank = all)'), f('department', 'Department (blank = all)')],
    list: ['date', 'name', 'type', 'location'] },
  { key: 'announcements', label: 'Announcements', icon: 'megaphone', kind: 'shared', readTracking: true,
    fields: [f('title', 'Title', 'text', { required: true }), f('body', 'Message', 'longtext', { required: true }),
      f('category', 'Category', 'select', { options: ['company', 'department', 'hr', 'policy', 'holiday'], default: 'company' }), f('department', 'Department'),
      f('priority', 'Priority', 'select', { options: ['normal', 'important', 'urgent'], default: 'normal' })],
    list: ['title', 'category', 'priority', 'created_at'] },
  { key: 'documents', label: 'Documents', icon: 'file', kind: 'shared', files: true,
    fields: [f('title', 'Title', 'text', { required: true }), f('category', 'Category', 'select', { options: ['policy', 'handbook', 'form', 'internal', 'department', 'employee_file'], default: 'internal' }),
      f('visibility', 'Visible to', 'select', { options: ['everyone', 'leadership'], default: 'everyone' }), f('version', 'Version', 'text', { default: '1.0' }),
      f('requires_ack', 'Requires acknowledgement', 'bool'), f('notes', 'Notes', 'longtext')],
    list: ['title', 'category', 'version', 'visibility'] },
];

const ENTRAIOT_VIRTUAL = [
  { key: 'home', label: 'Home', icon: 'home', virtual: true, primary: true },
  { key: 'people', label: 'People', icon: 'users', virtual: true, primary: true },
  { key: 'analytics', label: 'Analytics', icon: 'chart', virtual: true },
  { key: 'profile', label: 'Profile & Settings', icon: 'user', virtual: true },
];

// order:          attendance corrections tasks projects daily_reports leave holidays announcements documents people analytics
const ENTRAIOT_ROLES = {
  ceo:      { label: 'CEO',      levels: 'a a a a a a r a a a a' },
  hr:       { label: 'HR',       levels: 'a a w r w a a a a a a' },
  manager:  { label: 'Manager',  levels: 't t t a t t r r r t t' },
  employee: { label: 'Employee', levels: 'w w w r w w r r r r n' },
  intern:   { label: 'Intern',   levels: 'w w w r w w r r r n n' },
};
const ENTRAIOT_ORDER = ['attendance', 'corrections', 'tasks', 'projects', 'daily_reports', 'leave', 'holidays', 'announcements', 'documents', 'people', 'analytics'];

// ---------------- ENTRABUILD (IT / software delivery studio) ----------------
const P = f('project_id', 'Project', 'ref', { ref: 'projects', required: true });
const ENTRABUILD_MODULES = [
  { key: 'clients', label: 'Clients', icon: 'briefcase', kind: 'catalog', primary: true,
    fields: [f('name', 'Client / company', 'text', { required: true, unique: true }), f('industry', 'Industry'), f('contact_person', 'Contact person'), f('email', 'Email'),
      f('phone', 'Phone'), f('city', 'City'), f('gstin', 'GSTIN'), f('status', 'Status', 'select', { options: ['lead', 'active', 'paused', 'closed'], default: 'active' })],
    list: ['name', 'industry', 'contact_person', 'city', 'status'] },
  { key: 'projects', label: 'Projects', icon: 'folder', kind: 'shared', projectRoot: true, primary: true,
    fields: [f('name', 'Project name', 'text', { required: true }), f('code', 'Project code', 'text', { required: true, unique: true }), f('client_id', 'Client', 'ref', { ref: 'clients', required: true }),
      f('project_type', 'Type', 'select', { options: ['web_app', 'mobile_app', 'saas', 'iot', 'ai_ml', 'website', 'support', 'other'], default: 'web_app' }),
      f('tech_stack', 'Tech stack'), f('contract_value', 'Contract value (₹)', 'money', { sensitive: true }), f('budget_hours', 'Budget hours', 'number', { min: 0 }),
      f('start_date', 'Start date', 'date'), f('planned_end', 'Planned delivery', 'date'), f('pm_id', 'Project manager', 'user'), f('lead_id', 'Tech lead', 'user'),
      f('repo_url', 'Repository URL'), f('status', 'Status', 'select', { options: ['discovery', 'active', 'on_hold', 'uat', 'delivered', 'maintenance', 'closed'], default: 'discovery' })],
    list: ['code', 'name', 'client_id', 'planned_end', 'status'] },
  { key: 'estimates', label: 'Estimates', icon: 'calc', kind: 'shared', approval: true, draftable: true,
    fields: [P, f('item', 'Line item / feature', 'text', { required: true }), f('description', 'Description', 'longtext'),
      f('role', 'Role', 'select', { options: ['pm', 'architect', 'developer', 'designer', 'qa', 'devops', 'iot_engineer', 'other'], default: 'developer' }),
      f('hours', 'Hours', 'number', { required: true, min: 0 }), f('rate', 'Rate / hour (₹)', 'money', { required: true, min: 0 }), f('tax_pct', 'GST %', 'number', { min: 0, max: 100, default: 18 }),
      f('amount', 'Amount incl. tax (₹)', 'money', { computed: true }), f('revision', 'Revision', 'number', { default: 0 })],
    list: ['item', 'project_id', 'role', 'hours', 'rate', 'amount', 'status'] },
  { key: 'contracts', label: 'Contracts & SOWs', icon: 'clipboard', kind: 'shared', approval: true, draftable: true, files: true,
    fields: [P, f('title', 'Contract / SOW title', 'text', { required: true }), f('scope', 'Scope', 'longtext', { required: true }),
      f('model', 'Engagement model', 'select', { options: ['fixed_price', 'time_material', 'retainer', 'amc'], default: 'fixed_price' }),
      f('value', 'Value (₹)', 'money', { min: 0, sensitive: true }), f('start_date', 'Start', 'date'), f('end_date', 'End', 'date'), f('milestones', 'Milestones & payment terms', 'longtext')],
    list: ['title', 'project_id', 'model', 'end_date', 'status'] },
  { key: 'team', label: 'Team Allocation', icon: 'users', kind: 'shared',
    fields: [P, f('member_id', 'Team member', 'user', { required: true }), f('role', 'Project role', 'select', { options: ['pm', 'tech_lead', 'developer', 'designer', 'qa', 'devops', 'iot_engineer', 'intern'], default: 'developer' }),
      f('allocation_pct', 'Allocation %', 'number', { min: 0, max: 100, default: 100 }), f('bill_rate', 'Billing rate / hour (₹)', 'money', { sensitive: true }),
      f('from_date', 'From', 'date'), f('to_date', 'To', 'date'), f('status', 'Status', 'select', { options: ['active', 'released'], default: 'active' })],
    unique: ['project_id', 'member_id'], list: ['member_id', 'project_id', 'role', 'allocation_pct', 'status'] },
  { key: 'timesheets', label: 'Timesheets', icon: 'clock', kind: 'personal', approval: true, draftable: true, primary: true,
    fields: [f('owner_id', 'Team member', 'user'), f('project_id', 'Project', 'ref', { ref: 'projects', required: true }), f('date', 'Date', 'date', { required: true }),
      f('hours', 'Hours', 'number', { required: true, min: 0.25, max: 16 }), f('task', 'Task / ticket', 'text', { required: true }), f('billable', 'Billable', 'bool', { default: 1 }), f('notes', 'Notes', 'longtext')],
    list: ['date', 'owner_id', 'project_id', 'hours', 'billable', 'status'] },
  { key: 'daily_updates', label: 'Daily Updates', icon: 'report', kind: 'shared', approval: true, draftable: true, primary: true,
    fields: [P, f('date', 'Date', 'date', { required: true }), f('done', 'Completed today', 'longtext', { required: true }), f('in_progress', 'In progress', 'longtext'),
      f('blockers', 'Blockers / risks', 'longtext'), f('next_plan', "Tomorrow's plan", 'longtext'), f('progress', 'Overall progress %', 'number', { min: 0, max: 100 }),
      f('deploy_note', 'Deployments / releases')],
    files: true, unique: ['project_id', 'date', 'created_by'], list: ['date', 'project_id', 'progress', 'status'] },
  { key: 'assets', label: 'Assets & Licences', icon: 'box', kind: 'catalog',
    fields: [f('code', 'Asset code', 'text', { required: true, unique: true }), f('name', 'Asset / licence', 'text', { required: true }),
      f('asset_type', 'Type', 'select', { options: ['laptop', 'device', 'iot_kit', 'software_licence', 'cloud_service', 'domain', 'other'], default: 'laptop' }),
      f('assigned_to', 'Assigned to', 'user'), f('cost', 'Cost (₹)', 'money', { min: 0, sensitive: true }), f('renewal_date', 'Renewal / warranty date', 'date'),
      f('status', 'Status', 'select', { options: ['in_use', 'in_store', 'repair', 'retired'], default: 'in_store' })],
    list: ['code', 'name', 'asset_type', 'assigned_to', 'renewal_date', 'status'] },
  { key: 'procurement', label: 'Procurement', icon: 'cart', kind: 'shared', approval: true, draftable: true,
    fields: [P, f('item', 'Item / service', 'text', { required: true }), f('quantity', 'Quantity', 'number', { required: true, min: 1 }),
      f('needed_by', 'Needed by', 'date'), f('est_cost', 'Estimated cost (₹)', 'money', { min: 0 }), f('justification', 'Justification', 'longtext', { required: true }),
      f('vendor_id', 'Vendor (on order)', 'ref', { ref: 'vendors', computed: true }), f('po_number', 'PO number', 'text', { computed: true }), f('po_amount', 'PO amount (₹)', 'money', { computed: true })],
    actions: ['order', 'receive'], list: ['item', 'project_id', 'quantity', 'needed_by', 'po_number', 'status'] },
  { key: 'vendors', label: 'Vendors', icon: 'store', kind: 'catalog',
    fields: [f('name', 'Name', 'text', { required: true }), f('vendor_type', 'Type', 'select', { options: ['hardware', 'software', 'cloud', 'freelancer', 'agency', 'other'], default: 'software' }),
      f('category', 'Service category'), f('contact_person', 'Contact person'), f('phone', 'Phone'), f('email', 'Email'), f('gstin', 'GSTIN'),
      f('rating', 'Performance (1–5)', 'number', { min: 1, max: 5 }), f('status', 'Status', 'select', { options: ['active', 'blocked'], default: 'active' })],
    list: ['name', 'vendor_type', 'category', 'phone', 'rating', 'status'] },
  { key: 'specs', label: 'Specs & Designs', icon: 'layers', kind: 'shared', files: true, approval: true, draftable: true,
    fields: [P, f('doc_no', 'Document number', 'text', { required: true }), f('title', 'Title', 'text', { required: true }),
      f('discipline', 'Type', 'select', { options: ['requirements', 'architecture', 'ui_ux', 'api', 'database', 'hardware', 'test_plan', 'other'], required: true }),
      f('revision', 'Revision', 'number', { required: true, min: 0 }), f('issue_date', 'Issue date', 'date'), f('current', 'Current approved', 'bool', { computed: true })],
    unique: ['project_id', 'doc_no', 'revision'], list: ['doc_no', 'title', 'discipline', 'revision', 'current', 'status'] },
  { key: 'issues', label: 'Issues & QA', icon: 'shield', kind: 'shared', files: true,
    fields: [P, f('kind', 'Type', 'select', { options: ['bug', 'incident', 'change_request', 'security', 'qa_check', 'risk'], required: true }),
      f('title', 'Title', 'text', { required: true }), f('description', 'Description / steps', 'longtext'), f('severity', 'Severity', 'select', { options: ['low', 'medium', 'high', 'critical'], default: 'medium' }),
      f('responsible_id', 'Assigned to', 'user'), f('due_date', 'Due', 'date'), f('resolution', 'Resolution', 'longtext'),
      f('status', 'Status', 'select', { options: ['open', 'in_progress', 'resolved', 'closed'], default: 'open' })],
    list: ['title', 'kind', 'severity', 'project_id', 'due_date', 'status'] },
  { key: 'billing', label: 'Billing', icon: 'rupee', kind: 'shared', files: true,
    fields: [P, f('entry_type', 'Entry type', 'select', { options: ['invoice', 'payment_received', 'cost', 'committed_cost', 'credit_note'], required: true }),
      f('amount', 'Amount (₹)', 'money', { required: true, min: 0 }), f('entry_date', 'Date', 'date', { required: true }), f('reference', 'Invoice / reference no.'),
      f('due_date', 'Payment due', 'date'), f('note', 'Note', 'longtext')],
    list: ['entry_date', 'project_id', 'entry_type', 'amount', 'reference'] },
];
const ENTRABUILD_VIRTUAL = [
  { key: 'home', label: 'Home', icon: 'home', virtual: true, primary: true },
  { key: 'people', label: 'People', icon: 'users', virtual: true },
  { key: 'reports', label: 'Reports', icon: 'chart', virtual: true },
  { key: 'settings', label: 'Settings', icon: 'gear', virtual: true },
];
// order:               clients projects estimates contracts team timesheets daily_updates assets procurement vendors specs issues billing reports
const ENTRABUILD_ORDER = ['clients', 'projects', 'estimates', 'contracts', 'team', 'timesheets', 'daily_updates', 'assets', 'procurement', 'vendors', 'specs', 'issues', 'billing', 'reports'];
const ENTRABUILD_ROLES = {
  ceo:             { label: 'CEO', allProjects: true,               levels: 'a a a a a a a a a a a a a a' },
  delivery_head:   { label: 'Delivery Head', allProjects: true,     levels: 'a a a a a a a a a a a a r a' },
  project_manager: { label: 'Project Manager',                      levels: 'r a a a a t a r a r a a r r' },
  tech_lead:       { label: 'Tech Lead',                            levels: 'r r r r r t a r w r a a n r' },
  developer:       { label: 'Developer',                            levels: 'n r n n r w w r w n r w n n' },
  designer:        { label: 'UI/UX Designer',                       levels: 'n r n n r w w r w n w w n n' },
  qa_engineer:     { label: 'QA Engineer',                          levels: 'n r n n r w w r n n r a n n' },
  business_dev:    { label: 'Business Development', allProjects: true, levels: 'a r a w n n n n n r r n r r' },
  accounts:        { label: 'Accounts / Finance', allProjects: true, levels: 'r r r r r n n a a a n n a r' },
  intern:          { label: 'Intern',                               levels: 'n r n n n w w n n n r w n n' },
  client_user:     { label: 'Client (external)', disabled: true,    levels: 'n r n n n n r n n n r w n n' },
  freelancer:      { label: 'Freelancer', disabled: true,           levels: 'n r n n n w w n n n r w n n' },
};

// ---------------- builders ----------------
function buildRoles(roles, order) {
  const out = {};
  for (const [k, v] of Object.entries(roles)) {
    const lv = v.levels.split(/\s+/);
    if (lv.length !== order.length) throw new Error(`Role ${k} has ${lv.length} levels, expected ${order.length}`);
    out[k] = { ...v, key: k, access: Object.fromEntries(order.map((m, i) => [m, lv[i]])) };
  }
  return out;
}

const REGISTRY = {
  entraiot: { modules: ENTRAIOT_MODULES, virtual: ENTRAIOT_VIRTUAL, roles: buildRoles(ENTRAIOT_ROLES, ENTRAIOT_ORDER), nav: ['home', 'people', 'attendance', 'corrections', 'tasks', 'projects', 'daily_reports', 'leave', 'holidays', 'announcements', 'documents', 'analytics', 'profile'] },
  entrabuild: { modules: ENTRABUILD_MODULES, virtual: ENTRABUILD_VIRTUAL, roles: buildRoles(ENTRABUILD_ROLES, ENTRABUILD_ORDER), nav: ['home', 'people', 'clients', 'projects', 'estimates', 'contracts', 'team', 'timesheets', 'daily_updates', 'assets', 'procurement', 'vendors', 'specs', 'issues', 'billing', 'reports', 'settings'] },
  // Future-ready: no modules, no roles until real requirements exist.
  entrafood: { modules: [], virtual: [], roles: { food_admin: { key: 'food_admin', label: 'Domain Admin (reserved)', access: {}, disabled: true } }, nav: [] },
  entracore: { modules: [], virtual: [], roles: { core_admin: { key: 'core_admin', label: 'Domain Admin (reserved)', access: {}, disabled: true } }, nav: [] },
};

const tableName = (domain, mod) => `${domain === 'entraiot' ? 'ei' : domain === 'entrabuild' ? 'eb' : domain}_${mod}`;
const getModule = (domain, key) => (REGISTRY[domain]?.modules || []).find((m) => m.key === key);

module.exports = { DOMAINS, REGISTRY, LEAVE_TYPES, tableName, getModule };
