import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { canonical, emailHash, fmtId } from "@/lib/crypto";
import { addEmail, requestCode, signInWithCode } from "@/server/auth";
import { platformStats, suspend } from "@/server/admin";
import { access, check, checkEmail, correct, exportCredentials, getCredential, issueMany, issueOne, listCredentials, resend, revoke, revokeBatch } from "@/server/credentials";
import { pool, row, rows } from "@/server/db";
import { messageOf } from "@/server/errors";
import { deleteAccount, emails, makePrimary, myCredentials, profile, removeEmail, saveProfile, setVisibility } from "@/server/holder";
import {
  answerInvite, cancelInvite, chain, checkDomain, createOrg, deleteOrg, invite, myInvites, myOrgs, recheckDomains, removeMember, revokeKey, roleIn, rotateKey, setClosed, setDomain, setLogo, setRole, setSigning, txtName,
} from "@/server/orgs";
import { deleteTemplate, saveTemplate, setArchived } from "@/server/templates";
import { as, freshSample, lastMail, orgId, templateId } from "../helpers.ts";

beforeEach(freshSample);
afterAll(() => pool().end());

const ERR = (p: Promise<unknown>) => p.then(() => "no error", messageOf);

describe("sign-in codes", () => {
  it("signs in with the latest code only, and makes the account from the certificate name", async () => {
    const first = (await requestCode("Ananya.Gupta@Mail.example", "1.1.1.1")).shown!;
    const { shown } = await requestCode("ananya.gupta@mail.example", "1.1.1.1");
    expect(shown).toMatch(/^\d{6}$/);
    if (first !== shown) expect(await signInWithCode("ananya.gupta@mail.example", first)).toHaveProperty("error");
    const r = await signInWithCode(" ANANYA.gupta@mail.example ", shown!.replace(/(\d{3})/, "$1 "));
    expect(r).toMatchObject({ created: true });
    expect((await row<{ name: string }>("select name from person where id = $1", [(r as { personId: number }).personId]))!.name).toBe("अनन्या गुप्ता");
    expect(await ERR(signInWithCode("ananya.gupta@mail.example", shown!))).toMatch(/expired/); // used up
  });

  it("locks the code after 5 wrong tries, even with the right one", async () => {
    const { shown } = await requestCode("meera.iyer@northwind.example", null);
    const wrong = shown === "000000" ? "111111" : "000000";
    for (let n = 0; n < 5; n++) expect(await signInWithCode("meera.iyer@northwind.example", wrong)).toHaveProperty("error");
    expect(await ERR(signInWithCode("meera.iyer@northwind.example", shown!))).toMatch(/Too many wrong tries/);
  });

  it("limits codes per email and refuses bad emails", async () => {
    for (let n = 0; n < 5; n++) await requestCode("x@y.example", null);
    expect(await ERR(requestCode("x@y.example", null))).toMatch(/Too many codes/);
    expect(await ERR(requestCode("not-an-email", null))).toMatch(/valid email/);
  });

  it("keeps the code out of the database, and a flood of made-up emails does not lock out real people", async () => {
    const { shown } = await requestCode("meera.iyer@northwind.example", null);
    expect(await lastMail("meera.iyer@northwind.example")).toBeUndefined();
    expect(JSON.stringify(await rows("select * from login_code"))).not.toContain(shown);
    await pool().query("insert into rate_event (key) select 'code-new' from generate_series(1, 1000)");
    expect(await ERR(requestCode("nobody@nowhere.example", null))).toMatch(/Too many new people/);
    for (const known of ["rahul.verma@northwind.example", "ananya.gupta@mail.example", "newhire@northwind.example"]) expect((await requestCode(known, null)).email).toBe(known);
  });

  it("adds a second email only with its own code, and never one owned by someone else", async () => {
    const john = await as("john.mathew@mail.example");
    const { shown } = await requestCode("jm@work.example", null, john.id);
    expect(await ERR(signInWithCode("jm@work.example", shown!))).toMatch(/expired/); // an add-email code cannot sign in
    const again = await requestCode("jm@work.example", null, john.id);
    await addEmail(john, "jm@work.example", again.shown!);
    expect((await emails(john.id)).map((e) => e.email)).toContain("jm@work.example");
    const taken = await requestCode("meera.iyer@northwind.example", null, john.id);
    expect(await ERR(addEmail(john, "meera.iyer@northwind.example", taken.shown!))).toMatch(/another account/);
  });
});

describe("organisations and roles", () => {
  it("inherits roles from parents, and a sub-organisation needs an admin of its parent", async () => {
    const anand = await as("anand.k@sampleuni.example");
    const divya = await as("divya.nair@sampleuni.example");
    expect(await roleIn(anand.id, await orgId("robotics-club"))).toBe("admin");
    expect(await roleIn(divya.id, await orgId("robotics-club"))).toBe("issuer");
    expect(await roleIn(divya.id, await orgId("sample-university"))).toBeNull();
    expect(await ERR(createOrg(divya, { name: "AI Lab", kind: "Department", parentId: await orgId("sample-university-cse") }))).toMatch(/Only an admin/);
    const lab = await createOrg(anand, { name: "AI Lab", kind: "Department", parentId: await orgId("robotics-club") });
    expect(lab.slug).toBe("ai-lab");
    expect(await ERR(createOrg(anand, { name: "Too deep", kind: "Department", parentId: lab.id }))).toMatch(/at most 4 levels/);
    expect((await myOrgs(anand.id)).map((o) => o.slug)).toEqual(["sample-university", "sample-university-cse", "robotics-club", "ai-lab"]);
    expect((await chain(lab.id, pool(), divya.id)).map((o) => o.role)).toEqual([null, null, "issuer", null]);
  });

  it("makes the creator admin, refuses taken addresses, bad websites and a sixth organisation a day", async () => {
    const sam = await as("sundar.rajan@mail.example");
    expect(await ERR(createOrg(sam, { name: "Northwind", kind: "Company" }))).toMatch(/address|taken|already/i);
    expect(await ERR(createOrg(sam, { name: "Web", kind: "Company", website: "http://x.example" }))).toMatch(/https/);
    expect(await ERR(createOrg(sam, { name: "Odd", kind: "Spaceship" }))).toMatch(/kind/);
    for (let n = 1; n <= 5; n++) await createOrg(sam, { name: `Club ${n}`, kind: "Club or society" });
    expect(await ERR(createOrg(sam, { name: "Club 6", kind: "Club or society" }))).toMatch(/at most 5/);
    expect(await roleIn(sam.id, await orgId("club-1"))).toBe("admin");
    expect(await row("select 1 from org_key where org_id = $1 and status = 'active'", [await orgId("club-1")])).toBeTruthy();
  });

  it("keeps a top-level organisation with an admin", async () => {
    const meera = await as("meera.iyer@northwind.example");
    const nw = await orgId("northwind");
    expect(await ERR(setRole(meera, nw, meera.id, "issuer"))).toMatch(/at least one admin/);
    expect(await ERR(removeMember(meera, nw, meera.id))).toMatch(/at least one admin/);
    expect(await ERR(deleteAccount(meera))).toMatch(/only admin/);
    const rahul = await as("rahul.verma@northwind.example");
    expect(await ERR(setRole(rahul, nw, rahul.id, "admin"))).toMatch(/Only an admin/);
    await setRole(meera, nw, rahul.id, "admin");
    await setRole(meera, nw, meera.id, "viewer");
    expect(await roleIn(meera.id, nw)).toBe("viewer");

    // The log names people, who may be gone when someone reads it.
    await removeMember(rahul, nw, (await as("john.mathew@mail.example")).id);
    expect((await rows<{ before: unknown }>("select before from audit_log where action in ('change role', 'remove member') order by id")).map((l) => l.before)).toEqual([
      { name: "Rahul Verma", email: rahul.email, role: "issuer" }, { name: "Meera Iyer", email: meera.email, role: "admin" }, { name: "John Mathew", email: "john.mathew@mail.example", role: "viewer" },
    ]);
  });

  it("invites by email; the invite shows for any of the person's emails", async () => {
    const fatima = await as("fatima@greenearth.example");
    const ge = await orgId("green-earth");
    await invite(fatima, ge, "Priya.S@SampleUni.example", "issuer");
    expect((await lastMail("priya.s@sampleuni.example"))!.subject).toMatch(/invited you to Green Earth/);
    const priya = await as("priya.sharma@mail.example");
    expect((await myInvites(priya.id)).length).toBe(2);
    await answerInvite(priya, ge, true); // the sample's viewer invite and this issuer one: the higher counts
    expect(await roleIn(priya.id, ge)).toBe("issuer");
    expect(await myInvites(priya.id)).toHaveLength(0);
    expect(await ERR(answerInvite(priya, ge, true))).toMatch(/no longer there/);
    expect(await ERR(invite(fatima, ge, "priya.sharma@mail.example", "viewer"))).toMatch(/already a member/);
    expect(await ERR(invite(priya, ge, "a@b.example", "admin"))).toMatch(/Only an admin/);
    expect(await ERR(invite(fatima, ge, "a@b.example", "owner"))).toMatch(/Pick a role/);
    await pool().query("insert into invite (org_id, email, role) values ($1, 'priya.sharma@mail.example', 'viewer')", [ge]);
    await answerInvite(priya, ge, true);
    expect(await roleIn(priya.id, ge)).toBe("issuer"); // joining again never lowers a role
    expect(await ERR(cancelInvite(fatima, ge, "nobody@x.example"))).toMatch(/no longer there/);
  });

  it("prints a signatory only with their own consent, and withdrawing removes them from templates", async () => {
    const meera = await as("meera.iyer@northwind.example");
    const rahul = await as("rahul.verma@northwind.example");
    const nw = await orgId("northwind");
    expect(await ERR(saveTemplate(meera, nw, { name: "T1", title: "Award", body: "", fields: [], signatories: [rahul.id] }))).toMatch(/not agreed/);
    expect(await ERR(setSigning(rahul, nw, true, ""))).toMatch(/Give a title/);
    await setSigning(rahul, nw, true, "Trainer");
    await saveTemplate(meera, nw, { name: "T1", title: "Award", body: "", fields: [], signatories: [rahul.id, meera.id] });
    await setSigning(meera, nw, false, "");
    expect(await rows("select 1 from template_signatory where person_id = $1", [meera.id])).toHaveLength(0);
    expect(await ERR(setSigning(await as("sundar.rajan@mail.example"), nw, true, "CEO"))).toMatch(/Only members/);
  });

  it("checks the domain's DNS record, and drops the mark when the record goes", async () => {
    const fatima = await as("fatima@greenearth.example");
    const ge = await orgId("green-earth");
    const { domain_token } = (await row<{ domain_token: string }>("select domain_token from organisation where id = $1", [ge]))!;
    let asked = "";
    expect(await checkDomain(fatima, ge, async (n) => { asked = n; return [["certify-verify=", domain_token]]; })).toBe(true);
    expect(asked).toBe(txtName("greenearth.example"));
    expect(await checkDomain(fatima, ge, async () => [["something else"]])).toBe(false);
    const dns = (code: string) => async () => { throw Object.assign(new Error(code), { code }); };
    expect(await checkDomain(fatima, ge, dns("ENOTFOUND"))).toBe(false);
    await setDomain(fatima, ge, "https://GreenEarth.org/about");
    expect((await row<{ domain: string; domain_verified_at: Date | null }>("select domain, domain_verified_at from organisation where id = $1", [ge]))).toEqual({ domain: "greenearth.org", domain_verified_at: null });

    // Northwind's is proved. A DNS server that is down changes nothing; the weekly look-up takes the mark off when the record is gone.
    const verified = async () => (await row<{ v: boolean }>("select domain_verified_at is not null as v from organisation where slug = 'northwind'"))!.v;
    expect(await ERR(checkDomain(await as("meera.iyer@northwind.example"), await orgId("northwind"), dns("ETIMEOUT")))).toMatch(/did not answer/);
    await recheckDomains(async () => []);
    expect(await verified()).toBe(true); // checked 2 days ago, so not due yet
    await pool().query("update organisation set domain_checked_at = now() - interval '8 days'");
    await recheckDomains(dns("ESERVFAIL"));
    expect(await verified()).toBe(true);
    await recheckDomains(async () => []);
    expect(await verified()).toBe(false);
  });

  it("accepts only real images as logos", async () => {
    const fatima = await as("fatima@greenearth.example");
    const ge = await orgId("green-earth");
    const png = new File([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])], "a.png");
    await setLogo(fatima, ge, png);
    expect((await row<{ logo: string }>("select logo from organisation where id = $1", [ge]))!.logo).toMatch(/^data:image\/png;base64,/);
    expect(await ERR(setLogo(fatima, ge, new File(["<svg onload=alert(1)>"], "a.png")))).toMatch(/PNG, JPEG or WebP/);
    expect(await ERR(setLogo(fatima, ge, new File([new Uint8Array(300_000)], "big.png")))).toMatch(/290 KB/);
  });

  it("deletes only an organisation that never issued", async () => {
    const meera = await as("meera.iyer@northwind.example");
    expect(await ERR(deleteOrg(meera, await orgId("northwind")))).toMatch(/Close it instead/);
    const o = await createOrg(meera, { name: "Empty One", kind: "Company" });
    await deleteOrg(meera, o.id);
    expect(await row("select 1 from organisation where id = $1", [o.id])).toBeUndefined();
  });
});

describe("issuing", () => {
  it("signs a certificate that verifies, with the fields, signatory and domain filled in", async () => {
    const rahul = await as("rahul.verma@northwind.example");
    const id = await issueOne(rahul, await orgId("northwind"), await templateId("Data Analyst Bootcamp"),
      { name: " Asha  Rao ", email: "Asha@Mail.example", values: { course: "SQL", hours: "40" } }, { notify: true });
    const c = (await getCredential(fmtId(id).toUpperCase()))!;
    expect(check(c).state).toBe("valid");
    expect(c.payload).toMatchObject({ body: "Asha Rao has successfully completed SQL, a 40-hour hands-on programme in data analysis.", issuer: { domain: "northwind.example" }, signatories: [{ name: "Meera Iyer" }] });
    expect(c.payload.fields).toEqual([{ label: "Course", value: "SQL" }, { label: "Hours", value: "40" }]);
    expect(c.payload.recipient.emailHash).toBe(emailHash("asha@mail.example", c.email_salt));
    expect(JSON.stringify(c.payload)).not.toContain("asha@mail.example");
    expect((await lastMail("asha@mail.example"))!.body).toContain(`/c/${id}`);
    expect(await ERR(issueOne(rahul, await orgId("northwind"), await templateId("Data Analyst Bootcamp"),
      { name: "Asha Rao", email: "asha@mail.example", values: { course: "SQL", hours: "40" } }, { notify: false }))).toMatch(/already has this/);
    await issueOne(rahul, await orgId("northwind"), await templateId("Data Analyst Bootcamp"),
      { name: "Asha Rao", email: "asha@mail.example", values: { course: "SQL", hours: "40" } }, { notify: false, again: true });
  });

  it("marks a changed row, a revoked key and an expiry", async () => {
    const c = (await getCredential("4pcsgf61je9h"))!;
    expect(check({ ...c, recipient_email: "thief@x.example" }).state).toBe("invalid");
    expect(check(c, "2026-01-01").state).toBe("valid");
    expect(check(c, "2028-11-21").state).toBe("expired");
    expect(check({ ...c, payload: { ...c.payload, recipient: { ...c.payload.recipient, name: "Someone Else" } } }).state).toBe("invalid");
    expect(check({ ...c, key_status: "revoked", key_reason: "leak" })).toEqual({ state: "invalid", why: expect.stringContaining("leak") });
    // jsonb reorders keys; the canonical form must not care.
    expect(canonical(c.payload)).toBe(canonical(JSON.parse(JSON.stringify(c.payload))));
  });

  it("refuses viewers, other organisations, archived templates, closed and suspended organisations", async () => {
    const john = await as("john.mathew@mail.example");
    const rahul = await as("rahul.verma@northwind.example");
    const input = { name: "A B", email: "a@b.example", values: { course: "X", hours: "1" } };
    expect(await ERR(issueOne(john, await orgId("northwind"), await templateId("Data Analyst Bootcamp"), input, { notify: false }))).toMatch(/do not have access/);
    expect(await ERR(issueOne(rahul, await orgId("northwind"), await templateId("Merit Scholarship"), input, { notify: false }))).toMatch(/template of this organisation/);
    expect(await ERR(issueOne(rahul, await orgId("northwind"), await templateId("Internship letter (old)"), input, { notify: false }))).toMatch(/archived/);
    expect(await ERR(issueOne(await as("karan@citymarathon.example"), await orgId("city-marathon-2025"), await templateId("Finisher"), { ...input, values: { distance: "10 km" } }, { notify: false }))).toMatch(/closed/);
    expect(await ERR(issueOne(await as("sam@quickcerts.example"), await orgId("quick-certs"), await templateId("Diploma"), { ...input, values: { course: "X" } }, { notify: false }))).toMatch(/suspended/);
    const anand = await as("anand.k@sampleuni.example");
    await setClosed(anand, await orgId("sample-university"), true);
    expect(await ERR(issueOne(await as("arjun.menon@sampleuni.example"), await orgId("robotics-club"), await templateId("HackSample winners"),
      { ...input, values: { position: "1st", event: "H" } }, { notify: false }))).toMatch(/closed/);
  });

  it("checks a file without saving, then saves all lines or none", async () => {
    const divya = await as("divya.nair@sampleuni.example");
    const [cse, t] = [await orgId("sample-university-cse"), await templateId("Workshop participation")];
    const file = "name,email,Workshop,duration\r\nA One,a1@x.example,ML,1 day\r\nB Two,b2@x.example,ML,1 day\r\nRohan Das,rohan.das@students.sampleuni.example,Cloud Computing,2 days\r\n";
    const dry = await issueMany(divya, cse, t, file, { commit: false, notify: false });
    expect(dry).toMatchObject({ rows: 3, issued: 2, skipped: 1, saved: false, errors: [] });
    expect(dry.warnings[0]).toMatch(/Line 4: .*already has/);
    expect(await rows("select 1 from credential where recipient_email like '%@x.example'")).toHaveLength(0);

    const bad = await issueMany(divya, cse, t, `${file}C,not-an-email,ML,1 day\r\nA One,a1@x.example,ML,1 day\r\n`, { commit: true, notify: false });
    expect(bad.saved).toBe(false);
    expect(bad.errors.join("\n")).toMatch(/Line 5:[\s\S]*Line 6: the same as line 2/);
    expect(await rows("select 1 from credential where recipient_email like '%@x.example'")).toHaveLength(0);

    const saved = await issueMany(divya, cse, t, file, { commit: true, notify: true });
    expect(saved).toMatchObject({ issued: 2, saved: true });
    const made = await rows<{ batch_id: string }>("select batch_id from credential where recipient_email like '%@x.example'");
    expect(new Set(made.map((m) => m.batch_id))).toEqual(new Set([saved.batch]));
    expect(await lastMail("a1@x.example")).toBeTruthy();
    expect((await issueMany(divya, cse, t, "name,email\r\n", { commit: false, notify: false })).errors.join()).toMatch(/Workshop/);
    expect(await issueMany(divya, cse, t, file, { commit: true, notify: false })).toMatchObject({ issued: 0, skipped: 3, saved: false });
    expect(await issueMany(divya, cse, t, file, { commit: false, notify: false, again: true })).toMatchObject({ issued: 3, skipped: 0 });
  });

  it("undoes a wrong file in one go", async () => {
    const divya = await as("divya.nair@sampleuni.example");
    const cse = await orgId("sample-university-cse");
    const batch = "rvqd9vmhebth"; // the sample's file of six
    expect((await listCredentials(divya, cse, { batch })).total).toBe(6);
    expect(await ERR(revokeBatch(await as("rahul.verma@northwind.example"), cse, batch, "x", false))).toMatch(/do not have access/);
    expect(await ERR(revokeBatch(divya, await orgId("robotics-club"), batch, "x", false))).toMatch(/Nothing to revoke/); // another organisation's page
    expect(await revokeBatch(divya, cse, batch, "Wrong file", true)).toEqual({ revoked: 6, mailed: true });
    expect((await listCredentials(divya, cse, { batch, state: "revoked" })).total).toBe(6);
    expect((await lastMail("rohan.das@students.sampleuni.example"))!.body).toContain("Wrong file");
    expect(await ERR(revokeBatch(divya, cse, batch, "again", false))).toMatch(/Nothing to revoke/);
  });

  it("issues once when the button is pressed twice", async () => {
    const rahul = await as("rahul.verma@northwind.example");
    const [nw, t] = [await orgId("northwind"), await templateId("Employee of the Quarter")];
    const press = () => ERR(issueOne(rahul, nw, t, { name: "Two Clicks", email: "two@x.example", values: { quarter: "Q1" } }, { notify: false }));
    expect((await Promise.all([press(), press(), press()])).sort()).toEqual(["no error", expect.stringMatching(/already has this/), expect.stringMatching(/already has this/)]);
    const file = "name,email,quarter\nTwo Files,files@x.example,Q1\n";
    const send = () => issueMany(rahul, nw, t, file, { commit: true, notify: false });
    expect((await Promise.all([send(), send()])).map((r) => r.issued).sort()).toEqual([0, 1]);
  });

  it("lets people get it again when the old one expired or its key leaked", async () => {
    const [meera, rahul] = [await as("meera.iyer@northwind.example"), await as("rahul.verma@northwind.example")];
    const nw = await orgId("northwind");
    const cloud = await templateId("Cloud Safety Certification");
    const line = (level: string) => `name,email,level\nPriya Sharma,priya.sharma@mail.example,${level}\n`;
    const dry = async (level: string) => (await issueMany(rahul, nw, cloud, line(level), { commit: false, notify: false })).issued;
    expect(await dry("Foundation")).toBe(1); // expired in 2025
    expect(await dry("Practitioner")).toBe(0); // still valid
    await revokeKey(meera, nw, 2, "leaked");
    expect(await dry("Practitioner")).toBe(1);
  });

  it("keeps the daily limit", async () => {
    const rahul = await as("rahul.verma@northwind.example");
    const [nw, t] = [await orgId("northwind"), await templateId("Employee of the Quarter")];
    await pool().query(`insert into credential (id, org_id, template_id, key_id, recipient_name, recipient_email, email_salt, payload, signature)
      select translate(lpad(to_hex(n), 12, '0'), 'ilou', '1100'), $1, $2, 2, 'X', 'x@x.example', 's', '{}', 's' from generate_series(1, 4999) n`, [nw, t]);
    const two = "name,email,quarter\nA,a@x.example,Q1\nB,b@x.example,Q1\n";
    expect(await ERR(issueMany(rahul, nw, t, two, { commit: true, notify: false }))).toMatch(/at most 5000 certificates a day. 1 are left/);
  });

  it("revokes once, atomically, and tells the holder", async () => {
    const rahul = await as("rahul.verma@northwind.example");
    expect(await ERR(revoke(rahul, "4pcsgf61je9h", "  ", true))).toMatch(/Say why/);
    await Promise.allSettled([revoke(rahul, "4pcsgf61je9h", "Cheating", true), revoke(rahul, "4pcsgf61je9h", "Cheating", true)]);
    expect((await rows("select 1 from audit_log where action = 'revoke' and entity_id = '4pcsgf61je9h'")).length).toBe(1);
    expect(check((await getCredential("4pcsgf61je9h"))!).state).toBe("revoked");
    expect((await lastMail("priya.sharma@mail.example"))!.subject).toMatch(/revoked/);
    expect(await ERR(revoke(await as("john.mathew@mail.example"), "3r52s26s5jpg", "x", false))).toMatch(/do not have access/);
    expect(await ERR(revoke(rahul, "nothere00000", "x", false))).toMatch(/not there/);
  });

  it("corrects by issuing a new one and pointing the old one to it", async () => {
    const rahul = await as("rahul.verma@northwind.example");
    const newId = await correct(rahul, "4pcsgf61je9h", { name: "Priya R. Sharma", email: "priya.sharma@mail.example", values: { level: "Practitioner" } }, "name", false);
    const old = (await getCredential("4pcsgf61je9h"))!;
    expect(old.replaced_by).toBe(newId);
    expect(old.revoked_reason).toBe(`Replaced by ${fmtId(newId)}: name`);
    const n = (await getCredential(newId))!;
    expect([n.payload.issuedOn, n.payload.expiresOn, n.visibility, check(n).state]).toEqual(["2025-11-20", "2028-11-20", "profile", "valid"]);
    expect(await ERR(correct(rahul, "4pcsgf61je9h", { name: "X", email: "x@x.example", values: { level: "L" } }, "", false))).toMatch(/already revoked/);
    // Sent to the wrong person: the right one does not inherit "on my profile" from them.
    const moved = await correct(rahul, "3r52s26s5jpg", { name: "Asha Rao", email: "asha@x.example", values: { course: "SQL", hours: "40" } }, "wrong person", false);
    expect((await getCredential(moved))!.visibility).toBe("link");
  });

  it("resends at most 3 times a day", async () => {
    const rahul = await as("rahul.verma@northwind.example");
    for (let n = 0; n < 3; n++) await resend(rahul, "3r52s26s5jpg");
    expect(await ERR(resend(rahul, "3r52s26s5jpg"))).toMatch(/3 times/);
  });

  it("lists, searches and exports with safe cells", async () => {
    const rahul = await as("rahul.verma@northwind.example");
    const nw = await orgId("northwind");
    await issueOne(rahul, nw, await templateId("Employee of the Quarter"), { name: "=HYPERLINK(1)", email: "evil@x.example", values: { quarter: "Q1" } }, { notify: false });
    expect((await listCredentials(rahul, nw, { q: "priya" })).total).toBeGreaterThan(0);
    for (const state of ["valid", "expired", "revoked"]) {
      const { list } = await listCredentials(rahul, nw, { state });
      expect(list.length, state).toBeGreaterThan(0);
      for (const c of list) expect([c.state, check((await getCredential(c.id))!).state]).toEqual([state, state]);
    }
    expect((await listCredentials(rahul, nw, { q: "3r52-s26s-5jpg" })).total).toBe(1);
    expect((await listCredentials(rahul, nw, { q: "100%_" })).total).toBe(0);
    const csv = await exportCredentials(rahul, nw, {});
    expect(csv).toContain("'=HYPERLINK(1)");
    const fatima = await as("fatima@greenearth.example");
    expect((await exportCredentials(fatima, await orgId("green-earth"), { q: "priya" })).split("\r\n")[1]).toContain(",not valid,"); // signed with a leaked key
    expect(await ERR(listCredentials(await as("fatima@greenearth.example"), nw, {}))).toMatch(/do not have access/);
  });

  it("answers if an email is the recipient's, a limited number of times", async () => {
    expect(await checkEmail("3r52s26s5jpg", "PRIYA.sharma@mail.example ", "9.9.9.9")).toBe(true);
    expect(await checkEmail("3r52s26s5jpg", "someone@mail.example", "9.9.9.9")).toBe(false);
    for (let n = 0; n < 8; n++) await checkEmail("3r52s26s5jpg", "x@y.example", null);
    expect(await ERR(checkEmail("3r52s26s5jpg", "x@y.example", null))).toMatch(/Too many/);
    expect(await ERR(checkEmail("3dssrt0pk710", "priya.s@sampleuni.example", null))).toMatch(/private/);
  });

  it("shows a private certificate only to its holder and the organisation's members", async () => {
    const c = (await getCredential("3dssrt0pk710"))!;
    const sees = async (email: string | null) => (await access(c, email ? await as(email) : null)).details;
    expect([await sees(null), await sees("john.mathew@mail.example"), await sees("arjun.menon@sampleuni.example")]).toEqual([false, false, false]);
    expect([await sees("priya.sharma@mail.example"), await sees("anand.k@sampleuni.example")]).toEqual([true, true]);
  });
});

describe("keys", () => {
  it("rotating keeps old certificates valid; revoking a key makes them invalid and starts a new key", async () => {
    const meera = await as("meera.iyer@northwind.example");
    const nw = await orgId("northwind");
    await rotateKey(meera, nw);
    expect(check((await getCredential("4pcsgf61je9h"))!).state).toBe("valid");
    expect(await ERR(revokeKey(meera, nw, 2, ""))).toMatch(/Say why/);
    await revokeKey(meera, nw, 2, "server broken into");
    expect(check((await getCredential("4pcsgf61je9h"))!).state).toBe("invalid");
    expect(await ERR(revokeKey(meera, nw, 2, "again"))).toMatch(/already revoked/);
    const active = await rows<{ id: number }>("select id from org_key where org_id = $1 and status = 'active'", [nw]);
    expect(active).toHaveLength(1);
    expect((await row<{ key_id: number }>("select key_id from credential where id = $1", [
      await issueOne(await as("rahul.verma@northwind.example"), nw, await templateId("Employee of the Quarter"), { name: "Z Z", email: "z@z.example", values: { quarter: "Q2" } }, { notify: false }),
    ]))!.key_id).toBe(active[0].id);
    expect(await ERR(revokeKey(meera, nw, 7, "not ours"))).toMatch(/not there/);
  });
});

describe("templates", () => {
  it("refuses stale edits and warns on unknown placeholders; deletes only unused ones", async () => {
    const meera = await as("meera.iyer@northwind.example");
    const nw = await orgId("northwind");
    const t = await templateId("Employee of the Quarter");
    const base = { id: t, version: 1, name: "Employee of the Quarter", title: "Employee of the Quarter", body: "To {{name}} in {{quartr}}", fields: [{ label: "Quarter", required: true }], signatories: [meera.id] };
    expect((await saveTemplate(meera, nw, base)).warnings).toEqual(["{{quartr}} is not a field of this template, so it is printed as it is."]);
    expect(await ERR(saveTemplate(meera, nw, base))).toMatch(/Someone else changed/);
    expect(await ERR(saveTemplate(meera, nw, { ...base, id: null, name: "employee OF the quarter" }))).toMatch(/already|name/i);
    expect(await ERR(saveTemplate(meera, nw, { ...base, id: null, name: "Four", signatories: [1, 2, 3, 4] }))).toMatch(/at most 3/);
    expect(await ERR(saveTemplate(meera, nw, { ...base, id: null, name: "x".repeat(121) }))).toMatch(/at most 120 characters/);
    expect(await ERR(saveTemplate(meera, nw, { ...base, id: null, name: "Long title", title: "x".repeat(161) }))).toMatch(/at most 160 characters/);
    for (const months of [0, -1, 601]) expect(await ERR(saveTemplate(meera, nw, { ...base, id: null, name: "Months", validity_months: months }))).toMatch(/1 to 600 months/);
    expect(await ERR(deleteTemplate(meera, nw, t))).toMatch(/Archive it instead/);
    await setArchived(meera, nw, t, true);
    const { id } = await saveTemplate(meera, nw, { ...base, id: null, version: null, name: "Fresh" });
    await deleteTemplate(meera, nw, id);
    expect(await row("select before from audit_log where action = 'delete template'")).toEqual({ before: { name: "Fresh" } });
    expect(await ERR(saveTemplate(await as("fatima@greenearth.example"), nw, { ...base, id: null, name: "X1" }))).toMatch(/do not have access/);
  });
});

describe("holders", () => {
  it("sees certificates sent to all their emails and controls who sees them", async () => {
    const priya = await as("priya.sharma@mail.example");
    const mine = await myCredentials(priya.id);
    expect(mine.map((c) => c.id)).toEqual(expect.arrayContaining(["3r52s26s5jpg", "1x7s9pvvbfhd"])); // the second went to her college email
    expect(mine.find((c) => c.id === "9f65vs5cnh24")!.state).toBe("invalid"); // signed with a leaked key, as its own page says
    await setVisibility(priya, "3r52s26s5jpg", "private");
    expect((await profile("priya-sharma"))!.list.map((c) => c.id)).not.toContain("3r52s26s5jpg");
    expect(await ERR(setVisibility(await as("john.mathew@mail.example"), "3r52s26s5jpg", "profile"))).toMatch(/Only the person/);
    expect(await ERR(setVisibility(priya, "3r52s26s5jpg", "everyone"))).toMatch(/Pick who/);
  });

  it("manages emails and profile, and deleting an account keeps the certificates", async () => {
    const priya = await as("priya.sharma@mail.example");
    expect(await ERR(removeEmail(priya, "priya.sharma@mail.example"))).toMatch(/main email/);
    await makePrimary(priya, "priya.s@sampleuni.example");
    await removeEmail(priya, "PRIYA.SHARMA@mail.example");
    expect((await myCredentials(priya.id)).map((c) => c.id).sort()).toEqual(["1x7s9pvvbfhd", "3dssrt0pk710"]);
    expect(await ERR(saveProfile(priya, { name: "Priya", handle: "john-mathew", headline: "", profile_public: true }))).toMatch(/taken|already|address/i);
    expect(await ERR(saveProfile(priya, { name: "Priya", handle: "Bad Handle!", headline: "", profile_public: true }))).toMatch(/address|letters/i);
    expect(await ERR(saveProfile(priya, { name: "Priya", handle: "", headline: "", profile_public: true }))).toMatch(/profile address/);
    await deleteAccount(priya);
    expect(await row("select 1 from person where id = $1", [priya.id])).toBeUndefined();
    expect(await rows("select 1 from credential where recipient_email like 'priya%'")).not.toHaveLength(0);
    expect(JSON.stringify(await row("select * from audit_log where action = 'delete account'"))).not.toMatch(/priya/i);
  });
});

describe("platform admin", () => {
  it("suspends and restores an organisation with a note", async () => {
    const admin = await as("admin@certify.example");
    const nw = await orgId("northwind");
    expect(await ERR(suspend(await as("meera.iyer@northwind.example"), nw, true, "x"))).toMatch(/platform/i);
    expect(await ERR(suspend(admin, nw, true, ""))).toMatch(/note|why/i);
    await suspend(admin, nw, true, "Under review");
    const meera = await as("meera.iyer@northwind.example");
    expect(await ERR(setClosed(meera, nw, false))).toMatch(/suspended/);
    // It cannot send emails through this site or start over under another name, but it can still revoke.
    expect(await ERR(resend(meera, "3r52s26s5jpg"))).toMatch(/cannot send emails/);
    expect(await ERR(invite(meera, nw, "a@b.example", "viewer"))).toMatch(/cannot send emails/);
    expect(await ERR(createOrg(meera, { name: "Northwind Two", kind: "Company" }))).toMatch(/cannot start another/);
    const outbox = await rows("select id from email_outbox");
    expect(await revoke(meera, "3r52s26s5jpg", "Issued by mistake", true)).toBe(false);
    expect(await rows("select id from email_outbox")).toEqual(outbox);
    await suspend(admin, nw, false, "");
    expect((await row<{ status: string }>("select status from organisation where id = $1", [nw]))!.status).toBe("active");
    expect(await platformStats()).toMatchObject({ orgs: 7 });
  });

  it("restores a closed organisation as closed", async () => {
    const admin = await as("admin@certify.example");
    const nw = await orgId("northwind");
    await setClosed(await as("meera.iyer@northwind.example"), nw, true);
    await suspend(admin, nw, true, "Under review");
    await suspend(admin, nw, true, "Still under review");
    await suspend(admin, nw, false, "");
    expect((await row<{ status: string }>("select status from organisation where id = $1", [nw]))!.status).toBe("closed");
  });

  it("does not send revoke emails for a suspended organisation", async () => {
    const admin = await as("admin@certify.example");
    const cse = await orgId("sample-university-cse");
    await suspend(admin, await orgId("sample-university"), true, "Under review");
    const outbox = await rows("select id from email_outbox");
    expect(await revokeBatch(await as("divya.nair@sampleuni.example"), cse, "rvqd9vmhebth", "Wrong file", true)).toEqual({ revoked: 6, mailed: false });
    expect(await rows("select id from email_outbox")).toEqual(outbox);
  });
});
