// Playwright global setup: a throwaway Postgres with the sample, and the production build on port 3102 using it.
// Both are stopped by the returned teardown, so nothing is left running and your own data is never touched.
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import pg from "pg";
import { root } from "../db/tools.ts";
import { loadSample } from "../db/sample.ts";
import { tempDb } from "./temp-db.ts";
import { SAMPLE_MASTER_KEY } from "../src/lib/crypto.ts";

const PORT = 3102;

async function waitFor(url: string, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${url} did not answer within ${ms / 1000}s`);
}

export default async function setup() {
  const db = await tempDb();
  const client = new pg.Client({ connectionString: db.url });
  await client.connect();
  await loadSample(client);
  await client.end();

  const next = spawn(process.execPath, [join(root, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(PORT)], {
    cwd: root,
    // SSO off, so the sample's "view as" picker is there whatever .env.local says.
    env: { ...process.env, DATABASE_URL: db.url, AUTH_SECRET: "only-for-the-browser-tests-0123456789", SSO_ISSUER: "", SMTP_HOST: "", MASTER_KEY: SAMPLE_MASTER_KEY, APP_URL: `http://localhost:${PORT}` },
    stdio: "ignore",
    detached: process.platform !== "win32",
  });

  const stop = async () => {
    if (next.pid && next.exitCode === null) {
      if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(next.pid), "/T", "/F"], { stdio: "ignore" });
      else process.kill(-next.pid, "SIGTERM");
    }
    await db.stop();
  };

  try {
    await waitFor(`http://localhost:${PORT}/manifest.webmanifest`, 60_000);
  } catch (e) {
    await stop();
    throw e;
  }
  return stop;
}
