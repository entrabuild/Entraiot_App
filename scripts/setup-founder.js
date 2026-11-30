// One-time secure Founder setup. Run on the server:  npm run setup
// Creates the single Founder account and its MFA secret. There is no API that can do this.
const readline = require('node:readline/promises');
const DB = require('../server/db');
const C = require('../server/crypto');

(async () => {
  const db = DB.open();
  const existing = DB.one(db, 'SELECT id, email FROM users WHERE is_founder = 1');
  if (existing) {
    console.log(`A Founder already exists (${existing.email}). Founder ownership cannot be re-assigned by this script.`);
    console.log('See docs/OPERATIONS.md → "Founder ownership transfer" for the documented procedure.');
    process.exit(1);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const email = process.env.FOUNDER_EMAIL || (await rl.question('Founder email: ')).trim();
  const name = process.env.FOUNDER_NAME || (await rl.question('Founder full name: ')).trim();
  const password = process.env.FOUNDER_PASSWORD || (await rl.question('Founder password (min 10 chars, letters + numbers): '));
  rl.close();
  const problem = C.passwordProblem(password);
  if (problem) { console.error(problem); process.exit(1); }
  const secret = C.newTotpSecret();
  DB.run(db, 'INSERT INTO users (email, name, password_hash, is_founder, mfa_secret, mfa_enabled, password_changed_at) VALUES (?,?,?,1,?,1,?)',
    email.toLowerCase(), name, C.hashPassword(password), secret, new Date().toISOString());
  DB.run(db, "INSERT INTO audit_logs (action, result, detail) VALUES ('founder.created', 'ok', ?)", JSON.stringify({ email }));
  console.log('\nFounder account created.');
  console.log('Add this to Google Authenticator / Microsoft Authenticator (Enter a setup key):');
  console.log(`  Account: Entraiot Founder\n  Key:     ${secret}\n  URI:     otpauth://totp/Entraiot:${encodeURIComponent(email)}?secret=${secret}&issuer=Entraiot`);
  console.log('\nStore the key offline (printed, in a safe). It is your recovery path. It will not be shown again.');
})();
