import fs from 'node:fs';
import path from 'node:path';

/**
 * Delivers password-reset e-mails.
 *  - MAIL_MODE=file    (default, development): appends to DATA_DIR/outbox/emails.log, readable by the server operator only.
 *  - MAIL_MODE=webhook (production): POSTs {from,to,subject,text} as JSON to MAIL_WEBHOOK_URL
 *    (point it at any e-mail relay / automation: SendGrid, Mailgun, Zapier, a tiny SMTP bridge...).
 *  - MAIL_MODE=resend  (production): POSTs directly to Resend's REST API using RESEND_API_KEY.
 */
export function createMailer(config, { fetchImpl = globalThis.fetch } = {}) {
  return {
    async send({ to, subject, text }) {
      const msg = { from: config.mail.from, to, subject, text, at: new Date().toISOString() };
      if (config.mail.mode === 'resend') {
        if (!config.mail.resendApiKey) throw new Error('RESEND_API_KEY is not set');
        const res = await fetchImpl('https://api.resend.com/emails', {
          method: 'POST', signal: AbortSignal.timeout(10000),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.mail.resendApiKey}`,
          },
          body: JSON.stringify({ from: config.mail.from, to: [to], subject, text }),
        });
        if (!res.ok) throw new Error(`Resend API failed (${res.status})`);
        return;
      }
      if (config.mail.mode === 'webhook') {
        if (!config.mail.webhookUrl) throw new Error('MAIL_WEBHOOK_URL is not set');
        const res = await fetchImpl(config.mail.webhookUrl, {
          method: 'POST', signal: AbortSignal.timeout(10000),
          headers: {
            'Content-Type': 'application/json',
            ...(config.mail.webhookSecret ? { Authorization: `Bearer ${config.mail.webhookSecret}` } : {}),
          },
          body: JSON.stringify(msg),
        });
        if (!res.ok) throw new Error(`Mail webhook failed (${res.status})`);
        return;
      }
      const dir = path.join(config.dataDir, 'outbox');
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.appendFileSync(path.join(dir, 'emails.log'), JSON.stringify(msg) + '\n', { mode: 0o600 });
    },
  };
}
