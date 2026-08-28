import { expect, test } from "@playwright/test";
import {
  configureFoundryTest,
  expectAppShellWithinViewport,
  expectNoPageOverflow,
  expectZoomReadoutToChange,
  mobileViewport,
  openFoundrySection,
  type ResponsiveViewport
} from "./foundry-helpers";

type ResponsiveSurface = {
  section: string;
  readySelector: string;
  extraParams?: Record<string, string>;
};

const responsiveContractViewports: ResponsiveViewport[] = [
  { label: "phone", size: mobileViewport },
  { label: "tablet", size: { width: 900, height: 900 } },
  { label: "compact-laptop", size: { width: 1280, height: 800 } },
  { label: "scaled-desktop", size: { width: 1536, height: 864 } },
  { label: "wide-desktop", size: { width: 1920, height: 1080 } }
];

const responsiveContractSurfaces: ResponsiveSurface[] = [
  { section: "overview", readySelector: ".home-page" },
  {
    section: "controlPanel",
    readySelector: ".control-panel-simulation-planning-body .simulation-planning-panel-loader__configuration",
    extraParams: { controlPanelView: "simulationPlanning" }
  },
  { section: "files", readySelector: ".files-home-shell, .project-workspace" },
  { section: "resourceManagement", readySelector: ".resource-management-page" },
  { section: "aipLogic", readySelector: ".aip-logic-page, .logic-builder" },
  { section: "agentStudio", readySelector: ".agent-studio" },
  { section: "marketplace", readySelector: ".marketplace-page" },
  { section: "dataConnection", readySelector: ".dc-app" },
  { section: "pipeline", readySelector: ".pipeline-app" },
  { section: "modelStudio", readySelector: ".model-studio" },
  { section: "workflowLineage", readySelector: ".workflow-lineage-app" },
  { section: "analysis", readySelector: ".analysis-app" },
  { section: "workshop", readySelector: ".workshop-app" },
  { section: "code", readySelector: ".code-developer-home, .code-app" }
];

configureFoundryTest();

test("graph zoom controls work in Pipeline and Data Connection", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await openFoundrySection(page, "pipeline");
  await expect(page.locator(".pipeline-app")).toBeVisible();
  await expectZoomReadoutToChange(page, ".pipeline-zoom-tools", ".pipeline-zoom-readout");
  await expectNoPageOverflow(page);

  await openFoundrySection(page, "dataConnection");
  await expect(page.locator(".dc-app")).toBeVisible();
  if (await page.locator(".dc-home-surface").isVisible().catch(() => false)) {
    await page.locator(".dc-home-recents-toolbar .bp6-button").click();
  }
  await expect(page.locator(".dc-zoom")).toBeVisible();
  await expectZoomReadoutToChange(page, ".dc-zoom", ".dc-zoom .bp6-tag");
  await expectNoPageOverflow(page);
});

test("Data Connection source creation fits mobile viewport", async ({ page }) => {
  await page.setViewportSize(mobileViewport);
  await openFoundrySection(page, "dataConnection");
  await expect(page.locator(".dc-app")).toBeVisible();

  await page.locator(".dc-new-source-action").click();
  await expect(page.locator(".dc-source-catalog-surface")).toBeVisible();
  await expectNoPageOverflow(page, "data connection source catalog mobile overflow");

  const firstSourceType = page.locator(".dc-source-type-card").first();
  await expect(firstSourceType).toBeVisible();
  await firstSourceType.click();
  await expect(page.locator(".dc-source-wizard-surface")).toBeVisible();
  await expect(page.locator(".dc-source-wizard-sidebar nav button")).toHaveCount(8);
  await expectNoPageOverflow(page, "data connection source wizard mobile overflow");
});

test("Model Studio version action stays inside the compact sidebar", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("platform-foundry-project-context", "demo-manufacturing-ops");
  });
  await page.setViewportSize({ width: 901, height: 761 });
  await openFoundrySection(page, "modelStudio");

  await expect(page.locator(".model-studio-detail")).toBeVisible();
  await expect(page.locator(".model-studio-detail__promote-button")).toBeVisible();

  const bounds = await page.evaluate(() => {
    const sidebar = document.querySelector(".model-studio-detail__sidebar");
    const row = document.querySelector(".model-studio-detail__promote-row");
    const button = document.querySelector(".model-studio-detail__promote-button");
    const toRect = (element: Element | null) => {
      const rect = element?.getBoundingClientRect();
      return rect
        ? {
            left: rect.left,
            right: rect.right,
            width: rect.width
          }
        : null;
    };
    return {
      sidebar: toRect(sidebar),
      row: toRect(row),
      button: toRect(button)
    };
  });

  expect(bounds.sidebar).not.toBeNull();
  expect(bounds.row).not.toBeNull();
  expect(bounds.button).not.toBeNull();
  expect(Math.ceil((bounds.button?.right ?? 0) - (bounds.sidebar?.right ?? 0))).toBeLessThanOrEqual(0);
  expect(Math.floor((bounds.button?.left ?? 0) - (bounds.row?.left ?? 0))).toBeGreaterThanOrEqual(0);
  expect(bounds.button?.width ?? 0).toBeLessThanOrEqual(bounds.row?.width ?? 0);
  await expectNoPageOverflow(page, "model studio compact version action overflow");
});

test("Simulation planning preserves the bounded Control Panel layout across breakpoints", async ({ page }) => {
  const cases = [
    { label: "phone", width: 390, height: 844, expectedMetricColumns: 1, expectedBodyColumns: 1 },
    { label: "tablet", width: 900, height: 900, expectedMetricColumns: 3, expectedBodyColumns: 1 },
    { label: "wide desktop", width: 1920, height: 1080, expectedMetricColumns: 5, expectedBodyColumns: 2 }
  ];

  for (const viewport of cases) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openFoundrySection(page, "controlPanel", { controlPanelView: "simulationPlanning" });

    const pageBody = page.locator(".control-panel-simulation-planning-body");
    const planningPanel = page.locator(".simulation-planning-panel");
    await expect(pageBody, viewport.label).toBeVisible();
    await expect(planningPanel, viewport.label).toBeVisible({ timeout: 30_000 });

    const layout = await page.evaluate(() => {
      const body = document.querySelector(".control-panel-simulation-planning-body");
      const main = document.querySelector(".control-panel-main");
      const metrics = document.querySelector(".simulation-planning-panel__metrics");
      const planningBody = document.querySelector(".simulation-planning-panel__body");
      const rect = (element: Element | null) => {
        const bounds = element?.getBoundingClientRect();
        return bounds ? { left: bounds.left, right: bounds.right, width: bounds.width } : null;
      };
      const columnCount = (element: Element | null) => {
        if (!element) return 0;
        return getComputedStyle(element).gridTemplateColumns.split(" ").filter(Boolean).length;
      };
      return {
        body: rect(body),
        main: rect(main),
        metricColumns: columnCount(metrics),
        planningBodyColumns: columnCount(planningBody)
      };
    });

    expect(layout.body, viewport.label).not.toBeNull();
    expect(layout.main, viewport.label).not.toBeNull();
    expect(layout.body?.width ?? 0, viewport.label).toBeLessThanOrEqual(1041);
    expect((layout.body?.left ?? 0) - (layout.main?.left ?? 0), viewport.label).toBeGreaterThanOrEqual(-1);
    expect((layout.main?.right ?? 0) - (layout.body?.right ?? 0), viewport.label).toBeGreaterThanOrEqual(-1);
    expect(layout.metricColumns, viewport.label).toBe(viewport.expectedMetricColumns);
    expect(layout.planningBodyColumns, viewport.label).toBe(viewport.expectedBodyColumns);
    await expectNoPageOverflow(page, `simulation planning ${viewport.label} overflow`);
  }
});

test("responsive contract covers core Foundry surfaces", async ({ page }) => {
  test.setTimeout(300_000);

  for (const viewport of responsiveContractViewports) {
    await page.setViewportSize(viewport.size);

    for (const surface of responsiveContractSurfaces) {
      const label = `${surface.section} at ${viewport.label} ${viewport.size.width}x${viewport.size.height}`;
      await openFoundrySection(page, surface.section, surface.extraParams);
      await expect(page.locator(surface.readySelector).first(), label).toBeVisible({ timeout: 30_000 });
      await expectAppShellWithinViewport(page, viewport, label);
      await expectNoPageOverflow(page, label);
    }
  }
});
