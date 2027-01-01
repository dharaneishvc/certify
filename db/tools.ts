// Shared by the scripts in this folder and by the tests. Plain Node, no Next.js.
import { execFile } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";

export const root = join(import.meta.dirname, "..");

/** Loads .env.local and .env into process.env, without overriding what is already set. */
export function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
}

export function site(): { name: string; sample: boolean } {
  return JSON.parse(readFileSync(join(root, "site", "site.json"), "utf8"));
}

const LOCAL_DB_NAME = "certify";

/** Starts the built-in Postgres (default .data/pg on port 54331). Used when DATABASE_URL is not set. */
export async function startLocalDb(port = Number(process.env.LOCAL_DB_PORT || 54331), dir = join(root, ".data", "pg")) {
  const adminUrl = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
  const url = `postgres://postgres:postgres@127.0.0.1:${port}/${LOCAL_DB_NAME}`;
  // Already running (npm run dev in another terminal, or left over after a crash): use it and leave it running.
  if (await reachable(adminUrl)) {
    await ensureDatabase(adminUrl);
    return { server: { stop: async () => {} }, url };
  }
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const server = new EmbeddedPostgres({
    databaseDir: dir,
    user: "postgres",
    password: "postgres",
    port,
    persistent: true,
    onLog: () => {},
    initdbFlags: ["--encoding=UTF8", "--locale-provider=builtin", "--builtin-locale=C.UTF-8", "--locale=C"],
  });
  if (!existsSync(join(dir, "PG_VERSION"))) await server.initialise();
  try {
    await server.start();
    await ensureDatabase(adminUrl);
  } catch {
    await stopCleanly(server, dir, adminUrl).catch(() => {});
    throw new Error(`The built-in Postgres could not start. If something else uses port ${port}, set another LOCAL_DB_PORT in .env.local. If an earlier run was killed, end the leftover "postgres" processes first.`);
  }
  return { server: { stop: () => stopCleanly(server, dir, adminUrl) }, url };
}

/** On Windows the package kills Postgres by force. That leaves a process behind, and the next start is a crash recovery. */
async function stopCleanly(server: { stop: () => Promise<void> }, dir: string, adminUrl: string) {
  if (process.platform === "win32") {
    const pgCtl = join(root, "node_modules", "@embedded-postgres", "windows-x64", "native", "bin", "pg_ctl.exe");
    await promisify(execFile)(pgCtl, ["stop", "-D", dir, "-m", "fast", "-w"]).catch(() => {}); // fails if Ctrl+C has already stopped it
    if (!(await reachable(adminUrl))) {
      Object.assign(server, { process: undefined }); // or the package waits for it when Node exits
      return;
    }
  }
  await server.stop();
}

async function reachable(url: string) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 1500 });
  try {
    await client.connect();
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

async function ensureDatabase(adminUrl: string) {
  const admin = new pg.Client({ connectionString: adminUrl, connectionTimeoutMillis: 5000 });
  await admin.connect();
  const found = await admin.query("select 1 from pg_database where datname = $1", [LOCAL_DB_NAME]);
  if (!found.rowCount) await admin.query(`create database ${LOCAL_DB_NAME}`);
  await admin.end();
}

/** Applies every file in db/migrations that has not run yet, each in its own transaction. */
export async function migrate(url: string, log = console.log) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("select pg_advisory_lock(7240003)");
    await client.query("create table if not exists schema_migrations (name text primary key, at timestamptz not null default now())");
    const done = new Set((await client.query("select name from schema_migrations")).rows.map((r) => r.name));
    const files = readdirSync(join(root, "db", "migrations")).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      await client.query("begin");
      try {
        await client.query(readFileSync(join(root, "db", "migrations", file), "utf8"));
        await client.query("insert into schema_migrations (name) values ($1)", [file]);
        await client.query("commit");
        log(`migrated ${file}`);
      } catch (e) {
        await client.query("rollback");
        throw new Error(`Migration ${file} failed: ${(e as Error).message}`);
      }
    }
  } finally {
    await client.query("select pg_advisory_unlock(7240003)").catch(() => {});
    await client.end();
  }
}
