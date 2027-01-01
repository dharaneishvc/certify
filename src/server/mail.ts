import nodemailer, { type Transporter } from "nodemailer";
import { pool, rows, type Db } from "./db";
import { site, smtpEnabled } from "./site";

export type Mail = { to: string; subject: string; text: string };

/** Tries before giving up, about 4 hours in all. A platform admin can then start them again. */
export const MAIL_TRIES = 8;

let transport: Transporter | undefined;
function smtp() {
  transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_PORT === "465",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return transport;
}

/** Sends now and fails if it cannot. For sign-in codes: secret, and useless later. Without SMTP_HOST it goes to the server log. */
export async function sendMail({ to, subject, text }: Mail) {
  const body = `${text}\n\n- ${site.name}`;
  if (smtpEnabled()) await smtp().sendMail({ from: process.env.MAIL_FROM || `${site.name} <no-reply@localhost>`, to, subject, text: body });
  else console.log(`\n--- email to ${to} ---\nSubject: ${subject}\n\n${body}\n---\n`);
}

/** Every other email is saved together with the change it is about, then sent after the page answers. */
export async function queueMail(db: Db, mails: Mail[]) {
  await db.query(
    `insert into email_outbox (to_email, subject, body)
     select m."to", m.subject, m.text from jsonb_to_recordset($1::jsonb) as m("to" text, subject text, text text)`, [JSON.stringify(mails)]);
}

/**
 * Sends what is waiting. Each batch is claimed for 10 minutes first, so two servers never send the same email,
 * and one that stops half way does not lose any. A failed email is tried again after 2, 4, 8... minutes.
 */
export async function flushOutbox() {
  for (;;) {
    const batch = await rows<{ id: number } & Mail>(
      `update email_outbox set attempts = attempts + 1, try_after = now() + interval '10 minutes'
        where id in (select id from email_outbox where sent_at is null and attempts < ${MAIL_TRIES} and try_after <= now() order by id limit 20 for update skip locked)
        returning id, to_email as "to", subject, body as text`);
    for (const m of batch) {
      try {
        await sendMail(m);
        await pool().query("update email_outbox set sent_at = now(), last_error = null where id = $1", [m.id]);
      } catch (e) {
        await pool().query("update email_outbox set last_error = $2, try_after = now() + interval '1 minute' * power(2, attempts) where id = $1", [m.id, String((e as Error).message).slice(0, 500)]);
      }
    }
    if (batch.length < 20) return;
  }
}
