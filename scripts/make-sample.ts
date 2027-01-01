// npm run sample:make   writes db/sample.sql: invented organisations, people, templates and signed certificates.
// Run it again after changing the schema or the document format. Everything random comes from a fixed seed,
// so the file (and every certificate ID in it) is the same each time. The sample MASTER_KEY is public on purpose.
import { createHash, createPrivateKey, createPublicKey } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { masterFp, newId, readMasterKey, SAMPLE_MASTER_KEY, seal, signDoc } from "../src/lib/crypto.ts";
import { buildDoc } from "../src/lib/doc.ts";
import { addMonths, type Field } from "../src/lib/rules.ts";
import type { Doc } from "../src/lib/types.ts";

/** Fixed "random" bytes for a label. Only for sample data. */
const seeded = (label: string, n: number) => createHash("sha256").update(`certify-sample:${label}`).digest().subarray(0, n);
const sampleId = (label: string) => newId(seeded(`id:${label}`, 12));
const sampleToken = (label: string, n: number) => seeded(`token:${label}`, n).toString("base64url");
function sampleKeyPair(label: string) {
  const seed = seeded(`key:${label}`, 32);
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]); // PKCS#8 header for an Ed25519 seed
  const publicKey = Buffer.from(createPublicKey(createPrivateKey({ key: der, format: "der", type: "pkcs8" })).export({ format: "jwk" }).x!, "base64url");
  return { publicKey, seed };
}

const root = join(import.meta.dirname, "..");
const master = readMasterKey(SAMPLE_MASTER_KEY);
const out: string[] = [];
const q = (v: unknown): string => {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  if (Buffer.isBuffer(v)) return `'\\x${v.toString("hex")}'`;
  if (typeof v === "object") return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  return `'${String(v).replace(/'/g, "''")}'`;
};
const raw = (sql: string) => ({ sql });
const val = (v: unknown) => (v && typeof v === "object" && "sql" in v ? (v as { sql: string }).sql : q(v));
function insert(table: string, rows: Record<string, unknown>[], identity = true) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  out.push(`insert into ${table} (${cols.join(", ")})${identity ? " overriding system value" : ""} values\n${rows.map((r) => `  (${cols.map((c) => val(r[c])).join(", ")})`).join(",\n")};\n`);
}

// People. The emails are on .example domains, which never receive mail.
const people = [
  { id: 1, name: "Platform Admin", emails: ["admin@certify.example"], platform_admin: true },
  { id: 2, name: "Meera Iyer", emails: ["meera.iyer@northwind.example"] },
  { id: 3, name: "Rahul Verma", emails: ["rahul.verma@northwind.example"] },
  { id: 4, name: "Prof. Anand Krishnan", emails: ["anand.k@sampleuni.example"] },
  { id: 5, name: "Dr. Divya Nair", emails: ["divya.nair@sampleuni.example"] },
  { id: 6, name: "Arjun Menon", emails: ["arjun.menon@sampleuni.example"] },
  { id: 7, name: "Fatima Sheikh", emails: ["fatima@greenearth.example"] },
  { id: 8, name: "Karan Mehta", emails: ["karan@citymarathon.example"] },
  { id: 9, name: "Priya Sharma", emails: ["priya.sharma@mail.example", "priya.s@sampleuni.example"], handle: "priya-sharma", headline: "Data analyst · volunteer · runner", profile_public: true },
  { id: 10, name: "John Mathew", emails: ["john.mathew@mail.example"], handle: "john-mathew", headline: "Analytics at Northwind", profile_public: true },
  { id: 11, name: "சுந்தர் ராஜன்", emails: ["sundar.rajan@mail.example"], handle: "sundar", headline: "Robotics and cloud", profile_public: true },
  { id: 12, name: "Sam Wilson", emails: ["sam@quickcerts.example"] },
];
insert("person", people.map((p) => ({
  id: p.id, name: p.name, handle: p.handle ?? null, headline: p.headline ?? null, profile_public: p.profile_public ?? false,
  platform_admin: p.platform_admin ?? false, created_at: raw("now() - interval '400 days'"),
})));
insert("person_email", people.flatMap((p) => p.emails.map((email, i) => ({ email, person_id: p.id, is_primary: i === 0 }))), false);

type Org = { id: number; slug: string; name: string; kind: string; parent?: number; description: string; website?: string; domain?: string; verified?: boolean; status?: string; note?: string };
const orgs: Org[] = [
  { id: 1, slug: "northwind", name: "Northwind Analytics", kind: "Company", description: "A data and analytics company. We train our own staff and run public bootcamps.", website: "https://northwind.example", domain: "northwind.example", verified: true },
  { id: 2, slug: "sample-university", name: "Sample University", kind: "College or university", description: "A university with schools of engineering, science and management.", website: "https://sampleuni.example", domain: "sampleuni.example", verified: true },
  { id: 3, slug: "sample-university-cse", name: "Department of Computer Science", kind: "Department", parent: 2, description: "Workshops, courses and student certificates of the department." },
  { id: 4, slug: "robotics-club", name: "Robotics Club", kind: "Club or society", parent: 3, description: "Student robotics club. Runs HackSample every year." },
  { id: 5, slug: "green-earth", name: "Green Earth Foundation", kind: "Non-profit", description: "Tree planting and clean-up drives with volunteers across the city.", domain: "greenearth.example" },
  { id: 6, slug: "city-marathon-2025", name: "City Marathon 2025", kind: "Event", description: "The 2025 city marathon: 10 km, half and full marathon.", status: "closed" },
  { id: 7, slug: "quick-certs", name: "Quick Certs Online", kind: "Training provider", description: "Online diplomas.", status: "suspended", note: "Reported for selling certificates without any training. Under review." },
];
insert("organisation", orgs.map((o) => ({
  id: o.id, slug: o.slug, name: o.name, kind: o.kind, parent_id: o.parent ?? null, description: o.description, website: o.website ?? null,
  domain: o.domain ?? null, domain_token: o.domain ? sampleToken(`domain:${o.id}`, 18) : null,
  domain_verified_at: o.verified ? raw("now() - interval '300 days'") : null, domain_checked_at: o.verified ? raw("now() - interval '2 days'") : null,
  status: o.status ?? "active", status_note: o.note ?? null, created_at: raw("now() - interval '400 days'"),
})));

const members = [
  { org_id: 1, person_id: 2, role: "admin", sign_title: "Head of Learning" },
  { org_id: 1, person_id: 3, role: "issuer" },
  { org_id: 1, person_id: 10, role: "viewer" },
  { org_id: 2, person_id: 4, role: "admin", sign_title: "Vice Chancellor" },
  { org_id: 3, person_id: 5, role: "issuer", sign_title: "Head of Department" },
  { org_id: 4, person_id: 6, role: "admin", sign_title: "Club Secretary" },
  { org_id: 5, person_id: 7, role: "admin", sign_title: "Programme Director" },
  { org_id: 6, person_id: 8, role: "admin", sign_title: "Race Director" },
  { org_id: 7, person_id: 12, role: "admin" },
];
insert("membership", members.map((m) => ({ org_id: m.org_id, person_id: m.person_id, role: m.role, can_sign: !!m.sign_title, sign_title: m.sign_title ?? null, added_at: raw("now() - interval '390 days'") })), false);
insert("invite", [
  { org_id: 1, email: "newhire@northwind.example", role: "issuer", invited_by: 2 },
  { org_id: 5, email: "priya.sharma@mail.example", role: "viewer", invited_by: 7 },
], false);

// Keys. Northwind changed its key once; Green Earth revoked a leaked one.
const keys = [
  { id: 1, org_id: 1, status: "retired" }, { id: 2, org_id: 1, status: "active" },
  { id: 3, org_id: 2, status: "active" }, { id: 4, org_id: 3, status: "active" }, { id: 5, org_id: 4, status: "active" },
  { id: 6, org_id: 5, status: "revoked", reason: "A laptop with a copy of the key was stolen." }, { id: 7, org_id: 5, status: "active" },
  { id: 8, org_id: 6, status: "active" }, { id: 9, org_id: 7, status: "active" },
].map((k) => ({ ...k, ...sampleKeyPair(String(k.id)) }));
insert("org_key", keys.map((k) => ({
  id: k.id, org_id: k.org_id, public_key: k.publicKey, private_key_enc: seal(k.seed, master, seeded(`iv:${k.id}`, 12)), master_fp: masterFp(master),
  status: k.status, status_reason: k.reason ?? null, created_at: raw("now() - interval '400 days'"),
  retired_at: k.status === "active" ? null : raw("now() - interval '200 days'"),
})));

type T = { id: number; org_id: number; name: string; title: string; body: string; fields: Field[]; validity_months?: number; signers: number[]; archived?: boolean; accent?: string };
const ACCENT = "#4338ca";
const f = (key: string, label: string, required = true): Field => ({ key, label, required });
const templates: T[] = [
  { id: 1, org_id: 1, name: "Data Analyst Bootcamp", title: "Certificate of Completion", body: "{{name}} has successfully completed {{course}}, a {{hours}}-hour hands-on programme in data analysis.", fields: [f("course", "Course"), f("hours", "Hours"), f("grade", "Grade", false)], signers: [2] },
  { id: 2, org_id: 1, name: "Cloud Safety Certification", title: "Certified Cloud Safety Practitioner", body: "{{name}} passed the Cloud Safety assessment at {{level}} level on {{issued_on}}. Valid until {{expires_on}}.", fields: [f("level", "Level")], validity_months: 36, signers: [2], accent: "#0f766e" },
  { id: 3, org_id: 1, name: "Employee of the Quarter", title: "Employee of the Quarter", body: "Awarded to {{name}} for outstanding work in {{quarter}}.", fields: [f("quarter", "Quarter"), f("team", "Team", false)], signers: [2], accent: "#b45309" },
  { id: 4, org_id: 1, name: "Internship letter (old)", title: "Internship Certificate", body: "{{name}} completed an internship with us.", fields: [], signers: [], archived: true },
  { id: 5, org_id: 2, name: "Merit Scholarship", title: "Merit Scholarship {{year}}", body: "{{name}}, {{programme}}, is awarded the University Merit Scholarship for the academic year {{year}}.", fields: [f("year", "Year"), f("programme", "Programme")], signers: [4], accent: "#7c2d12" },
  { id: 6, org_id: 3, name: "Workshop participation", title: "Certificate of Participation", body: "{{name}} participated in the workshop \"{{workshop}}\" ({{duration}}) conducted by the Department of Computer Science.", fields: [f("workshop", "Workshop"), f("duration", "Duration")], signers: [5] },
  { id: 7, org_id: 4, name: "HackSample winners", title: "Certificate of Achievement", body: "{{name}} won {{position}} at {{event}}.", fields: [f("position", "Position"), f("event", "Event")], signers: [6], accent: "#be123c" },
  { id: 8, org_id: 5, name: "Volunteer appreciation", title: "Certificate of Appreciation", body: "With gratitude to {{name}} for {{hours}} hours of volunteering in our {{programme}} programme.", fields: [f("programme", "Programme"), f("hours", "Hours")], signers: [7], accent: "#15803d" },
  { id: 9, org_id: 6, name: "Finisher", title: "Finisher, {{distance}}", body: "{{name}} finished the {{distance}} at City Marathon 2025.", fields: [f("distance", "Distance"), f("time", "Finish time", false)], signers: [8], accent: "#1d4ed8" },
  { id: 10, org_id: 7, name: "Diploma", title: "Professional Diploma", body: "{{name}} completed {{course}}.", fields: [f("course", "Course")], signers: [] },
];
insert("template", templates.map((t) => ({
  id: t.id, org_id: t.org_id, name: t.name, title: t.title, body: t.body, fields: t.fields, accent: t.accent ?? ACCENT,
  validity_months: t.validity_months ?? null, archived: t.archived ?? false, updated_at: raw("now() - interval '380 days'"),
})));
insert("template_signatory", templates.flatMap((t) => t.signers.map((p, i) => ({ template_id: t.id, org_id: t.org_id, person_id: p, position: i + 1 }))), false);

// Certificates
const chainOf = (orgId: number): Org[] => { const o = orgs.find((x) => x.id === orgId)!; return o.parent ? [o, ...chainOf(o.parent)] : [o]; };
const issuerInfo = (orgId: number): Doc["issuer"] => {
  const c = chainOf(orgId);
  return { id: orgId, name: c[0].name, within: c.slice(1).map((o) => o.name).join(", ") || null, domain: c.find((o) => o.verified)?.domain ?? null };
};
const signerOf = (pid: number) => ({ name: people.find((p) => p.id === pid)!.name, title: members.find((m) => m.person_id === pid)!.sign_title! });

type C = { t: number; name: string; email: string; values: Record<string, string>; on: string; key?: number; vis?: string; revoked?: string; by?: number; batch?: string; replacedBy?: string; id?: string };
const batch = sampleId("batch");
const certs: C[] = [
  { t: 1, name: "Priya Sharma", email: "priya.sharma@mail.example", values: { course: "Data Analyst Bootcamp", hours: "120", grade: "A" }, on: "2023-08-14", key: 1, vis: "profile", by: 3 },
  { t: 2, name: "Priya Sharma", email: "priya.sharma@mail.example", values: { level: "Foundation" }, on: "2022-05-10", key: 1, vis: "profile", by: 3 },
  { t: 2, name: "Priya Sharma", email: "priya.sharma@mail.example", values: { level: "Practitioner" }, on: "2025-11-20", vis: "profile", by: 3 },
  { t: 8, name: "Priya Sharma", email: "priya.sharma@mail.example", values: { programme: "Clean Lakes", hours: "48" }, on: "2024-03-22", key: 6, vis: "profile", by: 7 },
  { t: 9, name: "Priya Sharma", email: "priya.sharma@mail.example", values: { distance: "Half marathon (21.1 km)", time: "2:05:41" }, on: "2025-01-19", vis: "profile", by: 8 },
  { t: 6, name: "Priya Sharma", email: "priya.s@sampleuni.example", values: { workshop: "Machine Learning Foundations", duration: "3 days" }, on: "2023-02-11", vis: "profile", by: 5 },
  { t: 5, name: "Priya Sharma", email: "priya.s@sampleuni.example", values: { year: "2023-24", programme: "B.Tech. Computer Science" }, on: "2023-09-01", vis: "private", by: 4 },
  { id: "corrected", t: 1, name: "Jon Mathew", email: "john.mathew@mail.example", values: { course: "Data Analyst Bootcamp", hours: "120" }, on: "2024-02-20", by: 3 },
  { id: "correction", t: 1, name: "John Mathew", email: "john.mathew@mail.example", values: { course: "Data Analyst Bootcamp", hours: "120" }, on: "2024-02-20", vis: "profile", by: 3 },
  { t: 3, name: "John Mathew", email: "john.mathew@mail.example", values: { quarter: "Q2 2024", team: "Analytics" }, on: "2024-07-05", vis: "profile", by: 2 },
  { t: 7, name: "சுந்தர் ராஜன்", email: "sundar.rajan@mail.example", values: { position: "First place", event: "HackSample 2024" }, on: "2024-10-12", vis: "profile", by: 6 },
  { t: 6, name: "சுந்தர் ராஜன்", email: "sundar.rajan@mail.example", values: { workshop: "Cloud Computing", duration: "2 days" }, on: "2024-01-27", vis: "profile", by: 5 },
  { t: 6, name: "अनन्या गुप्ता", email: "ananya.gupta@mail.example", values: { workshop: "Machine Learning Foundations", duration: "3 days" }, on: "2023-02-11", by: 5 },
  { t: 5, name: "अनन्या गुप्ता", email: "ananya.gupta@mail.example", values: { year: "2024-25", programme: "B.Tech. Computer Science" }, on: "2024-09-02", by: 4 },
  { t: 8, name: "Lena Fischer", email: "lena.fischer@mail.example", values: { programme: "Urban Forest", hours: "32" }, on: "2025-06-08", by: 7 },
  { t: 2, name: "Lena Fischer", email: "lena.fischer@mail.example", values: { level: "Foundation" }, on: "2021-03-15", key: 1, by: 3 },
  { t: 1, name: "Wei Chen", email: "wei.chen@mail.example", values: { course: "Data Analyst Bootcamp", hours: "120" }, on: "2024-02-20", revoked: "Did not complete the final project.", by: 3 },
  { t: 9, name: "Carlos Ruiz", email: "carlos.ruiz@mail.example", values: { distance: "Full marathon (42.2 km)", time: "3:48:10" }, on: "2025-01-19", by: 8 },
  { t: 10, name: "Alex Doe", email: "alex.doe@mail.example", values: { course: "Advanced Management" }, on: "2025-02-01", by: 12 },
  { t: 6, name: "Arjun Menon", email: "arjun.menon@sampleuni.example", values: { workshop: "Cloud Computing", duration: "2 days" }, on: "2024-01-27", by: 5 },
  ...[["Rohan Das", "rohan.das"], ["Sneha Pillai", "sneha.pillai"], ["Mohammed Irfan", "mohammed.irfan"], ["Kavya Reddy", "kavya.reddy"], ["Aditya Joshi", "aditya.joshi"], ["Neha Kulkarni", "neha.kulkarni"]]
    .map(([name, user]): C => ({ t: 6, name, email: `${user}@students.sampleuni.example`, values: { workshop: "Cloud Computing", duration: "2 days" }, on: "2024-01-27", by: 5, batch })),
];

const activeKey = (orgId: number) => keys.find((k) => k.org_id === orgId && k.status === "active")!;
const ids = new Map<string, string>();
for (const c of certs) if (c.id) ids.set(c.id, sampleId(c.id));
const rows = certs.map((c, n) => {
  const t = templates.find((x) => x.id === c.t)!;
  const key = c.key ? keys.find((k) => k.id === c.key)! : activeKey(t.org_id);
  const id = c.id ? ids.get(c.id)! : sampleId(`cert:${n}`);
  const salt = sampleToken(`salt:${n}`, 12);
  const expiresOn = t.validity_months ? addMonths(c.on, t.validity_months) : null;
  const doc = buildDoc(id, issuerInfo(t.org_id), key.id, { title: t.title, body: t.body, fields: t.fields, accent: t.accent ?? ACCENT, signatories: t.signers.map(signerOf) },
    { name: c.name, email: c.email, values: c.values, issuedOn: c.on, expiresOn }, salt);
  const signature = signDoc(doc, key.seed, key.publicKey);
  const replaced = c.id === "corrected" ? ids.get("correction")! : null;
  const reason = c.revoked ?? (replaced ? `Replaced by ${replaced.match(/.{4}/g)!.join("-")}: the name was misspelt.` : null);
  return {
    id, org_id: t.org_id, template_id: t.id, key_id: key.id, recipient_name: c.name, recipient_email: c.email, email_salt: salt,
    payload: doc, signature, issued_at: `${c.on} 10:00:00+05:30`, expires_on: expiresOn, issued_by: c.by ?? null, batch_id: c.batch ?? null,
    visibility: c.vis ?? "link", revoked_at: reason ? raw("now() - interval '100 days'") : null, revoked_reason: reason,
    revoked_by: reason ? c.by ?? null : null, replaced_by: null as string | null, _replaced: replaced,
  };
});
// The corrected copy must exist before the old one points to it.
const ordered = [...rows.filter((r) => !r._replaced), ...rows.filter((r) => r._replaced)];
insert("credential", ordered.map(({ _replaced, ...r }) => ({ ...r, replaced_by: _replaced })), false);

insert("audit_log", [
  { actor_id: 2, actor_email: "meera.iyer@northwind.example", org_id: 1, action: "new signing key", entity: "key", entity_id: "2", at: raw("now() - interval '200 days'") },
  { actor_id: 3, actor_email: "rahul.verma@northwind.example", org_id: 1, action: "correct", entity: "credential", entity_id: ids.get("corrected"), at: raw("now() - interval '100 days'") },
  { actor_id: 7, actor_email: "fatima@greenearth.example", org_id: 5, action: "revoke signing key", entity: "key", entity_id: "6", after: { reason: "A laptop with a copy of the key was stolen." }, at: raw("now() - interval '200 days'") },
  { actor_id: 5, actor_email: "divya.nair@sampleuni.example", org_id: 3, action: "issue from file", entity: "batch", entity_id: batch, after: { template: 6, issued: 6, skipped: 0 }, at: raw("now() - interval '300 days'") },
  { actor_id: 1, actor_email: "admin@certify.example", org_id: 7, action: "suspend", entity: "organisation", entity_id: "7", after: { note: orgs[6].note }, at: raw("now() - interval '30 days'") },
].map((a) => ({ before: null, after: null, ...a })), false);

const tables = ["audit_log", "email_outbox", "credential", "template_signatory", "template", "org_key", "invite", "membership", "organisation", "rate_event", "session", "login_code", "person_email", "person"];
const sql = `-- Sample data for Certify: invented organisations, people and certificates. Made by \`npm run sample:make\`.
-- Load it into an empty or test database only: it first EMPTIES every table.
--   npm run db -- seed            (built-in or DATABASE_URL database)
--   psql "$DATABASE_URL" -f db/sample.sql
-- The signing keys are encrypted with the public sample MASTER_KEY (${SAMPLE_MASTER_KEY}).
-- Sign in on the sample site with "View as", or with a code for any sample email (the code is shown on screen).

set client_encoding = 'UTF8'; -- psql on Windows would otherwise read the Tamil and Hindi names wrongly
begin;
truncate ${tables.join(", ")} restart identity cascade;

${out.join("\n")}
${["person", "organisation", "org_key", "template", "audit_log"].map((t) => `select setval(pg_get_serial_sequence('${t}', 'id'), (select max(id) from ${t}));`).join("\n")}
commit;
`;
writeFileSync(join(root, "db", "sample.sql"), sql.replace(/\r?\n/g, "\r\n"));
console.log(`Wrote db/sample.sql: ${people.length} people, ${orgs.length} organisations, ${certs.length} certificates`);
