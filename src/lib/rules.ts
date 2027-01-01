// Small pure helpers used by pages, services and tests.

export type Field = { key: string; label: string; required: boolean };

/** One value from the address, cut to a sensible length. Missing or repeated values count as empty. Postgres cannot hold a NUL. */
export function one(v: string | string[] | null | undefined, max = 200) {
  return typeof v === "string" ? v.replaceAll("\0", "").slice(0, max) : "";
}

/** A row id from the address, or 0, which no row has. */
export function idNo(v: string | string[] | null | undefined) {
  return /^\d{1,15}$/.test(one(v)) ? Number(v) : 0;
}

/** A page number from the address. Anything else means the first page. */
export function pageNo(v: string | string[] | undefined) {
  return /^[1-9]\d{0,5}$/.test(one(v)) ? Number(v) : 1;
}

/** Only for paths on this site, so a link cannot send people elsewhere after sign-in. Read the way a browser reads it. */
export function safeNext(next: string | null | undefined) {
  const here = "http://this.site";
  const url = next?.startsWith("/") && URL.canParse(next, here) ? new URL(next, here) : null;
  return url?.origin === here ? url.pathname + url.search + url.hash : "/me";
}

/** For ILIKE: finds the text anywhere, with % and _ taken as typed. */
export function contains(s: string) {
  return `%${s.trim().replace(/[\\%_]/g, "\\$&")}%`;
}

export function slugify(s: string) {
  return s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
}

// No commas, brackets or quotes: a mail server could read those as another address.
export const isEmail = (s: string) => /^[^@\s,;:<>()[\]"\\]+@[^@\s,;:<>()[\]"\\]+\.[^@\s,;:<>()[\]"\\]+$/.test(s) && s.length <= 254;
export const cleanEmail = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
/** One line, without extra spaces. max cuts it, never through the middle of an emoji, which the database would refuse. */
export const tidy = (s: string | null | undefined, max = Infinity) => (s ?? "").replaceAll("\0", "").trim().replace(/\s+/g, " ").slice(0, max).toWellFormed();

/** A CSV cell that Excel would run as a formula gets a leading quote. */
function safeCell(v: unknown) {
  const s = v === null || v === undefined ? "" : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function toCsv(header: readonly string[], data: readonly (readonly unknown[])[]) {
  const cell = (v: unknown) => {
    const s = safeCell(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...data].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** "Course name", "course-name" and "course_name" all give the key "course_name". Letters of any language work. */
export function fieldKey(label: string) {
  const key = label.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "_").replace(/^_/, "");
  return [...key].slice(0, 30).join("").replace(/_$/, "");
}

const PLACEHOLDER = /\{\{([^{}]+)\}\}/g;

/** Fills {{name}}, {{course}}... in a template's text. Unknown placeholders stay as typed, so a mistake shows. */
export function fill(text: string, values: Record<string, string>) {
  return text.replace(PLACEHOLDER, (all, label: string) => (Object.hasOwn(values, fieldKey(label)) ? values[fieldKey(label)] : all));
}

const RESERVED = ["name", "email", "issued_on", "expires_on"];

/** Checks and tidies a template's extra fields. */
export function cleanFields(list: readonly { label: string; required?: boolean }[]): Field[] {
  const out: Field[] = [];
  for (const f of list) {
    const label = tidy(f.label, 60);
    if (!label) continue;
    const key = fieldKey(label);
    if (!key) throw new Error(`"${label}" needs at least one letter or digit.`);
    if (RESERVED.includes(key)) throw new Error(`"${label}" is always on a certificate; remove it from the extra fields.`);
    if (out.some((o) => o.key === key)) throw new Error(`Two fields are called "${label}".`);
    out.push({ key, label, required: !!f.required });
  }
  if (out.length > 10) throw new Error("A template can have at most 10 extra fields.");
  return out;
}

/** Placeholders a template's text uses that it does not have. */
export function unknownPlaceholders(text: string, fields: readonly Field[]) {
  const known = ["name", "issued_on", "expires_on", ...fields.map((f) => f.key)];
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1].trim()).filter((label) => !known.includes(fieldKey(label))))];
}

/** YYYY-MM-DD that is a real date, or null. */
export function isoDate(s: string | null | undefined) {
  const v = (s ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
}

export function addMonths(date: string, months: number) {
  const d = new Date(`${date}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

/** Today as YYYY-MM-DD in the site's time zone. */
export function today(timeZone: string, now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** "2025-03-05" becomes "5 March 2025", the same on every server. */
export function longDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** LinkedIn's "Add licence or certification" form, filled in. */
export function linkedInUrl(c: { title: string; org: string; issuedOn: string; expiresOn: string | null; url: string; id: string }) {
  const p = new URLSearchParams({
    startTask: "CERTIFICATION_NAME", name: c.title, organizationName: c.org,
    issueYear: c.issuedOn.slice(0, 4), issueMonth: String(Number(c.issuedOn.slice(5, 7))), certUrl: c.url, certId: c.id,
  });
  if (c.expiresOn) { p.set("expirationYear", c.expiresOn.slice(0, 4)); p.set("expirationMonth", String(Number(c.expiresOn.slice(5, 7)))); }
  return `https://www.linkedin.com/profile/add?${p}`;
}
