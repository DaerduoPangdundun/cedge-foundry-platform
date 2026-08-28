import { defineConfig } from "@playwright/test";
import baseConfig from "../playwright.config";

export default defineConfig({
  ...baseConfig,
  testDir: ".",
  testMatch: /foundry-ontology\.spec\.ts/,
  outputDir: "../artifacts/playwright-results",
  reporter: [
    ["list"],
    ["html", { outputFolder: "../artifacts/playwright-report", open: "never" }]
  ]
});

