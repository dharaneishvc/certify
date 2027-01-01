import { contains, tidy } from "@/lib/rules";
import type { User } from "@/lib/types";
import { pool, row, rows, tx } from "./db";
import { audit, fail } from "./errors";
import { MAIL_TRIES } from "./mail";
import { recheckDomains, requireRole } from "./orgs";
import { sampleMode } from "./site";

const PAGE = 50;

function requirePlatform(user: User) {
  if (!user.platformAdmin) fail("Only platform admins can do this.");
}

export async function platformOrgs(user: User, q: string, page: number) {
  requirePlatform(user);
  const list = await rows<{ id: number; slug: string; name: string; kind: string; status: string; status_note: string | null; parent: string | null; issued: number; created_at: Date }>(
    `select o.id, o.slug, o.name, o.kind, o.status, o.status_note, p.name as parent, (select count(*)::int from credential c where c.org_id = o.id) as issued, o.created_at
       from organisation o left join organisation p on p.id = o.parent_id
      where o.name ilike $1 or o.slug ilike $1 order by o.created_at desc, o.id desc limit ${PAGE + 1} offset ${(page - 1) * PAGE}`, [contains(q)]);
  return { list: list.slice(0, PAGE), more: list.length > PAGE };
}

export async function platformStats() {
  return (await row<{ orgs: number; people: number; credentials: number; pending_mail: number; failed_mail: number }>(
    `select (select count(*)::int from organisation) as orgs, (select count(*)::int from person) as people,
            (select count(*)::int from credential) as credentials,
            (select count(*)::int from email_outbox where sent_at is null and attempts < ${MAIL_TRIES}) as pending_mail,
            (select count(*)::int from email_outbox where sent_at is null and attempts >= ${MAIL_TRIES}) as failed_mail`))!;
}

/** Stops an organisation (and everything under it) from issuing. What it issued still verifies, with a note. */
export async function suspend(user: User, orgId: number, on: boolean, rawNote: string) {
  requirePlatform(user);
  const note = on ? tidy(rawNote, 300) : null;
  if (on && !note) fail("Say why. The reason is shown to the organisation's admins.");
  await tx(async (c) => {
    // status_before keeps "closed" or "active", so restoring puts it back as it was.
    const r = await c.query(
      on
        ? `update organisation set status_before = case when status = 'suspended' then status_before else status end, status = 'suspended', status_note = $2 where id = $1`
        : `update organisation set status = case when status = 'suspended' then coalesce(status_before, 'active') else status end, status_before = null, status_note = $2 where id = $1`,
      [orgId, note]);
    if (!r.rowCount) fail("This organisation is not there.");
    await audit(c, user, orgId, on ? "suspend" : "unsuspend", "organisation", orgId, null, { note });
  });
}

/** After the mail settings are fixed: gives the emails that ran out of tries a fresh start. */
export async function retryMail(user: User) {
  requirePlatform(user);
  return tx(async (c) => {
    const r = await c.query("update email_outbox set attempts = 0, try_after = now() where sent_at is null and attempts >= $1", [MAIL_TRIES]);
    const n = r.rowCount ?? 0;
    await audit(c, user, null, "retry emails", "email", null, null, { emails: n });
    return n;
  });
}

/** Run by the server at the start and every hour: deletes what is no longer needed, and looks up proved domains again. */
export async function upkeep() {
  await pool().query(`
    delete from session where expires_at < now();
    delete from login_code where expires_at < now() - interval '1 day';
    delete from rate_event where at < now() - interval '2 days';
    delete from email_outbox where sent_at < now() - interval '30 days'`);
  if (!sampleMode()) await recheckDomains(); // the sample's .example domains are not in DNS
}

type LogEntry = { id: number; at: Date; actor_email: string | null; action: string; entity: string; entity_id: string | null; before: unknown; after: unknown };

export async function orgLog(user: User, orgId: number, page: number) {
  await requireRole(user, orgId, "admin");
  const list = await rows<LogEntry>(
    `select id, at, actor_email, action, entity, entity_id, before, after from audit_log where org_id = $1
      order by at desc, id desc limit ${PAGE + 1} offset ${(page - 1) * PAGE}`, [orgId]);
  return { list: list.slice(0, PAGE), more: list.length > PAGE };
}
