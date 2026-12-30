import { defineConfig, devices } from "@playwright/test";

// Own ports and an in-memory database, so a test run never touches the development data.
const API = "http://localhost:4010";
const WEB = "http://localhost:3010";

export default defineConfig({
  testDir: "tests/e2e",
  reporter: "list",
  use: {
    baseURL: WEB,
    trace: "retain-on-failure",
    // Optional: use a Chromium or Chrome that is already installed instead of Playwright's own.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "npm --prefix backend start",
      url: `${API}/api/health`,
      env: { PORT: "4010", DB_FILE: ":memory:" },
      reuseExistingServer: false,
    },
    {
      command: "npm run build && npx next start -p 3010",
      url: `${WEB}/api/health`,
      env: {
        API_BASE_URL: `${API}/api/v1`,
        NEXTAUTH_URL: WEB,
        NEXTAUTH_SECRET: "for-local-end-to-end-tests-only",
      },
      timeout: 180_000,
      reuseExistingServer: false,
    },
  ],
});
