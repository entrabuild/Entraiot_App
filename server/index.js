// Entraiot API + web server. Zero dependencies: Node 22+ only.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const DB = require('./db');
const A = require('./auth');
const R = require('./records');
const V = require('./views');
const F = require('./founder');
const J = require('./jobs');
const { HttpError, audit } = require('./perms');

const WEB = path.join(__dirname, '..', 'web');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain' };
const ORIGINS = new Set(['capacitor://localhost', 'https://localhost', 'http://localhost', ...(process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)]);

// [method, pattern, handler(ctx, params, body, query), {public, pendingMfa, raw}]
const routes = [
  ['GET', '/api/health', () => ({ ok: true, service: 'entraiot', time: new Date().toISOString() }), { public: true }],
  ['POST', '/api/auth/login', (c, p, b) => A.login(c, b), { public: true }],
  ['POST', '/api/auth/mfa', (c, p, b) => A.verifyMfa(c, b), { pendingMfa: true }],
  ['POST', '/api/auth/stepup', (c, p, b) => A.stepUp(c, b)],
  ['POST', '/api/auth/logout', (c) => A.logout(c), { pendingMfa: true }],
  ['POST', '/api/auth/reset-request', (c, p, b) => A.requestReset(c, b), { public: true }],
  ['POST', '/api/auth/reset', (c, p, b) => A.doReset(c, b), { public: true }],
  ['GET', '/api/auth/invite/:token', (c, p) => A.inviteInfo(c, p.token), { public: true }],
  ['POST', '/api/auth/accept', (c, p, b) => A.acceptInvite(c, b), { public: true }],

  ['GET', '/api/me', (c) => V.me(c)],
  ['POST', '/api/me/password', (c, p, b) => A.changePassword(c, b)],
  ['POST', '/api/me/mfa/setup', (c) => A.mfaSetup(c)],
  ['POST', '/api/me/mfa/enable', (c, p, b) => A.mfaEnable(c, b)],
  ['GET', '/api/me/sessions', (c) => A.listSessions(c)],
  ['DELETE', '/api/me/sessions/:id', (c, p) => A.revokeSession(c, p.id)],
  ['GET', '/api/notifications', (c, p, b, q) => V.notifications(c, q)],
  ['POST', '/api/notifications/read', (c, p, b) => V.readNotifications(c, b)],
  ['GET', '/api/support', (c) => V.mySupport(c)],
  ['POST', '/api/support', (c, p, b) => V.support(c, b)],
  ['GET', '/api/domains', (c) => V.domains(c)],

  ['GET', '/api/d/:domain/meta', (c, p) => V.meta(c, p.domain)],
  ['GET', '/api/d/:domain/dashboard', (c, p) => V.dashboard(c, p.domain)],
  ['GET', '/api/d/:domain/people', (c, p, b, q) => V.people(c, p.domain, q)],
  ['PATCH', '/api/d/:domain/people/:uid', (c, p, b) => V.updatePerson(c, p.domain, p.uid, b)],
  ['POST', '/api/d/:domain/people/invite', (c, p, b) => { require('./perms').requireDomain(c, p.domain); return A.createInvite(c, { ...b, domain: p.domain }); }],
  ['GET', '/api/d/:domain/analytics', (c, p) => V.analytics(c, p.domain)],
  ['GET', '/api/d/:domain/settings', (c, p) => V.domainSettings(c, p.domain)],
  ['GET', '/api/d/:domain/m/:mod/export.csv', (c, p, b, q) => ({ __csv: V.exportCsv(c, p.domain, p.mod, q), name: `${p.domain}-${p.mod}.csv` })],
  ['GET', '/api/d/:domain/m/:mod', (c, p, b, q) => R.list(c, p.domain, p.mod, q)],
  ['POST', '/api/d/:domain/m/:mod', (c, p, b) => R.create(c, p.domain, p.mod, b)],
  ['POST', '/api/d/:domain/m/:mod/actions/:act', (c, p, b) => R.action(c, p.domain, p.mod, null, p.act, b)],
  ['GET', '/api/d/:domain/m/:mod/:id', (c, p) => R.get(c, p.domain, p.mod, p.id)],
  ['PATCH', '/api/d/:domain/m/:mod/:id', (c, p, b) => R.patch(c, p.domain, p.mod, p.id, b)],
  ['DELETE', '/api/d/:domain/m/:mod/:id', (c, p) => R.archive(c, p.domain, p.mod, p.id)],
  ['POST', '/api/d/:domain/m/:mod/:id/actions/:act', (c, p, b) => R.action(c, p.domain, p.mod, p.id, p.act, b)],
  ['POST', '/api/d/:domain/m/:mod/:id/files', (c, p, b) => R.upload(c, p.domain, p.mod, p.id, b)],
  ['GET', '/api/files/:id', (c, p) => { const r = R.download(c, p.id); return { __file: r }; }],

  ['GET', '/api/founder/overview', (c) => F.overview(c)],
  ['GET', '/api/founder/health', (c) => F.health(c)],
  ['GET', '/api/founder/users', (c, p, b, q) => F.users(c, q)],
  ['POST', '/api/founder/invite', (c, p, b) => F.invite(c, b)],
  ['GET', '/api/founder/invitations', (c) => F.invitations(c)],
  ['POST', '/api/founder/invitations/:id/revoke', (c, p) => F.revokeInvite(c, p.id)],
  ['POST', '/api/founder/memberships', (c, p, b) => F.setMembership(c, b)],
  ['POST', '/api/founder/memberships/remove', (c, p, b) => F.removeMembership(c, b)],
  ['POST', '/api/founder/users/:id/status', (c, p, b) => F.setUserStatus(c, p.id, b)],
  ['POST', '/api/founder/users/:id/revoke-sessions', (c, p) => F.revokeUserSessions(c, p.id)],
  ['GET', '/api/founder/domains', (c) => F.domainsList(c)],
  ['POST', '/api/founder/domains/:key', (c, p, b) => F.setDomain(c, p.key, b)],
  ['POST', '/api/founder/flags', (c, p, b) => F.setFlag(c, b)],
  ['GET', '/api/founder/audit', (c, p, b, q) => F.auditLog(c, q)],
  ['GET', '/api/founder/email', (c) => F.emailRules(c)],
  ['POST', '/api/founder/email-rules', (c, p, b) => F.saveEmailRule(c, b)],
  ['GET', '/api/founder/settings', (c) => F.settings(c)],
  ['POST', '/api/founder/settings', (c, p, b) => F.saveSettings(c, b)],
  ['POST', '/api/founder/jobs/closing', (c, p, b) => F.runClosing(c, b)],
].map(([method, pattern, fn, opt = {}]) => {
  const keys = []; const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  return { method, re, keys, fn, opt };
});

function readBody(req, limit = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new HttpError(413, 'too_large', 'Request too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { const j = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(j && typeof j === 'object' ? j : {}); } catch { reject(new HttpError(400, 'bad_json', 'Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

function serveStatic(req, res) {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(WEB, p));
  if (!file.startsWith(WEB)) { res.writeHead(403).end(); return; }
  const target = fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(WEB, 'index.html');
  res.setHeader('Content-Type', MIME[path.extname(target)] || 'application/octet-stream');
  res.setHeader('Cache-Control', target.endsWith('index.html') || target.endsWith('sw.js') ? 'no-cache' : 'public, max-age=3600');
  fs.createReadStream(target).pipe(res);
}

function createServer(db) {
  return http.createServer(async (req, res) => {
    securityHeaders(res);
    const origin = req.headers.origin;
    if (origin && ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type'); res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
      return serveStatic(req, res);
    }
    const ctx = { db, headers: req.headers, ip: (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), ua: req.headers['user-agent'],
      cid: crypto.randomUUID(), cache: {}, path: url.pathname };
    res.setHeader('X-Correlation-Id', ctx.cid);
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
    try {
      const route = routes.find((r) => r.method === req.method && r.re.test(url.pathname));
      if (!route) throw new HttpError(404, 'not_found', 'Not found');
      const m = url.pathname.match(route.re); const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      A.authenticate(ctx);
      if (!route.opt.public) A.requireAuth(ctx, { allowPendingMfa: route.opt.pendingMfa });
      const body = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readBody(req) : {};
      const out = await route.fn(ctx, params, body, Object.fromEntries(url.searchParams));
      if (out?.__csv !== undefined) { res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${out.name}"` }); res.end(out.__csv); return; }
      if (out?.__file) { const f = out.__file.file; res.writeHead(200, { 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename="${f.name}"`, 'Content-Length': out.__file.buf.length }); res.end(out.__file.buf); return; }
      send(200, out ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, { error: { code: e.code, message: e.message } });
      console.error(`[${ctx.cid}]`, e);
      try { audit(ctx, 'server.error', { result: 'error', resource: url.pathname, detail: { message: String(e.message).slice(0, 300) } }); } catch {}
      send(500, { error: { code: 'server_error', message: 'Something went wrong. Reference: ' + ctx.cid } });
    }
  });
}

if (require.main === module) {
  const db = DB.open();
  require('./bootstrap').bootstrap(db);
  const port = Number(process.env.PORT || 8080);
  createServer(db).listen(port, () => console.log(`Entraiot running on http://localhost:${port}`));
  J.start(db);
}

module.exports = { createServer };
