import { defineConfig, devices } from "@playwright/test";
import { returning } from "./e2e/returning.ts";

const local = "http://localhost:4173";
const deployed = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: deployed ?? local,
    storageState: returning(deployed ?? local),
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Tests the production build: run `pnpm build` first.
  ...(deployed
    ? {}
    : { webServer: { command: "vite preview --port 4173 --strictPort", url: local } }),
});
