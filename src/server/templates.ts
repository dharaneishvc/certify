import { cleanFields, tidy, unknownPlaceholders, type Field } from "@/lib/rules";
import type { User } from "@/lib/types";
import { pool, row, rows, tx, type Db } from "./db";
import { audit, fail } from "./errors";
import { requireRole } from "./orgs";

export type Template = {
  id: number; org_id: number; name: string; title: string; body: string; fields: Field[]; accent: string;
  validity_months: number | null; archived: boolean; version: number; updated_at: Date;
  signatories: { person_id: number; name: string; title: string }[]; issued: number;
};

const COLS = `t.id, t.org_id, t.name, t.title, t.body, t.fields, t.accent, t.validity_months, t.archived, t.version, t.updated_at,
  coalesce((select json_agg(json_build_object('person_id', s.person_id, 'name', p.name, 'title', m.sign_title) order by s.position)
     from template_signatory s join person p on p.id = s.person_id join membership m on m.org_id = s.org_id and m.person_id = s.person_id
    where s.template_id = t.id and m.can_sign), '[]') as signatories,
  (select count(*)::int from credential c where c.template_id = t.id) as issued`;

export async function templates(orgId: number, withArchived = false) {
  return rows<Template>(`select ${COLS} from template t where t.org_id = $1 ${withArchived ? "" : "and not t.archived"} order by t.archived, t.name`, [orgId]);
}

/** lock: one issue at a time per template, so two quick clicks do not issue the same certificate twice. */
export async function getTemplate(id: number, orgId: number, db: Db = pool(), lock = false) {
  return row<Template>(`select ${COLS} from template t where t.id = $1 and t.org_id = $2 ${lock ? "for no key update of t" : ""}`, [id, orgId], db);
}

/** Members who agreed to have their name printed. */
export async function signers(orgId: number) {
  return rows<{ person_id: number; name: string; title: string }>(
    `select m.person_id, p.name, m.sign_title as title from membership m join person p on p.id = m.person_id
      where m.org_id = $1 and m.can_sign order by p.name`, [orgId]);
}

type TemplateInput = {
  id?: number | null; version?: number | null; name: string; title: string; body: string;
  fields: { label: string; required?: boolean }[]; accent?: string; validity_months?: number | null; signatories: number[];
};

/** Longest template name, printed title and text, as the database allows. */
export const TEMPLATE_MAX = { name: 120, title: 160, body: 2000 };

/** Adds or edits a template. Certificates already issued keep what they were signed with. Returns warnings. */
export async function saveTemplate(user: User, orgId: number, i: TemplateInput) {
  const name = tidy(i.name);
  const title = tidy(i.title);
  if (name.length < 2) fail("Give the template a name, like Workshop participation 2025.");
  if (name.length > TEMPLATE_MAX.name) fail(`The template name can have at most ${TEMPLATE_MAX.name} characters.`);
  if (title.length < 2) fail("Give the title printed on the certificate, like Certificate of Participation.");
  if (title.length > TEMPLATE_MAX.title) fail(`The printed title can have at most ${TEMPLATE_MAX.title} characters.`);
  let fields: Field[];
  try { fields = cleanFields(i.fields); } catch (e) { fail((e as Error).message); }
  const body = i.body.replace(/\r\n/g, "\n").trim();
  const accent = (i.accent || "#4338ca").toLowerCase();
  const people = [...new Set(i.signatories)];
  if (people.length > 3) fail("A certificate can have at most 3 signatories.");
  const warnings = unknownPlaceholders(`${title}\n${body}`, fields).map((k) => `{{${k}}} is not a field of this template, so it is printed as it is.`);
  const values = [orgId, name, title, body, JSON.stringify(fields), accent, i.validity_months ?? null];

  const id = await tx(async (c) => {
    await requireRole(user, orgId, "issuer", c);
    let id = i.id;
    if (id) {
      const before = await row<{ version: number; name: string; title: string; body: string; fields: Field[] }>(
        "select version, name, title, body, fields from template where id = $1 and org_id = $2 for update", [id, orgId], c);
      if (!before) fail("This template is not there any more.");
      if (i.version && before.version !== i.version) fail("Someone else changed this template after you opened it. Reload the page and make your change again.");
      await c.query(
        `update template set name = $2, title = $3, body = $4, fields = $5, accent = $6, validity_months = $7, version = version + 1, updated_at = now()
          where org_id = $1 and id = $8`, [...values, id]);
      await c.query("delete from template_signatory where template_id = $1", [id]);
      await audit(c, user, orgId, "edit template", "template", id, before, { name, title, body, fields });
    } else {
      id = (await row<{ id: number }>("insert into template (org_id, name, title, body, fields, accent, validity_months) values ($1, $2, $3, $4, $5, $6, $7) returning id", values, c))!.id;
      await audit(c, user, orgId, "add template", "template", id, null, { name, title });
    }
    const signed = await c.query(
      `insert into template_signatory (template_id, org_id, person_id, position)
       select $1::bigint, m.org_id, m.person_id, array_position($3::bigint[], m.person_id) from membership m
        where m.org_id = $2 and m.can_sign and m.person_id = any($3)`, [id, orgId, people]);
    if (signed.rowCount !== people.length) fail("A chosen signatory has not agreed to sign for this organisation. Pick from the list.");
    return id;
  });
  return { id, warnings };
}

export async function setArchived(user: User, orgId: number, id: number, archived: boolean) {
  await tx(async (c) => {
    await requireRole(user, orgId, "issuer", c);
    const t = await row<{ name: string }>("update template set archived = $3 where id = $1 and org_id = $2 returning name", [id, orgId, archived], c);
    if (!t) fail("This template is not there any more.");
    await audit(c, user, orgId, archived ? "archive template" : "restore template", "template", id, null, t);
  });
}

/** Only an unused template is deleted. A used one is archived instead, so its certificates keep their link. */
export async function deleteTemplate(user: User, orgId: number, id: number) {
  await tx(async (c) => {
    await requireRole(user, orgId, "issuer", c);
    if (await row("select 1 from credential where template_id = $1 limit 1", [id], c)) fail("Certificates were issued with this template. Archive it instead.");
    const t = await row<{ name: string }>("delete from template where id = $1 and org_id = $2 returning name", [id, orgId], c);
    if (!t) fail("This template is not there any more.");
    await audit(c, user, orgId, "delete template", "template", id, t, null);
  });
}
