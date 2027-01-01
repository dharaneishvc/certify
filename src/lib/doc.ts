// The signed document. Used by the app and by scripts/make-sample.ts, so both build it the same way.
import { emailHash } from "./crypto.ts";
import type { Recipient } from "./issue.ts";
import { fill, longDate, type Field } from "./rules.ts";
import type { Doc } from "./types.ts";

type DocTemplate = { title: string; body: string; fields: Field[]; accent: string; signatories: { name: string; title: string }[] };

/** The extra fields that were filled in, in the template's order. */
export function filledFields(fields: readonly Field[], values: Record<string, string>): Doc["fields"] {
  return fields.filter((f) => values[f.key]).map((f) => ({ label: f.label, value: values[f.key] }));
}

/** Field values and dates are filled in as they will read on the certificate. */
export function buildDoc(id: string, issuer: Doc["issuer"], keyId: number, t: DocTemplate, r: Recipient, salt: string): Doc {
  const words: Record<string, string> = {
    ...r.values, name: r.name, issued_on: longDate(r.issuedOn), expires_on: r.expiresOn ? longDate(r.expiresOn) : "",
  };
  return {
    v: 1,
    id,
    title: fill(t.title, words),
    body: fill(t.body, words),
    accent: t.accent,
    recipient: { name: r.name, emailHash: emailHash(r.email, salt) },
    fields: filledFields(t.fields, r.values),
    issuer,
    issuedOn: r.issuedOn,
    expiresOn: r.expiresOn,
    signatories: t.signatories.map((s) => ({ name: s.name, title: s.title })),
    key: keyId,
  };
}
