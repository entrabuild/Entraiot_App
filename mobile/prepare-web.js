// Copies the shared web app into the Android project and points it at your live API.
//   API_URL=https://app.entraiot.com node prepare-web.js
const fs = require('node:fs'); const path = require('node:path');
const api = process.env.API_URL || 'https://app.entraiot.com';
if (!/^https:\/\//.test(api)) { console.error('API_URL must be https://'); process.exit(1); }
const src = path.join(__dirname, '..', 'web'); const out = path.join(__dirname, 'www');
fs.rmSync(out, { recursive: true, force: true }); fs.cpSync(src, out, { recursive: true });
fs.writeFileSync(path.join(out, 'config.js'), `window.ENTRAIOT_API = ${JSON.stringify(api)};\n`);
console.log(`Android web bundle ready in mobile/www → API ${api}`);
