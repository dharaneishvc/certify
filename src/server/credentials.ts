import { canonical, emailHash, fmtId, newId, normId, randomToken, signDoc, verifyDoc } from "@/lib/crypto";
import { buildDoc, filledFields } from "@/lib/doc";
import { checkRecipient, parseRecipients, type Recipient, type RecipientInput } from "@/lib/issue";
import { contains, tidy, today, toCsv } from "@/lib/rules";
import type { Doc, State, User, Visibility } from "@/lib/types";
import { pool, row, rows, tx, type Db } from "./db";
import { audit, fail, limit } from "./errors";
import { signingKey } from "./keys";
import { queueMail, type Mail } from "./mail";
import { atLeast, chain, chainStatus, issuerInfo, isSuspended, notSuspended, requireRole, roleIn } from "./orgs";
import { link, site } from "./site";
import { getTemplate, type Template } from "./templates";

const DAILY_LIMIT = 5000;
const PAGE = 50;
const now = () => today(site.timeZone);

/**
 * A certificate's state from its columns, for lists. $1 is today, c the credential and k its key.
 * The same order as check(), which also reads the signature.
 */
export const STATE = `case when k.status = 'revoked' then 'invalid' when c.revoked_at is not null then 'revoked'
  when c.expires_on < $1::date then 'expired' else 'valid' end`;

export const certUrl = (id: string) => link(`/c/${id}`);

type Sent = { id: string; recipient_name: string; recipient_email: string; payload: Doc };

const issuedMail = (s: Sent): Mail => ({
  to: s.recipient_email,
  subject: `${s.payload.issuer.name} sent you a certificate: ${s.payload.title}`,
  text: `Hello ${s.recipient_name},\n\n${s.payload.issuer.name} issued you "${s.payload.title}".\n\nSee it, download it or share it: ${certUrl(s.id)}\n\n` +
    `Sign in to ${site.name} with this email (${s.recipient_email}) to keep all your certificates in one place and choose who sees them.`,
});

const revokedMail = (s: Sent, reason: string): Mail => ({
  to: s.recipient_email,
  subject: `Your certificate "${s.payload.title}" was revoked`,
  text: `Hello ${s.recipient_name},\n\n${s.payload.issuer.name} revoked "${s.payload.title}" (${fmtId(s.id)}).\nReason: ${reason}\n\n${certUrl(s.id)}`,
});

// Issuing

/** The template to issue with, locked. The caller must be an issuer. */
async function openTemplate(c: Db, user: User, orgId: number, templateId: number) {
  await requireRole(user, orgId, "issuer", c);
  const t = await getTemplate(templateId, orgId, c, true);
  if (!t) fail("Pick a template of this organisation.");
  if (t.archived) fail("This template is archived. Restore it to issue with it.");
  return t;
}

/** What is needed to sign: an active organisation, room under its daily limit, and its key. */
async function issuer(c: Db, orgId: number, count: number) {
  const up = await chain(orgId, c);
  const status = chainStatus(up);
  if (status !== "active") fail(status === "suspended" ? "The platform has suspended this organisation, so it cannot issue." : "This organisation is closed, so it cannot issue. An admin can reopen it.");
  const done = (await row<{ n: number }>("select count(*)::int as n from credential where org_id = $1 and issued_at > now() - interval '1 day'", [orgId], c))!.n;
  if (done + count > DAILY_LIMIT) fail(`An organisation can issue at most ${DAILY_LIMIT} certificates a day. ${Math.max(0, DAILY_LIMIT - done)} are left today.`);
  return { info: issuerInfo(up), key: await signingKey(c, orgId) };
}

/** Signs and saves certificates, and queues their emails. One query each, however many there are. */
async function sign(
  c: Db, user: User, { info, key }: Awaited<ReturnType<typeof issuer>>, t: Template, list: Recipient[],
  o: { notify: boolean; batch?: string; visibility?: Visibility },
) {
  const made = list.map((r) => {
    const salt = randomToken(12);
    const doc = buildDoc(newId(), info, key.id, t, r, salt);
    return { id: doc.id, recipient_name: r.name, recipient_email: r.email, email_salt: salt, payload: doc, signature: signDoc(doc, key.seed, key.publicKey), expires_on: r.expiresOn };
  });
  await c.query(
    `insert into credential (id, org_id, template_id, key_id, issued_by, batch_id, visibility, recipient_name, recipient_email, email_salt, payload, signature, expires_on)
     select m.id, $2, $3, $4, $5, $6, $7, m.recipient_name, m.recipient_email, m.email_salt, m.payload, m.signature, m.expires_on
       from jsonb_to_recordset($1::jsonb) as m(id text, recipient_name text, recipient_email text, email_salt text, payload jsonb, signature text, expires_on date)`,
    [JSON.stringify(made), info.id, t.id, key.id, user.id, o.batch ?? null, o.visibility ?? "link"]);
  if (o.notify) await queueMail(c, made.map(issuedMail));
  return made.map((m) => m.id);
}

/** Two certificates are the same if one template gave them to one email with the same field values. */
const sameAs = (email: string, fields: Doc["fields"]) => `${email}|${canonical(fields)}`;
const keyOf = (t: Template, r: Recipient) => sameAs(r.email, filledFields(t.fields, r.values));

/** Valid ones these people already have from this template. Expired, revoked and leaked-key ones may be issued again. */
async function alreadyIssued(c: Db, t: Template, list: Recipient[]) {
  const found = await rows<{ id: string; email: string; fields: Doc["fields"] }>(
    `select c.id, c.recipient_email as email, c.payload->'fields' as fields from credential c join org_key k on k.id = c.key_id
      where c.template_id = $2 and c.recipient_email = any($3) and ${STATE} = 'valid'`, [now(), t.id, list.map((r) => r.email)], c);
  return new Map(found.map((f) => [sameAs(f.email, f.fields), f.id]));
}

export async function issueOne(user: User, orgId: number, templateId: number, input: RecipientInput, o: { notify: boolean; again?: boolean }) {
  return tx(async (c) => {
    const t = await openTemplate(c, user, orgId, templateId);
    const by = await issuer(c, orgId, 1);
    const { value, errors } = checkRecipient(t.fields, t.validity_months, input, now());
    if (!value) fail(`Cannot issue: ${errors.join("; ")}.`);
    const had = o.again ? undefined : (await alreadyIssued(c, t, [value])).get(keyOf(t, value));
    if (had) fail(`${value.email} already has this certificate (${fmtId(had)}). Tick "Issue again" to issue another one.`);
    const [id] = await sign(c, user, by, t, [value], { notify: o.notify });
    await audit(c, user, orgId, "issue", "credential", id, null, { name: value.name, email: value.email, template: templateId });
    return id;
  });
}

export type BulkReport = { rows: number; issued: number; skipped: number; errors: string[]; warnings: string[]; saved: boolean; batch?: string };

/** Checks a whole CSV file and, with commit, issues it in one go: every line, or none if any line has an error. */
export async function issueMany(user: User, orgId: number, templateId: number, text: string, o: { commit: boolean; notify: boolean; again?: boolean }): Promise<BulkReport> {
  return tx(async (c) => {
    const t = await openTemplate(c, user, orgId, templateId);
    const { rows: lines, errors } = parseRecipients(text, t.fields);
    if (!lines.length && !errors.length) errors.push("The file has no recipients under the header line.");
    const by = await issuer(c, orgId, lines.length);
    const good = new Map<string, { line: number; r: Recipient }>();
    for (const { line, input } of lines) {
      const { value, errors: wrong } = checkRecipient(t.fields, t.validity_months, input, now());
      if (!value) { errors.push(`Line ${line}: ${wrong.join("; ")}.`); continue; }
      const twin = good.get(keyOf(t, value));
      if (twin) errors.push(`Line ${line}: the same as line ${twin.line}.`);
      else good.set(keyOf(t, value), { line, r: value });
    }
    const report: BulkReport = { rows: lines.length, issued: 0, skipped: 0, errors, warnings: [], saved: false };
    if (errors.length) return report;

    const had = o.again ? new Map<string, string>() : await alreadyIssued(c, t, [...good.values()].map((g) => g.r));
    const list: Recipient[] = [];
    for (const [key, { line, r }] of good) {
      if (had.has(key)) report.warnings.push(`Line ${line}: ${r.email} already has this certificate (${fmtId(had.get(key)!)}), so it is skipped.`);
      else list.push(r);
    }
    Object.assign(report, { issued: list.length, skipped: good.size - list.length });
    if (!o.commit || !list.length) return report;
    const batch = newId();
    await sign(c, user, by, t, list, { notify: o.notify, batch });
    await audit(c, user, orgId, "issue from file", "batch", batch, null, { template: templateId, issued: list.length, skipped: report.skipped });
    return { ...report, saved: true, batch };
  });
}

// Changing what was issued

async function lockForChange(c: Db, user: User, rawId: string) {
  const cr = await row<Sent & { org_id: number; template_id: number; revoked_at: Date | null; visibility: Visibility }>(
    "select id, org_id, template_id, recipient_name, recipient_email, payload, revoked_at, visibility from credential where id = $1 for update", [normId(rawId)], c);
  if (!cr) fail("This certificate is not there.");
  await requireRole(user, cr.org_id, "issuer", c);
  if (cr.revoked_at) fail("This certificate is already revoked.");
  return cr;
}

function reasonToRevoke(raw: string) {
  return tidy(raw, 300) || fail("Say why it is revoked. The reason is shown on the certificate's page.");
}

/** Said after revoking when the emails were asked for but the organisation is suspended. */
export const NO_MAIL = " No email was sent: the platform has suspended this organisation.";

/** Revoking is permanent: the page shows it was revoked, when and why. A suspended organisation can revoke, but no email is sent. Returns whether an email was queued. */
export async function revoke(user: User, rawId: string, rawReason: string, notify: boolean) {
  const reason = reasonToRevoke(rawReason);
  return tx(async (c) => {
    const cr = await lockForChange(c, user, rawId);
    await c.query("update credential set revoked_at = now(), revoked_reason = $2, revoked_by = $3 where id = $1", [cr.id, reason, user.id]);
    const mailed = notify && !(await isSuspended(c, cr.org_id));
    if (mailed) await queueMail(c, [revokedMail(cr, reason)]);
    await audit(c, user, cr.org_id, "revoke", "credential", cr.id, null, { reason });
    return mailed;
  });
}

/** For a wrong file: revokes everything issued from it that is not revoked yet. */
export async function revokeBatch(user: User, orgId: number, batch: string, rawReason: string, notify: boolean) {
  const reason = reasonToRevoke(rawReason);
  return tx(async (c) => {
    await requireRole(user, orgId, "issuer", c);
    const done = await rows<Sent>(
      `update credential set revoked_at = now(), revoked_reason = $3, revoked_by = $4 where org_id = $1 and batch_id = $2 and revoked_at is null
       returning id, recipient_name, recipient_email, payload`, [orgId, batch, reason, user.id], c);
    if (!done.length) fail("Nothing to revoke: everything from this file is revoked already.");
    const mailed = notify && !(await isSuspended(c, orgId));
    if (mailed) await queueMail(c, done.map((s) => revokedMail(s, reason)));
    await audit(c, user, orgId, "revoke file", "batch", batch, null, { reason, revoked: done.length });
    return { revoked: done.length, mailed };
  });
}

/** Fixes a mistake: issues a corrected copy and revokes the old one, pointing to the new one. Same template and dates. */
export async function correct(user: User, rawId: string, input: { name: string; email: string; values: Record<string, string> }, rawReason: string, notify: boolean) {
  return tx(async (c) => {
    const cr = await lockForChange(c, user, rawId);
    const t = (await getTemplate(cr.template_id, cr.org_id, c))!;
    const by = await issuer(c, cr.org_id, 1);
    const { value, errors } = checkRecipient(t.fields, null, { ...input, issued_on: cr.payload.issuedOn, expires_on: cr.payload.expiresOn ?? "" }, now());
    if (!value) fail(`Cannot correct: ${errors.join("; ")}.`);
    // Who can see it is the holder's choice, so it does not pass to someone else.
    const visibility = value.email === cr.recipient_email ? cr.visibility : "link";
    const [id] = await sign(c, user, by, t, [value], { notify, visibility });
    const why = tidy(rawReason);
    await c.query("update credential set revoked_at = now(), revoked_reason = $2, revoked_by = $3, replaced_by = $4 where id = $1",
      [cr.id, tidy(`Replaced by ${fmtId(id)}${why && `: ${why}`}`, 300), user.id, id]);
    await audit(c, user, cr.org_id, "correct", "credential", cr.id, { name: cr.recipient_name, email: cr.recipient_email }, { id, name: value.name, email: value.email });
    return id;
  });
}

export async function resend(user: User, rawId: string) {
  await tx(async (c) => {
    const cr = await lockForChange(c, user, rawId);
    await notSuspended(c, cr.org_id);
    await limit(c, `resend:${cr.id}`, 3, 86400, "This certificate was sent 3 times today already.");
    await queueMail(c, [issuedMail(cr)]);
    await audit(c, user, cr.org_id, "resend email", "credential", cr.id);
  });
}

// Reading and verifying

export type Credential = Sent & {
  org_id: number; template_id: number; email_salt: string; signature: string; issued_at: Date; visibility: Visibility;
  revoked_at: Date | null; revoked_reason: string | null; replaced_by: string | null; batch_id: string | null;
  key_id: number; public_key: Buffer; key_status: string; key_reason: string | null;
  org_slug: string; org_name: string; org_has_logo: boolean; issued_by_name: string | null;
};

export async function getCredential(rawId: string) {
  return row<Credential>(
    `select c.id, c.org_id, c.template_id, c.recipient_name, c.recipient_email, c.email_salt, c.payload, c.signature, c.issued_at,
            c.visibility, c.revoked_at, c.revoked_reason, c.replaced_by, c.batch_id,
            c.key_id, k.public_key, k.status as key_status, k.status_reason as key_reason, o.slug as org_slug, o.name as org_name,
            o.logo is not null as org_has_logo, p.name as issued_by_name
       from credential c join org_key k on k.id = c.key_id join organisation o on o.id = c.org_id left join person p on p.id = c.issued_by
      where c.id = $1`, [normId(rawId)]);
}

/** Checks the signature every time, so a row changed in the database shows as not valid. */
export function check(c: Credential, on = now()): { state: State; why: string | null } {
  const { id, key, recipient, expiresOn } = c.payload;
  if (id !== c.id || key !== c.key_id || recipient.emailHash !== emailHash(c.recipient_email, c.email_salt) || !verifyDoc(c.payload, c.signature, c.public_key)) {
    return { state: "invalid", why: "The signature does not match. This record was changed after it was issued." };
  }
  if (c.key_status === "revoked") return { state: "invalid", why: `The issuer revoked the key it was signed with${c.key_reason ? `: ${c.key_reason}` : "."}` };
  if (c.revoked_at) return { state: "revoked", why: null };
  return { state: expiresOn && expiresOn < on ? "expired" : "valid", why: null };
}

/** Who may see what on a certificate's page. */
export async function access(c: Pick<Credential, "org_id" | "recipient_email" | "visibility">, user: User | null) {
  const holder = !!user && !!(await row("select 1 from person_email where person_id = $1 and email = $2", [user.id, c.recipient_email]));
  const role = user ? await roleIn(user.id, c.org_id) : null;
  const staff = atLeast(role, "viewer");
  return { holder, staff, canChange: atLeast(role, "issuer"), details: holder || staff || c.visibility !== "private" };
}

/** Anyone can check if an email is the one the certificate was sent to. Limited, so emails cannot be guessed in bulk. */
export async function checkEmail(rawId: string, email: string, ip: string | null) {
  const c = await getCredential(rawId);
  if (!c) fail("This certificate is not there.");
  if (c.visibility === "private") fail("The holder keeps this certificate private.");
  await limit(pool(), `email-check:${c.id}`, 10, 3600, "Too many checks for this certificate. Try again in an hour.");
  if (ip) await limit(pool(), `email-check-ip:${ip}`, 30, 3600, "Too many checks. Try again in an hour.");
  return emailHash(email, c.email_salt) === c.payload.recipient.emailHash;
}

/** The file to keep or check offline: the signed document, the signature and the public key. withSalt only for the holder. */
export function documentFile(c: Credential, withSalt: boolean) {
  return {
    format: "certify-credential/1",
    document: c.payload,
    signature: c.signature,
    algorithm: "Ed25519 over the canonical JSON of document (keys sorted, no spaces)",
    publicKey: c.public_key.toString("base64url"),
    issuerKeys: link(`/o/${c.org_slug}`),
    verifyAt: certUrl(c.id),
    ...(withSalt ? { emailSalt: c.email_salt, emailHashRule: "sha256(emailSalt + ':' + lowercase email), hex" } : {}),
  };
}

// The organisation's list

type ListFilter = { q?: string; template?: number; state?: string; batch?: string };

function listed(orgId: number, f: ListFilter) {
  const params: unknown[] = [now(), orgId];
  const add = (v: unknown) => `$${params.push(v)}`;
  let where = "true";
  const q = f.q?.trim();
  if (q) {
    const like = add(contains(q));
    where += ` and (recipient_name ilike ${like} or recipient_email ilike ${like} or id = ${add(normId(q))})`;
  }
  if (f.template) where += ` and template_id = ${add(f.template)}`;
  if (f.batch) where += ` and batch_id = ${add(f.batch)}`;
  if (f.state) where += ` and state = ${add(f.state)}`;
  return { from: `from (select c.*, ${STATE} as state from credential c join org_key k on k.id = c.key_id where c.org_id = $2) list where ${where}`, params };
}

export async function listCredentials(user: User, orgId: number, f: ListFilter, page = 1) {
  await requireRole(user, orgId, "viewer");
  const { from, params } = listed(orgId, f);
  const list = await rows<{ id: string; recipient_name: string; recipient_email: string; title: string; issued_on: string; state: State }>(
    `select id, recipient_name, recipient_email, payload->>'title' as title, payload->>'issuedOn' as issued_on, state
       ${from} order by issued_at desc, id limit ${PAGE + 1} offset ${(page - 1) * PAGE}`, params);
  const total = (await row<{ n: number }>(`select count(*)::int as n ${from}`, params))!.n;
  return { list: list.slice(0, PAGE), more: list.length > PAGE, total };
}

export async function exportCredentials(user: User, orgId: number, f: ListFilter) {
  await requireRole(user, orgId, "viewer");
  const { from, params } = listed(orgId, f);
  const list = await rows<{
    id: string; recipient_name: string; recipient_email: string; title: string; fields: Doc["fields"]; issued_on: string; expires_on: string | null;
    state: State; revoked_reason: string | null; batch_id: string | null;
  }>(
    `select id, recipient_name, recipient_email, payload->>'title' as title, payload->'fields' as fields, payload->>'issuedOn' as issued_on,
            payload->>'expiresOn' as expires_on, state, revoked_reason, batch_id ${from} order by issued_at desc, id`, params);
  return toCsv(
    ["id", "name", "email", "title", "fields", "issued_on", "expires_on", "status", "revoked_reason", "link", "batch"],
    list.map((c) => [fmtId(c.id), c.recipient_name, c.recipient_email, c.title, c.fields.map((x) => `${x.label}: ${x.value}`).join("; "),
      c.issued_on, c.expires_on, c.state === "invalid" ? "not valid" : c.state, c.revoked_reason, certUrl(c.id), c.batch_id]),
  );
}

export async function orgStats(orgId: number) {
  return (await row<{ total: number; revoked: number; last30: number; holders: number }>(
    `select count(*)::int as total, count(*) filter (where revoked_at is not null)::int as revoked,
            count(*) filter (where issued_at > now() - interval '30 days')::int as last30,
            count(distinct recipient_email)::int as holders
       from credential where org_id = $1`, [orgId]))!;
}
