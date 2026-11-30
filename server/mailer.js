// Email outbox. Emails are queued in the database and delivered by a background worker.
// A message is only marked 'accepted' when the provider returns an id. No provider = 'not_configured'.
const { all, run } = require('./db');

function provider() {
  if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) return 'resend';
  return null;
}

function queue(db, { key, domain = null, event, to, cc = null, subject, body }) {
  if (!to) return;
  run(db, 'INSERT OR IGNORE INTO email_outbox (dedupe_key, domain, event, to_email, cc, subject, body, status) VALUES (?,?,?,?,?,?,?,?)',
    key, domain, event, to, cc, subject, body, provider() ? 'queued' : 'not_configured');
}

async function sendResend(m) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': m.dedupe_key.slice(0, 256) },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [m.to_email], cc: m.cc ? m.cc.split(',') : undefined, subject: m.subject, text: m.body }),
  });
  const j = await r.json().catch(() => ({}));
  if (r.ok && j.id) return { ok: true, id: j.id };
  return { ok: false, retry: r.status >= 500 || r.status === 429, error: `${r.status} ${j.message || ''}`.trim() };
}

let busy = false;
async function processOutbox(db) {
  if (busy || !provider()) return { processed: 0 };
  busy = true; let n = 0;
  try {
    run(db, "UPDATE email_outbox SET status = 'queued' WHERE status = 'not_configured'");
    const rows = all(db, "SELECT * FROM email_outbox WHERE status IN ('queued','retrying') AND (next_attempt_at IS NULL OR next_attempt_at <= ?) ORDER BY id LIMIT 20", new Date().toISOString());
    for (const m of rows) {
      let res; try { res = await sendResend(m); } catch (e) { res = { ok: false, retry: true, error: e.message }; }
      const attempts = m.attempts + 1;
      if (res.ok) run(db, "UPDATE email_outbox SET status = 'accepted', provider_id = ?, attempts = ?, accepted_at = ? WHERE id = ?", res.id, attempts, new Date().toISOString(), m.id);
      else if (res.retry && attempts < 5) run(db, "UPDATE email_outbox SET status = 'retrying', attempts = ?, last_error = ?, next_attempt_at = ? WHERE id = ?", attempts, res.error, new Date(Date.now() + 2 ** attempts * 60000).toISOString(), m.id);
      else run(db, "UPDATE email_outbox SET status = 'failed', attempts = ?, last_error = ? WHERE id = ?", attempts, res.error, m.id);
      n++;
    }
  } finally { busy = false; }
  return { processed: n };
}

const stats = (db) => all(db, 'SELECT status, COUNT(*) n FROM email_outbox GROUP BY status');
module.exports = { queue, processOutbox, provider, stats };
