import { randomInt, timingSafeEqual } from "node:crypto";
import { hmac } from "@/lib/crypto";
import { cleanEmail, isEmail, tidy } from "@/lib/rules";
import type { User } from "@/lib/types";
import { pool, row, tx, type Db } from "./db";
import { audit, fail, limit } from "./errors";
import { sendMail } from "./mail";
import { sampleMode, site, smtpEnabled } from "./site";

const MINUTES = 10;
const TRIES = 5;

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET must be set to at least 32 characters.");
  return s;
}

const codeHash = (email: string, code: string) => hmac(secret(), `${email}:${code}`);

/**
 * Sends a 6-digit code. Only the latest code for an email works. personId is set when a signed-in person adds an email.
 * Gives the code back only on a sample site without SMTP, so it can be tried without email.
 */
export async function requestCode(rawEmail: string, ip: string | null, personId: number | null = null) {
  const email = cleanEmail(rawEmail);
  if (!isEmail(email)) fail("Type a valid email.");
  await limit(pool(), `code:${email}`, 5, 3600, "Too many codes for this email. Wait an hour, or use the last code you got.");
  if (ip) await limit(pool(), `code-ip:${ip}`, 30, 3600, "Too many codes from this network. Wait an hour.");
  // Only for emails this site has never seen, so a flood of made-up ones does not lock out the people who use it.
  const known = await row("select 1 from person_email where email = $1 union all select 1 from credential where recipient_email = $1 union all select 1 from invite where email = $1 limit 1", [email]);
  if (!known) await limit(pool(), "code-new", 1000, 3600, "Too many new people are signing in right now. Try again in a few minutes.");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await pool().query("update login_code set used_at = now() where email = $1 and used_at is null", [email]);
  await pool().query(
    "insert into login_code (email, code_hash, person_id, expires_at) values ($1, $2, $3, now() + make_interval(mins => $4))",
    [email, codeHash(email, code), personId, MINUTES]);
  await sendMail({
    to: email,
    subject: `${code} is your ${site.shortName} code`,
    text: `Your code to ${personId ? "add this email to an account" : "sign in"} is ${code}. It works for ${MINUTES} minutes.\n\nIf you did not ask for it, ignore this email and give the code to nobody.`,
  }).catch((e) => {
    console.error("Sending a code failed", e);
    fail("The email could not be sent. Try again in a few minutes.");
  });
  return { email, shown: sampleMode() && !smtpEnabled() ? code : null };
}

/** Checks a code: right email, not used, not expired, at most 5 tries. Uses it up when right. */
async function useCode(db: Db, email: string, code: string, personId: number | null) {
  const c = await row<{ id: number; code_hash: string; attempts: number; person_id: number | null; expired: boolean }>(
    `select id, code_hash, attempts, person_id, expires_at < now() as expired from login_code
      where email = $1 and used_at is null order by id desc limit 1 for update`, [email], db);
  if (!c || c.expired || c.person_id !== personId) fail("This code has expired. Ask for a new one.");
  if (c.attempts >= TRIES) fail("Too many wrong tries. Ask for a new code.");
  const ok = /^\d{6}$/.test(code) && timingSafeEqual(Buffer.from(c.code_hash), Buffer.from(codeHash(email, code)));
  await db.query(`update login_code set attempts = attempts + 1${ok ? ", used_at = now()" : ""} where id = $1`, [c.id]);
  return ok;
}

/** Signs in with a code. The first sign-in makes the account, named as on the person's latest certificate. */
export async function signInWithCode(rawEmail: string, rawCode: string): Promise<{ personId: number; created: boolean } | { error: string }> {
  const email = cleanEmail(rawEmail);
  const code = rawCode.replace(/\s/g, "");
  // The wrong-try count must be saved even when the code is wrong, so this is not one transaction with a rollback.
  const right = await tx((c) => useCode(c, email, code, null));
  if (!right) return { error: "That code is not right. Check the latest email and try again." };
  return tx(async (c) => findOrCreatePerson(c, email));
}

export async function findOrCreatePerson(db: Db, email: string, ssoName: string | null = null) {
  const found = await row<{ person_id: number }>("select person_id from person_email where email = $1", [email], db);
  if (found) return { personId: found.person_id, created: false };
  const fromCert = await row<{ recipient_name: string }>(
    "select recipient_name from credential where recipient_email = $1 order by issued_at desc limit 1", [email], db);
  const local = tidy(email.split("@")[0].replace(/[._-]+/g, " ")).replace(/\b\w/g, (ch) => ch.toUpperCase());
  const name = tidy(ssoName, 120) || fromCert?.recipient_name || local || email;
  const p = (await row<{ id: number }>("insert into person (name) values ($1) returning id", [tidy(name, 120)], db))!;
  await db.query("insert into person_email (email, person_id, is_primary) values ($1, $2, true)", [email, p.id]);
  await audit(db, { id: p.id, email }, null, "create account", "person", p.id);
  return { personId: p.id, created: true };
}

/** A signed-in person proves they own another email, so certificates sent there show up for them too. */
export async function addEmail(user: User, rawEmail: string, rawCode: string) {
  const email = cleanEmail(rawEmail);
  const right = await tx((c) => useCode(c, email, rawCode.replace(/\s/g, ""), user.id));
  if (!right) fail("That code is not right. Check the latest email and try again.");
  await tx(async (c) => {
    const owner = await row<{ person_id: number }>("select person_id from person_email where email = $1", [email], c);
    if (owner?.person_id === user.id) return;
    if (owner) fail("That email belongs to another account. Sign in with it and delete that account first, if it is yours.");
    await c.query("insert into person_email (email, person_id) values ($1, $2)", [email, user.id]);
    await audit(c, user, null, "add email", "person", user.id, null, { email });
  });
}
