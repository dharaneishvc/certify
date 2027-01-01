// Checks for one recipient row, from the issue form or a CSV line. Pure, so it is tested without a database.
import Papa from "papaparse";
import { addMonths, cleanEmail, fieldKey, isEmail, isoDate, tidy, type Field } from "./rules.ts";

export const MAX_ROWS = 500;

export type RecipientInput = { name: string; email: string; values: Record<string, string>; issued_on?: string; expires_on?: string };
export type Recipient = { name: string; email: string; values: Record<string, string>; issuedOn: string; expiresOn: string | null };

export function checkRecipient(fields: readonly Field[], validityMonths: number | null, i: RecipientInput, today: string): { value?: Recipient; errors: string[] } {
  const errors: string[] = [];
  const name = tidy(i.name);
  const email = cleanEmail(i.email);
  if (!name) errors.push("the name is missing");
  else if (name.length > 120) errors.push("the name is longer than 120 characters");
  // What Excel leaves of a Tamil or Hindi name when it saves a plain CSV.
  else if (/\?\?|\uFFFD/.test(name)) errors.push(`the name reads "${name}": in Excel, save the file as "CSV UTF-8"`);
  if (!isEmail(email)) errors.push(email ? `"${email}" is not a valid email` : "the email is missing");
  const values: Record<string, string> = Object.create(null); // nothing inherited, so a field can be called "Constructor"
  for (const f of fields) {
    const v = tidy(Object.hasOwn(i.values, f.key) ? i.values[f.key] : "");
    if (v.length > 300) errors.push(`${f.label} is longer than 300 characters`);
    if (v) values[f.key] = v;
    else if (f.required) errors.push(`${f.label} is missing`);
  }
  const issuedOn = i.issued_on?.trim() ? isoDate(i.issued_on) : today;
  if (!issuedOn) errors.push("the issue date must be a date like 2025-03-31");
  else if (issuedOn > today) errors.push("the issue date cannot be in the future");
  else if (issuedOn < "1950-01-01") errors.push("the issue date is too far back");
  let expiresOn: string | null = null;
  if (i.expires_on?.trim()) {
    expiresOn = isoDate(i.expires_on);
    if (!expiresOn) errors.push("the expiry date must be a date like 2027-03-31");
    else if (issuedOn && expiresOn <= issuedOn) errors.push("the expiry date must be after the issue date");
  } else if (validityMonths && issuedOn) {
    expiresOn = addMonths(issuedOn, validityMonths);
  }
  return errors.length ? { errors } : { value: { name, email, values, issuedOn: issuedOn!, expiresOn }, errors };
}

/**
 * Reads a recipients CSV. Columns: name, email, each field by its key or label, and optional issued_on, expires_on.
 * Lines are numbered as a spreadsheet shows them. Anything that could put a value in the wrong place is an error,
 * because a signed certificate cannot be edited later.
 */
export function parseRecipients(text: string, fields: readonly Field[]): { rows: { line: number; input: RecipientInput }[]; errors: string[] } {
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""));
  const blank = (cells: string[]) => cells.every((c) => !c.trim());
  const lines = parsed.data.map((cells, n) => ({ line: n + 1, cells })).filter((l) => !blank(l.cells));
  const head = lines.shift();
  if (!head) return { rows: [], errors: ["The file is empty."] };

  const known = ["name", "email", ...fields.map((f) => f.key), "issued_on", "expires_on"];
  const cols = head.cells.map(fieldKey);
  const errors = head.cells.filter((h, n) => h.trim() && !known.includes(cols[n])).map((h) => `Column "${h.trim()}" is not a field of this template.`);
  for (const need of ["name", "email", ...fields.filter((f) => f.required).map((f) => f.key)]) {
    if (!cols.includes(need)) errors.push(`The file needs a "${fields.find((f) => f.key === need)?.label ?? need}" column.`);
  }
  const named = cols.filter(Boolean);
  if (new Set(named).size !== named.length) errors.push("Two columns are for the same field.");
  if (lines.length > MAX_ROWS) errors.push(`At most ${MAX_ROWS} rows per file; this one has ${lines.length}. Split it.`);
  for (const e of parsed.errors) if (e.type === "Quotes") errors.push(`Line ${(e.row ?? 0) + 1}: a " is not closed, or is in the wrong place.`);
  for (const l of lines) if (!blank(l.cells.slice(cols.length))) errors.push(`Line ${l.line}: more values than columns. Put a value that has a comma in "quotes".`);
  for (const l of lines) if (cols.some((key, n) => !key && l.cells[n]?.trim())) errors.push(`Line ${l.line}: a value is in a column with no name. Name the column or delete it.`);
  if (errors.length) return { rows: [], errors };

  return {
    errors,
    rows: lines.map(({ line, cells }) => {
      const { name = "", email = "", issued_on, expires_on, ...values } = Object.fromEntries(cols.map((key, n) => [key, cells[n] ?? ""]).filter(([key]) => key));
      return { line, input: { name, email, values, issued_on, expires_on } };
    }),
  };
}

/** The first line of a recipients CSV for a template. */
export function csvHeader(fields: readonly Field[]) {
  return ["name", "email", ...fields.map((f) => f.key), "issued_on", "expires_on"].join(",");
}
