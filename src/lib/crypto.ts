// Signing and encryption. Plain Node, so the scripts and tests use the same code as the app.
import { createCipheriv, createDecipheriv, createHash, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";

/** JSON with keys sorted at every level, so the same document always gives the same bytes to sign. */
export function canonical(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Numbers in a signed document must be finite");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  throw new Error(`Cannot sign a ${typeof value}`);
}

export const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

// Crockford base32 without i, l, o, u: easy to read out and type.
const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";

/** 12 random characters (60 bits): "k7m2-9qxa-3vtd" when shown. */
export function newId(bytes = randomBytes(12)) {
  return [...bytes].map((b) => ALPHABET[b & 31]).join("");
}

/** Accepts a typed or pasted id, with dashes, spaces, capitals, I/L for 1 and O for 0, or a whole link. */
export function normId(input: string) {
  const last = input.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop() ?? "";
  const id = last.toLowerCase().replace(/[\s-]/g, "").replace(/[il]/g, "1").replace(/o/g, "0");
  return /^[0-9a-hjkmnp-tv-z]{12}$/.test(id) ? id : null;
}

export const fmtId = (id: string) => id.match(/.{1,4}/g)!.join("-");

export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

export function hmac(secret: string, s: string) {
  return createHmac("sha256", secret).update(s).digest("hex");
}

/** The recipient's email is not in the public document; only this hash, with a salt that only the holder and server know. */
export function emailHash(email: string, salt: string) {
  return sha256(`${salt}:${email.trim().toLowerCase()}`);
}

export function newKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pub = Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url");
  const seed = Buffer.from(privateKey.export({ format: "jwk" }).d!, "base64url");
  return { publicKey: pub, seed };
}

/** The Ed25519 signature over the canonical document. */
export function signDoc(doc: unknown, seed: Buffer, publicKey: Buffer) {
  const key = createPrivateKey({ key: { kty: "OKP", crv: "Ed25519", d: seed.toString("base64url"), x: publicKey.toString("base64url") }, format: "jwk" });
  return sign(null, Buffer.from(canonical(doc)), key).toString("base64url");
}

export function verifyDoc(doc: unknown, signature: string, publicKey: Buffer) {
  try {
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: publicKey.toString("base64url") }, format: "jwk" });
    return verify(null, Buffer.from(canonical(doc)), key, Buffer.from(signature, "base64url"));
  } catch {
    return false;
  }
}

/** MASTER_KEY: 32 random bytes as base64. Encrypts every organisation's private key. */
export function readMasterKey(value = process.env.MASTER_KEY) {
  const key = Buffer.from(value ?? "", "base64");
  if (key.length !== 32) throw new Error("MASTER_KEY must be 32 random bytes in base64 (see README).");
  return key;
}

/** Tells which MASTER_KEY encrypted a private key, without revealing it. */
export const masterFp = (key: Buffer) => sha256(key).slice(0, 16);

/** AES-256-GCM: 12-byte nonce, 16-byte tag, then the encrypted seed. */
export function seal(seed: Buffer, master: Buffer, iv = randomBytes(12)) {
  const c = createCipheriv("aes-256-gcm", master, iv);
  const body = Buffer.concat([c.update(seed), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}

export function open(sealed: Buffer, master: Buffer) {
  const d = createDecipheriv("aes-256-gcm", master, sealed.subarray(0, 12));
  d.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([d.update(sealed.subarray(28)), d.final()]);
}

// Public on purpose: only for the sample data. A real site refuses to issue with it.
export const SAMPLE_MASTER_KEY = "c2FtcGxlLW9ubHktbm90LWEtc2VjcmV0LWtleS0wMDE=";
