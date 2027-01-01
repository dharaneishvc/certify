// npm run db -- migrate | seed | admin you@example.com [off] | rekey
//   migrate  apply new files in db/migrations
//   seed     empty every table and load db/sample.sql (only when site/site.json has "sample": true)
//   admin    make a person a platform admin (the account is made if needed), or with "off" stop them being one
//   rekey    re-encrypt every signing key from MASTER_KEY_OLD to MASTER_KEY, after changing MASTER_KEY
import pg from "pg";
import { loadEnv, migrate, site, startLocalDb } from "../db/tools.ts";
import { loadSample } from "../db/sample.ts";
import { masterFp, open, readMasterKey, seal } from "../src/lib/crypto.ts";
import { cleanEmail, isEmail } from "../src/lib/rules.ts";

loadEnv();
const [command, arg, off] = process.argv.slice(2);
if (!["migrate", "seed", "admin", "rekey"].includes(command)) {
  console.log("Use: npm run db -- migrate | seed | admin you@example.com [off] | rekey");
  process.exit(1);
}

let local: Awaited<ReturnType<typeof startLocalDb>> | undefined;
if (!process.env.DATABASE_URL) {
  local = await startLocalDb();
  process.env.DATABASE_URL = local.url;
}
const url = process.env.DATABASE_URL;

try {
  await migrate(url);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    if (command === "seed") {
      if (!site().sample) throw new Error('site.json has "sample": false. The sample is never loaded into a real site.');
      await loadSample(client);
      console.log("Sample data loaded");
    } else if (command === "admin") {
      const email = cleanEmail(arg);
      if (!isEmail(email)) throw new Error("Give an email: npm run db -- admin you@example.com");
      await client.query("begin");
      let id = (await client.query("select person_id from person_email where email = $1", [email])).rows[0]?.person_id;
      if (!id && off) throw new Error(`${email} has no account`);
      if (!id) {
        id = (await client.query("insert into person (name) values ($1) returning id", [email.split("@")[0]])).rows[0].id;
        await client.query("insert into person_email (email, person_id, is_primary) values ($1, $2, true)", [email, id]);
      }
      await client.query("update person set platform_admin = $2 where id = $1", [id, off !== "off"]);
      await client.query("commit");
      console.log(`${email} is ${off === "off" ? "no longer" : "now"} a platform admin`);
    } else if (command === "rekey") {
      const oldKey = readMasterKey(process.env.MASTER_KEY_OLD);
      const newKey = readMasterKey();
      await client.query("begin");
      const keys = (await client.query("select id, private_key_enc from org_key where master_fp = $1 for update", [masterFp(oldKey)])).rows;
      for (const k of keys) {
        await client.query("update org_key set private_key_enc = $2, master_fp = $3 where id = $1", [k.id, seal(open(k.private_key_enc, oldKey), newKey), masterFp(newKey)]);
      }
      await client.query("commit");
      const left = (await client.query("select count(*)::int as n from org_key where master_fp <> $1", [masterFp(newKey)])).rows[0].n;
      console.log(`Re-encrypted ${keys.length} keys.${left ? ` ${left} keys use another MASTER_KEY; those organisations need a new key.` : ""}`);
    }
  } finally {
    await client.end();
  }
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  if (local) await local.server.stop();
}
