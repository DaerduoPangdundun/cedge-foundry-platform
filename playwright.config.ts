import { defineConfig } from "@playwright/test";

function envPort(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const apiPort = envPort("PLAYWRIGHT_API_PORT", envPort("PLATFORM_API_PORT", 8790));
const foundryPort = envPort("PLAYWRIGHT_FOUNDRY_PORT", 5174);
const apiURL = process.env.PLAYWRIGHT_API_URL ?? `http://127.0.0.1:${apiPort}`;
const foundryBaseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${foundryPort}`;
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH?.trim() || undefined;
const reuseExistingServer = process.env.PLAYWRIGHT_REUSE_SERVER === "false" ? false : !process.env.CI;

export default defineConfig({
  testDir: "./tests",
  testMatch: /foundry-smoke\.spec\.ts|foundry-code\.spec\.ts|foundry-projects\.spec\.ts|foundry-responsive\.spec\.ts|foundry-workflow-lineage\.spec\.ts|foundry-workshop\.spec\.ts|foundry-ontology(?:-governance)?\.spec\.ts|foundry-object-manager\.spec\.ts|foundry-data-connection\.spec\.ts|foundry-developer-console\.spec\.ts/,
  timeout: 60_000,
  expect: {
    timeout: 10_000
  },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ["list"],
    ["html", { outputFolder: "artifacts/playwright-report", open: "never" }]
  ],
  outputDir: "artifacts/playwright-results",
  use: {
    baseURL: foundryBaseURL,
    extraHTTPHeaders: {
      "X-Requested-With": "XMLHttpRequest"
    },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    viewport: { width: 1440, height: 900 },
    launchOptions: executablePath ? { executablePath } : undefined
  },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium"
      }
    }
  ],
  webServer: [
    {
      command: "npm run packages:build && npm run node:build && npm run start",
      env: {
        ...process.env,
        PLATFORM_API_PORT: String(apiPort),
        PLATFORM_AUTH_DEV_ADMIN_USERNAME: process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME ?? "admin",
        PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME: process.env.PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME ?? "Platform Admin"
      },
      reuseExistingServer,
      timeout: 180_000,
      url: `${apiURL}/api/health`
    },
    {
      command: `npm run foundry:dev -- --port ${foundryPort}`,
      env: {
        ...process.env,
        FOUNDRY_API_PROXY_TARGET: process.env.FOUNDRY_API_PROXY_TARGET ?? apiURL,
        PLATFORM_FOUNDRY_API_PROXY_TARGET: process.env.PLATFORM_FOUNDRY_API_PROXY_TARGET ?? apiURL
      },
      reuseExistingServer,
      timeout: 180_000,
      url: `${foundryBaseURL}/`
    }
  ]
});
