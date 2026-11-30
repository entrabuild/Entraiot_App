// Prints a new authenticator key for FOUNDER_TOTP_SECRET. Add the same key to Google Authenticator.
console.log(require('../server/crypto').newTotpSecret());
