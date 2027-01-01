import { promises as dns } from "node:dns";
import { randomToken } from "@/lib/crypto";
import { cleanEmail, isEmail, slugify, tidy } from "@/lib/rules";
import { ORG_KINDS, ROLES, type Doc, type Role, type User } from "@/lib/types";
import { pool, row, rows, tx, type Db } from "./db";
import { audit, fail, limit } from "./errors";
import { createKey } from "./keys";
import { queueMail } from "./mail";
import { link, site } from "./site";

const MAX_DEPTH = 4;

export type Org = {
  id: number; slug: string; name: string; kind: string; parent_id: number | null; description: string | null; website: string | null;
  has_logo: boolean; domain: string | null; domain_token: string | null; domain_verified_at: Date | null; domain_checked_at: Date | null;
  status: "active" | "closed" | "suspended"; status_note: string | null; created_at: Date;
};

const ORG_COLS = `o.id, o.slug, o.name, o.kind, o.parent_id, o.description, o.website, o.logo is not null as has_logo, o.domain, o.domain_token,
  o.domain_verified_at, o.domain_checked_at, o.status, o.status_note, o.created_at`;

export async function getOrg(slug: string, db: Db = pool()) {
  return row<Org>(`select ${ORG_COLS} from organisation o where o.slug = $1`, [slug], db);
}

export async function orgLogo(slug: string) {
  return (await row<{ logo: string | null }>("select logo from organisation where slug = $1", [slug]))?.logo ?? null;
}

type Level = { id: number; slug: string; name: string; status: Org["status"]; domain: string | null; domain_verified_at: Date | null; role: Role | null };

/** The organisation and everything above it, nearest first, with the person's own role at each level. */
export async function chain(orgId: number, db: Db = pool(), personId: number | null = null) {
  return rows<Level>(
    `with recursive up as (
       select id, parent_id, 0 as depth from organisation where id = $1
       union all select o.id, o.parent_id, up.depth + 1 from organisation o join up on o.id = up.parent_id)
     select o.id, o.slug, o.name, o.status, o.domain, o.domain_verified_at, m.role
       from up join organisation o on o.id = up.id left join membership m on m.org_id = o.id and m.person_id = $2 order by up.depth`, [orgId, personId], db);
}

/** Can issue only when it and everything above it is active. */
export function chainStatus(up: Level[]): Org["status"] {
  return up.some((o) => o.status === "suspended") ? "suspended" : up.some((o) => o.status === "closed") ? "closed" : "active";
}

/** A suspended organisation can still revoke, but it cannot make this site send emails for it. */
export async function isSuspended(db: Db, orgId: number) {
  return chainStatus(await chain(orgId, db)) === "suspended";
}

export async function notSuspended(db: Db, orgId: number) {
  if (await isSuspended(db, orgId)) fail("The platform has suspended this organisation, so it cannot send emails.");
}

/** The nearest verified domain, its own or a parent's. */
export function verifiedDomain(up: Level[]) {
  const d = up.find((o) => o.domain && o.domain_verified_at);
  return d ? { domain: d.domain!, of: d.name, own: d === up[0] } : null;
}

/** What a certificate says about who issued it. */
export function issuerInfo(up: Level[]): Doc["issuer"] {
  return { id: up[0].id, name: up[0].name, within: up.slice(1).map((o) => o.name).join(", ") || null, domain: verifiedDomain(up)?.domain ?? null };
}

const rank = (role: Role | null) => (role ? ROLES.indexOf(role) : -1);
export const atLeast = (role: Role | null, min: Role) => rank(role) >= rank(min);

/** The highest role at any level: an admin of a college is one in each of its departments. */
export const bestRole = (up: Level[]) => up.map((o) => o.role).sort((a, b) => rank(b) - rank(a))[0] ?? null;

export async function roleIn(personId: number, orgId: number, db: Db = pool()) {
  return bestRole(await chain(orgId, db, personId));
}

export async function requireRole(user: User, orgId: number, min: Role, db: Db = pool()) {
  const role = await roleIn(user.id, orgId, db);
  if (!atLeast(role, min)) fail(min === "admin" ? "Only an admin of this organisation can do this." : "You do not have access to do this here.");
}

type OrgInput = { name: string; slug?: string; kind: string; parentId?: number | null; description?: string | null; website?: string | null };

function cleanOrg(i: OrgInput) {
  const name = tidy(i.name);
  if (name.length < 2) fail("Give the organisation's name.");
  if (!(ORG_KINDS as readonly string[]).includes(i.kind)) fail("Pick what kind of organisation it is.");
  const website = tidy(i.website) || null;
  if (website && !/^https:\/\/[^\s]+$/.test(website)) fail("The website must start with https://");
  return { name, kind: i.kind, description: (i.description ?? "").trim() || null, website };
}

/** Anyone signed in can start a top-level organisation. A sub-organisation needs an admin of its parent. */
export async function createOrg(user: User, input: OrgInput) {
  const o = cleanOrg(input);
  const slug = slugify(input.slug || o.name);
  if (slug.length < 2) fail("Give an address with at least 2 letters or digits.");
  return tx(async (c) => {
    if (input.parentId) {
      await requireRole(user, input.parentId, "admin", c);
      const up = await chain(input.parentId, c);
      if (chainStatus(up) !== "active") fail("The parent organisation is not active.");
      if (up.length >= MAX_DEPTH) fail(`Organisations can be nested at most ${MAX_DEPTH} levels deep.`);
    } else {
      if (await row("select 1 from membership m join organisation o on o.id = m.org_id where m.person_id = $1 and m.role = 'admin' and o.status = 'suspended'", [user.id], c)) {
        fail("The platform has suspended an organisation you run, so you cannot start another one.");
      }
      await limit(c, `new-org:${user.id}`, 5, 86400, "You can start at most 5 organisations a day.");
    }
    const created = (await row<{ id: number }>(
      `insert into organisation (slug, name, kind, parent_id, description, website) values ($1, $2, $3, $4, $5, $6) returning id`,
      [slug, o.name, o.kind, input.parentId ?? null, o.description, o.website], c))!;
    if (!input.parentId) await c.query("insert into membership (org_id, person_id, role) values ($1, $2, 'admin')", [created.id, user.id]);
    await createKey(c, created.id);
    await audit(c, user, created.id, "create organisation", "organisation", created.id, null, { slug, ...o, parentId: input.parentId ?? null });
    return { id: created.id, slug };
  });
}

export async function updateOrg(user: User, orgId: number, input: OrgInput) {
  const o = cleanOrg(input);
  await tx(async (c) => {
    await requireRole(user, orgId, "admin", c);
    const before = await row(`select name, kind, description, website from organisation where id = $1 for update`, [orgId], c);
    await c.query("update organisation set name = $2, kind = $3, description = $4, website = $5 where id = $1", [orgId, o.name, o.kind, o.description, o.website]);
    await audit(c, user, orgId, "edit organisation", "organisation", orgId, before, o);
  });
}

/** PNG, JPEG or WebP, checked by its first bytes, under 290 KB. null removes the logo. */
export async function setLogo(user: User, orgId: number, file: File | null) {
  let logo: string | null = null;
  if (file && file.size) {
    if (file.size > 290_000) fail("The logo must be under 290 KB.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const type = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? "png"
      : bytes[0] === 0xff && bytes[1] === 0xd8 ? "jpeg"
      : bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP" ? "webp" : null;
    if (!type) fail("The logo must be a PNG, JPEG or WebP image.");
    logo = `data:image/${type};base64,${bytes.toString("base64")}`;
  }
  await tx(async (c) => {
    await requireRole(user, orgId, "admin", c);
    await c.query("update organisation set logo = $2 where id = $1", [orgId, logo]);
    await audit(c, user, orgId, logo ? "change logo" : "remove logo", "organisation", orgId);
  });
}

/** Saves the domain to prove. Changing it starts over: the old proof does not count for a new domain. */
export async function setDomain(user: User, orgId: number, raw: string) {
  const domain = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, "") || null;
  await tx(async (c) => {
    await requireRole(user, orgId, "admin", c);
    const before = await row<{ domain: string | null }>("select domain from organisation where id = $1 for update", [orgId], c);
    if (before?.domain === domain) return;
    await c.query(
      "update organisation set domain = $2, domain_token = $3, domain_verified_at = null, domain_checked_at = null where id = $1",
      [orgId, domain, domain ? randomToken(18) : null]);
    await audit(c, user, orgId, "set domain", "organisation", orgId, before, { domain });
  });
}

export const txtName = (domain: string) => `_certify.${domain}`;
export const txtValue = (token: string) => `certify-verify=${token}`;

type Resolver = (name: string) => Promise<string[][]>;

type Claim = { id: number; domain: string; domain_token: string; domain_verified_at: Date | null };

/** Looks up the DNS record. Without it a domain loses its mark; if DNS does not answer, nothing changes. */
async function lookUp(o: Claim, by: User | null, resolve: Resolver) {
  const records = await resolve(txtName(o.domain)).catch((e: NodeJS.ErrnoException) =>
    e.code === "ENOTFOUND" || e.code === "ENODATA" ? [] : fail("DNS did not answer, so nothing was changed. Try again in a few minutes."));
  const found = records.some((parts) => parts.join("").trim() === txtValue(o.domain_token));
  await tx(async (c) => {
    await c.query(
      `update organisation set domain_checked_at = now(), domain_verified_at = case when $2 then coalesce(domain_verified_at, now()) end
        where id = $1 and domain = $3`, [o.id, found, o.domain]);
    if (found !== !!o.domain_verified_at) await audit(c, by, o.id, found ? "domain verified" : "domain no longer verified", "organisation", o.id, null, { domain: o.domain });
  });
  return found;
}

export async function checkDomain(user: User, orgId: number, resolve: Resolver = dns.resolveTxt) {
  await requireRole(user, orgId, "admin");
  const o = await row<Claim>("select id, domain, domain_token, domain_verified_at from organisation where id = $1 and domain is not null", [orgId]);
  if (!o) fail("Save a domain first.");
  await limit(pool(), `dns:${orgId}`, 20, 3600, "Too many checks. Wait an hour; DNS changes can take that long anyway.");
  return lookUp(o, user, resolve);
}

/** Every proved domain is looked up again each week. In random order, so one that never answers does not hold up the rest. */
export async function recheckDomains(resolve: Resolver = dns.resolveTxt) {
  const due = await rows<Claim>(
    `select id, domain, domain_token, domain_verified_at from organisation
      where domain_verified_at is not null and domain_checked_at < now() - interval '7 days' order by random() limit 50`);
  for (const o of due) await lookUp(o, null, resolve).catch(() => {});
}

/** Closed: cannot issue; what it issued still verifies. A suspended organisation is reopened only by the platform. */
export async function setClosed(user: User, orgId: number, closed: boolean) {
  await tx(async (c) => {
    await requireRole(user, orgId, "admin", c);
    const o = (await row<{ status: string }>("select status from organisation where id = $1 for update", [orgId], c))!;
    if (o.status === "suspended") fail("The platform has suspended this organisation. Contact the platform admins.");
    await c.query("update organisation set status = $2 where id = $1", [orgId, closed ? "closed" : "active"]);
    await audit(c, user, orgId, closed ? "close organisation" : "reopen organisation", "organisation", orgId);
  });
}

/** Only an organisation that never issued anything and has no sub-organisations can be deleted. */
export async function deleteOrg(user: User, orgId: number) {
  await tx(async (c) => {
    await requireRole(user, orgId, "admin", c);
    if (await row("select 1 from credential where org_id = $1 limit 1", [orgId], c)) fail("This organisation has issued certificates, so it cannot be deleted. Close it instead.");
    if (await row("select 1 from organisation where parent_id = $1 limit 1", [orgId], c)) fail("This organisation has sub-organisations. Delete those first.");
    const parent = (await row<{ parent_id: number | null; name: string }>("select parent_id, name from organisation where id = $1", [orgId], c))!;
    await c.query("delete from organisation where id = $1", [orgId]);
    await audit(c, user, parent.parent_id, "delete organisation", "organisation", orgId, { name: parent.name }, null);
  });
}

export async function children(orgId: number) {
  return rows<{ id: number; slug: string; name: string; kind: string; status: string }>(
    "select id, slug, name, kind, status from organisation where parent_id = $1 order by name", [orgId]);
}

/** Organisations the person belongs to, and those under them, with the role they have in each. */
export async function myOrgs(personId: number) {
  return rows<{ id: number; slug: string; name: string; kind: string; status: string; role: Role; depth: number; path: string }>(
    `with recursive down as (
       select o.id, o.slug, o.name, o.kind, o.status, m.role, 0 as depth, o.name::text as path
         from membership m join organisation o on o.id = m.org_id where m.person_id = $1
       union all
       select o.id, o.slug, o.name, o.kind, o.status, d.role, d.depth + 1, d.path || ' / ' || o.name
         from organisation o join down d on o.parent_id = d.id where d.depth < 6)
     select distinct on (id) id, slug, name, kind, status, role, depth, path from down order by id, role desc`, [personId])
    .then((list) => list.sort((a, b) => a.path.localeCompare(b.path)));
}

// Members and invitations

export async function members(orgId: number) {
  return rows<{ person_id: number; name: string; email: string; role: Role; can_sign: boolean; sign_title: string | null; added_at: Date }>(
    `select m.person_id, p.name, e.email, m.role, m.can_sign, m.sign_title, m.added_at
       from membership m join person p on p.id = m.person_id join person_email e on e.person_id = p.id and e.is_primary
      where m.org_id = $1 order by m.role desc, p.name`, [orgId]);
}

export async function invites(orgId: number) {
  return rows<{ email: string; role: Role; created_at: Date }>("select email, role, created_at from invite where org_id = $1 order by created_at", [orgId]);
}

function checkRole(role: string): Role {
  if (!ROLES.includes(role as Role)) fail("Pick a role.");
  return role as Role;
}

export async function invite(user: User, orgId: number, rawEmail: string, rawRole: string) {
  const email = cleanEmail(rawEmail);
  const role = checkRole(rawRole);
  if (!isEmail(email)) fail("Type a valid email.");
  await tx(async (c) => {
    await requireRole(user, orgId, "admin", c);
    await notSuspended(c, orgId);
    await limit(c, `invite:${orgId}`, 100, 86400, "At most 100 invitations a day per organisation.");
    if (await row("select 1 from membership m join person_email e on e.person_id = m.person_id where m.org_id = $1 and e.email = $2", [orgId, email], c)) {
      fail("This person is already a member. Change their role in the list instead.");
    }
    await c.query(
      "insert into invite (org_id, email, role, invited_by) values ($1, $2, $3, $4) on conflict (org_id, email) do update set role = $3, invited_by = $4, created_at = now()",
      [orgId, email, role, user.id]);
    const o = (await row<{ name: string }>("select name from organisation where id = $1", [orgId], c))!;
    await queueMail(c, [{
      to: email,
      subject: `${user.name} invited you to ${o.name} on ${site.shortName}`,
      text: `${user.name} (${user.email}) invited you to join ${o.name} as ${role}.\n\nSign in to ${site.name} with this email to accept: ${link("/me")}`,
    }]);
    await audit(c, user, orgId, "invite", "member", email, null, { email, role });
  });
}

export async function cancelInvite(user: User, orgId: number, email: string) {
  await tx(async (c) => {
    await requireRole(user, orgId, "admin", c);
    const r = await c.query("delete from invite where org_id = $1 and email = $2", [orgId, email]);
    if (!r.rowCount) fail("This invitation is no longer there.");
    await audit(c, user, orgId, "cancel invite", "member", email);
  });
}

/** Invitations sent to any of the person's emails. */
export async function myInvites(personId: number) {
  return rows<{ org_id: number; slug: string; name: string; role: Role; email: string }>(
    `select i.org_id, o.slug, o.name, i.role, i.email from invite i join organisation o on o.id = i.org_id
       join person_email e on e.email = i.email where e.person_id = $1 order by i.created_at`, [personId]);
}

/** Answers every invitation to this organisation, whichever email it went to. The highest role counts; joining never lowers one. */
export async function answerInvite(user: User, orgId: number, accept: boolean) {
  await tx(async (c) => {
    const { role } = (await row<{ role: Role | null }>(
      `with mine as (delete from invite i using person_email e where i.org_id = $1 and e.email = i.email and e.person_id = $2 returning i.role)
       select max(role) as role from mine`, [orgId, user.id], c))!;
    if (!role) fail("This invitation is no longer there.");
    if (accept) {
      await c.query(
        `insert into membership as m (org_id, person_id, role) values ($1, $2, $3)
         on conflict (org_id, person_id) do update set role = greatest(m.role, excluded.role)`, [orgId, user.id, role]);
    }
    await audit(c, user, orgId, accept ? "join" : "decline invite", "member", user.id, null, { role });
  });
}

/** A top-level organisation always keeps at least one admin. Under a parent, the parent's admins are enough. */
async function keepAnAdmin(c: Db, orgId: number, personId: number) {
  const o = (await row<{ parent_id: number | null }>("select parent_id from organisation where id = $1 for update", [orgId], c))!;
  if (o.parent_id) return;
  const others = await row<{ n: number }>("select count(*)::int as n from membership where org_id = $1 and role = 'admin' and person_id <> $2", [orgId, personId], c);
  if (!others?.n) fail("An organisation needs at least one admin. Make someone else an admin first.");
}

/** A member with their name, so the log still says who it was after they are gone. */
async function member(c: Db, orgId: number, personId: number) {
  return row<{ name: string; email: string; role: Role }>(
    `select p.name, e.email, m.role from membership m join person p on p.id = m.person_id join person_email e on e.person_id = p.id and e.is_primary
      where m.org_id = $1 and m.person_id = $2`, [orgId, personId], c);
}

export async function setRole(user: User, orgId: number, personId: number, rawRole: string) {
  const role = checkRole(rawRole);
  await tx(async (c) => {
    await requireRole(user, orgId, "admin", c);
    const m = await member(c, orgId, personId);
    if (!m) fail("This person is no longer a member.");
    if (m.role === role) return;
    if (m.role === "admin") await keepAnAdmin(c, orgId, personId);
    await c.query("update membership set role = $3 where org_id = $1 and person_id = $2", [orgId, personId, role]);
    await audit(c, user, orgId, "change role", "member", personId, m, { role });
  });
}

/** An admin removes a member, or a member leaves. Their name comes off the templates they signed. */
export async function removeMember(user: User, orgId: number, personId: number) {
  await tx(async (c) => {
    if (personId !== user.id) await requireRole(user, orgId, "admin", c);
    const m = await member(c, orgId, personId);
    if (!m) fail("This person is no longer a member.");
    if (m.role === "admin") await keepAnAdmin(c, orgId, personId);
    await c.query("delete from membership where org_id = $1 and person_id = $2", [orgId, personId]);
    await audit(c, user, orgId, personId === user.id ? "leave" : "remove member", "member", personId, m, null);
  });
}

/** Only the member can agree to have their name printed. Withdrawing takes it off every template at once. */
export async function setSigning(user: User, orgId: number, canSign: boolean, rawTitle: string) {
  const title = tidy(rawTitle, 100) || null;
  if (canSign && !title) fail("Give a title to print under your name, like Director.");
  await tx(async (c) => {
    const r = await c.query("update membership set can_sign = $3, sign_title = $4 where org_id = $1 and person_id = $2", [orgId, user.id, canSign, title]);
    if (!r.rowCount) fail("Only members of this organisation can sign its certificates. Ask an admin to invite you here.");
    if (!canSign) await c.query("delete from template_signatory where org_id = $1 and person_id = $2", [orgId, user.id]);
    await audit(c, user, orgId, canSign ? "agree to sign" : "stop signing", "member", user.id, null, { title });
  });
}

// Signing keys

export async function keys(orgId: number) {
  return rows<{ id: number; public_key: Buffer; status: string; status_reason: string | null; created_at: Date; retired_at: Date | null; used: number }>(
    `select k.id, k.public_key, k.status, k.status_reason, k.created_at, k.retired_at, (select count(*)::int from credential c where c.org_id = k.org_id and c.key_id = k.id) as used
       from org_key k where k.org_id = $1 order by k.id desc`, [orgId]);
}

/** A new key for what is issued from now on. The old one still verifies what it signed. */
export async function rotateKey(user: User, orgId: number) {
  await tx(async (c) => {
    await requireRole(user, orgId, "admin", c);
    await c.query("update org_key set status = 'retired', retired_at = now() where org_id = $1 and status = 'active'", [orgId]);
    const id = await createKey(c, orgId);
    await audit(c, user, orgId, "new signing key", "key", id);
  });
}

/** For a leaked key: everything it signed stops verifying. Issue those again with the new key. */
export async function revokeKey(user: User, orgId: number, keyId: number, rawReason: string) {
  const reason = tidy(rawReason, 300);
  if (!reason) fail("Say why the key is revoked, for example: the server was broken into.");
  await tx(async (c) => {
    await requireRole(user, orgId, "admin", c);
    const k = await row<{ status: string }>("select status from org_key where id = $1 and org_id = $2 for update", [keyId, orgId], c);
    if (!k) fail("This key is not there.");
    if (k.status === "revoked") fail("This key is already revoked.");
    await c.query("update org_key set status = 'revoked', status_reason = $2, retired_at = coalesce(retired_at, now()) where id = $1", [keyId, reason]);
    if (k.status === "active") await createKey(c, orgId);
    await audit(c, user, orgId, "revoke signing key", "key", keyId, null, { reason });
  });
}
