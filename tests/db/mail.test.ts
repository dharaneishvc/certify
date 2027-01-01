import { createServer, type AddressInfo, type Server } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { platformStats, retryMail, upkeep } from "@/server/admin";
import { requestCode } from "@/server/auth";
import { pool, rows } from "@/server/db";
import { messageOf } from "@/server/errors";
import { flushOutbox, MAIL_TRIES, queueMail } from "@/server/mail";
import { as, freshSample } from "../helpers.ts";

/** A small mail server: keeps what it gets, and refuses addresses that start with "bounce". */
let inbox: string[] = [];
const smtp: Server = createServer((s) => {
  let buffer = "";
  let message: string | null = null;
  s.write("220 test\r\n");
  s.on("data", (chunk) => {
    buffer += chunk;
    for (let end; (end = buffer.indexOf("\r\n")) >= 0; buffer = buffer.slice(end + 2)) {
      const line = buffer.slice(0, end);
      if (message !== null && line !== ".") message += `${line}\n`;
      else if (message !== null) { inbox.push(message); message = null; s.write("250 ok\r\n"); }
      else if (line === "DATA") { message = ""; s.write("354 go on\r\n"); }
      else if (line === "QUIT") s.end("221 bye\r\n");
      else s.write(line.includes("<bounce") ? "550 no such person\r\n" : "250 ok\r\n");
    }
  });
});

beforeAll(async () => {
  await new Promise<void>((done) => smtp.listen(0, "127.0.0.1", done));
  Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: String((smtp.address() as AddressInfo).port), MAIL_FROM: "Certify <no-reply@certify.example>" });
});
beforeEach(async () => { inbox = []; await freshSample(); });
afterAll(async () => { smtp.close(); await pool().end(); });

const mail = (to: string) => ({ to, subject: "Your certificate, சுந்தர்", text: "Hello" });

it("sends each queued email once, even from two servers at the same time", async () => {
  await queueMail(pool(), Array.from({ length: 45 }, (_, n) => mail(`p${n}@x.example`)));
  await Promise.all([flushOutbox(), flushOutbox(), flushOutbox()]);
  expect(inbox).toHaveLength(45);
  expect(new Set(inbox.map((m) => m.match(/^To: (.*)$/m)![1])).size).toBe(45);
  await flushOutbox();
  expect(inbox).toHaveLength(45);
});

it("waits longer after each failure, gives up, and starts again when an admin says so", async () => {
  await queueMail(pool(), [mail("bounce@x.example"), mail("fine@x.example")]);
  await flushOutbox();
  expect(inbox).toHaveLength(1); // one bad address does not hold up the others
  await flushOutbox(); // too early: not tried again
  const [bad] = await rows<{ attempts: number; last_error: string; wait: number }>("select attempts, last_error, extract(epoch from try_after - now())::int as wait from email_outbox where sent_at is null");
  expect(bad).toMatchObject({ attempts: 1, last_error: expect.stringContaining("550") });
  expect(bad.wait).toBeGreaterThan(100);
  for (let n = 0; n < MAIL_TRIES; n++) { await pool().query("update email_outbox set try_after = now()"); await flushOutbox(); }
  expect(await platformStats()).toMatchObject({ pending_mail: 0, failed_mail: 1 });
  expect(await retryMail(await as("admin@certify.example")).catch(messageOf)).toBe(1);
  expect(await retryMail(await as("priya.sharma@mail.example")).catch(messageOf)).toMatch(/Only platform admins/);
  expect(await platformStats()).toMatchObject({ pending_mail: 1, failed_mail: 0 });
  expect(await rows("select after from audit_log where action = 'retry emails'")).toEqual([{ after: { emails: 1 } }]);
});

it("sends a sign-in code at once, says when it cannot, and never shows it on screen", async () => {
  expect(await requestCode("priya.sharma@mail.example", null)).toEqual({ email: "priya.sharma@mail.example", shown: null });
  expect(inbox[0]).toMatch(/Subject: \d{6} is your Certify code/);
  expect(await requestCode("bounce@x.example", null).catch(messageOf)).toMatch(/could not be sent/);
});

it("clears what is no longer needed", async () => {
  await pool().query(`
    insert into session (token_hash, person_id, via, expires_at) values ('old', 1, 'code', now() - interval '1 minute'), ('new', 1, 'code', now() + interval '1 day');
    insert into login_code (email, code_hash, expires_at) values ('a@x.example', 'h', now() - interval '2 days'), ('b@x.example', 'h', now());
    insert into rate_event (key, at) values ('old', now() - interval '3 days'), ('new', now());
    insert into email_outbox (to_email, subject, body, sent_at) values ('old', '', '', now() - interval '31 days'), ('new', '', '', now())`);
  await upkeep();
  const left = await rows("select token_hash as x from session union all select email from login_code union all select key from rate_event union all select to_email from email_outbox");
  expect(left).toEqual([{ x: "new" }, { x: "b@x.example" }, { x: "new" }, { x: "new" }]);
});
