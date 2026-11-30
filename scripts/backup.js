// Consistent online backup of the database + uploads list.  npm run backup
// Schedule it daily (cron / Render cron job). Copy the backup folder off-server (Google Drive, S3).
const fs = require('node:fs'); const path = require('node:path');
const DB = require('../server/db');
const db = DB.open();
const dir = process.env.ENTRAIOT_BACKUPS || path.join(__dirname, '..', 'data', 'backups');
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const file = path.join(dir, `entraiot-${stamp}.db`);
db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
const check = DB.open(file); const ok = DB.one(check, 'PRAGMA integrity_check').integrity_check === 'ok'; check.close();
if (!ok) { console.error('Backup integrity check FAILED'); process.exit(1); }
DB.run(db, "INSERT INTO settings (key, value, updated_at) VALUES ('backup.last_success', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", stamp, new Date().toISOString());
// keep the newest 14
fs.readdirSync(dir).filter((f) => f.startsWith('entraiot-')).sort().reverse().slice(14).forEach((f) => fs.unlinkSync(path.join(dir, f)));
console.log(`Backup OK: ${file}`);
