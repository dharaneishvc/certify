import { masterFp, newKeyPair, open, readMasterKey, seal } from "@/lib/crypto";
import { row, type Db } from "./db";
import { fail } from "./errors";

/** A new active key for the organisation. The caller has retired or revoked the old one in the same transaction. */
export async function createKey(db: Db, orgId: number) {
  const m = readMasterKey();
  const { publicKey, seed } = newKeyPair();
  return (await row<{ id: number }>(
    "insert into org_key (org_id, public_key, private_key_enc, master_fp) values ($1, $2, $3, $4) returning id",
    [orgId, publicKey, seal(seed, m), masterFp(m)], db))!.id;
}

/** The key to sign with, opened with MASTER_KEY. Locked, so a key change waits for issuing to finish. */
export async function signingKey(db: Db, orgId: number) {
  const k = await row<{ id: number; public_key: Buffer; private_key_enc: Buffer; master_fp: string }>(
    "select id, public_key, private_key_enc, master_fp from org_key where org_id = $1 and status = 'active' for share", [orgId], db);
  if (!k) fail("This organisation has no signing key. An admin can make one under Settings.");
  const m = readMasterKey();
  if (k.master_fp !== masterFp(m)) {
    fail("This organisation's key was made with a different MASTER_KEY, so it cannot sign. An admin can make a new key under Settings.");
  }
  return { id: k.id, publicKey: k.public_key, seed: open(k.private_key_enc, m) };
}
