import { env } from '../env';
import { nowIso, uuid } from './ids';
import type { Db } from '../db';

export interface MailMessage {
  to: string;
  subject: string;
  body: string;
  kind: string;
}

/**
 * Email delivery. With RESEND_API_KEY the message goes to Resend; without it the message is
 * written to email_outbox (status queued) so the token inside stays readable in the app.
 * Nothing here reports "sent" unless the provider accepted it.
 */
export async function sendMail(db: Db, message: MailMessage): Promise<{ delivered: boolean; id: string; provider: string }> {
  const id = uuid();
  db.run(
    `INSERT INTO email_outbox (id, to_email, subject, body, kind, status, provider, created_at)
     VALUES (?, ?, ?, ?, ?, 'queued', ?, ?)`,
    [id, message.to, message.subject, message.body, message.kind, env.resendApiKey ? 'resend' : 'outbox', nowIso()],
  );
  if (!env.resendApiKey) {
    console.log(`[mail:outbox] ${message.kind} -> ${message.to}: ${message.subject}`);
    return { delivered: false, id, provider: 'outbox' };
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.mailFrom,
        to: [message.to],
        subject: message.subject,
        text: message.body,
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      // A provider refusal must be visible in the host's log, not only on the outbox row:
      // the common one is 403 because the sender is not allowed to mail that address yet.
      console.error(`[mail:failed] ${message.kind} -> ${message.to}: provider ${res.status} ${text.slice(0, 200)}`);
      db.run(`UPDATE email_outbox SET status = 'failed', error = ? WHERE id = ?`, [text.slice(0, 500), id]);
      return { delivered: false, id, provider: 'resend' };
    }
    console.log(`[mail:sent] ${message.kind} -> ${message.to} (${id})`);
    db.run(`UPDATE email_outbox SET status = 'sent', sent_at = ? WHERE id = ?`, [nowIso(), id]);
    return { delivered: true, id, provider: 'resend' };
  } catch (err) {
    console.error(`[mail:failed] ${message.kind} -> ${message.to}: ${(err as Error).message.slice(0, 200)}`);
    db.run(`UPDATE email_outbox SET status = 'failed', error = ? WHERE id = ?`, [(err as Error).message.slice(0, 500), id]);
    return { delivered: false, id, provider: 'resend' };
  }
}

export function verificationMail(name: string, link: string): MailMessage['body'] {
  return `Hi ${name},\n\nConfirm your TapGrow email to finish setting up your account:\n${link}\n\nThe link expires in 24 hours. If you did not sign up, ignore this email.\n\nTapGrow - Scan. Connect. Grow.`;
}

export function resetMail(name: string, link: string): string {
  return `Hi ${name},\n\nReset your TapGrow password here:\n${link}\n\nThe link expires in 1 hour and can be used once.\n\nIf you did not ask for this, ignore this email and your password stays the same.`;
}
