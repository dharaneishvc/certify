import { defineConfig, devices } from "@playwright/test";

// npm run test:e2e   builds the app first, then tests that build, as it will run on the server.
// tests/e2e-setup.ts starts a throwaway Postgres with the sample and the app on port 3102, and stops both after.
export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: { baseURL: "http://localhost:3102", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 850 } } },
    { name: "tablet", use: { ...devices["Desktop Chrome"], viewport: { width: 820, height: 1180 }, hasTouch: true } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
});
