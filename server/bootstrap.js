// Development bootstrap for hosts WITHOUT persistent storage (e.g. Render free tier).
// On every start with an empty database it recreates the Founder and the team from environment variables.
//
//   FOUNDER_EMAIL, FOUNDER_NAME, FOUNDER_PASSWORD, FOUNDER_TOTP_SECRET   (secret keeps your authenticator working across resets)
//   BOOTSTRAP_TEAM = "Shalini L|shalini@entraiot.com|entraiot:ceo,entrabuild:ceo;Balamurugan|bala@entraiot.com|entraiot:employee,entrabuild:developer"
//   TEAM_PASSWORD  = first-login password for the team (they should change it in Profile)
//
// Remove these variables once the app moves to permanent storage and accounts are created normally.
const DB = require('./db');
const C = require('./crypto');
const { REGISTRY } = require('./modules');

function bootstrap(db, env = process.env) {
  const out = { founder: false, team: 0 };
  if (!env.FOUNDER_EMAIL || DB.one(db, 'SELECT 1 FROM users WHERE is_founder = 1')) return out;
  const problem = C.passwordProblem(env.FOUNDER_PASSWORD || '');
  if (problem) { console.error(`[bootstrap] FOUNDER_PASSWORD: ${problem}`); return out; }
  const secret = (env.FOUNDER_TOTP_SECRET || '').replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z2-7]{16,}$/.test(secret)) { console.error('[bootstrap] FOUNDER_TOTP_SECRET missing or invalid (base32, 16+ chars)'); return out; }
  DB.run(db, 'INSERT INTO users (email, name, password_hash, is_founder, mfa_secret, mfa_enabled, password_changed_at) VALUES (?,?,?,1,?,1,?)',
    env.FOUNDER_EMAIL.trim().toLowerCase(), env.FOUNDER_NAME || 'Founder', C.hashPassword(env.FOUNDER_PASSWORD), secret, new Date().toISOString());
  out.founder = true;

  if (env.BOOTSTRAP_TEAM && !C.passwordProblem(env.TEAM_PASSWORD || '')) {
    const hash = C.hashPassword(env.TEAM_PASSWORD);
    const people = env.BOOTSTRAP_TEAM.split(';').map((p) => p.trim()).filter(Boolean).map((p) => {
      const [name, email, roles] = p.split('|').map((x) => (x || '').trim());
      return { name, email: email.toLowerCase(), roles: (roles || '').split(',').map((r) => r.split(':').map((x) => x.trim())).filter((r) => r[0] && r[1]) };
    });
    const ids = {};
    for (const p of people) {
      if (!p.name || !/@/.test(p.email)) continue;
      ids[p.email] = Number(DB.run(db, 'INSERT INTO users (email, name, password_hash) VALUES (?,?,?)', p.email, p.name, hash).lastInsertRowid);
      out.team++;
    }
    // CEOs first, so everyone else can report to the CEO of that domain
    const ceo = {};
    for (const p of people) for (const [d, r] of p.roles) if (r === 'ceo' && ids[p.email]) ceo[d] = ids[p.email];
    for (const p of people) for (const [d, r] of p.roles) {
      if (!ids[p.email] || !REGISTRY[d]?.roles[r] || REGISTRY[d].roles[r].disabled) { console.error(`[bootstrap] skipped ${p.email} ${d}:${r}`); continue; }
      DB.run(db, "INSERT OR IGNORE INTO domain_memberships (user_id, domain, role, manager_id, joined_on) VALUES (?,?,?,?,date('now'))", ids[p.email], d, r, r === 'ceo' ? null : ceo[d] || null);
    }
  } else if (env.BOOTSTRAP_TEAM) console.error('[bootstrap] TEAM_PASSWORD missing or weak — team not created');

  DB.run(db, "INSERT INTO audit_logs (action, result, detail) VALUES ('system.bootstrap', 'ok', ?)", JSON.stringify(out));
  console.log(`[bootstrap] founder created; ${out.team} team member(s) created`);
  return out;
}

module.exports = { bootstrap };
