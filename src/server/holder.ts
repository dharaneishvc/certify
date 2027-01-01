import { cleanEmail, tidy, today } from "@/lib/rules";
import { VISIBILITY_LABEL, type State, type User, type Visibility } from "@/lib/types";
import { STATE } from "./credentials";
import { row, rows, tx } from "./db";
import { audit, fail } from "./errors";
import { site } from "./site";

type Held = {
  id: string; title: string; org_name: string; org_slug: string; issued_on: string; expires_on: string | null; state: State; visibility: Visibility;
};

/** Every certificate sent to any of the person's emails. Nothing to claim: proving the email is enough. */
export async function myCredentials(personId: number) {
  return rows<Held>(
    `select c.id, c.payload->>'title' as title, o.name as org_name, o.slug as org_slug, c.payload->>'issuedOn' as issued_on,
            c.payload->>'expiresOn' as expires_on, ${STATE} as state, c.visibility
       from credential c join org_key k on k.id = c.key_id join organisation o on o.id = c.org_id join person_email e on e.email = c.recipient_email
      where e.person_id = $2 order by issued_on desc, c.id`, [today(site.timeZone), personId]);
}

export async function setVisibility(user: User, id: string, visibility: string) {
  if (!Object.hasOwn(VISIBILITY_LABEL, visibility)) fail("Pick who can see it.");
  const r = await tx(async (c) => {
    const done = await c.query(
      `update credential c set visibility = $3 from person_email e
        where c.id = $1 and e.email = c.recipient_email and e.person_id = $2`, [id, user.id, visibility]);
    if (done.rowCount) await audit(c, user, null, "set visibility", "credential", id, null, { visibility });
    return done.rowCount;
  });
  if (!r) fail("Only the person it was issued to can change this.");
}

export async function me(personId: number) {
  return (await row<{ id: number; name: string; handle: string | null; headline: string | null; profile_public: boolean }>(
    "select id, name, handle, headline, profile_public from person where id = $1", [personId]))!;
}

export async function saveProfile(user: User, i: { name: string; handle: string; headline: string; profile_public: boolean }) {
  const name = tidy(i.name);
  if (!name) fail("Give your name.");
  const handle = i.handle.trim().toLowerCase() || null;
  if (i.profile_public && !handle) fail("Pick a profile address to make your profile public.");
  await tx(async (c) => {
    const before = await row("select name, handle, headline, profile_public from person where id = $1 for update", [user.id], c);
    const after = { name, handle, headline: tidy(i.headline) || null, profile_public: i.profile_public };
    await c.query("update person set name = $2, handle = $3, headline = $4, profile_public = $5 where id = $1", [user.id, name, handle, after.headline, after.profile_public]);
    await audit(c, user, null, "edit profile", "person", user.id, before, after);
  });
}

export async function emails(personId: number) {
  return rows<{ email: string; is_primary: boolean; certificates: number }>(
    `select e.email, e.is_primary, (select count(*)::int from credential c where c.recipient_email = e.email) as certificates
       from person_email e where e.person_id = $1 order by e.is_primary desc, e.email`, [personId]);
}

export async function makePrimary(user: User, rawEmail: string) {
  const email = cleanEmail(rawEmail);
  await tx(async (c) => {
    if (!(await row("select 1 from person_email where email = $1 and person_id = $2", [email, user.id], c))) fail("This email is not on your account.");
    await c.query("update person_email set is_primary = false where person_id = $1 and is_primary", [user.id]);
    await c.query("update person_email set is_primary = true where email = $1", [email]);
    await audit(c, user, null, "change primary email", "person", user.id, { email: user.email }, { email });
  });
}

/** Certificates sent to a removed email no longer show for this person, until they add it again. */
export async function removeEmail(user: User, rawEmail: string) {
  const email = cleanEmail(rawEmail);
  await tx(async (c) => {
    const e = await row<{ is_primary: boolean }>("select is_primary from person_email where email = $1 and person_id = $2", [email, user.id], c);
    if (!e) fail("This email is not on your account.");
    if (e.is_primary) fail("This is your main email. Make another email the main one first.");
    await c.query("delete from person_email where email = $1", [email]);
    await audit(c, user, null, "remove email", "person", user.id, { email }, null);
  });
}

export async function sessions(personId: number) {
  return rows<{ token_hash: string; via: string; created_at: Date; user_agent: string | null }>(
    "select token_hash, via, created_at, user_agent from session where person_id = $1 and expires_at > now() order by created_at desc", [personId]);
}

export async function endOtherSessions(user: User, keep: string | null) {
  await tx(async (c) => {
    await c.query("delete from session where person_id = $1 and token_hash <> coalesce($2, '')", [user.id, keep]);
    await audit(c, user, null, "sign out other devices", "person", user.id);
  });
}

/**
 * Deletes the account: emails, sessions, memberships and profile. Certificates stay with the organisations
 * that issued them, and come back if the person makes a new account with the same email.
 */
export async function deleteAccount(user: User) {
  await tx(async (c) => {
    const sole = await row<{ name: string }>(
      `select o.name from membership m join organisation o on o.id = m.org_id
        where m.person_id = $1 and m.role = 'admin' and o.parent_id is null
          and not exists (select 1 from membership x where x.org_id = m.org_id and x.role = 'admin' and x.person_id <> $1) limit 1`, [user.id], c);
    if (sole) fail(`You are the only admin of ${sole.name}. Make someone else an admin first.`);
    await audit(c, null, null, "delete account", "person", user.id);
    await c.query("delete from person where id = $1", [user.id]);
  });
}

/** A public profile: only certificates the holder chose to show, and only real ones. */
export async function profile(handle: string) {
  const p = await row<{ id: number; name: string; handle: string; headline: string | null }>(
    "select id, name, handle, headline from person where handle = $1 and profile_public", [handle.toLowerCase()]);
  if (!p) return undefined;
  const list = (await myCredentials(p.id)).filter((c) => c.visibility === "profile" && (c.state === "valid" || c.state === "expired"));
  return { ...p, list };
}
