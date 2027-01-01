// Loads db/sample.sql: invented organisations, people and signed certificates for trying the app.
// The same file can be run by hand: psql "$DATABASE_URL" -f db/sample.sql
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { root } from "./tools.ts";

export async function loadSample(client: pg.Client | pg.PoolClient) {
  await client.query(readFileSync(join(root, "db", "sample.sql"), "utf8"));
}
