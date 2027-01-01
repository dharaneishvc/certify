// npm run dev / npm run start:local
// Uses DATABASE_URL if it is set (your own Postgres). Otherwise starts the built-in one in .data/pg.
// Then applies migrations, loads db/sample.sql on an empty database (sample sites only) and starts Next.js.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { loadEnv, migrate, root, site, startLocalDb } from "../db/tools.ts";
import { loadSample } from "../db/sample.ts";
import { SAMPLE_MASTER_KEY } from "../src/lib/crypto.ts";

loadEnv();
const mode = process.argv[2] === "start" ? "start" : "dev";
const sample = site().sample;

function remember(name: string, value: string, note: string) {
  appendFileSync(join(root, ".env.local"), `${existsSync(join(root, ".env.local")) ? "\n" : ""}${name}=${value}\n`);
  process.env[name] = value;
  console.log(note);
}

if (!process.env.AUTH_SECRET) remember("AUTH_SECRET", randomBytes(32).toString("base64url"), "Created AUTH_SECRET in .env.local");
// The sample's signing keys are encrypted with the public sample key. A real site gets its own random key.
if (!process.env.MASTER_KEY) {
  remember("MASTER_KEY", sample ? SAMPLE_MASTER_KEY : randomBytes(32).toString("base64"),
    sample ? "Using the public sample MASTER_KEY (sample site only)" : "Created MASTER_KEY in .env.local. Back it up: without it no organisation can issue.");
}

// 3000 and 3001 are left for the Course and Faculty apps, so all three can run at once.
process.env.PORT ||= "3002";
process.env.APP_URL ||= `http://localhost:${process.env.PORT}`;

let local: Awaited<ReturnType<typeof startLocalDb>> | undefined;
if (!process.env.DATABASE_URL) {
  local = await startLocalDb();
  process.env.DATABASE_URL = local.url;
  console.log(`Built-in Postgres running: ${local.url}`);
}

await migrate(process.env.DATABASE_URL);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const empty = (await client.query("select not exists (select 1 from person) and not exists (select 1 from organisation) as empty")).rows[0].empty;
if (empty && sample) {
  await loadSample(client);
  console.log("Loaded db/sample.sql");
} else if (empty) {
  console.log("The database is empty. Sign in with your email, then make yourself platform admin: npm run db -- admin you@example.com");
}
await client.end();

const next = spawn(process.execPath, [join(root, "node_modules", "next", "dist", "bin", "next"), mode], { stdio: "inherit", env: process.env });
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  next.kill();
  if (local) await local.server.stop().catch(() => {});
  process.exit(code);
}
next.on("exit", (code) => stop(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => stop()); // SIGHUP: the terminal window was closed
