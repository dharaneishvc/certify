import { afterEach, describe, expect, it, vi } from "vitest";
import { canonical, emailHash, fmtId, masterFp, newId, newKeyPair, normId, open, readMasterKey, SAMPLE_MASTER_KEY, seal, signDoc, verifyDoc } from "@/lib/crypto";
import { checkRecipient, MAX_ROWS, parseRecipients } from "@/lib/issue";
import { addMonths, cleanFields, contains, fill, idNo, isEmail, isoDate, linkedInUrl, one, pageNo, safeNext, slugify, tidy, toCsv, unknownPlaceholders } from "@/lib/rules";
import { checkSettings, link, sampleMode } from "@/server/site";
import { emailFrom } from "@/server/sso";

describe("crypto", () => {
  it("makes the same canonical JSON whatever the key order, and refuses what JSON cannot hold", () => {
    expect(canonical({ b: 1, a: [{ d: null, c: "x" }], e: undefined })).toBe('{"a":[{"c":"x","d":null}],"b":1}');
    expect(() => canonical({ n: Number.NaN })).toThrow();
    expect(() => canonical({ f: () => 1 })).toThrow();
  });

  it("signs and verifies; any change or another key fails", () => {
    const k = newKeyPair();
    const doc = { name: "சுந்தர்", n: 1 };
    const signature = signDoc(doc, k.seed, k.publicKey);
    expect(verifyDoc({ n: 1, name: "சுந்தர்" }, signature, k.publicKey)).toBe(true);
    expect(verifyDoc({ ...doc, n: 2 }, signature, k.publicKey)).toBe(false);
    expect(verifyDoc(doc, signature, newKeyPair().publicKey)).toBe(false);
    expect(verifyDoc(doc, "garbage", Buffer.alloc(3))).toBe(false);
  });

  it("reads ids however they are typed or pasted", () => {
    const id = newId();
    expect(id).toMatch(/^[0-9a-hjkmnp-tv-z]{12}$/);
    expect(normId(fmtId(id).toUpperCase())).toBe(id);
    expect(normId(`https://x.example/c/${fmtId(id)}/?utm=1#top`)).toBe(id);
    expect(normId("O1L0-abcd-efgh")).toBe("0110abcdefgh");
    expect(normId("too-short")).toBeNull();
    expect(normId("uuuu-uuuu-uuuu")).toBeNull();
  });

  it("encrypts keys with the master key, and the sample key is 32 bytes", () => {
    const master = readMasterKey(SAMPLE_MASTER_KEY);
    expect(master.length).toBe(32);
    const seed = newKeyPair().seed;
    const sealed = seal(seed, master);
    expect(open(sealed, master).equals(seed)).toBe(true);
    expect(() => open(sealed, readMasterKey(Buffer.alloc(32, 1).toString("base64")))).toThrow();
    expect(() => readMasterKey("short")).toThrow(/32 random bytes/);
    expect(masterFp(master)).toHaveLength(16);
  });

  it("hashes emails case-blind, with a salt", () => {
    expect(emailHash(" A@B.example ", "s")).toBe(emailHash("a@b.example", "s"));
    expect(emailHash("a@b.example", "s")).not.toBe(emailHash("a@b.example", "t"));
  });
});

describe("rules", () => {
  it("keeps sign-in redirects on this site", () => {
    expect(safeNext("/manage/x?mode=file#top")).toBe("/manage/x?mode=file#top");
    // Browsers drop tabs and line breaks, so "/<tab>/evil" is "//evil" to them.
    for (const bad of ["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n\\evil.example", "https://evil.example", "//", "", null]) expect(safeNext(bad)).toBe("/me");
  });

  it("reads page numbers and search text safely", () => {
    expect([pageNo("3"), pageNo("0"), pageNo("-1"), pageNo("1e3"), pageNo(["2"]), pageNo(undefined)]).toEqual([3, 1, 1, 1, 1, 1]);
    expect(contains(" 50%_off\\ ")).toBe("%50\\%\\_off\\\\%");
    expect([idNo("12"), idNo("0"), idNo("-1"), idNo("1e30"), idNo("9".repeat(23)), idNo(["1"]), idNo(null)]).toEqual([12, 0, 0, 0, 0, 0, 0]);
    expect(one("a\0b")).toBe("ab");
  });

  it("tidies text without cutting an emoji in half", () => {
    expect(tidy("  a \n b\0 ")).toBe("a b");
    expect(tidy("ab🎓", 4)).toBe("ab🎓");
    expect(JSON.stringify(tidy("ab🎓", 3))).not.toMatch(/\\ud/);
  });

  it("takes only plain emails, so a mail server cannot read one as another", () => {
    expect(["a@b.example", "a.b+c@d-e.example", "சுந்தர்@mail.example"].every(isEmail)).toBe(true);
    for (const bad of ["a", "a@b", "a b@c.example", "a,b@c.example", "<a@b.example>", "a@b.example;", '"a"@b.example', "a@b@c.example", `${"a".repeat(250)}@b.example`]) expect(isEmail(bad), bad).toBe(false);
  });

  it("makes addresses from names", () => {
    expect(slugify("  Café Été — Club #1 ")).toBe("cafe-ete-club-1");
    expect(slugify("சுந்தர்")).toBe("");
  });

  it("fills placeholders and leaves unknown ones visible", () => {
    expect(fill("{{ name }} did {{course}} {{Course}} {{nope}} {{constructor}}", { name: "A", course: "B" })).toBe("A did B B {{nope}} {{constructor}}");
    const fields = cleanFields([{ label: " Course  name ", required: true }, { label: "" }, { label: "2nd place" }]);
    expect(fields).toEqual([{ key: "course_name", label: "Course name", required: true }, { key: "2nd_place", label: "2nd place", required: false }]);
    expect(unknownPlaceholders("{{name}} {{course_name}} {{Course name}} {{Issued on}} {{grade}} {{grade}}", fields)).toEqual(["grade"]);
    const [tamil] = cleanFields([{ label: "பாடநெறி" }]);
    expect(fill("{{பாடநெறி}}", { [tamil.key]: "SQL" })).toBe("SQL");
    expect(() => cleanFields([{ label: "Email" }])).toThrow(/always on/);
    expect(() => cleanFields([{ label: "Grade" }, { label: "grade" }])).toThrow(/Two fields/);
    expect(() => cleanFields(Array.from({ length: 11 }, (_, n) => ({ label: `F${n}` })))).toThrow(/at most 10/);
    expect(() => cleanFields([{ label: "!!!" }])).toThrow(/letter or digit/);
  });

  it("handles dates: real days only, month ends, leap years", () => {
    expect([isoDate("2024-02-29"), isoDate("2023-02-29"), isoDate("2024-13-01"), isoDate("1/2/2024")]).toEqual(["2024-02-29", null, null, null]);
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2024-02-29", 12)).toBe("2025-02-28");
    expect(addMonths("2025-11-30", 3)).toBe("2026-02-28");
  });

  it("guards CSV cells against formulas and quotes", () => {
    expect(toCsv(["a", "b"], [["=1+1", 'say "hi", ok'], ["-2", null]])).toBe(`a,b\r\n'=1+1,"say ""hi"", ok"\r\n'-2,\r\n`);
  });

  it("builds the LinkedIn link", () => {
    const u = new URL(linkedInUrl({ title: "T", org: "O", issuedOn: "2025-03-05", expiresOn: "2027-11-01", url: "https://x/c/1", id: "abcd-efgh-jkmn" }));
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ issueYear: "2025", issueMonth: "3", expirationYear: "2027", expirationMonth: "11", certId: "abcd-efgh-jkmn" });
  });
});

describe("recipients", () => {
  const fields = cleanFields([{ label: "Course", required: true }, { label: "Grade" }]);
  const ok = { name: " Ann  Lee ", email: " Ann@X.example ", values: { course: "SQL" } };

  it("tidies a good row and works out the expiry", () => {
    expect(checkRecipient(fields, 12, ok, "2025-01-31").value).toEqual({ name: "Ann Lee", email: "ann@x.example", values: { course: "SQL" }, issuedOn: "2025-01-31", expiresOn: "2026-01-31" });
    expect(checkRecipient(fields, 12, { ...ok, issued_on: "2024-02-29" }, "2025-01-31").value!.expiresOn).toBe("2025-02-28");
    expect(checkRecipient(fields, 12, { ...ok, expires_on: "2030-01-01" }, "2025-01-31").value!.expiresOn).toBe("2030-01-01");
  });

  it("lists every problem in a row", () => {
    const { value, errors } = checkRecipient(fields, null, { name: "", email: "bad", values: { grade: "x".repeat(301) }, issued_on: "2099-01-01", expires_on: "2000-01-01" }, "2025-01-31");
    expect(value).toBeUndefined();
    expect(errors).toEqual(["the name is missing", '"bad" is not a valid email', "Course is missing", "Grade is longer than 300 characters", "the issue date cannot be in the future", "the expiry date must be after the issue date"]);
    expect(checkRecipient(fields, null, { ...ok, name: "??????? ?????" }, "2025-01-31").errors[0]).toMatch(/CSV UTF-8/);
    expect(checkRecipient(fields, null, { ...ok, issued_on: "1949-12-31" }, "2025-01-31").errors).toEqual(["the issue date is too far back"]);
    expect(checkRecipient(fields, null, { ...ok, issued_on: "31/01/2025" }, "2025-01-31").errors[0]).toMatch(/like 2025-03-31/);
  });

  it("reads CSV columns by key or label, with a BOM, quotes and blank lines", () => {
    const r = parseRecipients('\uFEFFName,EMAIL,course,Grade,Issued On\r\n"Lee, Ann",a@x.example,"SQL ""Pro""",A,2025-01-01\r\n\r\nB,b@x.example,ML,,\r\n', fields);
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      { line: 2, input: { name: "Lee, Ann", email: "a@x.example", values: { course: 'SQL "Pro"', grade: "A" }, issued_on: "2025-01-01" } },
      { line: 4, input: { name: "B", email: "b@x.example", values: { course: "ML", grade: "" }, issued_on: "" } },
    ]);
  });

  it("refuses what would put a value in the wrong place, instead of signing it", () => {
    const head = "name,email,course\n";
    // One stray quote would otherwise swallow every line after it.
    expect(parseRecipients(`${head}A,a@x.example,"SQL\nB,b@x.example,ML\n`, fields).errors).toEqual(['Line 2: a " is not closed, or is in the wrong place.']);
    expect(parseRecipients(`${head}\nA,a@x.example,Data, Analysis\n`, fields).errors).toEqual([expect.stringMatching(/^Line 3: more values than columns/)]);
    expect(parseRecipients(`${head}A,a@x.example,5" pipes,,\n`, fields).rows[0].input.values).toEqual({ course: '5" pipes' });
    expect(parseRecipients("name,email,,course\nA,a@x.example,Grade A,SQL\n", fields).errors).toEqual([expect.stringMatching(/^Line 2: a value is in a column with no name/)]);
    expect(parseRecipients("name,email,,course\nA,a@x.example,,SQL\n", fields).rows[0].input.values).toEqual({ course: "SQL" });
  });

  it("reads the semicolons some countries' Excel writes, and a field called Constructor", () => {
    expect(parseRecipients("name;email;course\nA;a@x.example;SQL, basics\n", fields).rows[0].input.values).toEqual({ course: "SQL, basics" });
    const odd = cleanFields([{ label: "Constructor" }]);
    expect(checkRecipient(odd, null, { name: "A", email: "a@x.example", values: {} }, "2025-01-31").value!.values).toEqual({});
    expect(checkRecipient(odd, null, { name: "A", email: "a@x.example", values: { constructor: "Rao & Sons" } }, "2025-01-31").value!.values.constructor).toBe("Rao & Sons");
  });

  it("refuses unknown, missing and repeated columns, and too many rows", () => {
    expect(parseRecipients("", fields).errors).toEqual(["The file is empty."]);
    expect(parseRecipients("name,email,score\n", fields).errors).toEqual(['Column "score" is not a field of this template.', 'The file needs a "Course" column.']);
    expect(parseRecipients("name,email,course,Course\n", fields).errors).toEqual(["Two columns are for the same field."]);
    const big = `name,email,course\n${"a,a@x.example,c\n".repeat(MAX_ROWS + 1)}`;
    expect(parseRecipients(big, fields).errors[0]).toMatch(/At most 500 rows/);
  });
});

describe("settings", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("stops the server on wrong settings and lists all of them", () => {
    expect(() => checkSettings()).not.toThrow();
    for (const [name, value] of [["DATABASE_URL", ""], ["AUTH_SECRET", "short"], ["APP_URL", "certs.example.com"], ["MASTER_KEY", "short"]]) vi.stubEnv(name, value);
    expect(() => checkSettings()).toThrow(/DATABASE_URL[\s\S]*AUTH_SECRET[\s\S]*APP_URL[\s\S]*MASTER_KEY/);
  });

  it("shows sample mode only with the public sample key and without SSO", () => {
    expect(sampleMode()).toBe(true);
    vi.stubEnv("SSO_ISSUER", "https://sso.example");
    vi.stubEnv("SSO_CLIENT_ID", "x");
    expect(sampleMode()).toBe(false);
    vi.unstubAllEnvs();
    vi.stubEnv("MASTER_KEY", Buffer.alloc(32, 7).toString("base64"));
    expect(sampleMode()).toBe(false);
  });

  it("builds links whether or not APP_URL ends with a slash", () => {
    vi.stubEnv("APP_URL", "https://c.example/");
    expect(link("/c/1")).toBe("https://c.example/c/1");
  });

  it("trusts only an email the SSO provider vouches for", () => {
    const entra = "https://login.microsoftonline.com/t/v2.0";
    expect(emailFrom({ iss: "https://sso.example", email: "A@B.example", email_verified: true })).toBe("a@b.example");
    expect(emailFrom({ iss: "https://sso.example", email: "a@b.example" })).toBeNull();
    expect(emailFrom({ iss: "https://sso.example", email: "a@b.example", email_verified: false })).toBeNull();
    expect(emailFrom({ iss: "https://sso.example", preferred_username: "admin@certify.example", email_verified: true })).toBeNull();
    expect(emailFrom({ iss: entra, preferred_username: "a@b.example" })).toBe("a@b.example");
    expect(emailFrom({ iss: entra, preferred_username: "not-an-email" })).toBeNull();
  });
});
