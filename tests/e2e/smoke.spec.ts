import { expect, test, type Page } from "@playwright/test";

// IDs from db/sample.sql (the generator is deterministic).
const PRIYA_BOOTCAMP = "3r52s26s5jpg";
const PRIVATE_SCHOLARSHIP = "3dssrt0pk710";
const REVOKED = "p24kexschdt8";
const CORRECTED_OLD = "g7d4gvv3tp8f";
const CORRECTED_NEW = "htaj1x8t80e7";

async function viewAs(page: Page, email: string, next = "/me", lands = next) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByRole("listitem").filter({ hasText: email }).getByRole("button", { name: "View as" }).click();
  await expect(page).toHaveURL(lands);
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

const desktopOnly = (name: string) => test.skip(name !== "desktop", "the same on every screen size");

test("anyone can verify by ID, and sees only the status of a private one", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Certificates anyone can check" })).toBeVisible();
  await noSideScroll(page);
  await page.getByLabel("Certificate ID").fill("3R52-S26S-5JPG");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${PRIYA_BOOTCAMP}$`));
  await expect(page.getByText("Priya Sharma").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Details" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Revoke" })).toHaveCount(0);
  await noSideScroll(page);

  await page.goto(`/c/${PRIVATE_SCHOLARSHIP}`);
  await expect(page.getByText("keeps its details private")).toBeVisible();
  await expect(page.getByText("Priya Sharma")).toHaveCount(0);
  expect((await page.request.get(`/c/${PRIVATE_SCHOLARSHIP}/json`)).status()).toBe(403);

  await page.goto(`/c/${REVOKED}`);
  await expect(page.getByText("Did not complete the final project.")).toBeVisible();

  await page.goto(`/c/${CORRECTED_OLD}`);
  await page.getByRole("link", { name: /htaj/i }).first().click();
  await expect(page).toHaveURL(new RegExp(`/c/${CORRECTED_NEW}$`));
  await expect(page.getByText("John Mathew").first()).toBeVisible();

  await page.goto("/verify?id=nothere");
  await expect(page.getByText("No certificate has the ID")).toBeVisible();
});

test("the header and footer open Help, which shows the roles table and the developer links", async ({ page }) => {
  for (const place of ["banner", "contentinfo"] as const) {
    await page.goto("/");
    await page.getByRole(place).getByRole("link", { name: "Help", exact: true }).click();
    await expect(page).toHaveURL("/help");
    await expect(page.getByRole("heading", { name: "Help", level: 1 })).toBeVisible();
  }
  await expect(page.getByRole("table", { name: "Roles and permissions" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Platform admin" })).toBeVisible();
  for (const part of [page.locator("#feedback"), page.getByRole("contentinfo")]) {
    await expect(part.getByRole("link", { name: "LinkedIn" })).toHaveAttribute("href", "https://www.linkedin.com/in/dharaneishvc");
    await expect(part.getByRole("link", { name: "GitHub" })).toHaveAttribute("href", "https://github.com/dharaneishvc");
  }
  await page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: "Feedback and bug reports" }).click();
  await expect(page).toHaveURL("/help#feedback");
  await noSideScroll(page);
});

test("a certificate prints alone, on one A4 landscape page", async ({ page }, info) => {
  desktopOnly(info.project.name);
  await page.goto("/c/rt15myyzgd0a"); // a Tamil name
  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString("latin1");
  expect(pdf.match(/\/Type\s*\/Page[^s]/g)).toHaveLength(1);
  const [, width, height] = pdf.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/)!.map(Number);
  expect([Math.round(width), Math.round(height)]).toEqual([842, 595]);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".cert-name")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Details" })).toBeHidden();
  await expect(page.getByRole("banner")).toBeHidden();
});

test("the public API and QR answer", async ({ request }, info) => {
  desktopOnly(info.project.name);
  const ok = await (await request.get(`/api/verify/${PRIYA_BOOTCAMP}`)).json();
  expect(ok.state).toBe("valid");
  const revoked = await (await request.get(`/api/verify/${REVOKED}`)).json();
  expect(revoked.state).toBe("revoked");
  const priv = await (await request.get(`/api/verify/${PRIVATE_SCHOLARSHIP}`)).json();
  expect(priv.document).toBeUndefined();
  expect((await request.get("/api/verify/nothere00000")).status()).toBe(404);
  const qr = await request.get(`/c/${PRIYA_BOOTCAMP}/qr`);
  expect(qr.headers()["content-type"]).toContain("svg");
});

test("signing in with an email code makes a new account", async ({ page }, info) => {
  desktopOnly(info.project.name);
  await page.goto("/login");
  await page.getByLabel("Email").fill(`new.${Date.now()}@mail.example`);
  await page.getByRole("button", { name: "Send code" }).click();
  const msg = await page.getByText(/your code is \d{6}/).textContent();
  await page.getByLabel("6-digit code").fill(msg!.match(/\d{6}/)![0]);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/me\?welcome=1$/);

  // A link cannot use the sign-in page to send people to another site.
  await viewAs(page, "john.mathew@mail.example", "/\t/evil.example", "/me");

  await page.goto("/login");
  await page.getByLabel("Email").fill("priya.sharma@mail.example");
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("6-digit code").fill("000000");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator(".alert-bad")).toBeVisible();
});

test("a holder sees their certificates and can hide one", async ({ page }, info) => {
  await viewAs(page, "priya.sharma@mail.example");
  await expect(page.getByText("Certificate of Completion").first()).toBeVisible();
  await expect(page.locator("li.card").filter({ hasText: "Certificate of Appreciation" }).locator(".badge")).toHaveText("Not valid"); // leaked key
  await noSideScroll(page);
  await page.goto(`/c/${PRIYA_BOOTCAMP}`);
  await expect(page.getByRole("heading", { name: "Who can see it" })).toBeVisible();
  await noSideScroll(page);
  await page.goto("/u/priya-sharma");
  await expect(page.getByRole("heading", { name: "Priya Sharma" })).toBeVisible();
  await noSideScroll(page);
  if (info.project.name !== "desktop") return;

  const shown = page.locator("li.card").filter({ hasText: "Finisher" });
  await expect(shown).toHaveCount(1);
  await page.goto("/me");
  const card = page.locator("li.card").filter({ hasText: "Finisher" });
  await card.getByRole("combobox").selectOption("private");
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.getByRole("status")).toBeVisible();
  await page.goto("/u/priya-sharma");
  await expect(shown).toHaveCount(0);
});

test("shared links have a preview text", async ({ request }, info) => {
  desktopOnly(info.project.name);
  for (const path of ["/", "/o/northwind", "/u/priya-sharma", `/c/${PRIYA_BOOTCAMP}`, `/c/${PRIVATE_SCHOLARSHIP}`]) {
    expect(await (await request.get(path)).text(), path).toMatch(/<meta property="og:description" content="[^"]+"/);
  }
});

test("staff issue one, then revoke it", async ({ page }, info) => {
  desktopOnly(info.project.name);
  await viewAs(page, "rahul.verma@northwind.example", "/manage/northwind/issue?template=1");
  const name = `E2E Person ${Date.now()}`;
  await page.getByLabel("Name, as printed").fill(name);
  await page.getByLabel("Email *").fill("e2e.person@mail.example");
  await page.getByLabel("Course").fill("Data Analyst Bootcamp");
  await page.getByLabel("Hours").fill("40");
  await page.getByRole("button", { name: "Sign and issue" }).click();
  await expect(page).toHaveURL(/\/c\/[0-9a-z]{12}\?issued=1$/);
  await expect(page.getByText(name).first()).toBeVisible();

  page.once("dialog", (d) => d.accept());
  await page.locator("summary", { hasText: "Revoke" }).click();
  await page.getByLabel("Reason (shown to everyone)").fill("Issued by mistake");
  await page.getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByText("Issued by mistake")).toBeVisible();
  await expect(page.getByRole("button", { name: "Revoke" })).toHaveCount(0);
});

test("staff check and issue a CSV file", async ({ page }, info) => {
  desktopOnly(info.project.name);
  await viewAs(page, "rahul.verma@northwind.example", "/manage/northwind/issue?template=3&mode=file");
  const header = (await page.locator("code").first().textContent())!;
  const cols = header.split(",");
  const line = (name: string, email: string) => cols.map((c) => ({ name, email, quarter: "Q4 2026" })[c] ?? "").join(",");
  const csv = [header, line("Csv One", "csv.one@mail.example"), line("Csv Two", "csv.two@mail.example")].join("\r\n");

  await page.getByLabel("CSV file").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(`${header}\r\n${line("", "bad")}`) });
  await page.getByRole("button", { name: /^Check/ }).click();
  await expect(page.getByText("Nothing was issued")).toBeVisible();

  await page.getByLabel("CSV file").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: /^Check/ }).click();
  await expect(page.getByText("All 2 lines are fine")).toBeVisible();
  await page.getByRole("button", { name: "Sign and issue 2" }).click();
  await expect(page.getByText("Issued 2")).toBeVisible();

  await page.getByRole("link", { name: "See them, or undo" }).click();
  await expect(page.getByText("2 certificates found")).toBeVisible();
  await page.getByText("Wrong file? Revoke everything from it").click();
  page.once("dialog", (d) => d.accept());
  await page.getByLabel("Reason (shown to everyone)").fill("Wrong file");
  await page.getByRole("button", { name: "Revoke", exact: true }).click();
  await expect(page.getByText("Revoked 2.")).toBeVisible();
  await expect(page.locator("tbody").getByText("Revoked")).toHaveCount(2);
});

test("admins make a template and see members, settings and the log", async ({ page }) => {
  await viewAs(page, "meera.iyer@northwind.example", "/manage/northwind/templates/new");
  const templateName = `E2E template ${Date.now()}`;
  await page.getByLabel("Template name (only you see it)").fill(templateName);
  await page.getByLabel("Printed title").fill("Certificate of Attendance");
  await page.getByLabel("Text under the name").fill("{{name}} attended {{Event}}.");
  await page.getByRole("button", { name: "Add a field" }).click();
  await page.getByLabel("Field 1", { exact: true }).fill("Event");
  await page.getByRole("button", { name: "Add template" }).click();
  await expect(page).toHaveURL(/\/templates\/\d+$/);
  await expect(page.locator(".cert-body")).toHaveText("Name of the person attended [Event]."); // the preview
  await noSideScroll(page);
  await page.getByRole("link", { name: "Copy" }).click();
  await expect(page).toHaveURL(/\/templates\/new\?from=\d+$/); // the form on this page looks the same as the last one
  await expect(page.getByLabel("Printed title")).toHaveValue("Certificate of Attendance");
  await expect(page.getByLabel("Field 1", { exact: true })).toHaveValue("Event");

  await page.goBack();
  await expect(page).toHaveURL(/\/templates\/\d+$/);
  const templateUrl = page.url();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/\/manage\/northwind\/templates$/);
  await expect(page.getByRole("link", { name: templateName })).toHaveCount(0);
  expect((await page.request.get(templateUrl)).status()).toBe(404);

  for (const [path, text] of [["", "In the last 30 days"], ["templates", "Printed title"], ["issue?template=1", "Name, as printed *"], ["issue?template=1&mode=file", "CSV file"], ["members", "Your signature"], ["settings", "Prove your domain"], ["log", "Nothing here can be edited"]]) {
    await page.goto(`/manage/northwind/${path}`);
    await expect(page.getByText(text, { exact: false }).first()).toBeVisible();
    await noSideScroll(page);
  }
  await page.goto("/o/northwind");
  await page.getByText("Signing keys").click();
  await noSideScroll(page);
});

test("someone who leaves an organisation goes back to their own page", async ({ page }, info) => {
  desktopOnly(info.project.name);
  await viewAs(page, "john.mathew@mail.example", "/manage/northwind/members");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Leave" }).click();
  await expect(page).toHaveURL("/me");
  await expect(page.getByText("You do not issue certificates yet")).toBeVisible();
});

test("someone can decline an invitation", async ({ page }, info) => {
  desktopOnly(info.project.name);
  await viewAs(page, "priya.sharma@mail.example");
  await expect(page.getByText("Green Earth Foundation invited priya.sharma@mail.example")).toBeVisible();
  await page.getByRole("button", { name: "Decline" }).click();
  await expect(page.getByRole("heading", { name: "Invitations" })).toHaveCount(0);
  await page.goto("/manage/green-earth");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
});

test("outsiders cannot manage, and the platform admin page works", async ({ page }, info) => {
  desktopOnly(info.project.name);
  await viewAs(page, "sundar.rajan@mail.example");
  await page.goto("/manage/northwind");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
  for (const odd of ["?template=1e30", "/templates/99999999999999999999999", "/export?template=1e30"]) expect((await page.request.get(`/manage/northwind${odd}`)).status()).not.toBe(500);

  await viewAs(page, "admin@certify.example", "/admin");
  await expect(page.getByRole("heading", { name: "Platform" })).toBeVisible();
  await expect(page.getByText("Quick Certs Online").first()).toBeVisible();
});
