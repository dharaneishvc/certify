import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { check, getCredential, STATE, type Credential } from "@/server/credentials";
import { pool, rows } from "@/server/db";
import { profile } from "@/server/holder";
import { freshSample } from "../helpers.ts";

beforeAll(freshSample);
afterAll(() => pool().end());

describe("db/sample.sql", () => {
  it("loads, and every certificate has the state it was made for", async () => {
    const ids = await rows<{ id: string; state: string }>(`select c.id, ${STATE} as state from credential c join org_key k on k.id = c.key_id`, ["2026-12-28"]);
    expect(ids.length).toBe(26);
    const states: Record<string, number> = {};
    for (const { id, state: listed } of ids) {
      const c = (await getCredential(id)) as Credential;
      const { state } = check(c, "2026-12-28");
      states[state] = (states[state] ?? 0) + 1;
      expect(state, id).toBe(listed); // the lists' SQL and the certificate's own page agree
    }
    expect(states).toEqual({ valid: 21, expired: 2, revoked: 2, invalid: 1 });
  });

  it("can be loaded again over itself", async () => {
    await freshSample();
    expect((await rows("select 1 from person")).length).toBe(12);
  });

  it("shows only chosen, unrevoked certificates on a profile, including those sent to a second email", async () => {
    const p = (await profile("priya-sharma"))!;
    const titles = p.list.map((c) => c.title);
    expect(titles).toContain("Certificate of Participation"); // sent to priya.s@sampleuni.example
    expect(titles).not.toContain("Merit Scholarship 2023-24"); // private
    expect(titles).not.toContain("Certificate of Appreciation"); // signed with a revoked key
    expect(await profile("nobody-here")).toBeUndefined();
  });
});
