import { expect, test, type APIRequestContext, type APIResponse, type Page } from "@playwright/test";
import {
  configureFoundryTest,
  expectNoPageOverflow,
  foundryMutationHeaders,
  openFoundrySection
} from "./foundry-helpers";

type WorkflowLineageResponse = {
  ok: boolean;
  workflowName: string;
  nodes: Array<{ id: string }>;
  edges: Array<{
    id: string;
    from: string;
    to: string;
    relationType?: string;
    provenance?: {
      sourceContract?: string;
    };
  }>;
  settings?: {
    graph?: {
      colorMode: string;
      dependencyScope: "all" | "direct" | "upstream" | "downstream";
      filter: "all" | "objects" | "actions" | "issues" | "branch";
      leftCollapsed: boolean;
      nodePositions: Record<string, { x: number; y: number }>;
      previewCollapsed: boolean;
      rightCollapsed: boolean;
      selectedNodeIds: string[];
      version: 1 | 2 | 3;
      hiddenNodeIds?: string[];
      textNodes?: Array<{ id: string; markdown: string }>;
      presentationFrames?: Array<{ id: string; name: string }>;
      viewport: { x: number; y: number; zoom: number };
    };
    workflowName: string;
    updatedAt: string;
    updatedBy?: string;
  };
  relationships?: {
    relationships: Array<{
      id: string;
      label?: string;
    }>;
  };
};

type ProjectListResponse = {
  ok: boolean;
  projects: Array<{
    projectId: string;
    status?: string;
  }>;
};

type ProjectResourceListResponse = {
  ok: boolean;
  resources: Array<{
    fileNames?: string[];
    metadata?: Record<string, unknown>;
    name: string;
    resourceId: string;
    resourceType: string;
    section?: string;
    tags?: string[];
  }>;
};

async function expectApiOk(response: APIResponse, label: string): Promise<void> {
  if (response.ok()) return;
  const responseText = await response.text().catch(() => "");
  let reason = responseText.trim();
  try {
    const parsed = JSON.parse(responseText) as { error?: unknown; message?: unknown };
    reason = typeof parsed.message === "string"
      ? parsed.message
      : typeof parsed.error === "string" ? parsed.error : reason;
  } catch {
    undefined;
  }
  throw new Error(`${label} failed (${response.status()}): ${reason || "No server reason returned."}`);
}

async function workflowLineageProjectId(request: APIRequestContext): Promise<string> {
  const response = await request.get("/api/projects?limit=100");
  await expectApiOk(response, "Project discovery");
  const payload = await response.json() as ProjectListResponse;
  const project = payload.projects.find((candidate) => candidate.status === "active") ?? payload.projects[0];
  expect(project?.projectId).toBeTruthy();
  return project.projectId;
}

async function workflowLineageDatasetResource(request: APIRequestContext): Promise<{
  name: string;
  projectId: string;
}> {
  const projectsResponse = await request.get("/api/projects?limit=100");
  await expectApiOk(projectsResponse, "Dataset project discovery");
  const projects = (await projectsResponse.json() as ProjectListResponse).projects;
  for (const project of projects) {
    const resourcesResponse = await request.get(
      `/api/projects/${encodeURIComponent(project.projectId)}/resources?limit=100`
    );
    if (!resourcesResponse.ok()) continue;
    const resources = (await resourcesResponse.json() as ProjectResourceListResponse).resources;
    const mirroredDataset = resources.find((resource) =>
      resource.section === "datasetPreview" && resource.tags?.includes("dataset")
    );
    const uploadedDataset = resources.find((resource) => {
      if (resource.resourceType !== "upload-files" || resource.section !== "datasetPreview") return false;
      const hasTabularFile = resource.fileNames?.some((fileName) => /\.(csv|tsv|xlsx?|parquet|jsonl?)$/i.test(fileName));
      const hasPreviewTable = Boolean(resource.metadata?.previewTable || resource.metadata?.tableId);
      return hasTabularFile || hasPreviewTable;
    });
    const dataset = mirroredDataset ?? uploadedDataset;
    if (dataset) {
      return { name: dataset.name, projectId: project.projectId };
    }
  }
  throw new Error("No accessible project contains an upload-files dataset preview resource.");
}

function workflowLineageApi(
  path: string,
  projectId: string,
  search: Record<string, string> = {}
): string {
  const params = new URLSearchParams({ projectId, ...search });
  return `/api/workflow-lineage${path}?${params.toString()}`;
}

function includeWorkflowLineageGraphMembers(
  response: WorkflowLineageResponse,
  nodeIds: readonly string[]
): void {
  const responseRecord = response as unknown as Record<string, unknown>;
  const settings = (responseRecord.settings ?? {
    workflowName: response.workflowName,
    updatedAt: "2026-07-11T00:00:00.000Z"
  }) as Record<string, unknown>;
  const graph = (settings.graph ?? {
    version: 4,
    colorMode: "nodeType",
    dependencyScope: "all",
    filter: "all",
    leftCollapsed: false,
    nodePositions: {},
    previewCollapsed: true,
    rightCollapsed: true,
    selectedNodeIds: [],
    viewport: { x: 0, y: 0, zoom: 1 }
  }) as Record<string, unknown>;
  responseRecord.settings = settings;
  settings.graph = graph;
  graph.memberNodeIds = [...new Set(nodeIds)];
  if (Array.isArray(graph.hiddenNodeIds)) {
    graph.hiddenNodeIds = graph.hiddenNodeIds.filter((nodeId) => !nodeIds.includes(String(nodeId)));
  }
}

async function primeWorkflowLineageGraph(page: Page): Promise<void> {
  let primed = false;
  await page.route("**/api/workflow-lineage?*", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.json() as WorkflowLineageResponse & { nodes: Array<Record<string, any>> };
    if (!response.ok() || !Array.isArray(body.nodes)) {
      await route.fulfill({ response, contentType: "application/json", body: JSON.stringify(body) });
      return;
    }
    const graph = body.settings?.graph as (Record<string, unknown> | undefined);
    if (primed && Array.isArray(graph?.memberNodeIds)) {
      await route.fulfill({ response, contentType: "application/json", body: JSON.stringify(body) });
      return;
    }
    primed = true;
    includeWorkflowLineageGraphMembers(body, body.nodes.map((node) => node.id));
    await route.fulfill({ response, contentType: "application/json", body: JSON.stringify(body) });
  });
}

async function visibleWorkflowLineageNodeIndexes(page: Page, selector = ".workflow-lineage-node"): Promise<number[]> {
  return page.locator(selector).evaluateAll((elements) => elements.flatMap((element, index) => {
    const rect = element.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const hitTarget = centerX >= 0 && centerX < window.innerWidth && centerY >= 0 && centerY < window.innerHeight
      ? document.elementFromPoint(centerX, centerY)
      : null;
    return rect.right > 0 && rect.bottom > 0 && rect.left < window.innerWidth && rect.top < window.innerHeight
      && (hitTarget === element || Boolean(hitTarget && element.contains(hitTarget)))
      ? [index]
      : [];
  }));
}

async function visibleWorkflowLineageNodeIndexesForIds(page: Page, nodeIds: ReadonlySet<string>): Promise<number[]> {
  const candidateIds = [...nodeIds];
  return page.locator(".workflow-lineage-node").evaluateAll((elements, ids) => {
    const candidates = new Set(ids);
    return elements.flatMap((element, index) => {
      const nodeId = element.getAttribute("data-node-id");
      if (!nodeId || !candidates.has(nodeId)) return [];
      const rect = element.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const hitTarget = centerX >= 0 && centerX < window.innerWidth && centerY >= 0 && centerY < window.innerHeight
        ? document.elementFromPoint(centerX, centerY)
        : null;
      return rect.right > 0 && rect.bottom > 0 && rect.left < window.innerWidth && rect.top < window.innerHeight
        && (hitTarget === element || Boolean(hitTarget && element.contains(hitTarget)))
        ? [index]
        : [];
    });
  }, candidateIds);
}

function isOfficiallyCollapsedWorkflowLineageRelation(relationType: string | undefined): boolean {
  const normalized = (relationType ?? "").trim().toLowerCase();
  return normalized === "action_reads_object_type"
    || normalized === "action_declared_object_type"
    || /(^|_)object(?:_type)?_link(?:_|$)/.test(normalized)
    || /(^|_)linkage(?:_|$)/.test(normalized);
}

async function activateWorkflowLineageMenuItem(page: Page, name: string): Promise<void> {
  const item = page.getByRole("menuitem", { name, exact: true }).filter({ visible: true });
  await item.waitFor({ state: "visible" });
  const count = await item.count();
  if (count !== 1) throw new Error(`Expected one visible Workflow Lineage menu item '${name}', got ${count}`);
  if (!(await item.isEnabled())) throw new Error(`Workflow Lineage menu item '${name}' is disabled`);
  await item.focus();
  await item.press("Enter");
}

async function openWorkflowLineageDependencyScopeMenu(page: Page): Promise<void> {
  const scopeButton = page.locator('button[aria-label^="依赖范围："]');
  const scopeButtonCount = await scopeButton.count();
  if (scopeButtonCount !== 1) {
    throw new Error(`Expected one Workflow Lineage dependency scope button, got ${scopeButtonCount}`);
  }
  if (await scopeButton.isVisible()) {
    await scopeButton.click();
    return;
  }

  const currentLabel = await scopeButton.getAttribute("aria-label");
  if (!currentLabel) throw new Error("Workflow Lineage dependency scope button has no accessible label");
  const overflowButton = page.getByRole("button", { name: "更多工具", exact: true });
  const overflowCount = await overflowButton.count();
  if (overflowCount !== 1) throw new Error(`Expected one visible Workflow Lineage overflow button, got ${overflowCount}`);
  await overflowButton.click();

  const nestedScopeItem = page.getByRole("menuitem").filter({ hasText: currentLabel, visible: true });
  const nestedScopeCount = await nestedScopeItem.count();
  if (nestedScopeCount !== 1) {
    throw new Error(`Expected one visible nested dependency scope menu item '${currentLabel}', got ${nestedScopeCount}`);
  }
  await nestedScopeItem.hover();
}

async function openWorkflowLineageFileMenu(page: Page): Promise<void> {
  const fileButton = page.getByRole("button", { name: "文件", exact: true });
  const count = await fileButton.count();
  if (count !== 1) throw new Error(`Expected one Workflow Lineage file menu button, got ${count}`);
  await fileButton.click();
  await page.getByRole("menuitem", { name: "保存图", exact: true }).waitFor({ state: "visible" });
}

async function dismissWorkflowLineageNotice(page: Page): Promise<void> {
  const notice = page.locator(".workflow-lineage-notice");
  const count = await notice.count();
  if (count !== 1) throw new Error(`Expected one Workflow Lineage notice, got ${count}`);
  const dismissButton = notice.getByRole("button", { name: "取消", exact: true });
  const dismissCount = await dismissButton.count();
  if (dismissCount !== 1) throw new Error(`Expected one Workflow Lineage notice dismiss button, got ${dismissCount}`);
  await dismissButton.click();
  await expect(notice).toHaveCount(0);
}

configureFoundryTest();

test("workflow lineage name can be renamed and persists after reload", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  const mutationHeaders = await foundryMutationHeaders(request);
  const originalResponse = await request.get(workflowLineageApi("", projectId, { locale: "zh-CN" }));
  await expectApiOk(originalResponse, "Initial workflow lineage read");
  const original = await originalResponse.json() as WorkflowLineageResponse;
  expect(original.workflowName).toBeTruthy();

  const testName = `Playwright workflow ${Date.now()}`;

  try {
    await openFoundrySection(page, "workflowLineage", {
      projectId,
      workflowLineageView: "graph",
      openSavedGraph: "1"
    });
    const titleControl = page.locator(".workflow-lineage-title-control").first();
    await expect(titleControl).toBeVisible();

    await titleControl.locator(".bp6-button").first().click();
    const titleInput = page.locator(".workflow-lineage-title-input").first();
    await expect(titleInput).toBeVisible();
    await titleInput.fill(testName);
    await expect(titleInput).toHaveValue(testName);

    const saveResponse = page.waitForResponse((response) =>
      response.url().includes("/api/workflow-lineage/workflow") && response.request().method() === "PUT"
    );
    await titleInput.press("Enter");
    await expectApiOk(await saveResponse, "Workflow rename");

    await expect(titleControl.locator("strong")).toHaveText(testName);

    const persistedResponse = await request.get(workflowLineageApi("", projectId, { locale: "zh-CN" }));
    await expectApiOk(persistedResponse, "Persisted workflow lineage read");
    const persisted = await persistedResponse.json() as WorkflowLineageResponse;
    expect(persisted.workflowName).toBe(testName);
    expect(persisted.settings?.workflowName).toBe(testName);
    expect(persisted.settings?.updatedBy).toBeTruthy();
    await expect(page.locator(".workflow-lineage-title-audit").first()).toContainText(persisted.settings?.updatedBy ?? "");

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator(".workflow-lineage-title-control strong").first()).toHaveText(testName);
    await expect(page.locator(".workflow-lineage-title-audit").first()).toContainText(persisted.settings?.updatedBy ?? "");
  } finally {
    await request.put(workflowLineageApi("/workflow", projectId), {
      headers: mutationHeaders,
      data: {
        workflowName: original.workflowName,
        actor: "playwright-restore"
      }
    });
  }
});

test("AIP Logic Ctrl+I opens and focuses the relevant Workflow Lineage function", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  const logicResourceId = "shortcut-logic-resource";
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/workflow-lineage?*", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.json() as WorkflowLineageResponse & { nodes?: Array<Record<string, unknown>> };
    if (!Array.isArray(body.nodes)) {
      await route.fulfill({ response });
      return;
    }
    const focusNodes = [{
      id: "workshop-shortcut-draft",
      kind: "workshop",
      label: "Shortcut Workshop",
      subtitle: "Draft v2",
      status: "partial",
      x: 1120,
      y: 70,
      icon: "layout",
      branchState: "changed",
      resourceId: "shortcut-workshop-resource",
      payload: {
        draftId: "shortcut-draft",
        projectId,
        resourceId: "shortcut-workshop-resource",
        resourceType: "runtime-workshop",
        title: "Shortcut Workshop",
        version: 2
      },
      provenance: { sourceContract: "workshop.drafts", confidence: "declared", diagnostics: [] }
    }, {
      id: "aip-shortcut-logic-function",
      kind: "aip",
      label: "Shortcut Logic Function",
      subtitle: "v3.0.0 · 1 model",
      status: "ready",
      x: 1380,
      y: 70,
      icon: "clean",
      branchState: "live",
      resourceId: logicResourceId,
      payload: {
        id: "logic.shortcut-function",
        version: "3.0.0",
        projectBinding: { projectId, resourceId: logicResourceId, resourceType: "runtime-logic" },
        workflowLineageLogic: {
          functionId: "logic.shortcut-function",
          version: "3.0.0",
          projectId,
          resourceId: logicResourceId,
          modelIds: ["model-one"]
        }
      },
      provenance: { sourceContract: "logic.registry", confidence: "declared", diagnostics: [] }
    }];
    body.nodes = [...body.nodes.filter((node) => !focusNodes.some((candidate) => candidate.id === node.id)), ...focusNodes];
    await route.fulfill({ response, contentType: "application/json", body: JSON.stringify(body) });
  });

  await openFoundrySection(page, "aipLogic", { mode: "builder" });
  await expect.poll(() => new URL(page.url()).searchParams.get("section")).toBe("aipLogic");
  await page.evaluate(({ projectId: routedProjectId, resourceId }) => {
    const url = new URL(window.location.href);
    url.searchParams.set("projectId", routedProjectId);
    url.searchParams.set("resourceId", resourceId);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, { projectId, resourceId: logicResourceId });
  await page.keyboard.press("Control+I");
  await expect.poll(() => new URL(page.url()).searchParams.get("section")).toBe("workflowLineage");
  await expect.poll(() => new URL(page.url()).pathname).toBe("/foundry/");
  await expect(page.locator('[data-node-id="aip-shortcut-logic-function"]')).toHaveClass(/selected/);
  await expect(page.locator(".workflow-lineage-side-panel")).toContainText("Shortcut Logic Function");
  await expectNoPageOverflow(page, "workflow lineage cross-app shortcut focus overflow");
  await page.unrouteAll({ behavior: "wait" });
});

test("Ontology Manager and Pipeline Builder Ctrl+I preserve the relevant resource context", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  await page.setViewportSize({ width: 1440, height: 900 });

  await openFoundrySection(page, "ontology", { projectId });
  await page.evaluate(({ targetProjectId }) => {
    const url = new URL(window.location.href);
    url.searchParams.set("projectId", targetProjectId);
    url.searchParams.set("objectTypeId", "WindchillPart");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, { targetProjectId: projectId });
  await page.keyboard.press("Control+I");
  await expect.poll(() => new URL(page.url()).searchParams.get("section")).toBe("workflowLineage");
  await expect.poll(() => new URL(page.url()).searchParams.get("workflowLineageEntrySource")).toBe("ontologyManager");
  await expect.poll(() => new URL(page.url()).searchParams.get("workflowLineageFocusResourceId")).toBe("WindchillPart");

  await openFoundrySection(page, "pipeline", { projectId });
  await page.evaluate(({ targetProjectId }) => {
    const url = new URL(window.location.href);
    url.searchParams.set("projectId", targetProjectId);
    url.searchParams.set("resourceId", "pipeline-object-output");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, { targetProjectId: projectId });
  await page.keyboard.press("Control+I");
  await expect.poll(() => new URL(page.url()).searchParams.get("section")).toBe("workflowLineage");
  await expect.poll(() => new URL(page.url()).searchParams.get("workflowLineageEntrySource")).toBe("pipelineBuilder");
  await expect.poll(() => new URL(page.url()).searchParams.get("workflowLineageFocusResourceId")).toBe("pipeline-object-output");
  await expectNoPageOverflow(page, "workflow lineage cross-app resource context overflow");
});

test("workflow lineage relationship overlay persists through API reads", async ({ request }) => {
  const projectId = await workflowLineageProjectId(request);
  const mutationHeaders = await foundryMutationHeaders(request);
  const originalResponse = await request.get(workflowLineageApi("", projectId, { locale: "zh-CN" }));
  await expectApiOk(originalResponse, "Initial workflow lineage read");
  const original = await originalResponse.json() as WorkflowLineageResponse;
  expect(original.nodes.length).toBeGreaterThanOrEqual(2);

  const fromNode = original.nodes.find((node) => node.id === "branch-global") ?? original.nodes[0];
  const toNode = original.nodes.find((node) => node.id === "app-output" && node.id !== fromNode.id)
    ?? original.nodes.find((node) => node.id !== fromNode.id);
  expect(toNode).toBeTruthy();
  const relationshipId = `playwright-relationship-${Date.now()}`;

  try {
    const saveResponse = await request.put(workflowLineageApi("/relationships", projectId), {
      headers: mutationHeaders,
      data: {
        id: relationshipId,
        from: fromNode.id,
        to: toNode?.id,
        label: "Playwright relation",
        relationType: "playwright_relationship",
        branchState: "changed"
      }
    });
    await expectApiOk(saveResponse, "Relationship upsert");

    const persistedResponse = await request.get(workflowLineageApi("", projectId, { locale: "zh-CN" }));
    await expectApiOk(persistedResponse, "Persisted relationship read");
    const persisted = await persistedResponse.json() as WorkflowLineageResponse;
    const savedEdge = persisted.edges.find((edge) => edge.id === relationshipId);
    expect(savedEdge).toBeTruthy();
    expect(savedEdge?.from).toBe(fromNode.id);
    expect(savedEdge?.to).toBe(toNode?.id);
    expect(savedEdge?.provenance?.sourceContract).toBe("workflow_lineage.relationships");
  } finally {
    await request.delete(workflowLineageApi(`/relationships/${encodeURIComponent(relationshipId)}`, projectId), {
      headers: mutationHeaders
    });
  }

  const restoredResponse = await request.get(workflowLineageApi("", projectId, { locale: "zh-CN" }));
  await expectApiOk(restoredResponse, "Restored workflow lineage read");
  const restored = await restoredResponse.json() as WorkflowLineageResponse;
  expect(restored.edges.some((edge) => edge.id === relationshipId)).toBe(false);
});

test("workflow lineage relationships can be edited from the side panel", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  const mutationHeaders = await foundryMutationHeaders(request);
  const relationLabel = `UI relationship ${Date.now()}`;

  try {
    await page.addInitScript(() => {
      window.localStorage.removeItem("platform-workflow-lineage-layout-v1");
    });
    await primeWorkflowLineageGraph(page);
    await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
    await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
    await expect(page.locator(".workflow-lineage-canvas-shell")).toBeVisible();

    const nodes = page.locator(".workflow-lineage-node");
    await expect(nodes.first()).toBeVisible();
    await page.locator(".workflow-lineage-zoom-tools button").nth(2).click();
    const [firstVisibleNodeIndex] = await visibleWorkflowLineageNodeIndexes(page);
    expect(firstVisibleNodeIndex).toBeDefined();
    await nodes.nth(firstVisibleNodeIndex!).click();
    await page.getByTestId("workflow-lineage-add-relationship-toggle").click();
    await expect(page.getByTestId("workflow-lineage-relationship-editor")).toBeVisible();
    await expect(page.getByTestId("workflow-lineage-relationship-target")).not.toHaveValue("");

    await page.getByTestId("workflow-lineage-relationship-type").fill("ui_relationship");
    await page.getByTestId("workflow-lineage-relationship-label").fill(relationLabel);

    const saveResponse = page.waitForResponse((response) =>
      response.url().includes("/api/workflow-lineage/relationships") && response.request().method() === "PUT"
    );
    await page.getByTestId("workflow-lineage-relationship-save").click();
    await expectApiOk(await saveResponse, "Relationship editor upsert");

    const relationshipRow = page.locator(".workflow-lineage-side-link-row").filter({ hasText: relationLabel });
    await expect(relationshipRow).toBeVisible();

    await relationshipRow.getByTestId("workflow-lineage-relationship-history").click();
    const historyPanel = page.getByTestId("workflow-lineage-relationship-history-panel");
    await expect(historyPanel).toBeVisible();
    await expect(historyPanel.getByTestId("workflow-lineage-relationship-history-item").first()).toContainText(relationLabel);

    const deleteResponse = page.waitForResponse((response) =>
      response.url().includes("/api/workflow-lineage/relationships/") && response.request().method() === "DELETE"
    );
    await relationshipRow.getByTestId("workflow-lineage-delete-relationship").click();
    await expectApiOk(await deleteResponse, "Relationship editor delete");
    await expect.poll(async () => {
      const response = await request.get(workflowLineageApi("", projectId, { locale: "zh-CN" }));
      if (!response.ok()) return true;
      const lineage = await response.json() as WorkflowLineageResponse;
      return lineage.relationships?.relationships.some((relationship) => relationship.label === relationLabel) ?? false;
    }).toBe(false);
  } finally {
    const relationshipsResponse = await request.get(workflowLineageApi("", projectId, { locale: "zh-CN" }));
    if (relationshipsResponse.ok()) {
      const lineage = await relationshipsResponse.json() as WorkflowLineageResponse;
      for (const relationship of lineage.relationships?.relationships ?? []) {
        if (relationship.label === relationLabel) {
          await request.delete(workflowLineageApi(`/relationships/${encodeURIComponent(relationship.id)}`, projectId), {
            headers: mutationHeaders
          });
        }
      }
    }
  }
});

test("workflow lineage Select mode supports multi-selection and property histograms", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.addInitScript(() => {
    window.localStorage.removeItem("platform-workflow-lineage-layout-v1");
  });
  await primeWorkflowLineageGraph(page);

  await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
  await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
  const canvas = page.locator(".workflow-lineage-canvas-shell");
  const nodes = page.locator(".workflow-lineage-node");
  await expect(canvas).toBeVisible();
  await expect.poll(() => nodes.count()).toBeGreaterThan(2);
  expect(await nodes.count()).toBeGreaterThan(2);
  await page.locator(".workflow-lineage-zoom-tools button").nth(2).click();
  const visibleNodeIndexes = await visibleWorkflowLineageNodeIndexes(page);
  expect(visibleNodeIndexes.length).toBeGreaterThan(1);

  await page.getByRole("button", { name: "选择", exact: true }).click();
  await nodes.nth(visibleNodeIndexes[0]!).click();
  await nodes.nth(visibleNodeIndexes[1]!).click({ modifiers: ["Control"] });
  await expect(page.locator(".workflow-lineage-node.selected")).toHaveCount(2);

  const selectionSummary = page.locator(".workflow-lineage-multi-selection-panel");
  await expect(selectionSummary).toBeVisible();
  await expect(selectionSummary).toContainText("已选择 2 个节点");
  await expect(selectionSummary).toContainText("节点类型");
  await expect(selectionSummary).toContainText("状态");
  const summaryBox = await selectionSummary.boundingBox();
  expect(summaryBox).toBeTruthy();
  expect(summaryBox?.y).toBeGreaterThanOrEqual(0);
  expect((summaryBox?.x ?? 0) + (summaryBox?.width ?? 0)).toBeLessThanOrEqual(1201);

  await selectionSummary.getByRole("button", { name: "清除选择", exact: true }).click();
  await expect(page.locator(".workflow-lineage-node.selected")).toHaveCount(0);
  await expect(selectionSummary).toBeHidden();

  const marqueeNodeIndexes = await nodes.evaluateAll((elements) => elements.flatMap((element, index) => {
    const rect = element.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const hitTarget = centerX >= 0 && centerX < window.innerWidth && centerY >= 0 && centerY < window.innerHeight
      ? document.elementFromPoint(centerX, centerY)
      : null;
    return rect.top > 220
      && rect.left > 70
      && rect.right < window.innerWidth - 80
      && (hitTarget === element || Boolean(hitTarget && element.contains(hitTarget)))
      ? [index]
      : [];
  }));
  expect(marqueeNodeIndexes.length).toBeGreaterThan(1);
  const firstBox = await nodes.nth(marqueeNodeIndexes[0]!).boundingBox();
  const secondBox = await nodes.nth(marqueeNodeIndexes[1]!).boundingBox();
  const canvasBox = await canvas.boundingBox();
  expect(firstBox).toBeTruthy();
  expect(secondBox).toBeTruthy();
  expect(canvasBox).toBeTruthy();
  const startX = Math.max(canvasBox!.x + 2, Math.min(firstBox!.x, secondBox!.x) - 6);
  const startY = Math.max(canvasBox!.y + 2, Math.min(firstBox!.y, secondBox!.y) - 6);
  const endX = Math.min(canvasBox!.x + canvasBox!.width - 2, Math.max(firstBox!.x + firstBox!.width, secondBox!.x + secondBox!.width) + 6);
  const endY = Math.min(canvasBox!.y + canvasBox!.height - 2, Math.max(firstBox!.y + firstBox!.height, secondBox!.y + secondBox!.height) + 6);
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(endX, endY, { steps: 8 });
  await expect(page.locator(".workflow-lineage-selection-rect")).toBeVisible();
  await page.mouse.up();

  expect(await page.locator(".workflow-lineage-node.selected").count()).toBeGreaterThan(1);
  await expect(selectionSummary).toBeVisible();
  await expectNoPageOverflow(page, "workflow lineage multi-selection overflow");
});

test("workflow lineage shows property-level provenance and downstream usage counts", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/workflow-lineage?*", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.json() as WorkflowLineageResponse & { nodes?: Array<Record<string, any>> };
    if (!Array.isArray(body.nodes)) {
      await route.fulfill({ response });
      return;
    }
    const sourceNode = body.nodes.find((node) => node.kind === "source");
    const sourceNodeId = typeof sourceNode?.id === "string" ? sourceNode.id : "source-property-origin";
    const ontologyNode = {
      id: "ontology-property-provenance",
      kind: "ontology",
      label: "Property Provenance Part",
      subtitle: "manufacturing",
      status: "ready",
      x: 640,
      y: 160,
      icon: "cube",
      branchState: "live",
      payload: { id: "PropertyProvenancePart" },
      provenance: {
        sourceContract: "ontology.object_type",
        confidence: "declared",
        diagnostics: [],
        properties: [{
          propertyId: "partNumber",
          label: "Part number",
          type: "string",
          required: true,
          sourceField: "PART_NO",
          sourceNodeIds: [sourceNodeId],
          sourceContract: "ontology.object_type.properties.sourceField",
          usageCount: 2,
          usages: [{
            nodeId: "ontology-property-provenance",
            nodeLabel: "Property Provenance Part",
            nodeKind: "ontology",
            count: 1,
            paths: ["primaryKey"],
            confidence: "declared"
          }, {
            nodeId: "aip-property-consumer",
            nodeLabel: "Part lookup logic",
            nodeKind: "aip",
            count: 1,
            paths: ["blocks[0].semanticSearch.propertyId"],
            confidence: "derived"
          }]
        }, {
          propertyId: "description",
          label: "Description",
          type: "string",
          required: false,
          sourceField: "DESCRIPTION",
          sourceNodeIds: [sourceNodeId],
          sourceContract: "ontology.object_type.properties.sourceField",
          usageCount: 0,
          usages: []
        }]
      }
    };
    body.nodes = [...body.nodes.filter((node) => node.id !== ontologyNode.id), ontologyNode];
    includeWorkflowLineageGraphMembers(body, [ontologyNode.id]);
    await route.fulfill({ response, contentType: "application/json", body: JSON.stringify(body) });
  });

  await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
  await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
  const propertyNode = page.locator('[data-node-id="ontology-property-provenance"]');
  await expect(propertyNode).toBeVisible();
  await propertyNode.click();
  await propertyNode.press("Enter");

  const provenance = page.getByTestId("workflow-lineage-property-provenance");
  await expect(provenance).toBeVisible();
  await expect(provenance.locator('.workflow-lineage-property-provenance-list [data-property-id="partNumber"]')).toContainText("2");
  await expect(provenance.locator('.workflow-lineage-property-provenance-detail[data-property-id="partNumber"]')).toContainText("PART_NO");
  await expect(provenance.locator('.workflow-lineage-property-provenance-detail[data-property-id="partNumber"]')).toContainText("Part lookup logic");
  await provenance.locator('.workflow-lineage-property-provenance-list [data-property-id="description"]').click();
  await expect(provenance.locator('.workflow-lineage-property-provenance-detail[data-property-id="description"]')).toContainText("DESCRIPTION");
  await expectNoPageOverflow(page, "workflow lineage property provenance overflow");
  await page.unrouteAll({ behavior: "wait" });
});

test("workflow lineage audits local Marketplace packages, missing resources, and required inputs", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  await page.setViewportSize({ width: 1440, height: 900 });
  await primeWorkflowLineageGraph(page);
  await page.route("**/api/marketplace?*", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "marketplace_catalog",
        root: "playwright",
        generatedAt: "2026-07-11T00:00:00.000Z",
        stores: [
          { storeId: "local", name: "Local packages", description: "Local", kind: "local", owner: "Platform", productCount: 1, tags: [], updatedAt: "2026-07-11T00:00:00.000Z" },
          { storeId: "remote", name: "Publishing store", description: "Remote", kind: "remote", owner: "Platform", productCount: 1, tags: [], updatedAt: "2026-07-11T00:00:00.000Z" }
        ],
        products: [
          {
            productId: "local-product",
            storeId: "local",
            name: "Local workflow package",
            summary: "Local package",
            description: "Local package",
            category: "workflow",
            version: "1.0.0",
            releaseChannel: "stable",
            icon: "cube",
            tags: [],
            updatedAt: "2026-07-11T00:00:00.000Z",
            builder: "Platform",
            content: { ontologyObjects: ["Windchill Part", "MissingObject"], actionTypes: [], toolboxes: [], scenarios: [], codeTemplates: [], dataSources: [] },
            inputs: [{ id: "required-url", label: "Required URL", type: "url", required: true }],
            changelog: []
          },
          {
            productId: "remote-product",
            storeId: "remote",
            name: "Publishing workflow package",
            summary: "Publishing package",
            description: "Publishing package",
            category: "workflow",
            version: "2.0.0",
            releaseChannel: "stable",
            icon: "cube",
            tags: [],
            updatedAt: "2026-07-11T00:00:00.000Z",
            builder: "Platform",
            content: { ontologyObjects: ["Windchill Part"], actionTypes: [], toolboxes: [], scenarios: [], codeTemplates: [], dataSources: [] },
            inputs: [{ id: "project", label: "Project", type: "project", required: true, defaultValue: projectId }],
            changelog: []
          }
        ],
        installations: []
      })
    });
  });

  await openFoundrySection(page, "workflowLineage", {
    projectId,
    workflowLineageView: "graph",
    openSavedGraph: "1"
  });
  const marketplaceButton = page.getByRole("button", { name: "市场产品", exact: true });
  await expect(marketplaceButton).toHaveCount(1);
  await marketplaceButton.click();
  const marketplace = page.getByTestId("workflow-lineage-marketplace-panel");
  await expect(marketplace).toBeVisible();
  await expect(marketplace).toContainText("Local workflow package");
  await expect(marketplace).not.toContainText("Publishing workflow package");
  const productCheckbox = marketplace.getByLabel("Local workflow package", { exact: true });
  await expect(productCheckbox).toHaveCount(1);
  await productCheckbox.check({ force: true });
  const audit = marketplace.getByTestId("workflow-lineage-marketplace-audit");
  await expect(audit).toBeVisible();
  await expect(audit).toContainText("MissingObject");
  await expect(audit).toContainText("Required URL");
  await expect(marketplace.locator(".workflow-lineage-marketplace-summary")).toContainText("缺失资源");
  await expect(marketplace).toContainText("Local packages");
  await expectNoPageOverflow(page, "workflow lineage Marketplace package audit overflow");
  await page.unrouteAll({ behavior: "wait" });
});

test("workflow lineage creates one governed deletion proposal for selected objects and actions", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  let preflightObjectTypeIds: string[] = [];
  let preflightActionTypeIds: string[] = [];
  let proposalObjectTypeIds: string[] = [];
  let proposalActionTypeIds: string[] = [];

  await page.setViewportSize({ width: 1440, height: 900 });
  await primeWorkflowLineageGraph(page);
  await page.route("**/api/foundry-config/drafts/ontology-resources/delete/preflight", async (route) => {
    const body = route.request().postDataJSON() as { objectTypeIds?: string[]; actionTypeIds?: string[] };
    preflightObjectTypeIds = body.objectTypeIds ?? [];
    preflightActionTypeIds = body.actionTypeIds ?? [];
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "foundry_config_ontology_resources_delete_preflight",
        generatedAt: "2026-07-11T00:00:00.000Z",
        objectTypes: preflightObjectTypeIds.map((objectTypeId, index) => ({
          objectTypeId,
          objectTypeLabel: `Object ${index + 1}`,
          deletionImpact: { deletionPolicy: { canPublish: true, blockingDependencies: [], transitionTasks: [] } }
        })),
        actionTypes: preflightActionTypeIds.map((actionTypeId, index) => ({
          actionTypeId,
          actionTypeLabel: `Action ${index + 1}`,
          objectTypeIds: preflightObjectTypeIds
        })),
        canCreateDraft: true,
        deletionImpact: {
          objectTypeIds: preflightObjectTypeIds,
          actionTypeIds: preflightActionTypeIds,
          objectTypeCount: preflightObjectTypeIds.length,
          actionTypeCount: preflightActionTypeIds.length,
          resourceCount: preflightObjectTypeIds.length + preflightActionTypeIds.length,
          linkTypeCount: 2,
          queryPatternCount: 1,
          deletionPolicy: { canPublish: true, blockingDependencies: [], transitionTasks: [] }
        },
        validation: { ok: true, checkedAt: "2026-07-11T00:00:00.000Z", errors: [], warnings: [] }
      })
    });
  });
  await page.route("**/api/foundry-config/drafts/ontology-resources/delete", async (route) => {
    const body = route.request().postDataJSON() as { objectTypeIds?: string[]; actionTypeIds?: string[] };
    proposalObjectTypeIds = body.objectTypeIds ?? [];
    proposalActionTypeIds = body.actionTypeIds ?? [];
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        draft: {
          draftId: "workflow-lineage-bulk-delete-test",
          kind: "ontology",
          title: "Delete ontology resources",
          status: "draft",
          createdAt: "2026-07-11T00:00:00.000Z",
          updatedAt: "2026-07-11T00:00:00.000Z",
          createdBy: "playwright",
          projectId,
          payload: { operation: "delete", deletedObjectTypes: proposalObjectTypeIds, deletedActionTypes: proposalActionTypeIds },
          notes: []
        }
      })
    });
  });

  await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
  const ontologyNodes = page.locator(".workflow-lineage-node.ontology");
  const actionNodes = page.locator(".workflow-lineage-node.action");
  const legendToggle = page.locator(".workflow-lineage-color-legend-toggle");
  if (await legendToggle.getAttribute("aria-expanded") === "true") await legendToggle.click();
  await page.locator(".workflow-lineage-toolbar-group.joined .workflow-lineage-toolbar-menu-button").first().click();
  await page.locator(".bp6-menu-item:has(.bp6-icon-grid-view)").click();
  await expect.poll(() => ontologyNodes.count()).toBeGreaterThanOrEqual(1);
  await expect.poll(() => actionNodes.count()).toBeGreaterThanOrEqual(1);
  const [visibleOntologyIndex] = await visibleWorkflowLineageNodeIndexes(page, ".workflow-lineage-node.ontology");
  const [visibleActionIndex] = await visibleWorkflowLineageNodeIndexes(page, ".workflow-lineage-node.action");
  expect(visibleOntologyIndex).toBeDefined();
  expect(visibleActionIndex).toBeDefined();
  await ontologyNodes.nth(visibleOntologyIndex!).click();
  await actionNodes.nth(visibleActionIndex!).click({ modifiers: ["Control"] });

  const selectionPanel = page.locator(".workflow-lineage-multi-selection-panel");
  await expect(selectionPanel).toBeVisible();
  await selectionPanel.getByRole("button", { name: "删除资源", exact: true }).click();
  const dialog = page.locator(".workflow-lineage-bulk-delete-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("本提案包含的资源");
  await expect(dialog.locator(".workflow-lineage-bulk-delete-resources article")).toHaveCount(2);
  await expect(dialog).toContainText("操作类型");
  expect(preflightObjectTypeIds).toHaveLength(1);
  expect(preflightActionTypeIds).toHaveLength(1);
  await expectNoPageOverflow(page, "workflow lineage bulk delete dialog overflow");

  await dialog.getByRole("button", { name: "创建删除提案", exact: true }).click();
  await expect.poll(() => proposalObjectTypeIds).toEqual(preflightObjectTypeIds);
  await expect.poll(() => proposalActionTypeIds).toEqual(preflightActionTypeIds);
  await expect.poll(() => new URL(page.url()).searchParams.get("section")).toBe("ontology");
});

test("workflow lineage grants ontology roles with Palantir-style irreversible confirmation", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  let grantRequest: {
    projectId?: string;
    groupId?: string;
    roleIds?: string[];
    resources?: Array<{ kind?: string; resourceId?: string }>;
  } | null = null;

  await page.setViewportSize({ width: 1440, height: 900 });
  await primeWorkflowLineageGraph(page);
  await page.route("**/api/ontology/resource-role-groups?*", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "platform_project_principals",
        generatedAt: "2026-07-11T00:00:00.000Z",
        total: 2,
        principals: [
          { principalId: "group-operators", principalType: "group", displayName: "Operators", status: "active" },
          { principalId: "disabled-group", principalType: "group", displayName: "Disabled", status: "disabled" }
        ]
      })
    });
  });
  await page.route("**/api/ontology/resource-role-grants?*", async (route) => {
    if (route.request().method() === "POST") {
      grantRequest = route.request().postDataJSON() as typeof grantRequest;
      const resources = grantRequest?.resources ?? [];
      const roleIds = grantRequest?.roleIds ?? [];
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          kind: "ontology_resource_role_grants",
          generatedAt: "2026-07-11T00:00:00.000Z",
          projectId,
          grants: resources.flatMap((resource) => roleIds.map((roleId) => ({
            grantId: `${resource.kind}:${resource.resourceId}:${roleId}`,
            projectId,
            groupId: "group-operators",
            groupName: "Operators",
            roleId,
            kind: resource.kind,
            resourceId: resource.resourceId,
            grantedAt: "2026-07-11T00:00:00.000Z",
            grantedBy: "playwright"
          }))),
          summary: { grants: resources.length * roleIds.length, groups: 1, resources: resources.length, roles: roleIds.length }
        })
      });
      return;
    }
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "ontology_resource_role_grants",
        generatedAt: "2026-07-11T00:00:00.000Z",
        projectId,
        grants: [],
        summary: { grants: 0, groups: 0, resources: 0, roles: 0 }
      })
    });
  });

  await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
  const ontologyNodes = page.locator(".workflow-lineage-node.ontology");
  const actionNodes = page.locator(".workflow-lineage-node.action");
  const legendToggle = page.locator(".workflow-lineage-color-legend-toggle");
  if (await legendToggle.getAttribute("aria-expanded") === "true") await legendToggle.click();
  await page.locator(".workflow-lineage-toolbar-group.joined .workflow-lineage-toolbar-menu-button").first().click();
  await page.locator(".bp6-menu-item:has(.bp6-icon-grid-view)").click();
  await expect.poll(() => ontologyNodes.count()).toBeGreaterThanOrEqual(1);
  await expect.poll(() => actionNodes.count()).toBeGreaterThanOrEqual(1);
  const [visibleOntologyIndex] = await visibleWorkflowLineageNodeIndexes(page, ".workflow-lineage-node.ontology");
  const [visibleActionIndex] = await visibleWorkflowLineageNodeIndexes(page, ".workflow-lineage-node.action");
  expect(visibleOntologyIndex).toBeDefined();
  expect(visibleActionIndex).toBeDefined();
  await ontologyNodes.nth(visibleOntologyIndex!).click();
  await actionNodes.nth(visibleActionIndex!).click({ modifiers: ["Control"] });

  const selectionPanel = page.locator(".workflow-lineage-multi-selection-panel");
  await expect(selectionPanel).toBeVisible();
  await selectionPanel.locator("button:has(.bp6-icon-people)").click();

  const dialog = page.locator(".workflow-lineage-role-grant-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".workflow-lineage-role-grant-resources article")).toHaveCount(2);
  await expect(dialog.locator(".workflow-lineage-role-grant-group select")).toHaveValue("group-operators");
  await expect(dialog.locator(".workflow-lineage-role-grant-group option")).toHaveCount(1);
  const roleCheckboxes = dialog.locator(".workflow-lineage-role-grant-roles input[type=checkbox]");
  await roleCheckboxes.nth(0).check({ force: true });
  await roleCheckboxes.nth(3).check({ force: true });

  const grantButton = dialog.locator(".bp6-dialog-footer .bp6-button.bp6-intent-primary");
  await grantButton.click();
  await expect(dialog.locator(".bp6-callout.bp6-intent-warning")).toBeVisible();
  expect(grantRequest).toBeNull();
  await grantButton.click();

  await expect.poll(() => grantRequest?.groupId).toBe("group-operators");
  expect(grantRequest?.projectId).toBe(projectId);
  expect(grantRequest?.roleIds).toEqual(["definition_viewer", "action_executor"]);
  expect(grantRequest?.resources).toHaveLength(2);
  expect(new Set(grantRequest?.resources?.map((resource) => resource.kind))).toEqual(new Set(["object_type", "action_type"]));
  await expect(dialog).toBeHidden();
  await expectNoPageOverflow(page, "workflow lineage ontology role grant dialog overflow");
  await page.unrouteAll({ behavior: "wait" });
});

test("workflow lineage visualizes measured AIP requests and token usage over time", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/workflow-lineage?*", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.json() as WorkflowLineageResponse & { nodes: Array<Record<string, any>>; edges: Array<Record<string, any>> };
    const usage = {
      sourceContract: "logic.run_history",
      generatedAt: "2026-07-11T00:00:00.000Z",
      windowStart: "2026-07-09T10:00:00.000Z",
      windowEnd: "2026-07-10T10:00:01.000Z",
      runCount: 2,
      successfulRuns: 1,
      failedRuns: 1,
      p95DurationMs: 1000,
      modelIds: ["model-quality-v1"],
      successfulRequests: 1,
      attemptedRequests: 2,
      rateLimitedRequests: 1,
      successfulTokens: 30,
      attemptedTokens: 35,
      rateLimitedTokens: 5,
      tokens: 35,
      series: [
        { timestamp: "2026-07-09T00:00:00.000Z", successfulRequests: 1, attemptedRequests: 1, rateLimitedRequests: 0, successfulTokens: 30, attemptedTokens: 30, rateLimitedTokens: 0, tokens: 30 },
        { timestamp: "2026-07-10T00:00:00.000Z", successfulRequests: 0, attemptedRequests: 1, rateLimitedRequests: 1, successfulTokens: 0, attemptedTokens: 5, rateLimitedTokens: 5, tokens: 5 }
      ]
    };
    const logicNode = {
      id: "aip-usage-playwright",
      kind: "aip",
      label: "Quality Logic",
      subtitle: "v1 · 1 model",
      status: "partial",
      x: 1220,
      y: 120,
      icon: "clean",
      branchState: "live",
      payload: { workflowLineageLogic: { functionId: "quality", modelIds: ["model-quality-v1"], usage } },
      provenance: { sourceContract: "logic.registry", confidence: "declared", diagnostics: [] }
    };
    const modelNode = {
      id: "model-usage-playwright",
      kind: "model",
      label: "model-quality-v1",
      subtitle: "2 requests · 35 tokens",
      status: "partial",
      x: 1480,
      y: 120,
      icon: "predictive-analysis",
      branchState: "live",
      payload: { modelId: "model-quality-v1", workflowLineageAipUsage: usage },
      provenance: { sourceContract: "logic.run_history", confidence: "declared", diagnostics: ["1 rate-limited model request."] }
    };
    body.nodes = [...body.nodes.filter((node) => node.id !== logicNode.id && node.id !== modelNode.id), logicNode, modelNode];
    includeWorkflowLineageGraphMembers(body, [logicNode.id, modelNode.id]);
    body.edges = [...body.edges, {
      id: "edge-aip-usage-playwright",
      from: logicNode.id,
      to: modelNode.id,
      label: "uses model",
      relationType: "logic_uses_language_model",
      branchState: "live",
      provenance: { sourceContract: "logic.function.blocks.model", confidence: "declared" }
    }];
    await route.fulfill({ response, contentType: "application/json", body: JSON.stringify(body) });
  });

  await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
  await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
  await expect(page.locator('[data-node-id="model-usage-playwright"]')).toBeVisible();
  const settingsButton = page.locator(".workflow-lineage-toolbar-group button:has(.bp6-icon-cog)");
  await settingsButton.click();
  await page.locator(".workflow-lineage-toolbar-settings-panel .bp6-menu-item:has(.bp6-icon-timeline-line-chart)").click();
  const colorButton = page.locator(".workflow-lineage-color-mode-selector");
  await colorButton.click();
  await page.locator(".bp6-menu-item:has(.bp6-icon-predictive-analysis)").click();

  const panel = page.getByTestId("workflow-lineage-aip-usage-panel");
  await expect(panel).toBeVisible();
  await expect(panel.locator('svg[aria-label]')).toBeVisible();
  await expect(panel.locator("circle")).toHaveCount(2);
  await expect(panel.locator('select[aria-label]').first()).toHaveValue("model_requests");
  await panel.locator("select").nth(1).selectOption("rate_limited");
  await panel.locator("select").nth(0).selectOption("token_usage");
  await expect(panel.locator(".workflow-lineage-aip-usage-summary")).toContainText("5");
  await expect(colorButton).toHaveText(/\S+/);
  await expectNoPageOverflow(page, "workflow lineage AIP usage chart overflow");
  await page.unrouteAll({ behavior: "wait" });
});

test("workflow lineage searches branch-only resources and restores them to the graph", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  const resourceId = "branch-interface-playwright";
  const nodeId = `branch-resource-${resourceId}`;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => window.localStorage.removeItem("platform-workflow-lineage-layout-v1"));
  await page.route("**/api/workflow-lineage?*", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.json() as WorkflowLineageResponse & { nodes: Array<Record<string, any>>; branchResources: Array<Record<string, any>> };
    body.nodes = [...body.nodes.filter((node) => node.id !== nodeId), {
      id: nodeId,
      kind: "draft",
      label: "Branch Quality Interface",
      subtitle: "ontology_interface · created",
      status: "draft",
      x: 740,
      y: 620,
      icon: "document",
      branchState: "onBranch",
      resourceId,
      payload: { interfaceId: "QualityInterface" },
      provenance: { sourceContract: "foundry_config.drafts", confidence: "declared", diagnostics: [] }
    }];
    includeWorkflowLineageGraphMembers(body, [nodeId]);
    body.branchResources = [...body.branchResources.filter((resource) => resource.id !== resourceId), {
      id: resourceId,
      name: "Branch Quality Interface",
      kind: "ontology_interface",
      status: "draft",
      change: "created",
      owner: "playwright",
      updatedAt: "2026-07-11T00:00:00.000Z",
      summary: "Interface created only on the selected global branch.",
      payload: { interfaceId: "QualityInterface" }
    }];
    body.settings = {
      ...body.settings,
      graph: {
        version: 3,
        colorMode: "branch",
        dependencyScope: "all",
        filter: "all",
        leftCollapsed: true,
        nodePositions: {},
        previewCollapsed: true,
        rightCollapsed: true,
        selectedNodeIds: [],
        hiddenNodeIds: [nodeId],
        viewport: { x: 0, y: 0, zoom: 1 },
        textNodes: [],
        presentationFrames: []
      }
    };
    await route.fulfill({ response, contentType: "application/json", body: JSON.stringify(body) });
  });

  await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
  await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
  await expect(page.locator(`[data-node-id="${nodeId}"]`)).toBeHidden();
  const branchPanel = page.locator(".workflow-lineage-branch-panel");
  await expect(branchPanel).toBeVisible();
  await branchPanel.locator(".workflow-lineage-branch-search-controls input").fill("Quality Interface");
  const result = branchPanel.locator(".workflow-lineage-branch-search-result");
  await expect(result).toHaveCount(1);
  await expect(result).toContainText("Branch Quality Interface");
  await result.locator("button:has(.bp6-icon-plus)").click();
  await expect(page.locator(`[data-node-id="${nodeId}"]`)).toBeVisible();
  await expectNoPageOverflow(page, "workflow lineage branch resource search overflow");
  await page.unrouteAll({ behavior: "wait" });
});

test("workflow lineage bulk publishes real Workshop draft versions and skips latest applications", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  const publishRequests: string[] = [];
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/workflow-lineage?*", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.json() as WorkflowLineageResponse & { nodes: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>> };
    if (!Array.isArray(body.nodes)) {
      await route.fulfill({ response });
      return;
    }
    const workshopNodes = [{
      id: "workshop-playwright-ready",
      kind: "workshop",
      label: "Ready Workshop",
      subtitle: "Draft v3 has unpublished changes",
      status: "partial",
      x: 1180,
      y: 80,
      icon: "layout",
      branchState: "changed",
      resourceId: "workshop-ready-resource",
      payload: {
        draftId: "playwright-ready",
        appId: "playwright-ready-app",
        projectId,
        resourceId: "workshop-ready-resource",
        resourceType: "runtime-workshop",
        title: "Ready Workshop",
        version: 3,
        workflowLineagePublication: {
          state: "unpublished_changes",
          publishable: true,
          publishedDraftVersion: 2,
          publishedVersion: 4
        }
      },
      provenance: { sourceContract: "workshop.drafts", confidence: "declared", diagnostics: [] }
    }, {
      id: "workshop-playwright-latest",
      kind: "workshop",
      label: "Latest Workshop",
      subtitle: "Published v2",
      status: "ready",
      x: 1180,
      y: 210,
      icon: "layout",
      branchState: "live",
      resourceId: "workshop-latest-resource",
      payload: {
        draftId: "playwright-latest",
        appId: "playwright-latest-app",
        projectId,
        resourceId: "workshop-latest-resource",
        resourceType: "runtime-workshop",
        title: "Latest Workshop",
        version: 2,
        workflowLineagePublication: {
          state: "latest_published",
          publishable: true,
          publishedDraftVersion: 2,
          publishedVersion: 2
        }
      },
      provenance: { sourceContract: "workshop.drafts", confidence: "declared", diagnostics: [] }
    }];
    body.nodes = [...body.nodes.filter((node) => !workshopNodes.some((candidate) => candidate.id === node.id)), ...workshopNodes];
    includeWorkflowLineageGraphMembers(body, workshopNodes.map((node) => node.id));
    await route.fulfill({ response, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.route("**/api/workshop/drafts/*/publish?*", async (route) => {
    const draftId = decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-2) ?? "");
    publishRequests.push(draftId);
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        validation: { ok: true, summary: { errors: 0, warnings: 0 }, errors: [], warnings: [] },
        published: {
          draftId,
          appId: `${draftId}-app`,
          projectId,
          resourceId: "workshop-ready-resource",
          resourceType: "runtime-workshop",
          title: "Ready Workshop",
          purpose: "Playwright",
          payload: {},
          publishedAt: "2026-07-11T00:00:00.000Z",
          publishedBy: "playwright",
          draftVersion: 3,
          version: 5,
          notes: ""
        }
      })
    });
  });

  await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
  await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
  await page.locator('[data-node-id="workshop-playwright-ready"]').click();
  await page.locator('[data-node-id="workshop-playwright-latest"]').click({ modifiers: ["Control"] });
  const selectionPanel = page.locator(".workflow-lineage-multi-selection-panel");
  await selectionPanel.getByRole("button", { name: "发布应用工作台应用", exact: true }).click();

  const dialog = page.locator(".workflow-lineage-bulk-publish-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".workflow-lineage-bulk-publish-list article")).toHaveCount(2);
  await expect(dialog).toContainText("最新版本已发布");
  await expect(dialog.getByRole("button", { name: "发布 1 个应用", exact: true })).toBeEnabled();
  await expectNoPageOverflow(page, "workflow lineage bulk publish dialog overflow");

  const lineageReload = page.waitForResponse((response) =>
    response.url().includes("/api/workflow-lineage?") && response.request().method() === "GET"
  );
  await dialog.getByRole("button", { name: "发布 1 个应用", exact: true }).click();
  await expect.poll(() => publishRequests).toEqual(["playwright-ready"]);
  await lineageReload;
  await expect(dialog).toContainText("已发布");
  await dialog.getByRole("button", { name: "完成", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.unrouteAll({ behavior: "wait" });
});

test("workflow lineage upgrades compatible Workshop functions and skips breaking changes in partial mode", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  const updatedPayloads = new Map<string, Record<string, any>>();
  await page.setViewportSize({ width: 1440, height: 900 });

  const draftPayload = (draftId: string) => ({
    schemaVersion: 1,
    purpose: `${draftId} purpose`,
    canvasSections: [{ id: "left" }],
    objectVariables: [],
    dataSources: [],
    placedWidgets: draftId === "workshop-upgrade-a" ? [{
      id: "compatible-widget",
      kind: "buttonGroup",
      sectionId: "left",
      functionId: "logic.compatible",
      functionVersion: "1.0.0",
      functionInputSignature: [{ id: "query", type: "string", required: true }],
      functionOutputSignature: [{ id: "result", type: "string", required: true }]
    }, {
      id: "breaking-widget",
      kind: "buttonGroup",
      sectionId: "left",
      functionId: "logic.breaking",
      functionVersion: "1.0.0",
      functionInputSignature: [{ id: "order", type: "object", required: true }],
      functionOutputSignature: [{ id: "proposal", type: "action_proposal", required: true }]
    }] : [{
      id: "compatible-widget-b",
      kind: "buttonGroup",
      sectionId: "left",
      functionId: "logic.compatible-b",
      functionVersion: "2.0.0",
      functionInputSignature: [{ id: "query", type: "string", required: true }],
      functionOutputSignature: [{ id: "result", type: "string", required: true }]
    }],
    layoutDirection: "columns",
    hideDividers: false
  });

  await page.route("**/api/workflow-lineage?*", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.json() as WorkflowLineageResponse & { nodes?: Array<Record<string, any>> };
    if (!Array.isArray(body.nodes)) {
      await route.fulfill({ response });
      return;
    }
    const workshopNodes = [{
      id: "workshop-upgrade-a",
      title: "Upgrade Workshop A",
      resourceId: "workshop-upgrade-a-resource",
      upgrades: [{
        widgetId: "compatible-widget",
        functionId: "logic.compatible",
        currentVersion: "1.0.0",
        latestVersion: "2.0.0",
        latestTitle: "Compatible logic",
        compatibility: "compatible",
        reasons: [],
        canUpgrade: true,
        latestInputSignature: [{ id: "query", type: "string", required: true }],
        latestOutputSignature: [{ id: "result", type: "string", required: true }]
      }, {
        widgetId: "breaking-widget",
        functionId: "logic.breaking",
        currentVersion: "1.0.0",
        latestVersion: "2.0.0",
        latestTitle: "Breaking logic",
        compatibility: "breaking",
        reasons: ["Required input 'reason' was added."],
        canUpgrade: true,
        latestInputSignature: [{ id: "order", type: "object", required: true }, { id: "reason", type: "string", required: true }],
        latestOutputSignature: [{ id: "proposal", type: "action_proposal", required: true }]
      }]
    }, {
      id: "workshop-upgrade-b",
      title: "Upgrade Workshop B",
      resourceId: "workshop-upgrade-b-resource",
      upgrades: [{
        widgetId: "compatible-widget-b",
        functionId: "logic.compatible-b",
        currentVersion: "2.0.0",
        latestVersion: "2.1.0",
        latestTitle: "Compatible logic B",
        compatibility: "compatible",
        reasons: [],
        canUpgrade: true,
        latestInputSignature: [{ id: "query", type: "string", required: true }],
        latestOutputSignature: [{ id: "result", type: "string", required: true }]
      }]
    }].map((candidate, index) => ({
      id: candidate.id,
      kind: "workshop",
      label: candidate.title,
      subtitle: "Draft v2",
      status: "partial",
      x: 1120,
      y: 80 + index * 130,
      icon: "layout",
      branchState: "changed",
      resourceId: candidate.resourceId,
      payload: {
        draftId: candidate.id,
        appId: candidate.id,
        projectId,
        resourceId: candidate.resourceId,
        resourceType: "runtime-workshop",
        title: candidate.title,
        purpose: `${candidate.id} purpose`,
        version: 2,
        payload: draftPayload(candidate.id),
        workflowLineagePublication: { state: "unpublished_changes", publishable: true, publishedDraftVersion: 1 },
        workflowLineageFunctionUpgrades: candidate.upgrades
      },
      provenance: { sourceContract: "workshop.drafts", confidence: "declared", diagnostics: [] }
    }));
    body.nodes = [...body.nodes.filter((node) => !workshopNodes.some((candidate) => candidate.id === node.id)), ...workshopNodes];
    includeWorkflowLineageGraphMembers(body, workshopNodes.map((node) => node.id));
    await route.fulfill({ response, contentType: "application/json", body: JSON.stringify(body) });
  });

  await page.route("**/api/workshop/drafts/**", async (route) => {
    if (route.request().method() !== "PUT") {
      await route.continue();
      return;
    }
    const draftId = decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-1) ?? "");
    const body = route.request().postDataJSON() as { draft?: Record<string, any>; title?: string; purpose?: string };
    updatedPayloads.set(draftId, body.draft ?? {});
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        draft: {
          draftId,
          appId: draftId,
          projectId,
          resourceId: `${draftId}-resource`,
          resourceType: "runtime-workshop",
          title: body.title,
          purpose: body.purpose,
          payload: body.draft,
          version: 3,
          createdAt: "2026-07-01T00:00:00.000Z",
          updatedAt: "2026-07-11T00:00:00.000Z",
          savedBy: "playwright"
        }
      })
    });
  });

  await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
  await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
  await expect(page.locator('[data-node-id="workshop-upgrade-a"]')).toBeVisible();
  await page.locator(".workflow-lineage-zoom-tools button").nth(2).click();
  await page.locator('[data-node-id="workshop-upgrade-a"]').click();
  await page.locator('[data-node-id="workshop-upgrade-b"]').click({ modifiers: ["Control"] });
  const summary = page.locator(".workflow-lineage-multi-selection-panel");
  await summary.getByRole("button", { name: "升级应用工作台函数", exact: true }).click();

  const dialog = page.locator(".workflow-lineage-bulk-workshop-function-upgrade-dialog");
  await expect(dialog).toBeVisible();
  const upgradeButton = dialog.locator(".bp6-dialog-footer .bp6-intent-primary");
  await expect(upgradeButton).toBeDisabled();
  await expect(dialog).toContainText("破坏性");
  await dialog.locator('label:has(input[value="partial"])').click();
  await expect(upgradeButton).toBeEnabled();
  await upgradeButton.click();
  await expect.poll(() => updatedPayloads.size).toBe(2);

  const workshopAWidgets = updatedPayloads.get("workshop-upgrade-a")?.placedWidgets as Array<Record<string, any>>;
  const workshopBWidgets = updatedPayloads.get("workshop-upgrade-b")?.placedWidgets as Array<Record<string, any>>;
  expect(workshopAWidgets.find((widget) => widget.id === "compatible-widget")?.functionVersion).toBe("2.0.0");
  expect(workshopAWidgets.find((widget) => widget.id === "breaking-widget")?.functionVersion).toBe("1.0.0");
  expect(workshopBWidgets.find((widget) => widget.id === "compatible-widget-b")?.functionVersion).toBe("2.1.0");
  await expect(dialog.locator("article.updated")).toHaveCount(2);
  await expectNoPageOverflow(page, "workflow lineage Workshop function upgrade overflow");
  await page.unrouteAll({ behavior: "wait" });
});

test("workflow lineage replaces models across writable AIP Logic drafts without creating proposals", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  const updates = new Map<string, Record<string, any>>();
  await page.setViewportSize({ width: 1440, height: 900 });

  const logicDefinition = (functionId: string, blockSuffix: string) => ({
    id: functionId,
    title: { default: functionId },
    description: { default: "Model replacement test" },
    version: "1.0.0",
    status: "stable",
    inputs: [],
    outputs: [],
    blocks: [{ id: `llm-${blockSuffix}`, kind: "use_llm", label: { default: "LLM" }, model: "model-old" },
      { id: `other-${blockSuffix}`, kind: "use_llm", label: { default: "Other" }, model: "model-keep" }],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: { defaultMode: "read_only", allowedModes: ["read_only"], reviewPolicy: "none", auditLevel: "full" },
    evalSuiteIds: [],
    tags: [],
    projectBinding: { projectId, resourceId: `${functionId}-resource`, resourceType: "runtime-logic" },
    updatedAt: "2026-07-11T00:00:00.000Z"
  });

  await page.route("**/api/workflow-lineage?*", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.json() as WorkflowLineageResponse & { nodes?: Array<Record<string, any>> };
    if (!Array.isArray(body.nodes)) {
      await route.fulfill({ response });
      return;
    }
    const logicNodes = ["logic.model-replace-a", "logic.model-replace-b"].map((functionId, index) => {
      const definition = logicDefinition(functionId, String(index));
      return {
        id: `aip-model-replace-${index}`,
        kind: "aip",
        label: `Model replace ${index + 1}`,
        subtitle: "v1.0.0 · 2 models",
        status: "ready",
        x: 1370,
        y: 80 + index * 130,
        icon: "clean",
        branchState: "live",
        resourceId: `${functionId}-resource`,
        payload: {
          ...definition,
          workflowLineageLogic: { functionId, version: "1.0.0", projectId, resourceId: `${functionId}-resource`, modelIds: ["model-old", "model-keep"] },
          workflowLineageModelReplacement: {
            draftId: `draft-${index}`,
            projectId,
            resourceId: `${functionId}-resource`,
            status: "validated",
            sourceDefinition: definition,
            modelIds: ["model-old", "model-keep"],
            canReplaceModels: true
          }
        },
        provenance: { sourceContract: "logic.registry", confidence: "declared", diagnostics: [] }
      };
    });
    body.nodes = [...body.nodes.filter((node) => !logicNodes.some((candidate) => candidate.id === node.id)), ...logicNodes];
    includeWorkflowLineageGraphMembers(body, logicNodes.map((node) => node.id));
    await route.fulfill({ response, contentType: "application/json", body: JSON.stringify(body) });
  });

  await page.route("**/api/model-resources", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "model_resource_registry",
        generatedAt: "2026-07-11T00:00:00.000Z",
        assets: [{ assetId: "model-old", displayName: "Old model", kind: "chat", provider: "openai", providerModel: "old", capabilities: ["chat"], status: "enabled", scope: { type: "platform" }, source: { kind: "aip_control", id: "model-old" }, updatedAt: "2026-07-11T00:00:00.000Z" },
          { assetId: "model-new", displayName: "New model", kind: "chat", provider: "openai", providerModel: "new", capabilities: ["chat"], status: "enabled", scope: { type: "platform" }, source: { kind: "aip_control", id: "model-new" }, updatedAt: "2026-07-11T00:00:00.000Z" },
          { assetId: "embedding-only", displayName: "Embedding", kind: "embedding", provider: "openai", providerModel: "embed", capabilities: ["embedding"], status: "enabled", scope: { type: "platform" }, source: { kind: "aip_control", id: "embedding-only" }, updatedAt: "2026-07-11T00:00:00.000Z" }],
        endpoints: [],
        bindings: [],
        vectorIndexes: [],
        objectProjection: { generatedAt: "2026-07-11T00:00:00.000Z", records: [] }
      })
    });
  });

  await page.route("**/api/projects/*/logic", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const body = route.request().postDataJSON() as Record<string, any>;
    updates.set(body.draftId, body);
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "platform_project_logic",
        generatedAt: "2026-07-11T00:00:00.000Z",
        projectId,
        resource: { resourceId: body.resourceId, projectId, resourceType: "runtime-logic", name: body.resourceName, status: "active" },
        draft: { draftId: body.draftId, projectId, resourceId: body.resourceId, status: body.status, title: body.title, definition: body.definition, validationProblems: [], createdAt: "2026-07-01T00:00:00.000Z", updatedAt: "2026-07-11T00:00:00.000Z" }
      })
    });
  });

  await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
  await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
  await page.locator(".workflow-lineage-zoom-tools button").nth(2).click();
  await page.locator('[data-node-id="aip-model-replace-0"]').click();
  await page.locator('[data-node-id="aip-model-replace-1"]').click({ modifiers: ["Control"] });
  await page.locator(".workflow-lineage-multi-selection-panel").getByRole("button", { name: "替换模型", exact: true }).click();

  const dialog = page.locator(".workflow-lineage-bulk-model-replacement-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".workflow-lineage-bulk-model-replacement-controls select").nth(1)).not.toContainText("Embedding");
  await dialog.locator(".workflow-lineage-bulk-model-replacement-controls select").nth(1).selectOption("model-new");
  await dialog.locator(".bp6-dialog-footer .bp6-intent-primary").click();
  await expect.poll(() => updates.size).toBe(2);

  for (const body of updates.values()) {
    const blocks = body.definition.blocks as Array<Record<string, any>>;
    expect(blocks.find((block) => block.id.startsWith("llm-"))?.model).toBe("model-new");
    expect(blocks.find((block) => block.id.startsWith("other-"))?.model).toBe("model-keep");
  }
  await expect(dialog.locator("article.updated")).toHaveCount(2);
  await expectNoPageOverflow(page, "workflow lineage model replacement overflow");
  await page.unrouteAll({ behavior: "wait" });
});

test("workflow lineage creates governed Action Type drafts for bulk submission criteria updates", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  const createdDraftRequests: Array<Record<string, unknown>> = [];
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/workflow-lineage?*", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.json() as WorkflowLineageResponse & { nodes?: Array<Record<string, unknown>> };
    if (!Array.isArray(body.nodes)) {
      await route.fulfill({ response });
      return;
    }
    const actionNodes = ["inspect-part", "approve-part"].map((actionTypeId, index) => ({
      id: `action-${actionTypeId}`,
      kind: "action",
      label: index === 0 ? "Inspect Part" : "Approve Part",
      subtitle: "proposal_only",
      status: "partial",
      x: 850,
      y: 70 + index * 130,
      icon: "endorsed",
      branchState: "live",
      resourceId: `${actionTypeId}-resource`,
      payload: {
        id: actionTypeId,
        title: index === 0 ? "Inspect Part" : "Approve Part",
        workflowLineageGovernance: {
          actionTypeId,
          sourceDraftId: `${actionTypeId}-published-v1`,
          sourceDraftStatus: "published",
          sourceRevision: 3,
          projectId,
          resourceId: `${actionTypeId}-resource`,
          resourceType: "action-type",
          resourceName: index === 0 ? "Inspect Part" : "Approve Part",
          sourcePayload: {
            id: actionTypeId,
            title: index === 0 ? "Inspect Part" : "Approve Part",
            description: `Source payload for ${actionTypeId}`,
            guardrails: ["existing_guardrail", "submitter_scope:organization", "submitter_mode:everyone_in_scope"],
            submissionCriteria: {
              scope: "organization",
              submitterMode: "everyone_in_scope",
              approvalRequired: true,
              submittingActions: "visible_to_submitters"
            }
          },
          canUpdateSubmissionCriteria: true
        }
      },
      provenance: { sourceContract: "action_type.registry", confidence: "declared", diagnostics: [] }
    }));
    body.nodes = [...body.nodes.filter((node) => !actionNodes.some((candidate) => candidate.id === node.id)), ...actionNodes];
    includeWorkflowLineageGraphMembers(body, actionNodes.map((node) => node.id));
    await route.fulfill({ response, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.route("**/api/foundry-config/drafts", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const body = route.request().postDataJSON() as Record<string, unknown>;
    createdDraftRequests.push(body);
    const payload = body.payload as Record<string, unknown>;
    const actionTypeId = String(payload.id);
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        draft: {
          draftId: `${actionTypeId}-criteria-draft`,
          kind: "action_type",
          status: "draft",
          revision: 1,
          title: body.title,
          projectId,
          resourceId: body.resourceId,
          resourceType: body.resourceType,
          resourceName: body.resourceName,
          projectBinding: body.projectBinding,
          payload,
          notes: body.notes,
          createdBy: "playwright",
          createdAt: "2026-07-11T00:00:00.000Z",
          updatedAt: "2026-07-11T00:00:00.000Z"
        }
      })
    });
  });

  await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
  await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
  await page.locator('[data-node-id="action-inspect-part"]').click();
  await page.locator('[data-node-id="action-approve-part"]').click({ modifiers: ["Control"] });
  const selectionPanel = page.locator(".workflow-lineage-multi-selection-panel");
  await selectionPanel.getByRole("button", { name: "更新提交条件", exact: true }).click();

  const dialog = page.locator(".workflow-lineage-bulk-action-criteria-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".workflow-lineage-bulk-action-criteria-list article")).toHaveCount(2);
  await dialog.getByRole("button", { name: "用户组范围", exact: true }).click();
  await dialog.locator("select").selectOption("specific_submitters");
  await expectNoPageOverflow(page, "workflow lineage bulk action criteria dialog overflow");

  const lineageReload = page.waitForResponse((response) =>
    response.url().includes("/api/workflow-lineage?") && response.request().method() === "GET"
  );
  await dialog.getByRole("button", { name: "创建 2 个草稿", exact: true }).click();
  await expect.poll(() => createdDraftRequests.length).toBe(2);
  await lineageReload;
  await expect(dialog.locator(".workflow-lineage-bulk-action-criteria-list article.created")).toHaveCount(2);
  await expect(dialog.getByRole("button", { name: "打开草稿", exact: true })).toHaveCount(2);

  const requestsByAction = [...createdDraftRequests].sort((left, right) =>
    String((left.payload as Record<string, unknown>).id).localeCompare(String((right.payload as Record<string, unknown>).id))
  );
  expect(requestsByAction.map((item) => item.kind)).toEqual(["action_type", "action_type"]);
  for (const item of requestsByAction) {
    const payload = item.payload as Record<string, unknown>;
    expect(payload.description).toBe(`Source payload for ${String(payload.id)}`);
    expect(payload.submissionCriteria).toEqual({
      scope: "group",
      submitterMode: "specific_submitters",
      approvalRequired: true,
      submittingActions: "visible_to_submitters"
    });
    expect(payload.guardrails).toEqual(expect.arrayContaining([
      "existing_guardrail",
      "submission_criteria_required",
      "submitter_scope:group",
      "submitter_mode:specific_submitters"
    ]));
    expect(payload.guardrails).not.toEqual(expect.arrayContaining([
      "submitter_scope:organization",
      "submitter_mode:everyone_in_scope"
    ]));
  }
  await dialog.getByRole("button", { name: "完成", exact: true }).click();
  await page.unrouteAll({ behavior: "wait" });
});

test("workflow lineage upgrades real function bindings and skips Action Types already at latest", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  const createdDraftRequests: Array<Record<string, unknown>> = [];
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/workflow-lineage?*", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.json() as WorkflowLineageResponse & { nodes?: Array<Record<string, unknown>> };
    if (!Array.isArray(body.nodes)) {
      await route.fulfill({ response });
      return;
    }
    const actionNodes = ["upgrade-ready", "upgrade-latest"].map((actionTypeId, index) => {
      const currentVersion = index === 0 ? "1.0.0" : "2.0.0";
      return {
        id: `action-${actionTypeId}`,
        kind: "action",
        label: index === 0 ? "Upgrade Ready" : "Already Latest",
        subtitle: "logic_function",
        status: "partial",
        x: 850,
        y: 70 + index * 130,
        icon: "endorsed",
        branchState: "live",
        resourceId: `${actionTypeId}-resource`,
        payload: {
          id: actionTypeId,
          title: index === 0 ? "Upgrade Ready" : "Already Latest",
          workflowLineageGovernance: {
            actionTypeId,
            sourceDraftId: `${actionTypeId}-published-v1`,
            sourceDraftStatus: "published",
            sourceRevision: 3,
            projectId,
            resourceId: `${actionTypeId}-resource`,
            resourceType: "action-type",
            resourceName: index === 0 ? "Upgrade Ready" : "Already Latest",
            sourcePayload: {
              id: actionTypeId,
              title: index === 0 ? "Upgrade Ready" : "Already Latest",
              description: `Source payload for ${actionTypeId}`,
              executor: {
                name: "logic_function",
                supported: true,
                notes: ["Preserve executor metadata"],
                function: {
                  functionId: `logic.${actionTypeId}`,
                  title: index === 0 ? "Ready Function" : "Latest Function",
                  version: currentVersion,
                  objectTypeIds: ["Part"],
                  autoUpgrade: false
                }
              }
            },
            functionUpgrade: {
              functionId: `logic.${actionTypeId}`,
              currentVersion,
              latestVersion: "2.0.0",
              latestTitle: index === 0 ? "Ready Function" : "Latest Function",
              autoUpgrade: false,
              canUpgrade: index === 0
            },
            canUpdateSubmissionCriteria: true
          }
        },
        provenance: { sourceContract: "action_type.registry", confidence: "declared", diagnostics: [] }
      };
    });
    body.nodes = [...body.nodes.filter((node) => !actionNodes.some((candidate) => candidate.id === node.id)), ...actionNodes];
    includeWorkflowLineageGraphMembers(body, actionNodes.map((node) => node.id));
    await route.fulfill({ response, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.route("**/api/foundry-config/drafts", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const body = route.request().postDataJSON() as Record<string, unknown>;
    createdDraftRequests.push(body);
    const payload = body.payload as Record<string, unknown>;
    const actionTypeId = String(payload.id);
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        draft: {
          draftId: `${actionTypeId}-function-upgrade-draft`,
          kind: "action_type",
          status: "draft",
          revision: 1,
          title: body.title,
          projectId,
          resourceId: body.resourceId,
          resourceType: body.resourceType,
          resourceName: body.resourceName,
          projectBinding: body.projectBinding,
          payload,
          notes: body.notes,
          createdBy: "playwright",
          createdAt: "2026-07-11T00:00:00.000Z",
          updatedAt: "2026-07-11T00:00:00.000Z"
        }
      })
    });
  });

  await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
  await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
  await page.locator('[data-node-id="action-upgrade-ready"]').click();
  await page.locator('[data-node-id="action-upgrade-latest"]').click({ modifiers: ["Control"] });
  const selectionPanel = page.locator(".workflow-lineage-multi-selection-panel");
  await selectionPanel.getByRole("button", { name: "升级函数版本", exact: true }).click();

  const dialog = page.locator(".workflow-lineage-bulk-function-upgrade-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".workflow-lineage-bulk-function-upgrade-list article")).toHaveCount(2);
  await expect(dialog).toContainText("无需升级");
  await expect(dialog.getByRole("button", { name: "创建 1 个升级草稿", exact: true })).toBeEnabled();
  await expectNoPageOverflow(page, "workflow lineage bulk function upgrade dialog overflow");

  const lineageReload = page.waitForResponse((response) =>
    response.url().includes("/api/workflow-lineage?") && response.request().method() === "GET"
  );
  await dialog.getByRole("button", { name: "创建 1 个升级草稿", exact: true }).click();
  await expect.poll(() => createdDraftRequests.length).toBe(1);
  await lineageReload;
  await expect(dialog.locator(".workflow-lineage-bulk-function-upgrade-list article.created")).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: "打开草稿", exact: true })).toHaveCount(1);

  const created = createdDraftRequests[0]!;
  const payload = created.payload as Record<string, unknown>;
  const executor = payload.executor as Record<string, unknown>;
  const functionBinding = executor.function as Record<string, unknown>;
  expect(payload.id).toBe("upgrade-ready");
  expect(payload.description).toBe("Source payload for upgrade-ready");
  expect(executor.notes).toEqual(["Preserve executor metadata"]);
  expect(functionBinding).toEqual(expect.objectContaining({
    functionId: "logic.upgrade-ready",
    version: "2.0.0",
    objectTypeIds: ["Part"],
    autoUpgrade: false
  }));
  await dialog.getByRole("button", { name: "完成", exact: true }).click();
  await page.unrouteAll({ behavior: "wait" });
});

test("workflow lineage graph controls color, scope, persist, share, and export the visible graph", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  const mutationHeaders = await foundryMutationHeaders(request);
  const originalResponse = await request.get(workflowLineageApi("", projectId, { locale: "zh-CN" }));
  await expectApiOk(originalResponse, "Initial workflow lineage graph read");
  const original = await originalResponse.json() as WorkflowLineageResponse;

  await page.setViewportSize({ width: 1200, height: 800 });
  await page.addInitScript(() => {
    window.localStorage.removeItem("platform-workflow-lineage-layout-v1");
  });
  await primeWorkflowLineageGraph(page);

  try {
    await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
    await expect(page.locator(".workflow-lineage-notice")).toContainText("已打开保存的图配置。");
    await dismissWorkflowLineageNotice(page);
    await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
    const canvas = page.locator(".workflow-lineage-canvas-shell");
    const nodes = page.locator(".workflow-lineage-node");
    await expect(canvas).toBeVisible();
    const dependencyScopeButton = page.locator('button[aria-label^="依赖范围："]');
    if ((await dependencyScopeButton.getAttribute("aria-label")) !== "依赖范围：完整图") {
      await openWorkflowLineageDependencyScopeMenu(page);
      await activateWorkflowLineageMenuItem(page, "完整图");
      await expect(dependencyScopeButton).toHaveAttribute("aria-label", "依赖范围：完整图");
    }
    await expect.poll(() => nodes.count()).toBeGreaterThan(4);
    const entireGraphNodeCount = await nodes.count();
    expect(entireGraphNodeCount).toBeGreaterThan(4);

    const colorModeButton = page.locator(".workflow-lineage-color-mode-selector");
    await colorModeButton.click();
    await activateWorkflowLineageMenuItem(page, "项目");
    await expect(colorModeButton).toHaveText("项目");
    if (!await page.locator(".workflow-lineage-node.selected").count()) {
      const connectedNodeIds = new Set(original.edges
        .filter((edge) => {
          const relationType = edge.relationType?.trim().toLowerCase() ?? "";
          return relationType !== "action_reads_object_type"
            && relationType !== "action_declared_object_type"
            && !/(^|_)object(?:_type)?_link(?:_|$)/.test(relationType)
            && !/(^|_)linkage(?:_|$)/.test(relationType);
        })
        .flatMap((edge) => [edge.from, edge.to]));
      const [visibleConnectedNodeIndex] = await visibleWorkflowLineageNodeIndexesForIds(page, connectedNodeIds);
      const [visibleNodeIndex] = visibleConnectedNodeIndex === undefined
        ? await visibleWorkflowLineageNodeIndexes(page)
        : [visibleConnectedNodeIndex];
      expect(visibleNodeIndex).toBeDefined();
      await nodes.nth(visibleNodeIndex!).click();
      await expect(page.locator(".workflow-lineage-node.selected")).toHaveCount(1);
    }
    await openWorkflowLineageDependencyScopeMenu(page);
    const directDependencyItem = page.getByRole("menuitem", { name: "直接依赖", exact: true }).filter({ visible: true });
    await expect(directDependencyItem).toBeEnabled();
    await activateWorkflowLineageMenuItem(page, "直接依赖");
    await expect(dependencyScopeButton).toHaveAttribute("aria-label", "依赖范围：直接依赖");
    await expect.poll(() => nodes.count()).toBeLessThan(entireGraphNodeCount);
    // Officially collapsed dependency groups are excluded from the visible-edge
    // set, so a selected node can legitimately be the only node in direct scope.
    expect(await nodes.count()).toBeGreaterThan(0);

    const saveResponsePromise = page.waitForResponse((response) =>
      response.url().includes("/api/workflow-lineage/workflow") && response.request().method() === "PUT"
    );
    await openWorkflowLineageFileMenu(page);
    await activateWorkflowLineageMenuItem(page, "保存图");
    const saveResponse = await saveResponsePromise;
    await expectApiOk(saveResponse, "Workflow lineage graph save");
    const saved = await saveResponse.json() as WorkflowLineageResponse;
    expect(saved.settings?.graph?.colorMode).toBe("project");
    expect(saved.settings?.graph?.dependencyScope).toBe("direct");
    await expect(page.locator(".workflow-lineage-notice")).toContainText("图配置已保存到当前项目");
    await dismissWorkflowLineageNotice(page);

    await colorModeButton.click();
    await activateWorkflowLineageMenuItem(page, "节点类型");
    await openWorkflowLineageDependencyScopeMenu(page);
    await activateWorkflowLineageMenuItem(page, "完整图");
    await expect.poll(() => nodes.count()).toBe(entireGraphNodeCount);

    await openWorkflowLineageFileMenu(page);
    await activateWorkflowLineageMenuItem(page, "打开已保存图");
    await expect(page.getByRole("region", { name: "节点着色：项目", exact: true })).toBeVisible();
    await expect(dependencyScopeButton).toHaveAttribute("aria-label", "依赖范围：直接依赖");
    await expect.poll(() => nodes.count()).toBeLessThan(entireGraphNodeCount);
    await dismissWorkflowLineageNotice(page);

    await openWorkflowLineageFileMenu(page);
    const downloadPromise = page.waitForEvent("download");
    await activateWorkflowLineageMenuItem(page, "导出图为 SVG");
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.svg$/i);
    await expect(page.locator(".workflow-lineage-notice")).toContainText("可见图已导出为 SVG");
    await dismissWorkflowLineageNotice(page);

    await openWorkflowLineageFileMenu(page);
    await activateWorkflowLineageMenuItem(page, "复制已保存图链接");
    const shareNotice = page.locator(".workflow-lineage-notice");
    await expect(shareNotice).toBeVisible();
    await expect(shareNotice).toContainText(/已复制保存图的链接|当前无法访问剪贴板/);
    const fallbackLink = shareNotice.getByRole("textbox", { name: "复制已保存图链接", exact: true });
    if (await fallbackLink.count()) await expect(fallbackLink).toHaveValue(/openSavedGraph=1/);
    await expectNoPageOverflow(page, "workflow lineage graph actions overflow");
  } finally {
    await request.put(workflowLineageApi("/workflow", projectId), {
      headers: mutationHeaders,
      data: {
        workflowName: original.workflowName,
        ...(original.settings?.graph ? { graph: original.settings.graph } : {}),
        actor: "playwright-restore"
      }
    });
  }
});

test("workflow lineage removes, restores, undoes, and persists graph membership on a normal desktop", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  const mutationHeaders = await foundryMutationHeaders(request);
  const originalResponse = await request.get(workflowLineageApi("", projectId, { locale: "zh-CN" }));
  await expectApiOk(originalResponse, "Initial workflow lineage membership read");
  const original = await originalResponse.json() as WorkflowLineageResponse;

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => window.localStorage.removeItem("platform-workflow-lineage-layout-v1"));
  await primeWorkflowLineageGraph(page);

  try {
    await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
    await dismissWorkflowLineageNotice(page);
    await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
    const nodes = page.locator(".workflow-lineage-node");
    await expect.poll(() => nodes.count()).toBeGreaterThan(4);
    const initialNodeCount = await nodes.count();
    const sourceNode = page.locator(".workflow-lineage-node.source").first();
    const removedNodeId = await sourceNode.getAttribute("data-node-id");
    expect(removedNodeId).toBeTruthy();

    await sourceNode.click();
    await page.keyboard.press("Delete");
    await expect(nodes).toHaveCount(initialNodeCount - 1);
    const removedResults = page.locator(".workflow-lineage-removed-search-results");
    await expect(removedResults).toBeVisible();
    await expect(removedResults.locator("> div > button")).toHaveCount(1);

    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+Z");
    await expect(nodes).toHaveCount(initialNodeCount);
    await page.keyboard.press("Control+Y");
    await expect(nodes).toHaveCount(initialNodeCount - 1);
    await page.locator(".workflow-lineage-toolbar-buttons button:has(.bp6-icon-search)").click();
    await expect(removedResults).toBeVisible();

    await removedResults.locator("> div > button").click();
    await expect(nodes).toHaveCount(initialNodeCount);
    await page.locator(`.workflow-lineage-node[data-node-id="${removedNodeId}"]`).click();
    await page.keyboard.press("Delete");
    await expect(nodes).toHaveCount(initialNodeCount - 1);
    await page.keyboard.press("Escape");

    const saveResponsePromise = page.waitForResponse((response) =>
      response.url().includes("/api/workflow-lineage/workflow") && response.request().method() === "PUT"
    );
    await page.keyboard.press("Control+S");
    const saveResponse = await saveResponsePromise;
    await expectApiOk(saveResponse, "Workflow lineage graph membership save");
    const saved = await saveResponse.json() as WorkflowLineageResponse;
    expect(saved.settings?.graph?.version).toBe(4);
    expect(saved.settings?.graph?.hiddenNodeIds).toContain(removedNodeId);

    await openFoundrySection(page, "workflowLineage", {
      projectId,
      workflowLineageView: "graph",
      openSavedGraph: "1"
    });
    await expect.poll(() => page.locator(".workflow-lineage-node").count()).toBe(initialNodeCount - 1);
    await expect(page.locator(`.workflow-lineage-node[data-node-id="${removedNodeId}"]`)).toHaveCount(0);
    await expectNoPageOverflow(page, "workflow lineage graph membership desktop overflow");
  } finally {
    await request.put(workflowLineageApi("/workflow", projectId), {
      headers: mutationHeaders,
      data: {
        workflowName: original.workflowName,
        ...(original.settings?.graph ? { graph: original.settings.graph } : {}),
        actor: "playwright-membership-restore"
      }
    });
  }
});

test("workflow lineage desktop hotkeys, text nodes, and presentation frames follow the official interaction model", async ({ page, request }) => {
  const projectId = await workflowLineageProjectId(request);
  const mutationHeaders = await foundryMutationHeaders(request);
  const originalResponse = await request.get(workflowLineageApi("", projectId, { locale: "zh-CN" }));
  await expectApiOk(originalResponse, "Initial workflow lineage presentation read");
  const original = await originalResponse.json() as WorkflowLineageResponse;

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    window.localStorage.removeItem("platform-workflow-lineage-layout-v1");
  });
  await primeWorkflowLineageGraph(page);

  try {
    await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });
    await dismissWorkflowLineageNotice(page);
    await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
    const canvas = page.locator(".workflow-lineage-canvas-shell");
    const nodes = page.locator(".workflow-lineage-node");
    const selectedNodes = page.locator(".workflow-lineage-node.selected");
    await expect(canvas).toBeVisible();
    await expect.poll(() => nodes.count()).toBeGreaterThan(4);
    const nodeCount = await nodes.count();

    await page.getByRole("button", { name: "帮助", exact: true }).click();
    await activateWorkflowLineageMenuItem(page, "查看快捷键");
    const hotkeys = page.locator(".workflow-lineage-hotkeys-dialog");
    await expect(hotkeys).toBeVisible();
    await expect(hotkeys).toContainText("Shift");
    await expect(hotkeys).toContainText("演示帧");
    const hotkeyBox = await hotkeys.boundingBox();
    expect(hotkeyBox).toBeTruthy();
    expect((hotkeyBox?.x ?? 0) + (hotkeyBox?.width ?? 0)).toBeLessThanOrEqual(1441);
    expect((hotkeyBox?.y ?? 0) + (hotkeyBox?.height ?? 0)).toBeLessThanOrEqual(901);
    await hotkeys.getByRole("button", { name: "关闭", exact: true }).click();

    await page.keyboard.press("Control+A");
    await expect(selectedNodes).toHaveCount(nodeCount);
    await page.keyboard.press("Control+I");
    await expect(selectedNodes).toHaveCount(0);

    await page.keyboard.press("Escape");
    const lateNotice = page.locator(".workflow-lineage-notice");
    if (await lateNotice.count()) await dismissWorkflowLineageNotice(page);
    await page.keyboard.press("Home");
    const graphNodes = page.locator(".workflow-lineage-node");
    const renderedGraphNodeIds = new Set(
      await graphNodes.evaluateAll((elements) => elements.flatMap((element) => {
        const nodeId = element.getAttribute("data-node-id");
        return nodeId ? [nodeId] : [];
      }))
    );
    const directionalCandidateIds = new Set(
      original.edges
        .filter((edge) => !isOfficiallyCollapsedWorkflowLineageRelation(edge.relationType))
        .filter((edge) => renderedGraphNodeIds.has(edge.from) && renderedGraphNodeIds.has(edge.to))
        .map((edge) => edge.from)
    );
    const visibleDirectionalNodeIndexes = await visibleWorkflowLineageNodeIndexesForIds(page, directionalCandidateIds);
    const visibleGraphNodeIndexes = visibleDirectionalNodeIndexes.length
      ? visibleDirectionalNodeIndexes
      : await visibleWorkflowLineageNodeIndexes(page);
    expect(visibleGraphNodeIndexes.length).toBeGreaterThan(0);
    const sourceNode = graphNodes.nth(visibleGraphNodeIndexes[0] ?? 0);
    await sourceNode.click();
    await page.keyboard.press("ArrowRight");
    const oneHopCount = await selectedNodes.count();
    if (visibleDirectionalNodeIndexes.length) {
      expect(oneHopCount).toBeGreaterThan(1);
    } else {
      // The live project may expose no visible downstream edge after official dependency groups are collapsed.
      expect(oneHopCount).toBeGreaterThanOrEqual(1);
    }
    await page.keyboard.press("Shift+ArrowRight");
    expect(await selectedNodes.count()).toBeGreaterThanOrEqual(oneHopCount);
    await page.keyboard.press("Escape");
    await expect(selectedNodes).toHaveCount(0);

    await page.keyboard.press("g");
    await expect(page.getByRole("button", { name: "布局：网格", exact: true })).toBeVisible();
    await page.keyboard.press("v");
    await expect(page.getByRole("button", { name: "布局：垂直", exact: true })).toBeVisible();
    await page.keyboard.press("h");
    await expect(page.getByRole("button", { name: "布局：水平", exact: true })).toBeVisible();
    await page.keyboard.press("Shift+L");
    await expect(page.getByRole("button", { name: "布局：层级", exact: true })).toBeVisible();

    await page.getByRole("button", { name: "搜索工作流资源...", exact: true }).last().click();
    const toolbarSearch = page.locator(".workflow-lineage-toolbar-search input");
    await toolbarSearch.fill("g");
    await page.keyboard.press("Control+A");
    await expect(selectedNodes).toHaveCount(0);
    await expect(page.getByRole("button", { name: "布局：层级", exact: true })).toBeVisible();
    await toolbarSearch.fill("");
    await page.keyboard.press("Escape");

    await page.keyboard.press("Home");
    const copyNodeIndexes = await visibleWorkflowLineageNodeIndexes(page);
    expect(copyNodeIndexes.length).toBeGreaterThan(0);
    await graphNodes.nth(copyNodeIndexes[0] ?? 0).click();
    await page.keyboard.press("Control+C");
    await expect(page.locator(".workflow-lineage-notice")).toContainText(/已复制 1 个选中节点的名称|无法复制选中节点的名称/);
    await dismissWorkflowLineageNotice(page);

    const workshopNodes = page.locator(".workflow-lineage-node.workshop");
    const visibleWorkshopNodeIndexes = await visibleWorkflowLineageNodeIndexes(page, ".workflow-lineage-node.workshop");
    if (visibleWorkshopNodeIndexes.length) {
      await workshopNodes.nth(visibleWorkshopNodeIndexes[0] ?? 0).click();
      const previewDock = page.locator(".workflow-lineage-preview-dock");
      const previewWasCollapsed = await previewDock.evaluate((element) => element.classList.contains("collapsed"));
      await page.keyboard.press("i");
      await expect.poll(() => previewDock.evaluate((element) => element.classList.contains("collapsed"))).toBe(!previewWasCollapsed);
    }

    await page.getByRole("button", { name: "添加文本节点", exact: true }).click();
    const textNode = page.locator(".workflow-lineage-text-node").last();
    await expect(textNode).toBeVisible();
    const editor = textNode.getByRole("textbox", { name: "Markdown 文本", exact: true });
    await editor.fill("## 发布说明\n\n- **阻塞项**\n- 依赖检查");
    await textNode.getByRole("button", { name: "保存", exact: true }).click();
    await expect(textNode.locator("h2")).toHaveText("发布说明");
    await expect(textNode.locator("strong")).toHaveText("阻塞项");

    const textNodeBeforeMove = await textNode.boundingBox();
    expect(textNodeBeforeMove).toBeTruthy();
    const textHandle = textNode.locator("header");
    const textHandleBox = await textHandle.boundingBox();
    expect(textHandleBox).toBeTruthy();
    await page.mouse.move((textHandleBox?.x ?? 0) + 30, (textHandleBox?.y ?? 0) + 12);
    await page.mouse.down();
    await page.mouse.move((textHandleBox?.x ?? 0) + 78, (textHandleBox?.y ?? 0) + 42, { steps: 6 });
    await page.mouse.up();
    const textNodeAfterMove = await textNode.boundingBox();
    expect((textNodeAfterMove?.x ?? 0) - (textNodeBeforeMove?.x ?? 0)).toBeGreaterThan(20);

    const textNodeBeforeResize = await textNode.boundingBox();
    expect(textNodeBeforeResize).toBeTruthy();
    await page.mouse.move(
      (textNodeBeforeResize?.x ?? 0) + (textNodeBeforeResize?.width ?? 0) - 2,
      (textNodeBeforeResize?.y ?? 0) + (textNodeBeforeResize?.height ?? 0) - 2
    );
    await page.mouse.down();
    await page.mouse.move(
      (textNodeBeforeResize?.x ?? 0) + (textNodeBeforeResize?.width ?? 0) + 58,
      (textNodeBeforeResize?.y ?? 0) + (textNodeBeforeResize?.height ?? 0) + 38,
      { steps: 6 }
    );
    await page.mouse.up();
    const textNodeAfterResize = await textNode.boundingBox();
    expect(textNodeAfterResize?.width ?? 0).toBeGreaterThan((textNodeBeforeResize?.width ?? 0) + 30);

    await textNode.click({ button: "right" });
    const textNodeMenu = page.locator(".workflow-lineage-text-node-context-menu");
    await expect(textNodeMenu).toBeVisible();
    await textNodeMenu.getByRole("button", { name: "使用 #2d72d2 新建颜色组", exact: true }).click();
    await expect.poll(() => textNode.evaluate((element) => getComputedStyle(element).borderLeftColor)).toBe("rgb(45, 114, 210)");

    const graphSaveResponse = page.waitForResponse((response) =>
      response.url().includes("/api/workflow-lineage/workflow") && response.request().method() === "PUT"
    );
    await openWorkflowLineageFileMenu(page);
    await page.getByRole("menuitem", { name: "保存图", exact: true }).click();
    const graphSave = await graphSaveResponse;
    await expectApiOk(graphSave, "Workflow lineage text graph save");
    const savedGraphResponse = await graphSave.json() as WorkflowLineageResponse;
    expect(savedGraphResponse.settings?.graph?.version).toBe(4);
    expect(savedGraphResponse.settings?.graph?.textNodes?.at(-1)?.markdown).toContain("发布说明");

    const presentationButton = page.getByRole("button", { name: "演示帧", exact: true });
    await presentationButton.click();
    const presentationPanel = page.locator(".workflow-lineage-presentation-panel");
    await expect(presentationPanel).toBeVisible();
    const frameSelect = presentationPanel.locator("button.workflow-lineage-presentation-frame-select");
    const initialFrameCount = savedGraphResponse.settings?.graph?.presentationFrames?.length ?? 0;

    const firstFrameResponse = page.waitForResponse((response) =>
      response.url().includes("/api/workflow-lineage/workflow") && response.request().method() === "PUT"
    );
    await presentationPanel.getByRole("button", { name: "将当前状态保存为新帧", exact: true }).click();
    const firstFrameSave = await firstFrameResponse;
    await expectApiOk(firstFrameSave, "Workflow lineage first presentation frame save");
    const firstFrameGraph = await firstFrameSave.json() as WorkflowLineageResponse;
    expect(firstFrameGraph.settings?.graph?.presentationFrames).toHaveLength(initialFrameCount + 1);
    await expect(frameSelect).toContainText("帧");

    await presentationButton.click();
    await page.keyboard.press("h");
    await expect(page.getByRole("button", { name: "布局：水平", exact: true })).toBeVisible();
    const colorLegendRegion = page.getByRole("region", { name: /^节点着色：/ });
    await expect(colorLegendRegion).toBeVisible();
    await colorLegendRegion.locator("button.workflow-lineage-color-mode-selector").click();
    await activateWorkflowLineageMenuItem(page, "本体状态");
    await presentationButton.click();
    const secondFrameResponse = page.waitForResponse((response) =>
      response.url().includes("/api/workflow-lineage/workflow") && response.request().method() === "PUT"
    );
    await presentationPanel.getByRole("button", { name: "将当前状态保存为新帧", exact: true }).click();
    const secondFrameSave = await secondFrameResponse;
    await expectApiOk(secondFrameSave, "Workflow lineage second presentation frame save");
    const secondFrameGraph = await secondFrameSave.json() as WorkflowLineageResponse;
    expect(secondFrameGraph.settings?.graph?.presentationFrames).toHaveLength(initialFrameCount + 2);

    await presentationPanel.locator(".workflow-lineage-presentation-frame-controls > button").first().click();
    const frameNameInput = presentationPanel.locator(".workflow-lineage-presentation-frame-controls input");
    const renamedFrameName = "Status view";
    await expect(frameNameInput).toBeVisible();
    await frameNameInput.fill(renamedFrameName);
    const renameResponse = page.waitForResponse((response) =>
      response.url().includes("/api/workflow-lineage/workflow") && response.request().method() === "PUT"
    );
    await frameNameInput.press("Enter");
    await expectApiOk(await renameResponse, "Workflow lineage presentation frame rename");
    await expect(frameSelect).toContainText(renamedFrameName);

    await frameSelect.click();
    const frameOptions = page.locator(".workflow-lineage-presentation-frame-option:visible");
    await expect(frameOptions).toHaveCount(initialFrameCount + 2);
    const firstNewFrame = frameOptions.nth(initialFrameCount);
    const firstNewFrameMenuItem = firstNewFrame.locator('button[role="menuitem"]');
    const firstNewFrameName = (await firstNewFrameMenuItem.innerText()).trim();
    await firstNewFrameMenuItem.focus();
    await firstNewFrameMenuItem.press("Enter");
    const presentationShell = page.locator("main.workflow-lineage-shell");
    await expect(presentationShell).toHaveClass(/presentation-mode/);
    await expect(frameSelect).toContainText(firstNewFrameName);
    await page.keyboard.press(".");
    await expect(frameSelect).toContainText(renamedFrameName);
    await page.keyboard.press(",");
    await expect(frameSelect).toContainText(firstNewFrameName);
    await page.keyboard.press("Escape");
    await expect(presentationShell).not.toHaveClass(/presentation-mode/);
    await expectNoPageOverflow(page, "workflow lineage text and presentation desktop overflow");
  } finally {
    await request.put(workflowLineageApi("/workflow", projectId), {
      headers: mutationHeaders,
      data: {
        workflowName: original.workflowName,
        ...(original.settings?.graph ? { graph: original.settings.graph } : {}),
        actor: "playwright-presentation-restore"
      }
    });
  }
});

test("workflow lineage drawers and Code Lineage remain actionable in a compact desktop viewport", async ({ page, request }) => {
  const dataset = await workflowLineageDatasetResource(request);
  const projectId = dataset.projectId;
  const viewportWidth = 1024;
  await page.setViewportSize({ width: viewportWidth, height: 768 });
  await page.addInitScript(() => {
    window.localStorage.removeItem("platform-workflow-lineage-layout-v1");
    window.sessionStorage.clear();
  });

  await openFoundrySection(page, "workflowLineage", { projectId, workflowLineageView: "graph", openSavedGraph: "1" });

  const colorLegendToggle = page.locator(".workflow-lineage-color-legend-toggle");
  await expect(colorLegendToggle).toBeVisible();
  if (await colorLegendToggle.getAttribute("aria-expanded") !== "true") {
    await colorLegendToggle.click();
  }

  const resourceDrawer = page.locator(".workflow-lineage-branch-panel:not(.workflow-lineage-marketplace-panel)");
  if (!(await resourceDrawer.isVisible().catch(() => false))) {
    await page.locator(".workflow-lineage-actions .workflow-lineage-branch-toggle").click();
  }
  await expect(resourceDrawer).toBeVisible();
  const drawerBox = await resourceDrawer.boundingBox();
  expect(drawerBox).toBeTruthy();
  expect(drawerBox?.x).toBeGreaterThanOrEqual(0);
  expect((drawerBox?.x ?? 0) + (drawerBox?.width ?? 0)).toBeLessThanOrEqual(viewportWidth + 1);
  await expectNoPageOverflow(page, "workflow lineage compact resource drawer overflow");

  await openFoundrySection(page, "files", { projectId });
  const matchingDatasetRows = page.locator(".project-files-table tbody tr").filter({ hasText: dataset.name });
  const datasetRow = matchingDatasetRows.first();
  await expect(datasetRow).toBeVisible();
  await datasetRow.locator("td").first().dblclick();
  const exploreLineage = page.locator(".dataset-preview-action-lineage");
  await expect(exploreLineage).toBeVisible();
  await exploreLineage.click();
  await expect(page.locator(".workflow-lineage-code-empty")).toBeVisible();
  await page.locator(".workflow-lineage-code-empty button").click();

  const vertexPanel = page.locator(".workflow-lineage-code-vertex-panel");
  await expect(vertexPanel).toBeVisible();
  const vertexSearch = vertexPanel.getByRole("textbox", { name: "搜索资源...", exact: true });
  await vertexSearch.fill("__missing_candidate__");
  await expect(vertexPanel.getByText("没有匹配的数据源", { exact: true })).toBeVisible();
  await expect(vertexPanel.getByText("没有匹配的资源类别", { exact: true })).toHaveCount(0);
  await vertexSearch.fill("");

  const categoryButtons = vertexPanel.locator(".workflow-lineage-code-vertex-list button");
  await expect.poll(() => categoryButtons.count()).toBe(1);
  const sourceCount = Number(await vertexPanel.locator(".workflow-lineage-code-vertex-list .bp6-tag").innerText());
  expect(sourceCount).toBeGreaterThan(0);
  await categoryButtons.first().click();
  const sourceCandidates = vertexPanel.locator(".workflow-lineage-code-data-source-list button");
  expect(await sourceCandidates.count()).toBe(sourceCount);
  const selectedCandidate = sourceCandidates.first();
  await selectedCandidate.click();
  await expect(selectedCandidate).toHaveAttribute("aria-pressed", "true");

  const graphVertices = page.locator(".workflow-lineage-code-source-node");
  expect(await graphVertices.count()).toBe(1);
  const graphVertex = graphVertices.first();
  await expect(graphVertex).toHaveAttribute("aria-pressed", "true");
  await selectedCandidate.press("Escape");
  await expect(vertexPanel).toBeHidden();
  const vertexDetails = page.locator(".workflow-lineage-code-details-panel");
  await expect(vertexDetails).toBeVisible();
  const addVertexToolbarButton = page.locator(".workflow-lineage-code-toolbar").getByRole("button", {
    name: "添加资源",
    exact: true
  });
  await expect(addVertexToolbarButton).toBeVisible();
  await expect(addVertexToolbarButton).toBeFocused();
  await graphVertex.press("Enter");
  await expect(graphVertex).toHaveAttribute("aria-pressed", "true");
  const outputDatasetNodes = page.locator(".workflow-lineage-code-dataset-node");
  await expect(outputDatasetNodes).toHaveCount(1);
  await expect(outputDatasetNodes.first()).toHaveAttribute("aria-label", /打开数据集/);
  const graphVertexFocusShadow = await graphVertex.evaluate((element) => getComputedStyle(element).boxShadow);
  expect(graphVertexFocusShadow).not.toBe("none");
  await addVertexToolbarButton.click();
  await expect(vertexPanel).toBeVisible();
  await expect(vertexDetails).toBeHidden();

  const vertexPanelBox = await vertexPanel.boundingBox();
  expect(vertexPanelBox).toBeTruthy();
  expect(vertexPanelBox?.x).toBeGreaterThanOrEqual(0);
  expect((vertexPanelBox?.x ?? 0) + (vertexPanelBox?.width ?? 0)).toBeLessThanOrEqual(viewportWidth + 1);

  expect(sourceCount).toBeGreaterThan(1);
  await vertexPanel.locator(".workflow-lineage-code-vertex-list button").first().click();
  await expect(sourceCandidates).toHaveCount(sourceCount);
  const secondCandidate = sourceCandidates.nth(1);
  const secondCandidateName = await secondCandidate.locator("strong").innerText();
  await secondCandidate.click();
  await expect(secondCandidate).toHaveAttribute("aria-pressed", "true");
  await secondCandidate.press("Escape");
  await expect(vertexPanel).toBeHidden();
  await expect(graphVertices).toHaveCount(2);
  await expect(outputDatasetNodes).toHaveCount(1);
  await expect(vertexDetails).toBeVisible();
  await expect(vertexDetails).toContainText(secondCandidateName);
  const vertexDetailsBox = await vertexDetails.boundingBox();
  expect(vertexDetailsBox).toBeTruthy();
  expect(vertexDetailsBox?.y).toBeGreaterThanOrEqual(0);
  expect((vertexDetailsBox?.x ?? 0) + (vertexDetailsBox?.width ?? 0)).toBeLessThanOrEqual(viewportWidth + 1);

  await vertexDetails.getByRole("button", { name: "打开数据集", exact: true }).click();
  await expect(page.locator(".dataset-preview-action-lineage")).toBeVisible();
  await page.locator(".dataset-preview-action-lineage").click();
  await expect(graphVertices).toHaveCount(2);
  await expect(outputDatasetNodes).toHaveCount(1);
  await expect(vertexDetails).toBeVisible();

  await vertexDetails.getByRole("button", { name: "从图中移除", exact: true }).click();
  await expect(graphVertices).toHaveCount(1);
  await expect(outputDatasetNodes).toHaveCount(1);
  await expect(vertexDetails).toBeHidden();
  await expectNoPageOverflow(page, "Code Lineage compact vertex panel overflow");
});
