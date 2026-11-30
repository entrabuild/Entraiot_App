// Prints the current 6-digit code for a TOTP key (for demo/testing only).
const { totpNow } = require('../server/crypto');
if (!process.argv[2]) { console.error('Usage: node scripts/totp.js <BASE32KEY>'); process.exit(1); }
console.log(totpNow(process.argv[2]));
