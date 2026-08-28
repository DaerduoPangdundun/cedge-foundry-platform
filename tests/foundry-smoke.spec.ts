import { expect, test, type Page } from "@playwright/test";
import { OFFICIAL_DEMO_PROJECT } from "../packages/shared/src/projects";
import {
  configureFoundryTest,
  expectNoPageOverflow,
  mobileViewport,
  openFoundrySection
} from "./foundry-helpers";

const zh = {
  agentStudio: "AIP 智能体工作室",
  codeCards: ["管道", "函数", "分析", "模型", "应用"],
  codeDeveloperTools: "开发者工�?,
  logicMetricNoSourceConnector: "无需源系统连接器",
  logicEvalFilterAll: "全部",
  logicEvalFilterFailed: "失败",
  logicEvalFilterPassed: "已通过",
  logicEvalComparison: "评测对比",
  logicEvalSelected: "选中",
  logicEvalNoFilterCases: "没有匹配当前筛选的用例",
  logicRunInputValue: "core.objects",
  logicRunSecondInputValue: "core.logic",
  logicRail: ["配置", "预览", "批量测试", "评测", "运行", "版本", "使用情况"],
  logicRuntimePrompt: "源无关的逻辑函数",
  logicRuntimeSummary: "运行时摘要逻辑",
  logicRuntimeSummaryEval: "运行时摘要冒烟评�?,
  productRail: [
    "AIP 逻辑",
    "AIP 智能体工作室",
    "应用市场",
    "数据连接�?,
    "管道构建�?,
    "工作流关�?,
    "Contour",
    "代码仓库",
    "本体"
  ],
  searchAgents: "搜索智能�?.."
};

const deLogicRail = ["Konfiguration", "Vorschau", "Massentest", "Bewertungen", "Laeufe", "Versionen", "Nutzung"];

const logicDefaultModel = "deepseek-v4-pro";

configureFoundryTest();

async function openFirstOntologyObjectDetail(page: Page): Promise<void> {
  await expect(page.locator(".ontology-discover")).toBeVisible();
  const firstCard = page.locator(".ontology-discover-card").first();
  await expect(firstCard).toBeVisible();
  await firstCard.click();
  await expect(page.locator(".object-detail-main")).toBeVisible();
}

async function useEnglishFoundry(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem("platform-foundry-locale", "en-US");
    window.localStorage.setItem("platform-foundry-product-rail", "expanded");
  });
}

async function mockOntologyWorkspace(page: Page, ontologyOverrides: Record<string, unknown> = {}) {
  await page.route("**/api/ontology", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        version: "playwright-mock",
        objectTypes: [
          {
            id: "PlaywrightHistoryObject",
            label: "Playwright History Object",
            description: "Clear me from config",
            category: "playwright",
            primaryKey: "id",
            displayField: "name",
            dataSources: [],
            properties: [
              { id: "id", label: "ID", type: "string", required: true, sourceField: "id" },
              { id: "name", label: "Name", type: "string", required: false, sourceField: "name" }
            ],
            tools: []
          }
        ],
        links: [],
        dataSources: [],
        queryPatterns: [],
        ...ontologyOverrides
      })
    });
  });
  await page.route("**/api/foundry-config/workspace", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        drafts: [],
        summary: { total: 0, draft: 0, validated: 0, in_review: 0, published: 0, rejected: 0 },
        latestPublished: null
      })
    });
  });
}

test("AIP Logic API rejects malformed payloads without server errors", async ({ request }) => {
  const registryResponse = await request.get("/api/logic/functions");
  expect(registryResponse.ok()).toBeTruthy();
  const registry = await registryResponse.json() as { functions: Array<{ id: string; inputs: unknown[] }> };
  const functionId =
    registry.functions.find((definition) => definition.id === "platform.runtime.summary")?.id ??
    registry.functions.find((definition) => definition.inputs.length)?.id;
  if (!functionId) throw new Error("No AIP Logic function available for malformed payload checks.");

  const malformedRequests: Array<{
    data: Record<string, unknown>;
    expectedError: string;
    path: string;
  }> = [
    {
      path: "/api/logic/drafts",
      data: { draftId: "playwright-aip-logic-bad-missing-definition" },
      expectedError: "definition"
    },
    {
      path: "/api/logic/runs",
      data: { functionId, mode: "read_only", dryRun: true },
      expectedError: "input"
    },
    {
      path: "/api/logic/previews",
      data: { functionId, mode: "read_only", dryRun: true },
      expectedError: "input"
    }
  ];

  for (const check of malformedRequests) {
    const response = await request.post(check.path, { data: check.data });
    expect(response.status()).toBe(400);
    const body = await response.json() as { error?: string };
    expect(body.error).toContain(check.expectedError);
  }
});

test("overview keeps the product rail and Agent Studio recommendation on mobile", async ({ page }) => {
  await page.setViewportSize(mobileViewport);
  await openFoundrySection(page, "overview");

  await expect(page.locator(".home-page")).toBeVisible();
  await expect(page.locator(".product-rail")).toBeVisible();
  await expect(page.locator(".home-recommended-grid")).toBeVisible();

  for (const label of zh.productRail) {
    await expect(page.getByRole("button", { name: label }).first()).toBeVisible();
  }

  const agentStudioTile = page.locator(".home-app-tile", { hasText: zh.agentStudio }).first();
  await expect(agentStudioTile).toBeVisible();

  const robotIcon = agentStudioTile.locator(".home-app-robot-icon");
  await expect(robotIcon).toBeVisible();
  const robotBox = await robotIcon.boundingBox();
  expect(robotBox?.width ?? 0).toBeGreaterThanOrEqual(18);
  expect(robotBox?.height ?? 0).toBeGreaterThanOrEqual(18);

  const railBox = await page.locator(".app-shell.home-shell .product-rail").boundingBox();
  expect(railBox?.width ?? 0).toBeLessThanOrEqual(mobileViewport.width);
  await expectNoPageOverflow(page);
});

test("overview keeps product rail icons visible on desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFoundrySection(page, "overview");

  await expect(page.locator(".home-page")).toBeVisible();
  await expect(page.locator(".product-rail")).toBeVisible();
  expect(await page.locator(".product-rail__item svg").count()).toBeGreaterThanOrEqual(zh.productRail.length);
  await expect(page.locator(".home-app-tile", { hasText: zh.agentStudio }).first()).toBeVisible();
  await expectNoPageOverflow(page);
});

test("Ontology switches review save controls and manager navigation for object detail", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFoundrySection(page, "ontology");

  await expect(page.locator(".ontology-discover")).toBeVisible();
  await expect(page.locator(".ontology-context")).toBeVisible();
  const ontologyUrl = page.url();
  await page.locator(".ontology-context").click();
  await expect(page.locator(".ontology-context-switcher")).toBeVisible();
  expect(await page.locator(".ontology-context-option").count()).toBeGreaterThanOrEqual(2);
  expect(page.url()).toBe(ontologyUrl);
  await page.keyboard.press("Escape");
  await expect(page.locator(".ontology-context-switcher")).toHaveCount(0);
  await expect(page.locator(".section-nav:not(.object-detail-section-nav)")).toBeVisible();
  await expect(page.locator(".object-context-nav")).toHaveCount(0);
  await expect(page.locator(".object-detail-section-nav")).toHaveCount(0);
  await expect(page.locator(".ontology-edits-count")).toHaveCount(0);
  await expect(page.locator(".ontology-save-action")).toHaveCount(0);
  await expectNoPageOverflow(page, "ontology discover desktop overflow");

  await openFirstOntologyObjectDetail(page);
  await expect(page.locator(".ontology-context")).toBeVisible();
  await expect(page.locator(".section-nav:not(.object-detail-section-nav)")).toHaveCount(0);
  await expect(page.locator(".object-context-nav")).toBeVisible();
  await expect(page.locator(".object-context-card")).toBeVisible();
  await expect(page.locator(".object-detail-section-nav")).toBeVisible();
  await expect(page.locator(".object-detail-section-nav .nav-item").first()).toHaveClass(/active/);
  await expectNoPageOverflow(page, "ontology object detail desktop overflow");

  const reviewSave = page.locator(".ontology-save-action");
  await expect(reviewSave).toBeVisible();
  const editCountVisible = await page.locator(".ontology-edits-count").count();
  if (editCountVisible) {
    await expect(reviewSave).toBeEnabled();
  } else {
    await expect(reviewSave).toBeDisabled();
  }
});

test("Ontology resources graph follows search and opens object detail", async ({ page }) => {
  await useEnglishFoundry(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFoundrySection(page, "ontology");

  await expect(page.locator(".ontology-discover")).toBeVisible();
  await page.locator(".ontology-discover__actions button").last().click();
  await expect(page.locator(".ontology-object-catalog__graph .graph-canvas")).toBeVisible();
  await expect(page.locator(".ontology-object-row").first()).toBeVisible();

  const firstObjectName = (await page.locator(".ontology-object-row strong").first().innerText()).trim();
  expect(firstObjectName).toBeTruthy();
  const initialRows = await page.locator(".ontology-object-row").count();
  const initialNodes = await page.locator(".ontology-object-catalog__graph .graph-node").count();
  expect(initialNodes).toBe(Math.min(initialRows, 8));

  await page.locator(".global-search input").fill(firstObjectName);
  await expect(page.locator(".ontology-object-row").first()).toBeVisible();
  const filteredRows = await page.locator(".ontology-object-row").count();
  const filteredNodes = await page.locator(".ontology-object-catalog__graph .graph-node").count();
  expect(filteredRows).toBeGreaterThan(0);
  expect(filteredNodes).toBe(Math.min(filteredRows, 8));

  await page.locator(".ontology-object-catalog__graph .graph-node").first().click();
  await expect(page.locator(".object-detail-main")).toBeVisible();
  await expect(page.locator(".object-detail-main h2")).toContainText(firstObjectName);
  await expectNoPageOverflow(page, "ontology graph search overflow");
});

test("Ontology history shows unknown for missing timestamps", async ({ page }) => {
  await useEnglishFoundry(page);
  await mockOntologyWorkspace(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFoundrySection(page, "ontology");

  await page.getByRole("button", { name: "History" }).click();
  const historyRow = page.locator(".ontology-history-table tbody tr").first();
  await expect(historyRow).toBeVisible();
  await expect(historyRow.locator("td").nth(2)).toHaveText("Unknown");
});

test("Ontology config description can be cleared without falling back to old value", async ({ page }) => {
  await useEnglishFoundry(page);
  await mockOntologyWorkspace(page);
  let savedObjectType: Record<string, unknown> | null = null;
  await page.route("**/api/foundry-config/drafts/object-types", async (route) => {
    const body = route.request().postDataJSON() as { objectType?: Record<string, unknown>; title?: string; createdBy?: string };
    savedObjectType = body.objectType ?? null;
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        draft: {
          draftId: "playwright-clear-description",
          kind: "ontology_object_type",
          title: body.title ?? "Playwright History Object",
          status: "draft",
          createdAt: new Date("2024-01-01T00:00:00.000Z").toISOString(),
          updatedAt: new Date("2024-01-01T00:00:00.000Z").toISOString(),
          createdBy: body.createdBy ?? "playwright",
          payload: body.objectType ?? {},
          notes: [],
          validation: { ok: true, checkedAt: new Date("2024-01-01T00:00:00.000Z").toISOString(), errors: [], warnings: [] }
        }
      })
    });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await openFoundrySection(page, "ontology");
  await openFirstOntologyObjectDetail(page);
  await page.getByRole("button", { name: "Config", exact: true }).click();
  await expect(page.locator(".object-config-card")).toBeVisible();

  await page.locator(".object-config-card textarea.config-textarea").first().fill("");
  await page.locator(".object-config-card button", { hasText: "Save config draft" }).click();
  await expect.poll(() => savedObjectType).not.toBeNull();
  expect(savedObjectType?.description).toBeUndefined();
  expect(JSON.stringify(savedObjectType)).not.toContain("Clear me from config");
});

test("Ontology object detail header aligns validation and action controls", async ({ page }) => {
  await useEnglishFoundry(page);
  await mockOntologyWorkspace(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFoundrySection(page, "ontology");
  await openFirstOntologyObjectDetail(page);

  const badge = page.locator(".object-detail-validation-badge");
  const actions = page.locator(".object-detail-actions-popover > summary");
  const openIn = page.locator(".object-detail-open-button");
  await expect(badge).toHaveText("Validation: Unknown");
  await expect(actions).toContainText("Actions");
  await expect(openIn).toContainText("Open in");

  const boxes = await Promise.all([badge, actions, openIn].map((locator) => locator.boundingBox()));
  for (const box of boxes) expect(box).not.toBeNull();
  const [badgeBox, actionsBox, openInBox] = boxes as NonNullable<(typeof boxes)[number]>[];
  expect(Math.abs(badgeBox.height - actionsBox.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(badgeBox.height - openInBox.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(badgeBox.width - actionsBox.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(badgeBox.width - openInBox.width)).toBeLessThanOrEqual(1);

  await actions.click();
  const menu = page.locator(".object-detail-actions-menu");
  await expect(menu).toBeVisible();
  await expect(menu).not.toContainText("Validation:");
  await expect(menu).toContainText("Reset");
  await expect(menu).toContainText("Save config draft");
  await expect(menu).toContainText("Delete object type");
});

test("Ontology resources search preserves unsaved object detail edits", async ({ page }) => {
  await useEnglishFoundry(page);
  await mockOntologyWorkspace(page, {
    objectTypes: [
      {
        id: "PlaywrightKeepObject",
        label: "Playwright Keep Object",
        description: "Keep this detail mounted",
        category: "playwright",
        primaryKey: "id",
        displayField: "name",
        dataSources: [],
        properties: [
          { id: "id", label: "ID", type: "string", required: true, sourceField: "id" },
          { id: "name", label: "Name", type: "string", required: false, sourceField: "name" }
        ],
        tools: []
      },
      {
        id: "PlaywrightSearchTarget",
        label: "Playwright Search Target",
        description: "Only this object matches the search",
        category: "playwright",
        primaryKey: "id",
        displayField: "name",
        dataSources: [],
        properties: [
          { id: "id", label: "ID", type: "string", required: true, sourceField: "id" },
          { id: "name", label: "Name", type: "string", required: false, sourceField: "name" }
        ],
        tools: []
      }
    ]
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await openFoundrySection(page, "ontology");
  await page.getByText("Playwright Keep Object").click();
  await expect(page.locator(".object-detail-main h2")).toContainText("Playwright Keep Object");
  await page.getByRole("button", { name: "Config", exact: true }).click();

  const labelInput = page.locator(".object-config-card .config-input").nth(1);
  await labelInput.fill("Unsaved Keep Label");
  await page.locator(".global-search input").fill("Search Target");

  await expect(page.locator(".object-detail-main h2")).toContainText("Unsaved Keep Label");
  await expect(labelInput).toHaveValue("Unsaved Keep Label");
});

test("Ontology config blocks display fields that reference removed derived signals", async ({ page }) => {
  await useEnglishFoundry(page);
  await mockOntologyWorkspace(page, {
    objectTypes: [
      {
        id: "PlaywrightDerivedObject",
        label: "Playwright Derived Object",
        description: "Derived signal validation object",
        category: "playwright",
        primaryKey: "id",
        displayField: "riskScore",
        derivedSignals: ["riskScore"],
        dataSources: [],
        properties: [
          { id: "id", label: "ID", type: "string", required: true, sourceField: "id" },
          { id: "name", label: "Name", type: "string", required: false, sourceField: "name" }
        ],
        tools: []
      }
    ]
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await openFoundrySection(page, "ontology");
  await page.getByText("Playwright Derived Object").click();
  await page.getByRole("button", { name: "Config", exact: true }).click();
  await expect(page.locator(".object-config-card")).toBeVisible();

  await page.locator(".object-config-card textarea.config-textarea").last().fill("");
  await expect(page.locator(".object-config-card")).toContainText('Title property "riskScore" is not defined on this object type.');
  await expect(page.locator(".object-config-card button", { hasText: "Save config draft" })).toBeDisabled();
});

test("Ontology object detail fits mobile viewport", async ({ page }) => {
  await page.setViewportSize(mobileViewport);
  await openFoundrySection(page, "ontology");

  await expect(page.locator(".ontology-discover")).toBeVisible();
  await expectNoPageOverflow(page, "ontology discover mobile overflow");
  await openFirstOntologyObjectDetail(page);
  await expect(page.locator(".object-detail-main__header")).toBeVisible();
  await expect(page.locator(".object-detail-section-nav")).not.toBeVisible();
  await expectNoPageOverflow(page, "ontology object detail mobile overflow");
});

test("Ontology detail pipeline styles stay isolated after Pipeline canvas loads", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await openFoundrySection(page, "pipeline");
  await expect(page.locator(".pipeline-app")).toBeVisible();
  await expect(page.locator(".pipeline-zoom-tools").first()).toBeVisible();

  await openFoundrySection(page, "ontology");
  await openFirstOntologyObjectDetail(page);
  await page.locator(".object-detail-section-nav .nav-item").nth(3).click();

  const ontologyNode = page.locator(".ontology-pipeline-node").first();
  await expect(ontologyNode).toBeVisible();
  await expect(page.locator(".object-detail-main .pipeline-node")).toHaveCount(0);
  await expect(page.locator(".object-detail-main .pipeline-zoom-tools")).toHaveCount(0);
  const nodeStyle = await ontologyNode.evaluate((element) => {
    const computed = window.getComputedStyle(element);
    return {
      position: computed.position
    };
  });
  expect(nodeStyle).toEqual(expect.objectContaining({
    position: "relative"
  }));
  await expectNoPageOverflow(page, "ontology pipeline style isolation overflow");
});

test("Files opens the manufacturing demo project as the default development context", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFoundrySection(page, "files");

  await expect(page.locator(".project-workspace")).toBeVisible();
  await expect(page.locator(".project-path__current strong")).toContainText(OFFICIAL_DEMO_PROJECT.projectName);
  await expect(page.locator(".project-files-table")).toContainText("Production exception workflow");
  await expect(page.locator(".project-files-table")).toContainText("Quality disposition Workshop");
  await expect(page.locator(".project-files-table")).toContainText("Manufacturing seed sources");
  await expectNoPageOverflow(page, "manufacturing demo project files overflow");
});

test("AIP Logic mobile rail shows all localized actions without overflow", async ({ page }) => {
  for (const scenario of [
    { labels: zh.logicRail, locale: "zh-CN" },
    { labels: deLogicRail, locale: "de-DE" }
  ]) {
    await page.setViewportSize(mobileViewport);
    await page.addInitScript((locale) => {
      window.localStorage.setItem("platform-foundry-locale", locale);
    }, scenario.locale);
    await openFoundrySection(page, "aipLogic", { mode: "builder" });

    await expect(page.locator(".logic-builder")).toBeVisible();
    await expect(page.locator(".logic-builder-side-rail")).toBeVisible();
    await expect(page.locator(".logic-builder-rail-label")).toHaveText(scenario.labels);

    const railBox = await page.locator(".logic-builder-side-rail").boundingBox();
    expect(railBox?.width ?? 0).toBeLessThanOrEqual(mobileViewport.width);

    const buttonBoxes = await page.locator(".logic-builder-side-rail button").evaluateAll((buttons) =>
      buttons.map((button) => {
        const rect = button.getBoundingClientRect();
        return {
          label: button.getAttribute("aria-label") ?? "",
          left: rect.left,
          right: rect.right,
          width: rect.width
        };
      })
    );
    expect(buttonBoxes).toHaveLength(scenario.labels.length);
    for (const box of buttonBoxes) {
      expect(box.left, `${scenario.locale} ${box.label} left edge`).toBeGreaterThanOrEqual(-1);
      expect(box.right, `${scenario.locale} ${box.label} right edge`).toBeLessThanOrEqual(mobileViewport.width + 1);
      expect(box.width, `${scenario.locale} ${box.label} width`).toBeGreaterThan(38);
    }

    const labelBoxes = await page.locator(".logic-builder-rail-label").evaluateAll((labels) =>
      labels.map((label) => ({
        height: label.getBoundingClientRect().height,
        text: label.textContent ?? "",
        visibleHeight: label.clientHeight,
        visibleWidth: label.clientWidth,
        contentHeight: label.scrollHeight,
        contentWidth: label.scrollWidth
      }))
    );
    for (const box of labelBoxes) {
      expect(box.contentWidth, `${scenario.locale} ${box.text} label width`).toBeLessThanOrEqual(box.visibleWidth + 1);
      expect(box.contentHeight, `${scenario.locale} ${box.text} label height`).toBeLessThanOrEqual(box.visibleHeight + 1);
      expect(box.height, `${scenario.locale} ${box.text} label rendered height`).toBeLessThanOrEqual(21);
    }

    await expectNoPageOverflow(page, `${scenario.locale} AIP Logic mobile rail overflow`);
  }
});

test("AIP Logic eval panel runs a registered suite", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await openFoundrySection(page, "aipLogic", { mode: "home" });

  const runtimeSummaryRow = page.locator(".aip-logic-row", { hasText: zh.logicRuntimeSummary }).first();
  await expect(runtimeSummaryRow).toBeVisible();
  await runtimeSummaryRow.locator(".aip-logic-row__main").click();
  await expect(page.locator(".logic-builder")).toBeVisible();
  await expect(page.locator(".logic-builder-title-name")).toContainText(zh.logicRuntimeSummary);
  await expect(page.locator(".logic-builder-main-block textarea").first()).toHaveValue(new RegExp(zh.logicRuntimePrompt));
  await expect(page.locator(".logic-run-options")).toContainText("执行模式");
  await page.locator(".logic-run-input input").first().fill(zh.logicRunInputValue);
  await page.locator(".logic-run-footer button").first().click();
  await expect(page.locator(".logic-run-result")).toContainText(zh.logicRunInputValue);
  await page.locator(".logic-run-input input").first().fill(zh.logicRunSecondInputValue);
  await page.locator(".logic-run-footer button").first().click();
  await expect(page.locator(".logic-run-result")).toContainText(zh.logicRunSecondInputValue);
  await page.locator(".logic-run-recent button", { hasText: zh.logicRunInputValue }).click();
  await expect(page.locator(".logic-run-result")).toContainText(zh.logicRunInputValue);

  const evalPanel = page.locator(".logic-eval-panel");
  await expect(evalPanel).toBeVisible();
  await expect(evalPanel.locator(".logic-eval-suite-row")).toHaveCount(1);
  await expect(evalPanel.locator(".logic-eval-suite-main strong").first()).toContainText(zh.logicRuntimeSummaryEval);

  const runEvalButton = evalPanel.locator(".logic-eval-suite-run button").first();
  await runEvalButton.click();
  await expect(evalPanel.locator(".logic-eval-suite-main small").first()).toContainText("/");
  await runEvalButton.click();
  const evalHistorySelect = evalPanel.locator(".logic-eval-suite-history select").first();
  await expect(evalHistorySelect).toBeVisible();
  await expect.poll(async () => evalHistorySelect.locator("option").count()).toBeGreaterThanOrEqual(2);
  const previousEvalRunId = await evalHistorySelect.locator("option").nth(1).getAttribute("value");
  expect(previousEvalRunId).toBeTruthy();
  await evalHistorySelect.selectOption(previousEvalRunId ?? "");
  await expect(evalPanel.locator(".logic-eval-suite-run small").first()).toContainText(zh.logicEvalSelected);
  await expect(evalPanel.locator(".logic-eval-comparison")).toContainText(zh.logicEvalComparison);
  await expect(evalPanel.locator(".logic-eval-comparison-kpis")).toContainText("%");
  const caseRows = evalPanel.locator(".logic-eval-case-row");
  await expect(caseRows).toHaveCount(2);
  await expect(caseRows.first()).toHaveAttribute("aria-expanded", "true");
  await expect(evalPanel.locator(".logic-eval-case-details")).toBeVisible();
  await expect(evalPanel.locator(".logic-eval-case-metrics .bp6-tag")).toHaveCount(2);
  await expect(evalPanel.locator(".logic-eval-case-metrics")).toContainText(zh.logicMetricNoSourceConnector);
  await expect(evalPanel.locator(".logic-eval-case-filters")).toContainText(zh.logicEvalFilterPassed);
  await evalPanel.locator(".logic-eval-case-filter", { hasText: zh.logicEvalFilterPassed }).click();
  await expect(caseRows).toHaveCount(2);
  await evalPanel.locator(".logic-eval-case-filter", { hasText: zh.logicEvalFilterFailed }).click();
  await expect(evalPanel.locator(".logic-eval-filter-empty")).toContainText(zh.logicEvalNoFilterCases);
  await evalPanel.locator(".logic-eval-case-filter", { hasText: zh.logicEvalFilterAll }).click();
  await expect(caseRows).toHaveCount(2);
  await caseRows.nth(1).click();
  await expect(caseRows.nth(1)).toHaveAttribute("aria-expanded", "true");
  await expect(caseRows.nth(1)).toHaveAttribute("aria-current", "true");
  await expect(page.locator(".logic-run-result")).toContainText("RuntimeCapability");
  await expect(page.locator(".logic-run-recent button").first()).toBeVisible();
  await expectNoPageOverflow(page);
});

test("AIP Logic draft preview runs with edited input", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "platform-aip-logic-draft-snapshot",
      JSON.stringify({
        version: 1,
        draftId: "playwright-aip-logic-smoke",
        definitionId: "logic.draft",
        savedAt: new Date().toISOString(),
        inputDrafts: {},
        validationProblems: []
      })
    );
  });
  await openFoundrySection(page, "aipLogic", { mode: "builder" });

  await expect(page.locator(".logic-builder")).toBeVisible();
  await page.locator(".logic-builder-initial-toolbar button").nth(1).click();

  const draftInput = page.locator(".logic-builder-run-panel .logic-run-input textarea").first();
  await expect(draftInput).toBeVisible();
  const draftInputFont = await draftInput.evaluate((element) => window.getComputedStyle(element).fontFamily);
  expect(draftInputFont).toContain("IBM Plex Sans");
  expect(draftInputFont.toLowerCase()).not.toContain("monospace");
  expect(draftInputFont).not.toContain("Courier");
  await expect(page.locator(".logic-builder-validation-tag")).toContainText("2");
  await page.locator(".logic-builder-trace-toggle").click();
  await page.locator(".logic-builder-trace-panel header button").first().click();
  await expect(page.locator(".logic-problems-panel")).toContainText("draft_missing_task_prompt");

  const llmBlock = page.locator(".logic-builder-llm-block").first();
  const llmBody = llmBlock.locator(".logic-builder-llm-body");
  const llmTools = llmBlock.locator(".logic-builder-block-tools");
  await llmTools.locator('[data-tool="copy"]').click();
  await expect(llmBlock.locator(".logic-builder-block-status")).toBeVisible();
  await llmTools.locator('[data-tool="collapse"]').click();
  await expect(llmBody).toBeHidden();
  await llmTools.locator('[data-tool="collapse"]').click();
  await expect(llmBody).toBeVisible();
  await llmTools.locator('[data-tool="visibility"]').click();
  await expect(llmBody).toBeHidden();
  await llmTools.locator('[data-tool="visibility"]').click();
  await expect(llmBody).toBeVisible();
  await llmTools.locator('[data-tool="disabled"]').click();
  await expect(page.locator(".logic-builder-llm-section textarea")).toBeDisabled();
  await llmTools.locator('[data-tool="disabled"]').click();
  await expect(page.locator(".logic-builder-llm-section textarea")).toBeEnabled();
  await llmTools.locator('[data-tool="remove"]').click();
  const removedBlock = page.locator(".logic-builder-block-removed").first();
  await expect(removedBlock).toBeVisible();
  await removedBlock.locator('[data-tool="restore"]').click();
  await expect(llmBlock).toBeVisible();

  const systemPrompt = "Only return safety risks and cite the configured evidence search.";
  const taskPrompt = "Return a risk-first summary for the selected incident.";
  await page.locator(".logic-builder-llm-section textarea").fill(systemPrompt);
  await page.locator(".logic-builder-llm-section input").fill(taskPrompt);
  await expect(page.locator(".logic-builder-llm-select-control select").first()).toHaveValue(logicDefaultModel);
  await page.locator(".logic-builder-llm-section").nth(1).locator("button").click();
  await expect(page.locator(".logic-builder-llm-tool-card")).toContainText("search.evidence");
  await expect(page.locator(".logic-builder-validation-tag")).toContainText("0");

  await page.locator(".logic-builder-run-panel .logic-run-heading-actions button").nth(1).click();
  await page.locator(".logic-run-footer button").first().click();
  await expect(page.locator(".logic-run-input-error")).toContainText("reportText");

  const incidentText = "custom draft preview incident: hydraulic pump overheating";
  await draftInput.fill(incidentText);
  await Promise.all([
    page.waitForResponse((response) =>
      response.url().includes("/api/logic/previews")
        && response.request().method() === "POST"
        && response.ok()
    ),
    page.locator(".logic-run-footer button").first().click()
  ]);
  const draftPreviewResult = page.locator(".logic-builder-run-panel .logic-run-result-card");
  await expect(draftPreviewResult).toContainText(incidentText);
  await expect(draftPreviewResult).toContainText(logicDefaultModel);
  await expect(draftPreviewResult).toContainText("risk-first summary");
  await expect(draftPreviewResult).toContainText("semantic result");
  await expect(page.locator(".logic-draft-debugger-body")).toContainText(incidentText);
  await expect(page.locator(".logic-draft-debugger-body")).toContainText("search.evidence");
  await page.locator(".logic-builder-save-action").click();
  await expect.poll(async () => page.evaluate(() => {
    const saved = JSON.parse(window.localStorage.getItem("platform-aip-logic-draft-snapshot") ?? "{}");
    return saved.draftId ?? "";
  })).not.toBe("");
  const savedDraft = await page.evaluate(() => JSON.parse(window.localStorage.getItem("platform-aip-logic-draft-snapshot") ?? "{}"));
  expect(savedDraft.draftConfig?.model).toBe(logicDefaultModel);
  expect(savedDraft.inputDrafts?.reportText).toBe(incidentText);
  expect(savedDraft.validationProblems).toHaveLength(0);
  const backendDraft = await page.evaluate(async (draftId) => {
    const response = await fetch(`/api/logic/drafts/${encodeURIComponent(draftId)}`);
    return await response.json();
  }, savedDraft.draftId);
  expect(backendDraft.draft?.config?.model).toBe(logicDefaultModel);
  expect(backendDraft.draft?.inputDrafts?.reportText).toBe(incidentText);
  expect(backendDraft.draft?.definition?.blocks?.map((block: { id: string }) => block.id)).toContain("use-llm");
  await draftInput.fill("unsaved draft input should be replaced by backend load");
  await page.locator(".logic-builder-draft-menu-button").click();
  await expect(page.locator(".logic-builder-draft-menu")).toBeVisible();
  await expect(page.locator(".logic-builder-draft-row.is-active").first()).toBeVisible();
  await page.locator(".logic-builder-draft-row.is-active").first().click();
  await expect(draftInput).toHaveValue(incidentText);
  await page.locator(".logic-builder-publish-action").click();
  await expect(page.locator(".logic-builder-publish-message")).toBeVisible();
  const publishReadyDraft = await page.evaluate(async (draftId) => {
    const response = await fetch(`/api/logic/drafts/${encodeURIComponent(draftId)}`);
    return await response.json();
  }, savedDraft.draftId);
  expect(publishReadyDraft.draft?.status).toBe("publish_ready");
  const configuredInput = page.locator(".logic-builder-run-panel .logic-run-input input").first();
  await expect(configuredInput).toBeVisible();
  await expect(configuredInput).toHaveValue(incidentText);
  await page.locator(".logic-run-dry-run input").check();
  await Promise.all([
    page.waitForResponse((response) =>
      response.url().includes("/api/logic/runs")
        && response.request().method() === "POST"
        && response.ok()
    ),
    page.locator(".logic-run-footer button").first().click()
  ]);
  await expect(page.locator(".logic-builder-run-panel .logic-run-result")).toContainText(incidentText);
  await expect(page.locator(".logic-builder-run-panel .logic-run-result")).toContainText(logicDefaultModel);
  await expect(page.locator(".logic-builder-run-panel .logic-run-result")).toContainText("risk-first summary");
  await expect(page.locator(".logic-builder-run-panel .logic-run-result")).toContainText("semantic result");
  await expect(page.locator(".logic-debug-card")).toContainText(incidentText);
  await expect(page.locator(".logic-debug-card")).toContainText("search.evidence");
  await expectNoPageOverflow(page);
});

test("Agent Studio home is localized and fits mobile", async ({ page }) => {
  await page.setViewportSize(mobileViewport);
  await openFoundrySection(page, "agentStudio");

  await expect(page.locator(".agent-studio--home")).toBeVisible();
  await expect(page.locator(".agent-studio-home__brand")).toContainText(zh.agentStudio);
  await expect(page.getByPlaceholder(zh.searchAgents)).toBeVisible();
  await expect(page.locator(".agent-studio-home__row-icon svg").first()).toBeVisible();
  await expectNoPageOverflow(page);
});

test("Code opens the Developer Tools landing on mobile", async ({ page }) => {
  await page.setViewportSize(mobileViewport);
  await openFoundrySection(page, "code");

  await expect(page.locator(".code-developer-home")).toBeVisible();
  await expect(page.locator(".code-developer-home__brand")).toContainText(zh.codeDeveloperTools);
  await expect(page.locator(".code-home-card")).toHaveCount(zh.codeCards.length);
  for (const card of zh.codeCards) {
    await expect(page.locator(".code-home-card", { hasText: card }).first()).toBeVisible();
  }
  await expect(page.locator(".code-editor-workspace")).toHaveCount(0);
  await expectNoPageOverflow(page);
});

test("Workshop saves drafts, publishes, and opens preview mode", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    window.localStorage.removeItem("platform-workshop-draft-v1");
  });
  await openFoundrySection(page, "workshop");

  await expect(page.locator(".workshop-app")).toBeVisible();
  const widgets = page.locator(".workshop-widget-card");
  if (await widgets.count() === 0) {
    await page.locator(".workshop-canvas-toolbar .bp6-button").last().click();
  }
  await expect(widgets.first()).toBeVisible();

  await page.locator(".workshop-inner-rail button").nth(2).click();
  await expect(page.locator(".workshop-layer-tree")).toBeVisible();

  await page.locator(".workshop-inner-rail button").nth(4).click();
  await expect(page.locator(".workshop-template-options.compact")).toBeVisible();
  await page.locator(".workshop-template-options.compact button").nth(1).click();
  await expect(page.locator(".workshop-widget-card")).toHaveCount(3);

  const saveResponse = page.waitForResponse((response) =>
    response.url().includes("/api/workshop/drafts/")
      && response.request().method() === "PUT",
    { timeout: 8_000 }
  ).catch(() => null);
  await page.locator(".workshop-save-draft-action").click();
  const savedDraftResponse = await saveResponse;
  if (savedDraftResponse) {
    expect(savedDraftResponse.ok()).toBeTruthy();
    const savedDraft = await savedDraftResponse.json() as { draft?: { draftId?: string; projectId?: string; payload?: { projectId?: string } } };
    expect(savedDraft.draft?.draftId).toBeTruthy();
    expect(savedDraft.draft?.projectId).toBe(OFFICIAL_DEMO_PROJECT.projectId);
    expect(savedDraft.draft?.payload?.projectId).toBe(OFFICIAL_DEMO_PROJECT.projectId);
  }
  await expect(page.locator(".workshop-status-tag")).not.toContainText("未保存草�?);

  await Promise.all([
    page.waitForResponse((response) =>
      response.url().includes("/api/workshop/drafts/") && response.url().includes("/publish")
        && response.request().method() === "POST"
        && response.ok()
    ),
    page.locator(".workshop-publish-action").click()
  ]);
  await expect(page.locator(".workshop-validation-panel.ready")).toBeVisible();

  await page.locator(".workshop-view-toggle").click();
  await expect(page.locator(".workshop-app.is-preview")).toBeVisible();
  await expect(page.locator(".workshop-left-panel")).toBeHidden();
  await expect(page.locator(".workshop-widget-card.preview").first()).toBeVisible();
  await expectNoPageOverflow(page);
});

test("Workflow Lineage renders branch resource nodes and graph controls", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "platform-workflow-lineage-layout-v1",
      JSON.stringify({ viewport: { x: -2400, y: -1600, zoom: 1.8 } })
    );
  });
  await openFoundrySection(page, "workflowLineage");

  await expect(page.locator(".workflow-lineage-app")).toBeVisible();
  await expect(page.locator(".workflow-lineage-home")).toBeVisible();
  await expect(page.locator(".workflow-lineage-home-welcome")).toBeVisible();
  await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
  await expect(page.locator(".workflow-lineage-canvas-shell")).toBeVisible();
  const zoomReadout = page.locator(".workflow-lineage-zoom-readout");
  await expect.poll(async () => Number((await zoomReadout.innerText()).replace("%", ""))).toBeLessThan(130);
  const toolbarButtonFrame = await page.locator(".workflow-lineage-toolbar-buttons .bp6-button").first().evaluate((element) => {
    const style = window.getComputedStyle(element);
    return {
      borderStyle: style.borderTopStyle,
      borderWidth: style.borderTopWidth,
      borderColor: style.borderTopColor
    };
  });
  expect(toolbarButtonFrame.borderStyle).toBe("solid");
  expect(toolbarButtonFrame.borderWidth).toBe("1px");
  expect(toolbarButtonFrame.borderColor).not.toBe("rgba(0, 0, 0, 0)");
  const canvasFrame = await page.locator(".workflow-lineage-canvas-shell").evaluate((element) => window.getComputedStyle(element).boxShadow);
  expect(canvasFrame).toContain("inset");
  await expect(page.locator(".workflow-lineage-left-rail")).toBeVisible();
  await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
  await expect(page.locator(".workflow-lineage-branch-panel")).toBeVisible();
  await expect(page.locator(".workflow-lineage-node-type-panel")).toBeVisible();
  await expect(page.locator(".workflow-lineage-node").first()).toBeVisible();
  expect(await page.locator(".workflow-lineage-node.draft").count()).toBeGreaterThanOrEqual(1);
  expect(await page.locator(".workflow-lineage-edge.onBranch, .workflow-lineage-edge.changed").count()).toBeGreaterThanOrEqual(1);

  await page.locator(".workflow-lineage-resource-card").first().click();
  await expect(page.locator(".workflow-lineage-node.draft.selected")).toBeVisible();

  const zoomBefore = await zoomReadout.innerText();
  await page.locator(".workflow-lineage-zoom-tools button").first().click();
  await expect(zoomReadout).not.toHaveText(zoomBefore);
  await expectNoPageOverflow(page);
});
