import { expect, test, type APIRequestContext } from "@playwright/test";
import { OFFICIAL_DEMO_PROJECT } from "../packages/shared/src/projects";
import { configureFoundryTest, expectNoPageOverflow, openFoundrySection } from "./foundry-helpers";

type WorkshopDraftRecord = {
  draftId: string;
  title: string;
  projectId: string;
  payload: Record<string, unknown>;
  updatedAt: string;
  version: number;
};

type WorkshopDraftResponse = {
  ok: true;
  draft: WorkshopDraftRecord;
};

type WorkshopDraftListResponse = {
  ok: true;
  drafts: WorkshopDraftRecord[];
};

type OntologyObjectTypesResponse = {
  ok: boolean;
  objectTypes: Array<{ id: string; name?: string }>;
};

type WorkshopPublishFailureResponse = {
  ok: false;
  error: string;
  validation: {
    ok: false;
    summary: {
      errors: number;
      warnings: number;
      variables: number;
      savedObjectSets: number;
      widgets: number;
      objectTypes: number;
      actions: number;
      toolboxes: number;
      tools: number;
    };
    issues: Array<{
      severity: "error" | "warning";
      field: string;
      message: string;
      id?: string;
    }>;
  };
};

type SavedObjectSetRecord = {
  objectSetId: string;
  objectTypeId?: string;
  total: number;
  membershipVersion: string;
  savedAt: string;
};

type SavedObjectSetResponse = {
  ok: true;
  objectSet: SavedObjectSetRecord;
  records: unknown[];
};

type WorkshopPublishSuccessResponse = {
  ok: true;
  validation: {
    ok: true;
    summary: {
      errors: number;
      warnings: number;
      variables: number;
      savedObjectSets: number;
      widgets: number;
      objectTypes: number;
      actions: number;
      toolboxes: number;
      tools: number;
    };
  };
  published: {
    draftId: string;
    title: string;
    version: number;
    validation?: unknown;
  };
};

type WorkshopPublishedAppsResponse = {
  ok: true;
  apps: Array<{
    draftId: string;
    title: string;
    status: string;
    objectTypeIds: string[];
    savedObjectSetIds: string[];
    references: {
      ontologyObjectTypes: string[];
      savedObjectSets: string[];
      actionTypes: string[];
    };
    assetReferences: Array<{ kind: string; id: string; sourceId?: string }>;
    counts: {
      variables: number;
      savedObjectSets: number;
      widgets: number;
      objectTypes: number;
    };
  }>;
};

type PlatformApplicationsResponse = {
  ok: true;
  apps: Array<{
    applicationId: string;
    producer: string;
    producerAppId: string;
    selectionType: string;
    source: { capabilityId: string; route: string };
    references: {
      ontologyObjectTypes: string[];
      savedObjectSets: string[];
      actionTypes: string[];
      tools: string[];
    };
    assetReferences: Array<{ kind: string; id: string; source: string; sourceId: string }>;
    counts: {
      objectTypes: number;
      savedObjectSets: number;
      actionTypes: number;
      tools: number;
      variables: number;
      widgets: number;
    };
  }>;
};

type PlatformApplicationResponse = {
  ok: true;
  app: {
    applicationId: string;
    dependencies: Array<{ kind: string; id: string; source: string; required: boolean }>;
    producerDetailRoute: string;
    versionHistory: Array<{ version: number; producerVersion: number }>;
  } | null;
};

type AssetGraphQueryResponse = {
  ok: true;
  nodes: Array<{ id: string; kind: string; sourceId: string; source: string }>;
  edges: Array<{ from: string; to: string; kind: string; source: string }>;
  validation: { ok: boolean };
};

type PublishedWorkshopConnectivity = {
  applicationId: string;
  draftId: string;
  projectId: string;
  resourceId: string;
  objectSet: SavedObjectSetRecord;
  objectTypeId: string;
  publishedVersion: number;
  title: string;
};

configureFoundryTest();

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.removeItem("platform-workshop-draft-v1");
    window.localStorage.removeItem("platform-workshop-active-draft-v1");
  });
});

const workshopPrincipalHeaders = {
  "X-Platform-Principal": "workshop",
  "X-Platform-Roles": "workshop"
};

function uniqueDraftId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function workshopPayload(title: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    title,
    projectId: OFFICIAL_DEMO_PROJECT.projectId,
    purpose: `${title} purpose`,
    canvasSections: [{ id: "left", labelToken: "workshop.section.left" }],
    objectVariables: [],
    placedWidgets: [],
    layoutDirection: "columns",
    hideDividers: false,
    ...overrides
  };
}

async function expectAuthenticated(request: APIRequestContext): Promise<void> {
  const sessionResponse = await request.get("/api/auth/session");
  expect(sessionResponse.ok()).toBeTruthy();
  const session = await sessionResponse.json() as { authenticated?: boolean };
  expect(session.authenticated).toBe(true);
}

async function saveWorkshopDraft(
  request: APIRequestContext,
  draftId: string,
  title: string,
  payload: Record<string, unknown> = workshopPayload(title)
): Promise<WorkshopDraftRecord> {
  const saveResponse = await request.put(`/api/workshop/drafts/${encodeURIComponent(draftId)}`, {
    data: {
      appId: "workshop",
      projectId: OFFICIAL_DEMO_PROJECT.projectId,
      title,
      purpose: typeof payload.purpose === "string" ? payload.purpose : `${title} purpose`,
      savedBy: "playwright",
      draft: payload
    }
  });
  expect(saveResponse.ok()).toBeTruthy();
  const saved = await saveResponse.json() as WorkshopDraftResponse;
  expect(saved.draft.draftId).toBe(draftId);
  return saved.draft;
}

async function firstOntologyObjectTypeId(request: APIRequestContext): Promise<string> {
  const ontologyResponse = await request.get("/api/ontology/object-types");
  expect(ontologyResponse.ok()).toBeTruthy();
  const ontology = await ontologyResponse.json() as OntologyObjectTypesResponse;
  const objectTypeId = ontology.objectTypes[0]?.id;
  expect(objectTypeId).toBeTruthy();
  return objectTypeId;
}

async function saveObjectSetForObjectType(
  request: APIRequestContext,
  objectTypeId: string,
  name: string
): Promise<SavedObjectSetRecord> {
  const objectSetResponse = await request.post("/api/object-sets/save", {
    data: {
      name,
      description: "Playwright Workshop connectivity ObjectSet",
      owner: "workshop",
      query: {
        objectTypeId,
        limit: 25
      },
      securityPolicyId: "workshop-default"
    },
    headers: workshopPrincipalHeaders
  });
  expect(objectSetResponse.ok()).toBeTruthy();
  const objectSet = await objectSetResponse.json() as SavedObjectSetResponse;
  expect(objectSet.objectSet.objectSetId).toBeTruthy();
  expect(objectSet.objectSet.objectTypeId).toBe(objectTypeId);
  expect(objectSet.objectSet.membershipVersion).toBeTruthy();
  return objectSet.objectSet;
}

async function publishConnectedWorkshopApp(
  request: APIRequestContext,
  titlePrefix: string
): Promise<PublishedWorkshopConnectivity> {
  const objectTypeId = await firstOntologyObjectTypeId(request);
  const title = `${titlePrefix} ${Date.now()}`;
  const draftId = uniqueDraftId("playwright-connectivity");
  const objectSet = await saveObjectSetForObjectType(request, objectTypeId, `${title} ObjectSet`);
  const variableId = `var-${objectTypeId.replace(/[^a-z0-9]/gi, "-").toLowerCase()}-${Date.now().toString(36)}`;

  await saveWorkshopDraft(request, draftId, title, workshopPayload(title, {
    objectVariables: [{
      id: variableId,
      objectTypeId,
      name: `${title} objects`,
      savedObjectSetId: objectSet.objectSetId,
      objectSetTotal: objectSet.total,
      membershipVersion: objectSet.membershipVersion,
      objectSetSavedAt: objectSet.savedAt
    }],
    placedWidgets: [{
      id: "widget-table",
      kind: "objectTable",
      sectionId: "left",
      variableId
    }]
  }));

  const publishResponse = await request.post(`/api/workshop/drafts/${encodeURIComponent(draftId)}/publish`, {
    data: {
      publishedBy: "playwright",
      notes: "Connectivity test publish"
    },
    headers: workshopPrincipalHeaders
  });
  expect(publishResponse.ok()).toBeTruthy();
  const published = await publishResponse.json() as WorkshopPublishSuccessResponse;
  expect(published.published.draftId).toBe(draftId);
  expect(published.validation.ok).toBe(true);
  expect(published.validation.summary.errors).toBe(0);
  expect(published.validation.summary.variables).toBe(1);
  expect(published.validation.summary.savedObjectSets).toBe(1);

  return {
    applicationId: `workshop:${draftId}`,
    draftId,
    projectId: published.published.projectId,
    resourceId: published.published.resourceId ?? "",
    objectSet,
    objectTypeId,
    publishedVersion: published.published.version,
    title
  };
}

test("Workshop API normalizes draft payload to the shared publishable shape", async ({ request }) => {
  await expectAuthenticated(request);

  const draftId = uniqueDraftId("playwright-contract");
  const title = `Playwright Workshop Contract ${Date.now()}`;
  const saved = await saveWorkshopDraft(request, draftId, title, {
    ...workshopPayload(title, { purpose: "Contract normalization test" }),
    savedAt: "ui-only-field",
    activeVariableId: "ui-only-field"
  });
  expect(saved.payload.schemaVersion).toBe(1);
  expect(saved.payload.title).toBe(title);
  expect(saved.payload.savedAt).toBeUndefined();
  expect(saved.payload.activeVariableId).toBeUndefined();

  const listResponse = await request.get("/api/workshop/drafts");
  expect(listResponse.ok()).toBeTruthy();
  const list = await listResponse.json() as WorkshopDraftListResponse;
  expect(list.drafts.some((draft) => draft.draftId === draftId && draft.payload.schemaVersion === 1)).toBe(true);
});

test("Workshop UI switches between saved server drafts without mixing titles", async ({ page, request }) => {
  await expectAuthenticated(request);

  const suffix = Date.now();
  const firstDraftId = uniqueDraftId("playwright-switch-a");
  const secondDraftId = uniqueDraftId("playwright-switch-b");
  const firstTitle = `Playwright Switch Alpha ${suffix}`;
  const secondTitle = `Playwright Switch Beta ${suffix}`;
  await saveWorkshopDraft(request, firstDraftId, firstTitle, workshopPayload(firstTitle, {
    purpose: "Alpha draft should stay isolated",
    canvasSections: [{ id: "left", title: "Alpha section" }]
  }));
  await saveWorkshopDraft(request, secondDraftId, secondTitle, workshopPayload(secondTitle, {
    purpose: "Beta draft should stay isolated",
    canvasSections: [{ id: "left", title: "Beta section" }]
  }));

  await openFoundrySection(page, "workshop");
  await expect(page.locator(".workshop-app")).toBeVisible();

  const appList = page.locator(".workshop-app-list");
  const titleInput = page.locator(".workshop-title-input");
  await expect(appList.locator("button", { hasText: firstTitle })).toBeVisible();
  await expect(appList.locator("button", { hasText: secondTitle })).toBeVisible();

  await appList.locator("button", { hasText: firstTitle }).click();
  await expect(titleInput).toHaveValue(firstTitle);
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem("platform-workshop-active-draft-v1"))).toBe(firstDraftId);

  await page.locator(".workshop-inner-rail button").first().click();
  await expect(appList.locator("button", { hasText: secondTitle })).toBeVisible();
  await appList.locator("button", { hasText: secondTitle }).click();
  await expect(titleInput).toHaveValue(secondTitle);
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem("platform-workshop-active-draft-v1"))).toBe(secondDraftId);

  const cachedDraft = await page.evaluate(() => {
    const raw = window.localStorage.getItem("platform-workshop-draft-v1");
    return raw ? JSON.parse(raw) as Record<string, unknown> : null;
  });
  expect(cachedDraft?.title).toBe(secondTitle);

  await expectNoPageOverflow(page, "Workshop draft switching overflow");
});

test("Workshop product rail can expand and collapse after the default focus collapse", async ({ page }) => {
  await openFoundrySection(page, "workshop");
  await expect(page.locator(".workshop-app")).toBeVisible();

  const rail = page.locator(".product-rail");
  const toggle = page.locator(".product-rail__toggle");
  await expect(rail).toHaveClass(/collapsed/);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  await toggle.click();
  await expect(rail).toHaveClass(/expanded/);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator('.product-rail__item[data-section="workshop"] span').first()).toBeVisible();

  await toggle.click();
  await expect(rail).toHaveClass(/collapsed/);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  await expectNoPageOverflow(page, "Workshop product rail toggle overflow");
});

test("Workshop publish API rejects variables without saved backend ObjectSets", async ({ request }) => {
  await expectAuthenticated(request);

  const objectTypeId = await firstOntologyObjectTypeId(request);
  const draftId = uniqueDraftId("playwright-publish-blocked");
  const title = `Playwright Publish Blocked ${Date.now()}`;
  const variableId = `var-${objectTypeId.replace(/[^a-z0-9]/gi, "-").toLowerCase()}-${Date.now().toString(36)}`;
  await saveWorkshopDraft(request, draftId, title, workshopPayload(title, {
    objectVariables: [{
      id: variableId,
      objectTypeId,
      name: `${title} objects`
    }],
    placedWidgets: [{
      id: "widget-table",
      kind: "objectTable",
      sectionId: "left",
      variableId
    }]
  }));

  const publishResponse = await request.post(`/api/workshop/drafts/${encodeURIComponent(draftId)}/publish`, {
    data: {
      publishedBy: "playwright",
      notes: "Expect publish validation to block unbound ObjectSet variables."
    },
    headers: workshopPrincipalHeaders
  });
  expect(publishResponse.status()).toBe(422);
  const body = await publishResponse.json() as WorkshopPublishFailureResponse;
  expect(body.ok).toBe(false);
  expect(body.error).toBe("workshop publish validation failed");
  expect(body.validation.ok).toBe(false);
  expect(body.validation.summary.errors).toBeGreaterThan(0);
  expect(body.validation.summary.variables).toBe(1);
  expect(body.validation.summary.savedObjectSets).toBe(0);
  expect(body.validation.issues.some((issue) =>
    issue.severity === "error"
      && issue.field === "savedObjectSet"
      && issue.id === variableId
  )).toBe(true);

  const publishedResponse = await request.get(`/api/workshop/drafts/${encodeURIComponent(draftId)}/published`);
  expect(publishedResponse.ok()).toBeTruthy();
  const published = await publishedResponse.json() as { ok: true; published: unknown };
  expect(published.published).toBeNull();
});

test("Workshop published app connects ObjectSets to the platform application registry and asset graph", async ({ request }) => {
  await expectAuthenticated(request);

  const app = await publishConnectedWorkshopApp(request, "Playwright Connectivity");

  const workshopAppsResponse = await request.get("/api/workshop/apps");
  expect(workshopAppsResponse.ok()).toBeTruthy();
  const workshopApps = await workshopAppsResponse.json() as WorkshopPublishedAppsResponse;
  const workshopApp = workshopApps.apps.find((publishedApp) => publishedApp.draftId === app.draftId);
  expect(workshopApp).toBeTruthy();
  expect(workshopApp?.status).toBe("published");
  expect(workshopApp?.objectTypeIds).toContain(app.objectTypeId);
  expect(workshopApp?.savedObjectSetIds).toContain(app.objectSet.objectSetId);
  expect(workshopApp?.references.ontologyObjectTypes).toContain(app.objectTypeId);
  expect(workshopApp?.references.savedObjectSets).toContain(app.objectSet.objectSetId);
  expect(workshopApp?.assetReferences.some((reference) =>
    reference.kind === "ontology_object_type" && reference.id === app.objectTypeId
  )).toBe(true);
  expect(workshopApp?.assetReferences.some((reference) =>
    reference.kind === "saved_object_set" && reference.id === app.objectSet.objectSetId
  )).toBe(true);

  const platformAppsResponse = await request.get(`/api/apps?producer=workshop&limit=500`);
  expect(platformAppsResponse.ok()).toBeTruthy();
  const platformApps = await platformAppsResponse.json() as PlatformApplicationsResponse;
  const platformApp = platformApps.apps.find((publishedApp) => publishedApp.applicationId === app.applicationId);
  expect(platformApp).toBeTruthy();
  expect(platformApp?.producer).toBe("workshop");
  expect(platformApp?.producerAppId).toBe(app.draftId);
  expect(platformApp?.selectionType).toBe("platformApplication");
  expect(platformApp?.source.capabilityId).toBe("core.workshop");
  expect(platformApp?.references.ontologyObjectTypes).toContain(app.objectTypeId);
  expect(platformApp?.references.savedObjectSets).toContain(app.objectSet.objectSetId);
  expect(platformApp?.assetReferences.some((reference) =>
    reference.kind === "saved_object_set"
      && reference.id === app.objectSet.objectSetId
      && reference.source === "workshop.published"
      && reference.sourceId === app.draftId
  )).toBe(true);

  const platformDetailResponse = await request.get(
    `/api/apps/${encodeURIComponent(app.applicationId)}?projectId=${encodeURIComponent(app.projectId)}&resourceId=${encodeURIComponent(app.resourceId)}&resourceType=runtime-workshop`
  );
  expect(platformDetailResponse.ok()).toBeTruthy();
  const platformDetail = await platformDetailResponse.json() as PlatformApplicationResponse;
  expect(platformDetail.app?.applicationId).toBe(app.applicationId);
  expect(platformDetail.app?.producerDetailRoute).toContain(`/api/workshop/apps/${encodeURIComponent(app.draftId)}`);
  expect(platformDetail.app?.dependencies.some((dependency) =>
    dependency.kind === "producer" && dependency.id === "workshop" && dependency.required
  )).toBe(true);
  expect(platformDetail.app?.dependencies.some((dependency) =>
    dependency.kind === "ontology_object_type" && dependency.id === app.objectTypeId && dependency.source === "workshop.published"
  )).toBe(true);
  expect(platformDetail.app?.dependencies.some((dependency) =>
    dependency.kind === "saved_object_set" && dependency.id === app.objectSet.objectSetId && dependency.source === "workshop.published"
  )).toBe(true);
  expect(platformDetail.app?.versionHistory[0]?.producerVersion).toBe(app.publishedVersion);

  const assetGraphResponse = await request.get(
    `/api/assets/graph/query?scope=live&kind=platform_application&sourceId=${encodeURIComponent(app.applicationId)}&includeNeighbors=true&limit=500`
  );
  expect(assetGraphResponse.ok()).toBeTruthy();
  const assetGraph = await assetGraphResponse.json() as AssetGraphQueryResponse;
  const appNodeId = `platform_application:${app.applicationId}`;
  const objectTypeNodeId = `ontology_object_type:${app.objectTypeId}`;
  const objectSetNodeId = `saved_object_set:${app.objectSet.objectSetId}`;
  expect(assetGraph.validation.ok).toBe(true);
  expect(assetGraph.nodes.some((node) => node.id === appNodeId && node.source === "applications.registry")).toBe(true);
  expect(assetGraph.nodes.some((node) => node.id === objectTypeNodeId)).toBe(true);
  expect(assetGraph.nodes.some((node) => node.id === objectSetNodeId)).toBe(true);
  expect(assetGraph.edges.some((edge) =>
    edge.from === appNodeId
      && edge.to === objectTypeNodeId
      && edge.kind === "references"
      && edge.source === "applications.registry"
  )).toBe(true);
  expect(assetGraph.edges.some((edge) =>
    edge.from === appNodeId
      && edge.to === objectSetNodeId
      && edge.kind === "references"
      && edge.source === "applications.registry"
  )).toBe(true);
});

test("Workshop UI published app selection opens global application details in the Inspector", async ({ page, request }) => {
  await expectAuthenticated(request);
  const app = await publishConnectedWorkshopApp(request, "Playwright Inspector Connectivity");

  await openFoundrySection(page, "workshop");
  await expect(page.locator(".workshop-app")).toBeVisible();

  const publishedAppButton = page.locator(".workshop-published-list button", { hasText: app.title });
  await expect(publishedAppButton).toBeVisible();
  const detailResponsePromise = page.waitForResponse((response) =>
    response.url().includes(`/api/apps/${encodeURIComponent(app.applicationId)}`)
      && response.request().method() === "GET"
  );
  await publishedAppButton.click();
  const detailResponse = await detailResponsePromise;
  expect(detailResponse.ok()).toBeTruthy();

  await expect(page.locator(".inspector-launch")).toHaveCount(0);
  await page.locator('.product-rail__item[data-section="ontology"]').click();
  await expect(page.locator(".inspector-launch")).toBeVisible();
  await page.locator(".inspector-launch").click();

  const inspector = page.locator(".platform-application-detail-card");
  await expect(inspector).toBeVisible();
  await expect(page.locator(".inspector-header h2")).toContainText(app.title);
  await expect(inspector).toContainText(`/api/workshop/apps/${encodeURIComponent(app.draftId)}`);
  await expect(inspector).toContainText(app.objectTypeId);
  await expect(inspector).toContainText(app.objectSet.objectSetId);

  await expectNoPageOverflow(page, "Workshop published app inspector overflow");
});

test("Workshop UI creates and saves a generated draft id without orders-inbox", async ({ page }) => {
  await openFoundrySection(page, "workshop");
  await expect(page.locator(".workshop-app")).toBeVisible();
  await page.locator(".workshop-new-app-action").click();

  const title = `Playwright Workshop ${Date.now()}`;
  await expect(page.locator(".workshop-save-as-dialog")).toBeVisible();
  await expect(page.locator(".workshop-save-as-location")).toContainText(OFFICIAL_DEMO_PROJECT.projectName);
  await page.locator(".workshop-save-as-file-input").fill(title);
  await page.locator(".workshop-save-as-save").click();
  await expect(page.locator(".workshop-save-as-dialog")).toHaveCount(0);
  await page.locator(".workshop-title-input").fill(title);

  const saveResponsePromise = page.waitForResponse((response) =>
    response.url().includes("/api/workshop/drafts/")
      && response.request().method() === "PUT"
  );
  await page.locator(".workshop-save-draft-action").click();
  const saveResponse = await saveResponsePromise;
  expect(saveResponse.ok()).toBeTruthy();
  expect(saveResponse.url()).not.toContain("/orders-inbox");

  const saved = await saveResponse.json() as WorkshopDraftResponse;
  expect(saved.draft.draftId).not.toBe("orders-inbox");
  expect(saved.draft.projectId).toBe(OFFICIAL_DEMO_PROJECT.projectId);
  expect(saved.draft.title).toBe(title);
  expect(saved.draft.payload.schemaVersion).toBe(1);
  expect(saved.draft.payload.projectId).toBe(OFFICIAL_DEMO_PROJECT.projectId);
  expect(saved.draft.payload.title).toBe(title);
  expect(saved.draft.payload.savedAt).toBeUndefined();
  expect(saved.draft.payload.publishValidation).toBeUndefined();

  const activeDraftId = await page.evaluate(() => window.localStorage.getItem("platform-workshop-active-draft-v1"));
  expect(activeDraftId).toBe(saved.draft.draftId);
  const cachedDraft = await page.evaluate(() => {
    const raw = window.localStorage.getItem("platform-workshop-draft-v1");
    return raw ? JSON.parse(raw) as Record<string, unknown> : null;
  });
  expect(cachedDraft?.schemaVersion).toBe(1);
  expect(cachedDraft?.title).toBe(title);
  expect(cachedDraft?.savedAt).toBeTruthy();

  await expect(page.locator(".workshop-status-tag")).toBeVisible();
  await expectNoPageOverflow(page, "Workshop save flow overflow");
});
