import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { check, documentFile, getCredential, issueOne } from "@/server/credentials";
import { pool, row } from "@/server/db";
import { messageOf } from "@/server/errors";
import { as, freshSample, orgId, templateId } from "../helpers.ts";

let dir: string;
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), "certify-scripts-")); });
beforeEach(freshSample);
afterAll(async () => { rmSync(dir, { recursive: true, force: true }); await pool().end(); });

function run(script: string, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, [`scripts/${script}.ts`, ...args], { env: { ...process.env, ...env }, encoding: "utf8" });
  return { code: r.status, text: r.stdout + r.stderr };
}

it("rekey moves every signing key to a new MASTER_KEY", async () => {
  const old = process.env.MASTER_KEY!;
  const fresh = Buffer.alloc(32, 9).toString("base64");
  const issue = async () => issueOne(await as("rahul.verma@northwind.example"), await orgId("northwind"), await templateId("Employee of the Quarter"),
    { name: "A B", email: "a@b.example", values: { quarter: "Q1" } }, { notify: false });
  try {
    process.env.MASTER_KEY = fresh;
    expect(await issue().catch(messageOf)).toMatch(/different MASTER_KEY/);
    expect(run("db", ["rekey"], { MASTER_KEY_OLD: old })).toEqual({ code: 0, text: expect.stringContaining("Re-encrypted 9 keys.") });
    expect(check((await getCredential(await issue()))!).state).toBe("valid");
  } finally {
    process.env.MASTER_KEY = old;
  }
});

it("admin gives and takes back platform admin", async () => {
  const isAdmin = async (email: string) => (await row<{ a: boolean }>("select platform_admin as a from person p join person_email e on e.person_id = p.id where e.email = $1", [email]))?.a;
  expect(run("db", ["admin", "New.Boss@x.example"]).code).toBe(0);
  expect(await isAdmin("new.boss@x.example")).toBe(true);
  expect(run("db", ["admin", "new.boss@x.example", "off"]).text).toContain("no longer");
  expect(await isAdmin("new.boss@x.example")).toBe(false);
  expect(run("db", ["admin", "nobody@x.example", "off"])).toEqual({ code: 1, text: expect.stringContaining("no account") });
  expect(run("db", ["admin", "oops"]).code).toBe(1);
});

it("verify-file accepts the real file and refuses a changed one", async () => {
  const save = (name: string, content: unknown) => { const f = join(dir, name); writeFileSync(f, typeof content === "string" ? content : JSON.stringify(content)); return f; };
  const file = documentFile((await getCredential("rt15myyzgd0a"))!, true);
  const good = run("verify-file", [save("good.json", file), "sundar.rajan@mail.example"]);
  expect(good.code).toBe(0);
  expect(good.text).toMatch(/Signature: valid[\s\S]*Email: +matches/);
  const changed = { ...file, document: { ...file.document, recipient: { ...file.document.recipient, name: "Someone Else" } } };
  expect(run("verify-file", [save("bad.json", changed)])).toEqual({ code: 2, text: expect.stringContaining("NOT VALID") });
  expect(run("verify-file", [save("bom.json", `\uFEFF${JSON.stringify(file)}`)]).code).toBe(0);
  for (const junk of ["{}", "not json"]) expect(run("verify-file", [save("junk.json", junk)])).toEqual({ code: 1, text: expect.stringContaining("not a certificate file") });
});
