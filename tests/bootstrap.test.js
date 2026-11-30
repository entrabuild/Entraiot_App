const test = require('node:test');
const assert = require('node:assert/strict');
const DB = require('../server/db');
const { bootstrap } = require('../server/bootstrap');
const C = require('../server/crypto');

const env = {
  FOUNDER_EMAIL: 'boss@entraiot.test', FOUNDER_NAME: 'Salvin Jones', FOUNDER_PASSWORD: 'Founder2026pass', FOUNDER_TOTP_SECRET: C.newTotpSecret(),
  BOOTSTRAP_TEAM: 'Shalini L|shalini@entraiot.test|entraiot:ceo,entrabuild:ceo;Balamurugan|bala@entraiot.test|entraiot:employee,entrabuild:developer', TEAM_PASSWORD: 'Team2026start',
};

test('bootstrap recreates Founder + team on an empty database, and does nothing the second time', () => {
  const db = DB.open(':memory:');
  assert.deepEqual(bootstrap(db, env), { founder: true, team: 2 });
  assert.deepEqual(bootstrap(db, env), { founder: false, team: 0 });
  const f = DB.one(db, 'SELECT * FROM users WHERE is_founder = 1');
  assert.equal(f.mfa_enabled, 1); assert.equal(f.mfa_secret, env.FOUNDER_TOTP_SECRET);
  const roles = DB.all(db, 'SELECT u.name, m.domain, m.role, m.manager_id FROM domain_memberships m JOIN users u ON u.id = m.user_id ORDER BY u.name, m.domain');
  assert.deepEqual(roles.map((r) => `${r.name}:${r.domain}:${r.role}`), ['Balamurugan:entrabuild:developer', 'Balamurugan:entraiot:employee', 'Shalini L:entrabuild:ceo', 'Shalini L:entraiot:ceo']);
  const shalini = DB.one(db, "SELECT id FROM users WHERE name = 'Shalini L'").id;
  assert.ok(roles.filter((r) => r.name === 'Balamurugan').every((r) => r.manager_id === shalini));
});

test('bootstrap refuses weak passwords and bad authenticator secrets', () => {
  const db = DB.open(':memory:');
  assert.equal(bootstrap(db, { ...env, FOUNDER_PASSWORD: 'short' }).founder, false);
  assert.equal(bootstrap(db, { ...env, FOUNDER_TOTP_SECRET: 'not-a-secret' }).founder, false);
  assert.equal(DB.one(db, 'SELECT COUNT(*) n FROM users').n, 0);
});
