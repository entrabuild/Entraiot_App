// Spins up a real server on a random port with a fresh demo database.
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'entraiot-test-'));
  process.env.ENTRAIOT_DB = path.join(dir, 'test.db');
  process.env.ENTRAIOT_UPLOADS = path.join(dir, 'uploads');
  const DB = require('../server/db');
  const { createServer } = require('../server/index');
  const { seedDemo } = require('./fixture-seed');
  const { totpNow } = require('../server/crypto');
  const db = DB.open(process.env.ENTRAIOT_DB);
  const seed = seedDemo(db, 'Testpass2026x');
  const server = createServer(db);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(token, method, url, body) {
    const r = await fetch(base + url, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, body: json };
  }
  const tokens = {};
  async function as(key) {
    if (tokens[key]) return tokens[key];
    const email = { founder: 'founder@entraiot.test', ceo: 'shalini@entraiot.test', hr: 'hr@entraiot.test', manager: 'manager@entraiot.test', employee: 'employee@entraiot.test',
      intern: 'intern@entraiot.test', intern2: 'intern2@entraiot.test', qa: 'qa@entraiot.test', accounts: 'accounts@entraiot.test' }[key];
    const r = await call(null, 'POST', '/api/auth/login', { email, password: 'Testpass2026x' });
    if (r.status !== 200) throw new Error(`login ${key}: ${JSON.stringify(r.body)}`);
    if (r.body.mfa_required) { const m = await call(r.body.token, 'POST', '/api/auth/mfa', { code: totpNow(seed.founderSecret) }); if (m.status !== 200) throw new Error('mfa failed'); }
    return (tokens[key] = r.body.token);
  }
  const api = async (key, method, url, body) => call(await as(key), method, url, body);
  const stepup = async () => call(await as('founder'), 'POST', '/api/auth/stepup', { code: totpNow(seed.founderSecret) });
  return { db, DB, seed, base, call, as, api, stepup, tokens, close: () => new Promise((r) => server.close(r)) };
}
module.exports = { boot };
