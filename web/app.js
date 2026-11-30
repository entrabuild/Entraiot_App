// Entraiot client — one codebase for the web dashboard and the Android app (Capacitor/PWA).
// Security model: the server decides everything. The UI only hides what the server already refuses.
const API = (window.ENTRAIOT_API || '').replace(/\/$/, '');
const $app = document.getElementById('app');
const S = { token: localStorage.getItem('eiot.token'), me: null, metas: {} };
const isMobile = () => matchMedia('(max-width: 900px)').matches;

// ---------------- DOM helpers ----------------
const SVGNS = 'http://www.w3.org/2000/svg';
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; }
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}
function append(el, kids) { for (const k of kids.flat(Infinity)) { if (k == null || k === false) continue; el.append(k instanceof Node ? k : document.createTextNode(String(k))); } return el; }
const ICONS = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.5 3.6 5.2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>', check: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 12l3 3 5-6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', report: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  plane: '<path d="M10.5 13.5L3 11l2-2 7 1 5-5c1-1 3-1 3 0s0 2-1 3l-5 5 1 7-2 2-2.5-7.5L7 19H5v-2z"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>',
  megaphone: '<path d="M3 11v2a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1z"/><path d="M17 9a4 4 0 0 1 0 6M7 14l1.5 5h2.5l-1-4"/>', file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>', calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h2M14 12h2M8 16h2M14 16h2"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 11h6M9 15h4"/>', box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l3 12h11l2-8H6"/>', store: '<path d="M3 9l2-5h14l2 5M4 9v11h16V9M3 9h18M9 20v-6h6v6"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>', shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>', rupee: '<path d="M6 4h12M6 9h12M9 4c4 0 6 2 6 5s-2 5-6 5H7l8 7"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  code: '<path d="M8 8l-5 4 5 4M16 8l5 4-5 4M14 4l-4 16"/>', leaf: '<path d="M5 19c0-9 6-14 15-15-1 9-6 15-15 15z"/><path d="M5 19l8-8"/>', factory: '<path d="M3 21V10l6 4V10l6 4V5h6v16z"/><path d="M7 17h2M12 17h2M17 17h2"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  logout: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3"/>', back: '<path d="M15 18l-6-6 6-6"/>', plus: '<path d="M12 5v14M5 12h14"/>', more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>', upload: '<path d="M12 21V9M7 14l5-5 5 5M4 3h16"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>', mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>', key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>', pin: '<path d="M12 21s7-6 7-12a7 7 0 0 0-14 0c0 6 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  swap: '<path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>', dot: '<circle cx="12" cy="12" r="3"/>', inbox: '<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1 2h6l1-2h5"/>',
};
function icon(name) { const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('class', 'i'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = ICONS[name] || ICONS.dot; return s; }
function setTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem('eiot.theme', t); } catch {}
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f4f6f9' : '#0b1520');
  document.querySelectorAll('.theme-toggle').forEach(paintToggle);
}
const curTheme = () => document.documentElement.getAttribute('data-theme') || 'dark';
function paintToggle(b) { const light = curTheme() === 'light'; b.replaceChildren(icon(light ? 'moon' : 'sun')); b.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode'); b.title = b.getAttribute('aria-label'); }
function themeToggle() { const b = h('button', { class: 'btn ghost icon theme-toggle', onclick: () => setTheme(curTheme() === 'light' ? 'dark' : 'light') }); paintToggle(b); return b; }
const logoTile = (lg) => h('div', { class: `logo-tile${lg ? ' lg' : ''}` }, h('img', { src: 'assets/logo.png', alt: 'Entraiot' }));

function toast(msg, tone = '') {
  const t = h('div', { class: `toast ${tone}`, role: 'status' }, msg);
  document.getElementById('toasts').append(t); setTimeout(() => t.remove(), 3600);
}
function modal(title, body, actions = []) {
  return new Promise((resolve) => {
    const close = (v) => { ov.remove(); resolve(v); };
    const ov = h('div', { class: 'overlay', onclick: (e) => e.target === ov && close(null) },
      h('div', { class: 'card modal stack', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('div', { class: 'row' }, h('h2', null, title), h('div', { class: 'spacer' }), h('button', { class: 'btn ghost sm icon', 'aria-label': 'Close', onclick: () => close(null) }, icon('x'))),
        body, actions.length ? h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, actions.map((a) => h('button', { class: `btn ${a.cls || ''}`, onclick: async () => { const v = a.value ? await a.value() : true; if (v !== undefined) close(v); } }, a.label))) : null));
    document.body.append(ov);
    setTimeout(() => ov.querySelector('input,textarea,select')?.focus(), 50);
  });
}
async function askText(title, label, { required = false, type = 'textarea' } = {}) {
  const inp = type === 'textarea' ? h('textarea', { class: 'input' }) : h('input', { class: 'input', type, inputmode: type === 'text' ? null : 'numeric', autocomplete: 'one-time-code' });
  const err = h('div', { class: 'error-box', hidden: true });
  const r = await modal(title, h('div', { class: 'stack' }, h('div', { class: 'field' }, h('label', null, label), inp), err), [
    { label: 'Cancel', cls: 'ghost', value: () => null },
    { label: 'Confirm', cls: 'primary', value: () => { if (required && !inp.value.trim()) { err.hidden = false; err.textContent = 'This is required'; return undefined; } return inp.value.trim(); } }]);
  return r;
}

// ---------------- API ----------------
class ApiError extends Error { constructor(status, code, msg) { super(msg); this.status = status; this.code = code; } }
async function api(path, { method = 'GET', body, raw = false, retried = false } = {}) {
  const r = await fetch(API + path, { method, headers: { ...(S.token ? { Authorization: `Bearer ${S.token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    .catch(() => { throw new ApiError(0, 'offline', 'Cannot reach the server. Check your connection.'); });
  if (raw && r.ok) return r;
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  const e = new ApiError(r.status, j.error?.code, j.error?.message || 'Request failed');
  if (e.code === 'unauthenticated') { setToken(null); go('#/login'); }
  if (e.code === 'mfa_required' && path !== '/api/auth/mfa') { go('#/mfa'); }
  if (e.code === 'stepup_required' && !retried) {
    const code = await askText('Confirm with your authenticator', 'This is a critical Founder action. Enter your 6-digit authenticator code.', { required: true, type: 'text' });
    if (!code) throw e;
    await api('/api/auth/stepup', { method: 'POST', body: { code } });
    return api(path, { method, body, raw, retried: true });
  }
  throw e;
}
function setToken(t) { S.token = t; S.me = null; S.metas = {}; if (t) localStorage.setItem('eiot.token', t); else localStorage.removeItem('eiot.token'); }
const go = (hash) => { if (location.hash !== hash) location.hash = hash; else route(); };
const fail = (e) => toast(e.message || 'Something went wrong', 'bad');

// ---------------- formatting ----------------
const human = (s) => String(s ?? '').replace(/_/g, ' ');
const inr = (n) => n == null ? '—' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
function fmt(fd, v, labels = {}) {
  if (v == null || v === '') return '—';
  switch (fd?.type) {
    case 'user': return labels[`user:${v}`] || `#${v}`;
    case 'ref': return labels[`${fd.ref}:${v}`] || `#${v}`;
    case 'money': return inr(v);
    case 'bool': return v ? 'Yes' : 'No';
    case 'datetime': return new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
    case 'select': return human(v);
    case 'number': return Number(v).toLocaleString('en-IN');
    default: return String(v);
  }
}
const TONES = { good: ['approved', 'done', 'active', 'delivered', 'received', 'in_use', 'resolved', 'closed', 'accepted', 'ok', 'maintenance'], info: ['submitted', 'review', 'in_progress', 'ordered', 'uat', 'queued'],
  bad: ['rejected', 'blocked', 'critical', 'failed', 'denied', 'suspended', 'deactivated'], warn: ['returned', 'on_hold', 'draft', 'high', 'retrying', 'not_configured', 'cancelled', 'superseded', 'open'] };
const toneOf = (s) => Object.keys(TONES).find((k) => TONES[k].includes(s)) || '';
const chip = (s) => h('span', { class: `chip ${toneOf(s)}` }, human(s));
const initials = (n = '') => n.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
const empty = (msg, ic = 'inbox') => h('div', { class: 'empty' }, icon(ic), h('div', null, msg));
const skeleton = () => h('div', { class: 'stack' }, h('div', { class: 'skel', style: { height: '32px', width: '40%' } }), h('div', { class: 'kpis' }, [1, 2, 3, 4].map(() => h('div', { class: 'skel', style: { height: '92px' } }))), h('div', { class: 'skel', style: { height: '260px' } }));

function barChart({ title, series = [], unit = '' }) {
  const W = 600, H = 200, pad = 26, max = Math.max(1, ...series.map((s) => Math.max(s.value || 0, s.target || 0)));
  const svg = document.createElementNS(SVGNS, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', title);
  const bw = series.length ? (W - pad) / series.length : 0;
  series.forEach((s, i) => {
    const bh = ((s.value || 0) / max) * (H - pad - 14); const x = pad / 2 + i * bw + bw * 0.18; const w = bw * 0.64;
    const r = document.createElementNS(SVGNS, 'rect'); Object.entries({ x, y: H - pad - bh, width: w, height: Math.max(bh, 1), rx: 4, class: 'bar', style: `animation-delay:${i * 30}ms` }).forEach(([k, v]) => r.setAttribute(k, v));
    const tt = document.createElementNS(SVGNS, 'title'); tt.textContent = `${s.label}: ${s.value}${unit ? ' ' + unit : ''}`; r.append(tt); svg.append(r);
    if (s.target) { const ty = H - pad - (s.target / max) * (H - pad - 14); const l = document.createElementNS(SVGNS, 'line'); Object.entries({ x1: x - 3, x2: x + w + 3, y1: ty, y2: ty, class: 'target' }).forEach(([k, v]) => l.setAttribute(k, v)); svg.append(l); }
    if (series.length <= 16 || i % Math.ceil(series.length / 12) === 0) { const t = document.createElementNS(SVGNS, 'text'); t.setAttribute('x', x + w / 2); t.setAttribute('y', H - 8); t.setAttribute('text-anchor', 'middle'); t.textContent = human(s.label); svg.append(t); }
    if (series.length <= 12 && s.value) { const t = document.createElementNS(SVGNS, 'text'); t.setAttribute('x', x + w / 2); t.setAttribute('y', H - pad - bh - 4); t.setAttribute('text-anchor', 'middle'); t.textContent = s.value; svg.append(t); }
  });
  return h('div', { class: 'card pad chart' }, h('div', { class: 'row' }, h('h3', null, title)), series.length ? svg : empty('No data yet'));
}

// ---------------- router ----------------
window.addEventListener('hashchange', () => route());
async function route() {
  const hash = location.hash || '#/';
  const parts = hash.slice(2).split('/').filter(Boolean);
  const open = ['login', 'mfa', 'accept', 'reset', 'forgot'];
  if (!S.token && !open.includes(parts[0])) return go('#/login');
  try {
    if (parts[0] === 'login') return viewLogin();
    if (parts[0] === 'mfa') return viewMfa();
    if (parts[0] === 'accept') return viewAccept(parts[1]);
    if (parts[0] === 'forgot') return viewForgot();
    if (parts[0] === 'reset') return viewReset(parts[1]);
    if (!S.me) S.me = await api('/api/me');
    if (!parts.length) return viewDomains();
    if (parts[0] === 'notifications') return viewNotifications();
    if (parts[0] === 'profile') return viewStandalone('Profile & security', viewProfile);
    if (parts[0] === 'founder') return viewFounder(parts[1] || 'overview');
    if (parts[0] === 'd') return viewDomain(parts[1], parts[2] || 'home', parts[3], parts[4]);
    go('#/');
  } catch (e) { if (e.code !== 'unauthenticated' && e.code !== 'mfa_required') { $app.replaceChildren(errorPage(e)); } }
}
const errorPage = (e) => h('div', { class: 'auth' }, h('div', { class: 'card panel stack' }, h('h2', null, e.status === 403 ? 'Access restricted' : e.status === 404 ? 'Not found' : 'Something went wrong'), h('p', { class: 'muted' }, e.message), h('a', { class: 'btn', href: '#/' }, 'Back to domains')));

// ---------------- auth views ----------------
function authPanel(...kids) { $app.replaceChildren(h('div', { class: 'auth' }, themeToggle(), h('div', { class: 'card panel stack', style: { gap: '20px' } }, h('div', { class: 'brand' }, logoTile(true), h('div', { class: 'wordmark' }, 'ENTRAIOT', h('small', null, 'One app · four businesses'))), ...kids))); }
function form(onsubmit, ...kids) {
  const err = h('div', { class: 'error-box', hidden: true });
  const f = h('form', { class: 'stack', onsubmit: async (e) => { e.preventDefault(); err.hidden = true; const b = f.querySelector('button[type=submit]'); b.disabled = true; try { await onsubmit(new FormData(f)); } catch (x) { err.textContent = x.message; err.hidden = false; } finally { b.disabled = false; } } }, err, ...kids);
  return f;
}
const inputField = (label, attrs) => h('div', { class: 'field' }, h('label', { for: attrs.name }, label), h('input', { class: 'input', id: attrs.name, ...attrs }));

function viewLogin() {
  authPanel(h('div', null, h('h1', null, 'Sign in'), h('p', { class: 'muted', style: { margin: '4px 0 0' } }, 'Use the account your organisation invited you with.')),
    form(async (fd) => {
      const r = await api('/api/auth/login', { method: 'POST', body: { email: fd.get('email'), password: fd.get('password') } });
      setToken(r.token); go(r.mfa_required ? '#/mfa' : '#/');
    }, inputField('Email', { name: 'email', type: 'email', autocomplete: 'username', required: true }), inputField('Password', { name: 'password', type: 'password', autocomplete: 'current-password', required: true }),
    h('button', { class: 'btn primary', type: 'submit' }, 'Sign in'), h('a', { class: 'dim', href: '#/forgot', style: { textAlign: 'center' } }, 'Forgot password?')));
}
function viewMfa() {
  if (!S.token) return go('#/login');
  authPanel(h('div', null, h('h1', null, 'Verify it’s you'), h('p', { class: 'muted', style: { margin: '4px 0 0' } }, 'Enter the 6-digit code from your authenticator app.')),
    form(async (fd) => { await api('/api/auth/mfa', { method: 'POST', body: { code: String(fd.get('code')).trim() } }); S.me = null; go('#/'); },
      inputField('Authenticator code', { name: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '\\d{6}', maxlength: 6, required: true }),
      h('button', { class: 'btn primary', type: 'submit' }, 'Verify'), h('button', { class: 'btn ghost', type: 'button', onclick: () => { setToken(null); go('#/login'); } }, 'Use a different account')));
}
function viewForgot() {
  authPanel(h('h1', null, 'Reset password'), form(async (fd) => { const r = await api('/api/auth/reset-request', { method: 'POST', body: { email: fd.get('email') } }); toast(r.message, 'good'); go('#/login'); },
    inputField('Email', { name: 'email', type: 'email', required: true }), h('button', { class: 'btn primary', type: 'submit' }, 'Send reset link'), h('a', { class: 'dim', href: '#/login' }, 'Back to sign in')));
}
function viewReset(token) {
  authPanel(h('h1', null, 'Choose a new password'), form(async (fd) => {
    if (fd.get('password') !== fd.get('confirm')) throw new Error('Passwords do not match');
    await api('/api/auth/reset', { method: 'POST', body: { token, password: fd.get('password') } }); toast('Password updated. Sign in again.', 'good'); go('#/login');
  }, inputField('New password', { name: 'password', type: 'password', autocomplete: 'new-password', minlength: 10, required: true }), inputField('Confirm password', { name: 'confirm', type: 'password', required: true }),
  h('p', { class: 'dim' }, 'At least 10 characters with letters and numbers.'), h('button', { class: 'btn primary', type: 'submit' }, 'Update password')));
}
async function viewAccept(token) {
  let info; try { info = await api(`/api/auth/invite/${encodeURIComponent(token)}`); } catch (e) { return authPanel(h('h1', null, 'Invitation'), h('div', { class: 'error-box' }, e.message), h('a', { class: 'btn', href: '#/login' }, 'Sign in')); }
  authPanel(h('div', null, h('h1', null, `Welcome, ${info.name}`), h('p', { class: 'muted' }, `You’re invited to ${info.domain.toUpperCase()} as ${info.role}.`)),
    form(async (fd) => {
      if (!info.existing_account && fd.get('password') !== fd.get('confirm')) throw new Error('Passwords do not match');
      await api('/api/auth/accept', { method: 'POST', body: { token, password: fd.get('password') } }); toast('Account ready — please sign in', 'good'); go('#/login');
    }, h('div', { class: 'field' }, h('label', null, 'Email'), h('input', { class: 'input', value: info.email, disabled: true })),
    inputField(info.existing_account ? 'Your existing Entraiot password' : 'Create a password', { name: 'password', type: 'password', autocomplete: info.existing_account ? 'current-password' : 'new-password', required: true }),
    info.existing_account ? null : inputField('Confirm password', { name: 'confirm', type: 'password', required: true }),
    h('button', { class: 'btn primary', type: 'submit' }, info.existing_account ? 'Add workspace' : 'Create account')));
}
async function logout() { try { await api('/api/auth/logout', { method: 'POST' }); } catch {} setToken(null); go('#/login'); }

// ---------------- top bar & domain selection ----------------
function topbar(left, { founder = false } = {}) {
  return h('header', { class: 'topbar' }, left,
    h('div', { class: 'spacer' }),
    themeToggle(),
    h('a', { class: 'btn ghost icon', href: '#/notifications', 'aria-label': 'Notifications' }, icon('bell')),
    h('a', { class: 'avatar', href: '#/profile', title: S.me?.name, 'aria-label': 'Profile' }, initials(S.me?.name)),
    h('button', { class: 'btn ghost icon', 'aria-label': 'Sign out', onclick: logout }, icon('logout')));
}

async function viewDomains() {
  $app.replaceChildren(topbar(h('div', { class: 'brand' }, logoTile(), h('div', { class: 'wordmark' }, 'ENTRAIOT'))), h('main', { class: 'select-wrap' }, skeleton()));
  const r = await api('/api/domains');
  const hr = new Date().getHours();
  const cards = r.domains.map((d, i) => {
    const ok = d.access === 'member' || d.access === 'founder';
    const status = d.access === 'not_activated' ? h('span', { class: 'chip' }, icon('lock'), 'Not yet activated') : ok ? h('span', { class: 'chip accent' }, d.role_label) : h('span', { class: 'chip' }, icon('lock'), 'No access');
    return h(ok ? 'a' : 'div', { class: `card domain-card${ok ? '' : ' locked'}`, href: ok ? `#/d/${d.key}` : null, style: { '--accent': d.accent, animationDelay: `${i * 60}ms` }, 'aria-disabled': ok ? null : 'true' },
      d.unread ? h('span', { class: 'badge' }, d.unread) : null,
      h('div', { class: 'dicon' }, icon(d.icon)), h('div', null, h('div', { class: 'name' }, d.name), h('div', { class: 'muted', style: { marginTop: '4px' } }, d.tagline)), h('div', null, status));
  });
  const founder = r.founder_corner ? h('a', { class: 'card founder-entry', href: '#/founder' }, h('div', { class: 'crest' }, icon('crown')),
    h('div', null, h('div', { class: 't' }, 'FOUNDER’S CORNER'), h('div', { class: 'muted' }, 'Global Command Center')), h('div', { class: 'spacer' }), icon('lock')) : null;
  $app.querySelector('main').replaceChildren(
    h('h1', null, `${hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening'}, ${S.me.name.split(' ')[0]}`),
    h('p', { class: 'muted', style: { margin: '6px 0 0' } }, 'Choose a workspace.'),
    h('div', { class: 'domain-grid' }, cards), founder);
}

// ---------------- domain shell ----------------
async function getMeta(domain) { if (!S.metas[domain]) S.metas[domain] = await api(`/api/d/${domain}/meta`); return S.metas[domain]; }

function shell(meta, active, content) {
  const d = meta.domain; const nav = meta.nav;
  const item = (n, sub) => h('a', { class: `nav-item${sub ? ' sub' : ''}${n.key === active ? ' on' : ''}`, href: `#/d/${d.key}/${n.key}` }, sub ? null : icon(n.icon), n.label);
  const side = h('aside', { class: 'side' }, h('div', { class: 'dhead' }, logoTile(), h('div', null, h('div', { class: 'dname' }, d.name), h('div', { class: 'drole' }, meta.role.label))),
    nav.filter((n) => !n.group).map((n) => [item(n), nav.filter((x) => x.group === n.key).map((x) => item(x, true))]),
    h('a', { class: 'nav-item back', href: '#/' }, icon('back'), 'All domains'));
  const prim = nav.filter((n) => n.primary).slice(0, 4);
  const bottom = h('nav', { class: 'bottom-nav', 'aria-label': 'Primary' }, prim.map((n) => h('a', { href: `#/d/${d.key}/${n.key}`, class: n.key === active ? 'on' : '' }, icon(n.icon), n.label.split(' ')[0])),
    h('a', { href: '#', onclick: (e) => { e.preventDefault(); moreSheet(meta); } }, icon('more'), 'More'));
  const title = nav.find((n) => n.key === active)?.label || '';
  const top = topbar(h('div', { class: 'row' }, isMobile() ? h('a', { class: 'btn ghost icon', href: '#/', 'aria-label': 'All domains' }, icon('back')) : null,
    h('div', null, h('div', { style: { fontWeight: 750 } }, isMobile() ? d.name : title), isMobile() ? h('div', { class: 'dim' }, title) : null)));
  $app.replaceChildren(h('div', { class: 'shell', style: { '--accent': d.accent } }, side, h('div', { class: 'main' }, top, h('main', { class: 'content' }, content)), bottom));
}
function moreSheet(meta) {
  modal(meta.domain.name, h('div', { class: 'stack', style: { gap: '4px' } }, meta.nav.map((n) => h('a', { class: 'nav-item', href: `#/d/${meta.domain.key}/${n.key}`, onclick: () => document.querySelector('.overlay')?.remove() }, icon(n.icon), n.label)),
    h('a', { class: 'nav-item', href: '#/', onclick: () => document.querySelector('.overlay')?.remove() }, icon('back'), 'All domains')));
}

async function viewDomain(domain, key, id, sub) {
  const meta = await getMeta(domain);
  const n = meta.nav.find((x) => x.key === key);
  if (!n) { shell(meta, key, errorPage({ status: 403, message: 'This section is not available for your role.' }).firstChild); return; }
  shell(meta, key, skeleton());
  const main = $app.querySelector('main.content');
  const put = (node) => main.replaceChildren(node);
  try {
    if (key === 'home') return put(await viewHome(meta));
    if (key === 'people') return put(await viewPeople(meta));
    if (key === 'analytics' || key === 'reports') return put(await viewAnalytics(meta, n));
    if (key === 'profile') return put(await viewProfile());
    if (key === 'settings') return put(await viewSettings(meta));
    if (id === 'new') return put(await viewForm(meta, n));
    if (id && sub === 'edit') return put(await viewForm(meta, n, id));
    if (id) return put(await viewRecord(meta, n, id));
    return put(await viewList(meta, n));
  } catch (e) { put(h('div', { class: 'card pad stack' }, h('h2', null, 'Unable to load'), h('p', { class: 'muted' }, e.message))); }
}

// ---------------- home dashboard ----------------
async function viewHome(meta) {
  const d = await api(`/api/d/${meta.domain.key}/dashboard`);
  const kpi = (k, i) => {
    const body = [h('div', { class: 'l' }, k.label), h('div', { class: `v${k.small ? ' small' : ''}` }, k.value), k.hint ? h('div', { class: 'dim' }, k.hint) : null,
      k.action ? h('button', { class: 'btn primary sm', style: { marginTop: '6px' }, onclick: async (e) => { e.preventDefault(); try { const r = await api(`/api/d/entraiot/m/attendance/actions/${k.action}`, { method: 'POST' }); toast(`${k.action === 'checkin' ? 'Checked in' : 'Checked out'} at ${new Date(r.server_time).toLocaleTimeString('en-IN', { timeStyle: 'short' })}`, 'good'); route(); } catch (x) { fail(x); } } }, k.action === 'checkin' ? 'Check in' : 'Check out') : null];
    return h(k.link ? 'a' : 'div', { class: `card kpi ${k.tone || ''}`, href: k.link, style: { animationDelay: `${i * 40}ms` } }, body);
  };
  const lists = (d.lists || []).map((l) => h('div', { class: 'card pad' }, h('h3', null, l.title), l.items.length ? l.items.map((it) => h(it.link ? 'a' : 'div', { class: `list-item ${it.tone || ''}`, href: it.link },
    h('div', { style: { minWidth: 0 } }, h('div', { class: 't' }, it.title), it.sub ? h('div', { class: 'dim' }, human(it.sub)) : null))) : empty('Nothing here right now')));
  return h('div', { class: 'stack', style: { gap: '20px' } },
    h('div', null, h('h1', null, d.greeting), h('div', { class: 'muted' }, `${meta.domain.name} · ${meta.role.label} · ${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}`)),
    h('div', { class: 'kpis' }, d.kpis.map(kpi)), d.chart ? barChart(d.chart) : null, h('div', { class: 'grid-2' }, lists));
}

// ---------------- generic module list ----------------
const STATUS_OPTS = (n) => n.approval ? ['draft', 'submitted', 'approved', 'returned', 'rejected', 'cancelled', ...(n.key === 'procurement' ? ['ordered', 'received'] : []), ...(n.key === 'specs' ? ['superseded'] : [])]
  : n.fields?.find((f) => f.name === 'status')?.options || [];

async function viewList(meta, n) {
  const dk = meta.domain.key; const q = { q: '', status: '' }; let offset = 0; let data;
  const body = h('div'); const more = h('button', { class: 'btn', hidden: true, onclick: () => load(true) }, 'Load more');
  const cols = (n.list || []).map((c) => n.fields.find((f) => f.name === c) || { name: c, label: c === 'status' ? 'Status' : c === 'created_at' ? 'Created' : human(c), type: c === 'created_at' ? 'datetime' : 'text' });
  async function load(append = false) {
    offset = append ? offset + 50 : 0;
    const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(q).filter(([, v]) => v)), limit: 50, offset });
    const r = await api(`/api/d/${dk}/m/${n.key}?${qs}`);
    data = append ? { ...r, rows: data.rows.concat(r.rows), labels: { ...data.labels, ...r.labels } } : r;
    newBtn.hidden = !r.can.create;
    if (!data.rows.length) { body.replaceChildren(h('div', { class: 'card' }, empty(q.q || q.status ? 'No matching records' : `No ${n.label.toLowerCase()} yet`, n.icon))); more.hidden = true; return; }
    const tbl = h('table', { class: 't cards' }, h('thead', null, h('tr', null, cols.map((c) => h('th', { class: ['number', 'money'].includes(c.type) ? 'num' : '' }, c.label)))),
      h('tbody', null, data.rows.map((row) => h('tr', { class: 'click', tabindex: 0, onclick: () => go(`#/d/${dk}/${n.key}/${row.id}`), onkeydown: (e) => e.key === 'Enter' && go(`#/d/${dk}/${n.key}/${row.id}`) },
        cols.map((c) => h('td', { 'data-l': c.label, class: ['number', 'money'].includes(c.type) ? 'num' : '' }, c.name === 'status' ? chip(row.status) : c.name === 'stock' && row._low ? h('span', { class: 'chip bad' }, row.stock) : [fmt(c, row[c.name], data.labels), c === cols[0] && row._read === false ? h('span', { class: 'dot', style: { marginLeft: '8px' } }) : null]))))));
    body.replaceChildren(h('div', { class: 'card table-wrap' }, tbl), h('div', { class: 'dim', style: { margin: '10px 4px' } }, `${data.rows.length} of ${data.total}`));
    more.hidden = data.rows.length >= data.total;
  }
  const newBtn = h('a', { class: 'btn primary', href: `#/d/${dk}/${n.key}/new`, hidden: true }, icon('plus'), 'New');
  let t; const search = h('input', { class: 'input', type: 'search', placeholder: 'Search…', 'aria-label': 'Search', oninput: (e) => { clearTimeout(t); t = setTimeout(() => { q.q = e.target.value; load().catch(fail); }, 250); } });
  const opts = STATUS_OPTS(n);
  const status = opts.length ? h('select', { class: 'input', 'aria-label': 'Status', onchange: (e) => { q.status = e.target.value; load().catch(fail); } }, h('option', { value: '' }, 'All statuses'), opts.map((o) => h('option', { value: o }, human(o)))) : null;
  const exportBtn = h('button', { class: 'btn', onclick: async () => {
    try { const r = await api(`/api/d/${dk}/m/${n.key}/export.csv?${new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([, v]) => v)))}`, { raw: true }); const url = URL.createObjectURL(await r.blob()); h('a', { href: url, download: `${dk}-${n.key}.csv` }).click(); setTimeout(() => URL.revokeObjectURL(url), 2000); } catch (e) { fail(e); }
  } }, icon('download'), isMobile() ? null : 'Export');
  const att = dk === 'entraiot' && n.key === 'attendance' ? [h('button', { class: 'btn good', onclick: () => attendance('checkin') }, 'Check in'), h('button', { class: 'btn', onclick: () => attendance('checkout') }, 'Check out')] : null;
  async function attendance(a) { try { const r = await api(`/api/d/entraiot/m/attendance/actions/${a}`, { method: 'POST' }); toast(`${a === 'checkin' ? 'Checked in' : 'Checked out'} · server time ${new Date(r.server_time).toLocaleTimeString('en-IN', { timeStyle: 'short' })}`, 'good'); load(); } catch (e) { fail(e); } }
  await load();
  return h('div', null, h('div', { class: 'page-head' }, h('h1', null, n.label), h('div', { class: 'spacer' }), att, exportBtn, newBtn),
    n.immutable ? h('p', { class: 'dim', style: { marginTop: '-8px' } }, 'Entries are permanent. Correct mistakes with a new entry.') : null,
    h('div', { class: 'toolbar' }, search, status), body, more);
}

// ---------------- record detail ----------------
const titleOf = (n, row) => row.title || row.name || row.item || (row.doc_no && `${row.doc_no} rev ${row.revision}`) || (row.date && `${n.label} · ${row.date}`) || `${n.label} #${row.id}`;
async function viewRecord(meta, n, id) {
  const dk = meta.domain.key; const r = await api(`/api/d/${dk}/m/${n.key}/${id}`); const row = r.row;
  const fields = n.fields.filter((f) => f.name in row);
  const doAction = async (a) => {
    try {
      let body = {};
      if (['reject', 'return'].includes(a)) { const c = await askText(a === 'reject' ? 'Reject' : 'Return for correction', 'Reason / comment (required)', { required: true }); if (c == null) return; body.comment = c; }
      else if (a === 'approve') { const c = await askText('Approve', 'Optional comment'); if (c == null) return; body.comment = c || undefined; }
      else if (a === 'order') { const v = await orderForm(dk); if (!v) return; body = v; }
      await api(`/api/d/${dk}/m/${n.key}/${id}/actions/${a}`, { method: 'POST', body }); toast('Done', 'good'); route();
    } catch (e) { fail(e); }
  };
  const label = { submit: 'Submit', approve: 'Approve', reject: 'Reject', return: 'Return', cancel: 'Withdraw', order: 'Raise PO', receive: 'Mark received', acknowledge: 'I have read this' };
  const files = n.files ? h('div', { class: 'card pad stack' }, h('div', { class: 'row' }, h('h3', null, 'Attachments'), h('div', { class: 'spacer' }),
    r.can.edit || r.can.actions.includes('approve') ? h('label', { class: 'btn sm' }, icon('upload'), 'Upload', h('input', { type: 'file', hidden: true, accept: '.pdf,.png,.jpg,.jpeg,.webp,.csv,.docx,.xlsx', onchange: (e) => uploadFile(dk, n.key, id, e.target.files[0]) })) : null),
  r.files.length ? r.files.map((f) => h('div', { class: 'list-item' }, icon('file'), h('div', { style: { minWidth: 0 } }, h('div', { class: 't' }, f.name), h('div', { class: 'dim' }, `${Math.round(f.size / 1024)} KB · ${f.created_at}`)), h('div', { class: 'spacer' }),
    h('button', { class: 'btn sm ghost', onclick: () => downloadFile(f) }, icon('download')))) : h('div', { class: 'dim' }, 'No files attached')) : null;
  return h('div', { class: 'stack', style: { gap: '18px' } },
    h('div', { class: 'page-head', style: { marginBottom: 0 } }, h('a', { class: 'btn ghost icon', href: `#/d/${dk}/${n.key}`, 'aria-label': 'Back' }, icon('back')),
      h('div', { style: { minWidth: 0 } }, h('h1', null, titleOf(n, row)), h('div', { class: 'dim' }, `${n.label} · created ${row.created_at}`)), chip(row.status), h('div', { class: 'spacer' }),
      r.can.actions.map((a) => h('button', { class: `btn ${['approve', 'submit', 'acknowledge', 'receive'].includes(a) ? 'primary' : ['reject'].includes(a) ? 'danger' : ''}`, onclick: () => doAction(a) }, label[a] || human(a))),
      r.can.edit ? h('a', { class: 'btn', href: `#/d/${dk}/${n.key}/${id}/edit` }, icon('edit'), 'Edit') : null,
      r.can.archive ? h('button', { class: 'btn danger', onclick: async () => { if (await modal('Archive this record?', h('p', { class: 'muted' }, 'It will be hidden from lists. The audit history is kept.'), [{ label: 'Cancel', cls: 'ghost', value: () => null }, { label: 'Archive', cls: 'danger' }])) { try { await api(`/api/d/${dk}/m/${n.key}/${id}`, { method: 'DELETE' }); toast('Archived'); go(`#/d/${dk}/${n.key}`); } catch (e) { fail(e); } } } }, 'Archive') : null),
    h('div', { class: 'card pad kv' }, fields.map((f) => h('div', { class: f.type === 'longtext' ? 'wide' : '' }, h('div', { class: 'k' }, f.label), h('div', { class: 'v' }, fmt(f, row[f.name], r.labels))))),
    r.members ? h('div', { class: 'card pad' }, h('h3', null, 'Project members'), r.members.length ? r.members.map((m) => h('div', { class: 'list-item' }, h('div', { class: 'avatar' }, initials(m.name)), h('div', null, h('div', { class: 't' }, m.name), h('div', { class: 'dim' }, human(m.role || ''))))) : empty('No members yet'), h('p', { class: 'dim' }, 'Add people to a project from Team Allocation.')) : null,
    files,
    r.approvals.length ? h('div', { class: 'card pad stack' }, h('h3', null, 'History'), h('div', { class: 'timeline' }, r.approvals.map((a) => h('div', { class: 'ev' }, h('span', { class: 'dot' }), h('div', null, h('b', null, human(a.decision)), ` by ${a.actor} · `, h('span', { class: 'dim' }, a.at), a.comment ? h('div', { class: 'muted' }, a.comment) : null))))) : null);
}
async function orderForm(dk) {
  const vendors = await api(`/api/d/${dk}/m/vendors?status=active&limit=200`);
  const v = h('select', { class: 'input' }, vendors.rows.map((x) => h('option', { value: x.id }, x.name))); const po = h('input', { class: 'input' }); const amt = h('input', { class: 'input', type: 'number', min: 0, step: '0.01' });
  return modal('Raise purchase order', h('div', { class: 'stack' }, h('div', { class: 'field' }, h('label', null, 'Vendor'), v), h('div', { class: 'field' }, h('label', null, 'PO number'), po), h('div', { class: 'field' }, h('label', null, 'PO amount (₹)'), amt)),
    [{ label: 'Cancel', cls: 'ghost', value: () => null }, { label: 'Raise PO', cls: 'primary', value: () => ({ vendor_id: v.value, po_number: po.value, po_amount: amt.value }) }]);
}
async function uploadFile(dk, key, id, file) {
  if (!file) return; if (file.size > 5 * 1024 * 1024) return toast('Maximum file size is 5 MB', 'bad');
  const data = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(file); });
  try { await api(`/api/d/${dk}/m/${key}/${id}/files`, { method: 'POST', body: { name: file.name, mime: file.type, data } }); toast('Uploaded', 'good'); route(); } catch (e) { fail(e); }
}
async function downloadFile(f) {
  try { const r = await api(`/api/files/${f.id}`, { raw: true }); const url = URL.createObjectURL(await r.blob()); h('a', { href: url, download: f.name }).click(); setTimeout(() => URL.revokeObjectURL(url), 2000); } catch (e) { fail(e); }
}

// ---------------- create / edit form ----------------
async function viewForm(meta, n, id) {
  const dk = meta.domain.key; let row = {};
  if (id) row = (await api(`/api/d/${dk}/m/${n.key}/${id}`)).row;
  const refs = {};
  for (const f of n.fields.filter((x) => x.type === 'ref' && !x.computed)) {
    try { refs[f.ref] ||= (await api(`/api/d/${dk}/m/${f.ref}?limit=200`)).rows; } catch { refs[f.ref] = []; }
  }
  const showOwner = n.kind === 'personal' && ['t', 'a'].includes(n.level);
  const ownerOpts = n.level === 'a' ? meta.members : meta.members.filter((m) => m.id === meta.me.id || meta.team.includes(m.id));
  const refLabel = (x) => [x.code || x.doc_no, x.name || x.title || x.item].filter(Boolean).join(' · ') || `#${x.id}`;
  const control = (f) => {
    const v = row[f.name] ?? (id ? '' : f.default ?? (f.type === 'date' && ['date', 'entry_date', 'issue_date'].includes(f.name) ? new Date().toLocaleDateString('en-CA') : ''));
    const base = { class: 'input', name: f.name, id: `f_${f.name}`, required: f.required && f.type !== 'bool' };
    if (f.type === 'longtext') return h('textarea', { ...base, value: v });
    if (f.type === 'select') return h('select', base, f.required ? null : h('option', { value: '' }, '—'), f.options.map((o) => h('option', { value: o, selected: String(v) === o }, human(o))));
    if (f.type === 'user') return h('select', base, h('option', { value: '' }, '—'), meta.members.map((m) => h('option', { value: m.id, selected: Number(v) === m.id }, m.name)));
    if (f.type === 'ref') return h('select', base, h('option', { value: '' }, refs[f.ref].length ? '— select —' : '— none available —'), refs[f.ref].map((x) => h('option', { value: x.id, selected: Number(v) === x.id }, refLabel(x))));
    if (f.type === 'bool') return h('label', { class: 'check' }, h('input', { type: 'checkbox', name: f.name, checked: !!Number(v) }), f.label);
    const type = { number: 'number', money: 'number', date: 'date' }[f.type] || 'text';
    return h('input', { ...base, type, value: v, step: ['number', 'money'].includes(f.type) ? 'any' : null, min: f.min, max: f.max, pattern: f.pattern, placeholder: f.pattern ? 'HH:MM' : null });
  };
  const fields = n.fields.filter((f) => !f.computed && f.name !== 'owner_id');
  const err = h('div', { class: 'error-box', hidden: true });
  const save = async (submit) => {
    err.hidden = true; const fd = new FormData(frm); const body = {};
    for (const f of fields) body[f.name] = f.type === 'bool' ? fd.has(f.name) : fd.get(f.name);
    if (showOwner) body.owner_id = fd.get('owner_id');
    if (submit) body._submit = true;
    try {
      if (id) { await api(`/api/d/${dk}/m/${n.key}/${id}`, { method: 'PATCH', body }); if (submit) await api(`/api/d/${dk}/m/${n.key}/${id}/actions/submit`, { method: 'POST' }); toast('Saved', 'good'); go(`#/d/${dk}/${n.key}/${id}`); }
      else { const r = await api(`/api/d/${dk}/m/${n.key}`, { method: 'POST', body }); toast(submit || !n.draftable ? 'Saved' : 'Draft saved', 'good'); go(`#/d/${dk}/${n.key}/${r.id}`); }
    } catch (e) { err.textContent = e.message; err.hidden = false; err.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  };
  const frm = h('form', { class: 'card pad stack', onsubmit: (e) => { e.preventDefault(); save(!n.draftable); } }, err,
    h('div', { class: 'form-grid' },
      showOwner ? h('div', { class: 'field' }, h('label', { for: 'f_owner_id' }, n.fields.find((f) => f.name === 'owner_id')?.label || 'Person'), h('select', { class: 'input', name: 'owner_id', id: 'f_owner_id' }, ownerOpts.map((m) => h('option', { value: m.id, selected: (row.owner_id ?? meta.me.id) === m.id }, m.name)))) : null,
      fields.map((f) => f.type === 'bool' ? h('div', { class: 'field' }, h('label', null, ' '), control(f)) : h('div', { class: `field${f.type === 'longtext' ? ' wide' : ''}` }, h('label', { for: `f_${f.name}` }, f.label, f.required ? h('span', { class: 'req' }, ' *') : null), control(f)))),
    h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, h('a', { class: 'btn ghost', href: id ? `#/d/${dk}/${n.key}/${id}` : `#/d/${dk}/${n.key}` }, 'Cancel'),
      n.draftable ? [h('button', { class: 'btn', type: 'submit' }, 'Save draft'), h('button', { class: 'btn primary', type: 'button', onclick: () => frm.reportValidity() && save(true) }, 'Save & submit')]
        : h('button', { class: 'btn primary', type: 'submit' }, id ? 'Save changes' : n.approval ? 'Submit' : 'Create')));
  return h('div', null, h('div', { class: 'page-head' }, h('a', { class: 'btn ghost icon', href: `#/d/${dk}/${n.key}`, 'aria-label': 'Back' }, icon('back')), h('h1', null, `${id ? 'Edit' : 'New'} · ${n.label}`)), frm);
}

// ---------------- people ----------------
async function viewPeople(meta) {
  const dk = meta.domain.key; let r = await api(`/api/d/${dk}/people`); let mode = 'list';
  const box = h('div');
  const draw = () => {
    if (!r.rows.length) return box.replaceChildren(h('div', { class: 'card' }, empty('No people yet', 'users')));
    if (mode === 'org') {
      const byMgr = {}; r.rows.forEach((p) => (byMgr[p.manager_id || 0] ||= []).push(p));
      const ids = new Set(r.rows.map((p) => p.id));
      const tree = (pid) => h('ul', null, (byMgr[pid] || []).map((p) => h('li', null, h('span', { class: 'node' }, h('span', { class: 'avatar' }, initials(p.name)), h('span', null, h('b', null, p.name), h('div', { class: 'dim' }, p.designation || p.role_label || ''))), tree(p.id))));
      const roots = r.rows.filter((p) => !p.manager_id || !ids.has(p.manager_id)); byMgr.__roots = roots;
      return box.replaceChildren(h('div', { class: 'card pad org' }, h('ul', null, roots.map((p) => h('li', null, h('span', { class: 'node' }, h('span', { class: 'avatar' }, initials(p.name)), h('span', null, h('b', null, p.name), h('div', { class: 'dim' }, p.designation || p.role_label || ''))), tree(p.id))))));
    }
    box.replaceChildren(h('div', { class: 'card table-wrap' }, h('table', { class: 't cards' }, h('thead', null, h('tr', null, ['Name', 'Designation', 'Department', 'Reports to', 'Role', ''].map((c) => h('th', null, c)))),
      h('tbody', null, r.rows.map((p) => h('tr', null, h('td', null, h('div', { class: 'row' }, h('span', { class: 'avatar' }, initials(p.name)), h('div', null, h('div', null, p.name), h('div', { class: 'dim' }, p.email)))),
        h('td', { 'data-l': 'Designation' }, p.designation || '—'), h('td', { 'data-l': 'Department' }, p.department || '—'), h('td', { 'data-l': 'Reports to' }, p.manager || '—'),
        h('td', { 'data-l': 'Role' }, h('span', { class: 'chip accent' }, p.role_label || '—'), p.active === 0 ? h('span', { class: 'chip bad' }, 'offboarded') : null),
        h('td', null, r.can.edit && p.id !== meta.me.id ? h('button', { class: 'btn sm', onclick: () => editPerson(p) }, 'Edit') : null)))))));
  };
  const editPerson = async (p) => {
    const role = h('select', { class: 'input' }, r.roles.map((x) => h('option', { value: x.key, selected: x.key === p.role }, x.label)));
    const mgr = h('select', { class: 'input' }, h('option', { value: '' }, '— none —'), r.rows.filter((x) => x.id !== p.id).map((x) => h('option', { value: x.id, selected: x.id === p.manager_id }, x.name)));
    const dep = h('input', { class: 'input', value: p.department || '' }); const des = h('input', { class: 'input', value: p.designation || '' });
    const act = h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: p.active !== 0 }), 'Active in this domain (untick to offboard — history is kept)');
    const ok = await modal(`Edit ${p.name}`, h('div', { class: 'stack' }, h('div', { class: 'field' }, h('label', null, 'Role'), role), h('div', { class: 'field' }, h('label', null, 'Reports to'), mgr),
      h('div', { class: 'field' }, h('label', null, 'Department'), dep), h('div', { class: 'field' }, h('label', null, 'Designation'), des), act), [{ label: 'Cancel', cls: 'ghost', value: () => null }, { label: 'Save', cls: 'primary' }]);
    if (!ok) return;
    const body = { department: dep.value, designation: des.value, manager_id: mgr.value || null, active: act.querySelector('input').checked };
    if (role.value !== p.role) body.role = role.value;
    try { await api(`/api/d/${dk}/people/${p.id}`, { method: 'PATCH', body }); toast('Updated', 'good'); r = await api(`/api/d/${dk}/people?include_inactive=1`); draw(); } catch (e) { fail(e); }
  };
  const invite = async () => {
    const f = { name: h('input', { class: 'input' }), email: h('input', { class: 'input', type: 'email' }), role: h('select', { class: 'input' }, r.roles.map((x) => h('option', { value: x.key }, x.label))),
      manager_id: h('select', { class: 'input' }, h('option', { value: '' }, '— none —'), r.rows.map((x) => h('option', { value: x.id }, x.name))), department: h('input', { class: 'input' }), designation: h('input', { class: 'input' }) };
    const v = await modal('Invite a person', h('div', { class: 'stack' }, Object.entries(f).map(([k, el]) => h('div', { class: 'field' }, h('label', null, human(k === 'manager_id' ? 'reports to' : k)), el))),
      [{ label: 'Cancel', cls: 'ghost', value: () => null }, { label: 'Send invite', cls: 'primary', value: () => Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])) }]);
    if (!v) return;
    try { const res = await api(`/api/d/${dk}/people/invite`, { method: 'POST', body: v }); inviteResult(res); } catch (e) { fail(e); }
  };
  draw();
  return h('div', null, h('div', { class: 'page-head' }, h('h1', null, 'People'), h('div', { class: 'spacer' }),
    h('div', { class: 'tabs', style: { margin: 0 } }, [['list', 'Directory'], ['org', 'Org chart']].map(([k, l]) => h('button', { class: `tab${mode === k ? ' on' : ''}`, onclick: (e) => { mode = k; e.target.parentNode.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t === e.target)); draw(); } }, l))),
    r.can.invite ? h('button', { class: 'btn primary', onclick: invite }, icon('plus'), 'Invite') : null), box);
}
function inviteResult(res) {
  const link = `${location.origin}${location.pathname}#/accept/${res.invite_token}`;
  modal('Invitation created', h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'An email has been queued (if an email provider is configured). You can also share this one-time link securely. It expires in 7 days.'),
    h('div', { class: 'secret' }, link), h('button', { class: 'btn', onclick: () => navigator.clipboard?.writeText(link).then(() => toast('Copied', 'good')) }, 'Copy link')));
}

// ---------------- analytics / reports ----------------
async function viewAnalytics(meta, n) {
  const r = await api(`/api/d/${meta.domain.key}/analytics`);
  return h('div', { class: 'stack', style: { gap: '18px' } }, h('div', { class: 'page-head', style: { marginBottom: 0 } }, h('h1', null, n.label), h('span', { class: 'chip accent' }, r.scope)),
    h('div', { class: 'grid-2' }, r.charts.map(barChart)),
    r.tables.map((t) => h('div', { class: 'card' }, h('div', { class: 'pad', style: { paddingBottom: 0 } }, h('h3', null, t.title)), t.rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 't cards' }, h('thead', null, h('tr', null, t.columns.map((c) => h('th', null, c)))),
      h('tbody', null, t.rows.map((row) => h('tr', null, row.map((v, i) => h('td', { 'data-l': t.columns[i] }, v))))))) : empty('Nothing to report'))));
}
async function viewSettings(meta) {
  const s = await api(`/api/d/${meta.domain.key}/settings`);
  return h('div', { class: 'stack' }, h('h1', null, 'Settings'), h('div', { class: 'card pad kv' }, h('div', null, h('div', { class: 'k' }, 'Daily closing time'), h('div', { class: 'v' }, `${s.closing_time} (${s.timezone})`)),
    h('div', null, h('div', { class: 'k' }, 'Your role'), h('div', { class: 'v' }, meta.role.label))),
  h('div', { class: 'card pad' }, h('h3', null, 'Email routing'), s.email_rules.map((e) => h('div', { class: 'list-item' }, h('div', null, h('div', { class: 't' }, human(e.event)), h('div', { class: 'dim' }, [e.recipient_roles && `roles: ${human(e.recipient_roles)}`, e.include_manager && 'reporting manager', e.include_founder && 'Founder'].filter(Boolean).join(' · ') || '—')), h('div', { class: 'spacer' }), chip(e.enabled ? 'active' : 'draft')))),
  h('p', { class: 'dim' }, s.note));
}

// ---------------- profile ----------------
async function viewStandalone(title, fn) {
  $app.replaceChildren(topbar(h('div', { class: 'row' }, h('a', { class: 'btn ghost icon', href: '#/', 'aria-label': 'Back' }, icon('back')), h('b', null, title))), h('main', { class: 'select-wrap' }, skeleton()));
  $app.querySelector('main').replaceChildren(await fn());
}
async function viewProfile() {
  const me = await api('/api/me'); const sessions = await api('/api/me/sessions'); const tickets = await api('/api/support');
  const pw = form(async (fd) => { if (fd.get('next') !== fd.get('confirm')) throw new Error('Passwords do not match'); await api('/api/me/password', { method: 'POST', body: { current: fd.get('current'), next: fd.get('next') } }); toast('Password changed. Other devices were signed out.', 'good'); },
    inputField('Current password', { name: 'current', type: 'password', autocomplete: 'current-password', required: true }), inputField('New password', { name: 'next', type: 'password', autocomplete: 'new-password', required: true }),
    inputField('Confirm new password', { name: 'confirm', type: 'password', required: true }), h('button', { class: 'btn primary', type: 'submit' }, 'Change password'));
  const mfaBox = h('div', { class: 'stack' }, me.is_founder ? h('p', { class: 'muted' }, 'Founder MFA is always on and managed by the secure setup procedure.') : me.mfa_enabled ? h('span', { class: 'chip good' }, 'Two-step verification is on')
    : h('button', { class: 'btn', onclick: async () => {
      try { const s = await api('/api/me/mfa/setup', { method: 'POST' }); const code = h('input', { class: 'input', inputmode: 'numeric', maxlength: 6 });
        const ok = await modal('Turn on two-step verification', h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'In Google or Microsoft Authenticator choose “Enter a setup key” and type:'), h('div', { class: 'secret' }, s.secret), h('div', { class: 'field' }, h('label', null, '6-digit code'), code)),
          [{ label: 'Cancel', cls: 'ghost', value: () => null }, { label: 'Enable', cls: 'primary', value: () => code.value }]);
        if (ok) { await api('/api/me/mfa/enable', { method: 'POST', body: { code: ok } }); toast('Two-step verification enabled', 'good'); route(); } } catch (e) { fail(e); }
    } }, icon('key'), 'Turn on two-step verification'));
  const sup = form(async (fd) => { await api('/api/support', { method: 'POST', body: { subject: fd.get('subject'), body: fd.get('body') } }); toast('Request sent', 'good'); route(); },
    inputField('Subject', { name: 'subject', required: true }), h('div', { class: 'field' }, h('label', null, 'Message'), h('textarea', { class: 'input', name: 'body', required: true })), h('button', { class: 'btn', type: 'submit' }, 'Send to support'));
  return h('div', { class: 'stack', style: { gap: '18px' } },
    h('div', { class: 'card pad row' }, h('div', { class: 'avatar', style: { width: '56px', height: '56px', fontSize: '18px' } }, initials(me.name)), h('div', null, h('h2', null, me.name), h('div', { class: 'muted' }, me.email),
      h('div', { class: 'row wrap', style: { marginTop: '8px' } }, me.is_founder ? h('span', { class: 'chip accent' }, 'Founder') : null, me.memberships.map((m) => h('span', { class: 'chip' }, `${m.domain} · ${m.role_label}`))))),
    h('div', { class: 'card pad row wrap' }, h('h3', null, 'Appearance'), h('div', { class: 'spacer' }),
      h('div', { class: 'tabs', style: { margin: 0 } }, [['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => h('button', { class: `tab${curTheme() === k ? ' on' : ''}`, onclick: (e) => { setTheme(k); e.target.parentNode.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t === e.target)); } }, l)))),
    me.leave.length ? h('div', { class: 'card pad' }, h('h3', null, 'Leave balance (this year)'), h('div', { class: 'row wrap', style: { marginTop: '10px' } }, me.leave.map((l) => h('span', { class: 'chip info' }, `${human(l.leave_type)}: ${l.allotted - l.used} / ${l.allotted}`)))) : null,
    h('div', { class: 'grid-2' }, h('div', { class: 'card pad stack' }, h('h3', null, 'Password'), pw), h('div', { class: 'card pad stack' }, h('h3', null, 'Two-step verification'), mfaBox, h('h3', { style: { marginTop: '12px' } }, 'Signed-in devices'),
      sessions.map((s) => h('div', { class: 'list-item' }, h('div', null, h('div', { class: 't' }, (s.user_agent || 'Device').slice(0, 48)), h('div', { class: 'dim' }, `last active ${new Date(s.last_seen).toLocaleString('en-IN')}`)), h('div', { class: 'spacer' }),
        s.current ? h('span', { class: 'chip good' }, 'this device') : h('button', { class: 'btn sm', onclick: async () => { await api(`/api/me/sessions/${s.id}`, { method: 'DELETE' }); toast('Signed out that device'); route(); } }, 'Sign out'))))),
    h('div', { class: 'grid-2' }, h('div', { class: 'card pad stack' }, h('h3', null, 'Help & support'), sup), h('div', { class: 'card pad' }, h('h3', null, 'My requests'), tickets.length ? tickets.map((t) => h('div', { class: 'list-item' }, h('div', { class: 't' }, t.subject), h('div', { class: 'spacer' }), chip(t.status))) : empty('No requests'))));
}

async function viewNotifications() {
  await viewStandalone('Notifications', async () => {
    const list = await api('/api/notifications');
    return h('div', { class: 'stack' }, h('div', { class: 'row' }, h('h1', null, 'Notifications'), h('div', { class: 'spacer' }), h('button', { class: 'btn', onclick: async () => { await api('/api/notifications/read', { method: 'POST', body: {} }); route(); } }, 'Mark all read')),
      h('div', { class: 'card pad' }, list.length ? list.map((n) => h('a', { class: 'list-item', href: n.link || '#/', onclick: () => api('/api/notifications/read', { method: 'POST', body: { id: n.id } }).catch(() => {}) },
        n.read_at ? null : h('span', { class: 'dot' }), h('div', null, h('div', { class: 't' }, n.title), h('div', { class: 'dim' }, [n.body, n.domain, n.created_at].filter(Boolean).join(' · '))))) : empty('You are all caught up', 'bell')));
  });
}

// ---------------- Founder's Corner ----------------
const FTABS = [['overview', 'Overview'], ['people', 'People & Roles'], ['invites', 'Invitations'], ['domains', 'Domains & Features'], ['audit', 'Audit'], ['email', 'Email & Reports'], ['health', 'System Health'], ['settings', 'Settings']];
async function viewFounder(tab) {
  $app.replaceChildren(h('div', { class: 'founder-shell' }, topbar(h('div', { class: 'row' }, h('a', { class: 'btn ghost icon', href: '#/', 'aria-label': 'Back to domains' }, icon('back')), h('div', { class: 'crest', style: { color: 'var(--gold)' } }, icon('crown')),
    h('div', null, h('div', { style: { fontWeight: 800, letterSpacing: '.18em', fontSize: '13px', color: 'var(--gold)' } }, 'FOUNDER’S CORNER'), h('div', { class: 'dim' }, 'Global Command Center')))),
  h('main', { class: 'select-wrap', style: { maxWidth: '1240px' } }, h('div', { class: 'tabs' }, FTABS.map(([k, l]) => h('a', { class: `tab${k === tab ? ' on' : ''}`, href: `#/founder/${k}`, style: { display: 'grid', placeItems: 'center' } }, l))), h('div', { id: 'fc' }, skeleton()))));
  const box = document.getElementById('fc');
  try { box.replaceChildren(await ({ overview: fOverview, people: fPeople, invites: fInvites, domains: fDomains, audit: fAudit, email: fEmail, health: fHealth, settings: fSettings })[tab]()); }
  catch (e) { box.replaceChildren(h('div', { class: 'card pad' }, h('h2', null, 'Unavailable'), h('p', { class: 'muted' }, e.message))); }
}
const tbl = (cols, rows) => rows.length ? h('div', { class: 'card table-wrap' }, h('table', { class: 't cards' }, h('thead', null, h('tr', null, cols.map((c) => h('th', null, c)))), h('tbody', null, rows.map((r) => h('tr', null, r.map((v, i) => h('td', { 'data-l': cols[i] }, v)))))))
  : h('div', { class: 'card' }, empty('Nothing yet'));

async function fOverview() {
  const o = await api('/api/founder/overview');
  const k = (l, v, tone = '') => h('div', { class: `card kpi ${tone}` }, h('div', { class: 'l' }, l), h('div', { class: 'v' }, v));
  return h('div', { class: 'stack', style: { gap: '18px' } },
    h('div', { class: 'kpis' }, k('People', o.users), k('Active sessions', o.sessions_active), k('Pending invitations', o.invites_pending), k('Failed logins (24h)', o.failed_logins_24h, o.failed_logins_24h ? 'warn' : 'good'),
      k('Access denied (24h)', o.denied_24h, o.denied_24h ? 'warn' : 'good'), k('Database', o.health.database, o.health.database === 'ok' ? 'good' : 'bad')),
    h('div', { class: 'domain-grid', style: { marginTop: 0 } }, o.domains.map((d) => h('a', { class: `card domain-card${d.active ? '' : ' locked'}`, href: d.active ? `#/d/${d.key}` : '#/founder/domains', style: { '--accent': d.accent, minHeight: '120px', cursor: 'pointer' } },
      h('div', { class: 'name' }, d.name), h('div', { class: 'row' }, h('span', { class: 'chip accent' }, `${d.members} members`), chip(d.active ? 'active' : 'not activated'))))),
    h('div', { class: 'grid-2' }, h('div', { class: 'card pad' }, h('h3', null, 'Leadership'), o.leadership.length ? o.leadership.map((l) => h('div', { class: 'list-item' }, h('div', { class: 'avatar' }, initials(l.name)), h('div', null, h('div', { class: 't' }, l.name), h('div', { class: 'dim' }, `${l.domain} · ${l.role_label}`)))) : empty('No leadership appointed')),
      h('div', { class: 'card pad' }, h('h3', null, 'Recent activity'), o.recent.map((a) => h('div', { class: 'list-item' }, h('div', { style: { minWidth: 0 } }, h('div', { class: 't mono' }, a.action), h('div', { class: 'dim' }, `${a.actor || 'system'} · ${a.domain || 'global'} · ${new Date(a.at).toLocaleString('en-IN')}`)), h('div', { class: 'spacer' }), a.result !== 'ok' ? chip(a.result) : null)))));
}

async function fPeople() {
  const r = await api('/api/founder/users');
  const act = async (u, what) => {
    try {
      if (what === 'membership') {
        const dom = h('select', { class: 'input' }, Object.keys(r.roles).map((d) => h('option', { value: d }, d)));
        const role = h('select', { class: 'input' }); const fill = () => role.replaceChildren(...r.roles[dom.value].filter((x) => !x.disabled).map((x) => h('option', { value: x.key }, x.label))); dom.onchange = fill; fill();
        const mgr = h('select', { class: 'input' }, h('option', { value: '' }, '— none —'), r.rows.filter((x) => x.id !== u.id && !x.is_founder).map((x) => h('option', { value: x.id }, x.name)));
        const v = await modal(`Domain role for ${u.name}`, h('div', { class: 'stack' }, h('div', { class: 'field' }, h('label', null, 'Domain'), dom), h('div', { class: 'field' }, h('label', null, 'Role'), role), h('div', { class: 'field' }, h('label', null, 'Reports to'), mgr)),
          [{ label: 'Cancel', cls: 'ghost', value: () => null }, { label: 'Save', cls: 'primary', value: () => ({ user_id: u.id, domain: dom.value, role: role.value, manager_id: mgr.value || null }) }]);
        if (!v) return; await api('/api/founder/memberships', { method: 'POST', body: v });
      } else if (what === 'revoke') { const x = await api(`/api/founder/users/${u.id}/revoke-sessions`, { method: 'POST' }); toast(`${x.revoked} session(s) signed out`); return; }
      else { if (!(await modal(`${human(what)} ${u.name}?`, h('p', { class: 'muted' }, what === 'active' ? 'They will be able to sign in again.' : 'All their sessions end immediately. Records and audit history are kept.'), [{ label: 'Cancel', cls: 'ghost', value: () => null }, { label: 'Confirm', cls: what === 'active' ? 'primary' : 'danger' }]))) return;
        await api(`/api/founder/users/${u.id}/status`, { method: 'POST', body: { status: what } }); }
      toast('Saved', 'good'); route();
    } catch (e) { fail(e); }
  };
  const removeMem = async (u, m) => { try { if (await modal(`Remove ${u.name} from ${m.domain}?`, h('p', { class: 'muted' }, 'Their records stay; access to this domain ends.'), [{ label: 'Cancel', cls: 'ghost', value: () => null }, { label: 'Remove', cls: 'danger' }])) { await api('/api/founder/memberships/remove', { method: 'POST', body: { user_id: u.id, domain: m.domain } }); toast('Removed'); route(); } } catch (e) { fail(e); } };
  return h('div', { class: 'stack' }, h('div', { class: 'row' }, h('h2', null, 'People & roles'), h('div', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => founderInvite(r) }, icon('plus'), 'Invite person')),
    tbl(['Person', 'Domains & roles', 'Status', 'MFA', ''], r.rows.map((u) => [
      h('div', null, h('b', null, u.name), u.is_founder ? h('span', { class: 'chip accent', style: { marginLeft: '8px' } }, 'Founder') : null, h('div', { class: 'dim' }, u.email)),
      h('div', { class: 'row wrap' }, u.is_founder ? h('span', { class: 'dim' }, 'Global') : u.memberships.filter((m) => m.active).map((m) => h('span', { class: 'chip' }, `${m.domain} · ${m.role_label}`, h('button', { class: 'btn ghost sm icon', style: { height: '20px', width: '20px' }, 'aria-label': 'Remove', onclick: () => removeMem(u, m) }, icon('x'))))),
      chip(u.status), u.mfa_enabled ? chip('active') : h('span', { class: 'dim' }, 'off'),
      u.is_founder ? h('span', { class: 'dim' }, 'Protected') : h('div', { class: 'row wrap' }, h('button', { class: 'btn sm', onclick: () => act(u, 'membership') }, 'Set role'), h('button', { class: 'btn sm', onclick: () => act(u, 'revoke') }, 'Sign out'),
        u.status === 'active' ? h('button', { class: 'btn sm danger', onclick: () => act(u, 'suspended') }, 'Suspend') : h('button', { class: 'btn sm', onclick: () => act(u, 'active') }, 'Reactivate'))])));
}
async function founderInvite(r) {
  const dom = h('select', { class: 'input' }, Object.keys(r.roles).map((d) => h('option', { value: d }, d)));
  const role = h('select', { class: 'input' }); const fill = () => role.replaceChildren(...r.roles[dom.value].filter((x) => !x.disabled).map((x) => h('option', { value: x.key }, x.label))); dom.onchange = fill; fill();
  const name = h('input', { class: 'input' }), email = h('input', { class: 'input', type: 'email' }), des = h('input', { class: 'input' });
  const v = await modal('Invite person', h('div', { class: 'stack' }, h('div', { class: 'field' }, h('label', null, 'Full name'), name), h('div', { class: 'field' }, h('label', null, 'Email'), email), h('div', { class: 'field' }, h('label', null, 'Domain'), dom), h('div', { class: 'field' }, h('label', null, 'Role'), role), h('div', { class: 'field' }, h('label', null, 'Designation'), des)),
    [{ label: 'Cancel', cls: 'ghost', value: () => null }, { label: 'Create invitation', cls: 'primary', value: () => ({ name: name.value, email: email.value, domain: dom.value, role: role.value, designation: des.value }) }]);
  if (!v) return;
  try { inviteResult(await api('/api/founder/invite', { method: 'POST', body: v })); } catch (e) { fail(e); }
}
async function fInvites() {
  const list = await api('/api/founder/invitations');
  return h('div', { class: 'stack' }, h('h2', null, 'Invitations'), tbl(['Person', 'Domain · role', 'Invited by', 'Status', ''], list.map((i) => [h('div', null, h('b', null, i.name), h('div', { class: 'dim' }, i.email)), `${i.domain} · ${human(i.role)}`, i.invited_by,
    chip(i.accepted_at ? 'accepted' : i.revoked ? 'cancelled' : Date.parse(i.expires_at) < Date.now() ? 'expired' : 'open'),
    !i.accepted_at && !i.revoked ? h('button', { class: 'btn sm danger', onclick: async () => { await api(`/api/founder/invitations/${i.id}/revoke`, { method: 'POST' }); route(); } }, 'Revoke') : null])));
}
async function fDomains() {
  const list = await api('/api/founder/domains');
  return h('div', { class: 'stack' }, list.map((d) => h('div', { class: 'card pad stack', style: { '--accent': d.accent } },
    h('div', { class: 'row' }, h('div', { class: 'dicon', style: { color: d.accent } }, icon(d.icon)), h('div', null, h('h2', null, d.name), h('div', { class: 'muted' }, d.tagline)), h('div', { class: 'spacer' }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!d.active, onchange: async (e) => { try { await api(`/api/founder/domains/${d.key}`, { method: 'POST', body: { active: e.target.checked } }); toast(`${d.name} ${e.target.checked ? 'activated' : 'deactivated'}`, 'good'); S.metas = {}; } catch (x) { e.target.checked = !e.target.checked; fail(x); } } }), 'Active')),
    d.modules ? h('div', { class: 'row wrap' }, d.flags.map((f) => h('label', { class: 'chip', style: { cursor: 'pointer' } }, h('input', { type: 'checkbox', checked: !!f.enabled, style: { accentColor: d.accent }, onchange: async (e) => { try { await api('/api/founder/flags', { method: 'POST', body: { domain: d.key, module: f.module, enabled: e.target.checked } }); S.metas = {}; } catch (x) { e.target.checked = !e.target.checked; fail(x); } } }), f.label)))
      : h('p', { class: 'dim' }, 'Future-ready: architecture, access boundary and activation switch are in place. Modules will be built once business requirements are defined.'))));
}
async function fAudit() {
  const q = { action: '', domain: '', result: '' }; const box = h('div');
  const load = async () => { const rows = await api(`/api/founder/audit?${new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([, v]) => v)))}`);
    box.replaceChildren(tbl(['Time', 'Actor', 'Action', 'Domain', 'Resource', 'Result', 'IP'], rows.map((a) => [new Date(a.at).toLocaleString('en-IN'), a.actor || 'system', h('span', { class: 'mono' }, a.action), a.domain || '—', [a.resource, a.resource_id].filter(Boolean).join(' #') || '—', a.result === 'ok' ? h('span', { class: 'dim' }, 'ok') : chip(a.result), h('span', { class: 'mono' }, a.ip || '')]))); };
  await load();
  return h('div', { class: 'stack' }, h('div', { class: 'row' }, h('h2', null, 'Audit trail'), h('span', { class: 'chip' }, 'append-only')),
    h('div', { class: 'toolbar' }, h('input', { class: 'input', placeholder: 'Action contains…', oninput: (e) => { q.action = e.target.value; } }),
      h('select', { class: 'input', onchange: (e) => { q.domain = e.target.value; } }, h('option', { value: '' }, 'All domains'), ['entraiot', 'entrabuild', 'entrafood', 'entracore'].map((d) => h('option', { value: d }, d))),
      h('select', { class: 'input', onchange: (e) => { q.result = e.target.value; } }, h('option', { value: '' }, 'All results'), ['ok', 'denied', 'error'].map((d) => h('option', { value: d }, d))), h('button', { class: 'btn', onclick: () => load().catch(fail) }, icon('search'), 'Filter')), box);
}
async function fEmail() {
  const r = await api('/api/founder/email');
  const ruleRow = (x) => {
    const roles = h('input', { class: 'input', value: x.recipient_roles, style: { minWidth: '160px' } }); const mgr = h('input', { type: 'checkbox', checked: !!x.include_manager }); const fdr = h('input', { type: 'checkbox', checked: !!x.include_founder }); const en = h('input', { type: 'checkbox', checked: !!x.enabled });
    return [x.domain, human(x.event), roles, h('label', { class: 'check' }, mgr, 'manager'), h('label', { class: 'check' }, fdr, 'founder'), h('label', { class: 'check' }, en, 'on'),
      h('button', { class: 'btn sm', onclick: async () => { try { await api('/api/founder/email-rules', { method: 'POST', body: { domain: x.domain, event: x.event, recipient_roles: roles.value, include_manager: mgr.checked, include_founder: fdr.checked, enabled: en.checked } }); toast('Rule saved', 'good'); } catch (e) { fail(e); } } }, 'Save')];
  };
  const run = (d) => async () => { try { const x = await api('/api/founder/jobs/closing', { method: 'POST', body: { domain: d } }); toast(x.status === 'already_ran' ? `Already ran today for ${d}` : `Closing run: ${JSON.stringify(x).slice(0, 120)}`, 'good'); route(); } catch (e) { fail(e); } };
  return h('div', { class: 'stack' }, h('div', { class: 'row wrap' }, h('h2', null, 'Email routing & daily closing'), h('div', { class: 'spacer' }), chip(r.provider === 'not configured' ? 'not_configured' : 'active'), h('span', { class: 'dim' }, `Provider: ${r.provider}`),
    h('button', { class: 'btn', onclick: run('entraiot') }, 'Run Entraiot closing now'), h('button', { class: 'btn', onclick: run('entrabuild') }, 'Run Entrabuild closing now')),
  h('p', { class: 'dim' }, 'Recipient roles are role keys, comma separated (e.g. ceo,manager). Recipients are never hard-coded; the closing run is idempotent per domain per day.'),
  tbl(['Domain', 'Event', 'Recipient roles', '', '', '', ''], r.rules.map(ruleRow)), h('h2', null, 'Delivery history'),
  tbl(['Created', 'Event', 'To', 'Subject', 'Status', 'Attempts'], r.outbox.map((m) => [m.created_at, human(m.event), m.to_email, m.subject, chip(m.status), m.attempts])));
}
async function fHealth() {
  const x = await api('/api/founder/health'); const mb = (b) => `${(b / 1048576).toFixed(2)} MB`;
  const item = (l, v, tone) => h('div', { class: `card kpi ${tone || ''}` }, h('div', { class: 'l' }, l), h('div', { class: 'v small' }, v));
  return h('div', { class: 'stack' }, h('div', { class: 'kpis' }, item('Backend', `${x.backend} · ${Math.round(x.uptime_s / 60)} min`, 'good'), item('Database', `${x.database} · ${mb(x.db_bytes)}`, x.database === 'ok' ? 'good' : 'bad'),
    item('File storage', mb(x.uploads_bytes)), item('Email', x.email_provider, x.email_provider === 'not configured' ? 'warn' : 'good'), item('Push', x.push_provider, 'warn'), item('Last backup', x.last_backup, x.last_backup.startsWith('never') ? 'warn' : 'good'),
    item('Server errors (24h)', x.errors_24h, x.errors_24h ? 'bad' : 'good'), item('Runtime', x.node)),
  h('h2', null, 'Background jobs'), tbl(['Job', 'Domain', 'Date', 'Finished', 'Result'], x.jobs.map((j) => [j.job, j.domain, j.run_date, j.finished_at || '—', h('span', { class: 'mono' }, (j.result || '').slice(0, 140))])),
  h('h2', null, 'Email queue'), h('div', { class: 'row wrap' }, x.email.map((e) => h('span', { class: `chip ${toneOf(e.status)}` }, `${human(e.status)}: ${e.n}`))));
}
async function fSettings() {
  const s = await api('/api/founder/settings');
  const inputs = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === 'leave.allotment' ? h('textarea', { class: 'input mono', value: v }) : h('input', { class: 'input', value: v })]));
  return h('div', { class: 'stack' }, h('h2', null, 'Global settings'), h('div', { class: 'card pad form-grid' }, Object.entries(inputs).map(([k, el]) => h('div', { class: `field${k === 'leave.allotment' ? ' wide' : ''}` }, h('label', null, k), el))),
    h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn primary', onclick: async () => { try { await api('/api/founder/settings', { method: 'POST', body: Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value])) }); toast('Settings saved', 'good'); } catch (e) { fail(e); } } }, 'Save settings')),
    h('p', { class: 'dim' }, 'workweek: 0=Sun … 6=Sat. Changes to closing time apply from the next scheduler tick.'));
}

// ---------------- boot ----------------
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !API) navigator.serviceWorker.register('sw.js').catch(() => {});
let lastMobile = isMobile(); addEventListener('resize', () => { if (isMobile() !== lastMobile) { lastMobile = isMobile(); route(); } });
route();
