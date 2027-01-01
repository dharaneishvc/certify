// npm run verify-file -- certificate.json [email]
// Checks a downloaded certificate file offline: the signature, and the email if the file has the salt (holder's copy).
// This proves the document is unchanged and was signed by that key. Anyone can sign with a key of their own, so the key
// must be one of those on the issuer's page. Whether it was revoked since is shown on the certificate's page.
import { readFileSync } from "node:fs";
import { emailHash, verifyDoc } from "../src/lib/crypto.ts";

const [file, email] = process.argv.slice(2);
if (!file) {
  console.log("Use: npm run verify-file -- certificate.json [email]");
  process.exit(1);
}
let f;
try {
  f = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")); // Notepad and PowerShell 5 may save it with a BOM
  if (!f.document?.issuer || !f.document.recipient || !f.signature || !f.publicKey) throw new Error("something is missing in it");
} catch (e) {
  console.error(`This is not a certificate file: ${(e as Error).message}`);
  process.exit(1);
}
const signed = verifyDoc(f.document, f.signature, Buffer.from(f.publicKey, "base64url"));
console.log(`Signature: ${signed ? "valid" : "NOT VALID"}`);
console.log(`Key:       ${f.publicKey}`);
console.log(`           must be listed on ${f.issuerKeys}`);
console.log(`Issued by: ${f.document.issuer.name}${f.document.issuer.domain ? ` (${f.document.issuer.domain})` : ""}`);
console.log(`Issued to: ${f.document.recipient.name}, ${f.document.issuedOn}${f.document.expiresOn ? `, expires ${f.document.expiresOn}` : ""}`);
if (email) {
  if (!f.emailSalt) console.log("Email:     this file has no salt; check the email on the certificate's page instead");
  else console.log(`Email:     ${emailHash(email, f.emailSalt) === f.document.recipient.emailHash ? "matches" : "DOES NOT MATCH"}`);
}
console.log(`Current status: ${f.verifyAt}`);
process.exitCode = signed ? 0 : 2;
