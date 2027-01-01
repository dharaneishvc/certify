import type { User } from "@/lib/types";
import type { Db } from "./db";

/** A problem the person can fix. Its message is shown on the form as it is. */
class UserError extends Error {}

export function fail(message: string): never {
  throw new UserError(message);
}

const constraintMessages: Record<string, string> = {
  person_handle_key: "That profile address is taken. Try another.",
  person_handle_check: "A profile address has 3 to 40 lowercase letters, digits and single dashes.",
  person_email_pkey: "That email is already used by an account.",
  organisation_slug_key: "That address is taken. Try another.",
  organisation_slug_check: "An address has 2 to 60 lowercase letters, digits and single dashes.",
  organisation_website_check: "The website must start with https://",
  organisation_domain_check: "Type a domain like example.com, without https:// or a path.",
  organisation_logo_check: "The logo must be a PNG, JPEG or WebP under 290 KB.",
  organisation_description_check: "The description can have at most 2000 characters.",
  template_name_key: "This organisation already has a template with that name.",
  template_accent_check: "Pick a colour like #4338ca.",
  template_validity_months_check: "Validity is 1 to 600 months, or empty for no expiry.",
  template_body_check: "The text can have at most 2000 characters.",
  invite_email_check: "Type a valid email.",
  membership_check: "Give a title to print under your name, like Director.",
  credential_template_id_fkey: "This template was just used or deleted by someone else. Reload the page.",
  org_key_one_active: "Someone else just made a new key. Reload the page.",
  organisation_parent_id_fkey: "This organisation has sub-organisations. Remove them first.",
};

/** Turns any error into a message for the form. Unknown errors are logged and given a general message. */
export function messageOf(e: unknown): string {
  if (e instanceof UserError) return e.message;
  const pg = e as { code?: string; constraint?: string };
  if (pg?.constraint && constraintMessages[pg.constraint]) return constraintMessages[pg.constraint];
  if (pg?.code === "23505") return "That is already used.";
  if (pg?.code === "23503") return "This is linked from somewhere else, so it cannot be changed this way.";
  if (pg?.code === "23514") return "Some values are not allowed. Check the lengths, links and emails.";
  console.error(e);
  return "Something went wrong. Please try again.";
}

export async function audit(
  db: Db, actor: Pick<User, "id" | "email"> | null, orgId: number | null, action: string, entity: string, id: number | string | null, before?: unknown, after?: unknown,
) {
  await db.query(
    "insert into audit_log (actor_id, actor_email, org_id, action, entity, entity_id, before, after) values ($1, $2, $3, $4, $5, $6, $7, $8)",
    [actor?.id ?? null, actor?.email ?? null, orgId, action, entity, id === null ? null : String(id),
      before === undefined ? null : JSON.stringify(before), after === undefined ? null : JSON.stringify(after)],
  );
}

/** Counts attempts in the database, so every app server shares the limit. Fails once max is reached within the window. */
export async function limit(db: Db, key: string, max: number, seconds: number, message: string) {
  const r = await db.query(
    `with recent as (select count(*)::int as n from rate_event where key = $1 and at > now() - make_interval(secs => $3))
     insert into rate_event (key) select $1 from recent where n < $2 returning 1`, [key, max, seconds]);
  if (!r.rowCount) fail(message);
}
