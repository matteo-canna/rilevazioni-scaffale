// Test dell'interfaccia (web app e app desktop usano gli stessi file di web/).
// Avvio: npm run test:e2e   (la prima volta: npx playwright install chromium)
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PW_PORT || 5174);
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    locale: "it-IT",
    timezoneId: "Europe/Rome",
    trace: "off",
    screenshot: "only-on-failure",
    ...(process.env.PW_CHROMIUM ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } } : {}),
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    // iPhone simulato con Chromium (stesse dimensioni e touch); Safari vero non gira su Linux
    { name: "iphone", use: { ...devices["iPhone 13"], defaultBrowserType: "chromium", browserName: "chromium" } },
  ],
  webServer: { command: `node tests/server-statico.mjs`, env: { PORT: String(PORT) }, url: `http://127.0.0.1:${PORT}/index.html`, reuseExistingServer: !process.env.CI },
});
