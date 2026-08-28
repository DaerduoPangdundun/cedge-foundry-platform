import { expect, test, type APIRequestContext, type APIResponse, type Page } from "@playwright/test";
import type {
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionOperationResponse,
  DataConnectionOperationsResponse,
  DataConnectionRegistryResponse,
  DataConnectionSaveDiscoveredSourceResponse,
  DataConnectionSourceCredentialRotateResponse,
  DataConnectionSourceCredentialsResponse,
  DataConnectionSyncScheduleDrainResponse,
  DataConnectionSyncScheduleResponse,
  DataConnectionSyncSchedulesResponse
} from "../packages/shared/src/data_connection";
import { OFFICIAL_DEMO_PROJECT } from "../packages/shared/src/projects";
import {
  configureFoundryTest,
  openFoundrySection
} from "./foundry-helpers";

const projectId = OFFICIAL_DEMO_PROJECT.projectId;
const projectQuery = `projectId=${encodeURIComponent(projectId)}`;
const restApiSourceTypeId = "rest-api";
const s3SourceTypeId = "amazon-s3";
const matlabSourceTypeId = "matlab-engine";

configureFoundryTest();

async function useEnglishProjectContext(page: Page): Promise<void> {
  await page.addInitScript((selectedProjectId) => {
    window.localStorage.setItem("platform-foundry-locale", "en-US");
    window.localStorage.setItem("platform-foundry-product-rail", "expanded");
    window.localStorage.setItem("platform-foundry-project-context", selectedProjectId);
  }, projectId);
}

async function expectJson<T>(response: APIResponse, label: string): Promise<T> {
  if (!response.ok()) {
    const body = await response.text();
    expect(response.ok(), `${label} failed with HTTP ${response.status()}: ${body}`).toBeTruthy();
  }
  return await response.json() as T;
}

async function platformMutationHeaders(request: APIRequestContext): Promise<Record<string, string>> {
  await expectJson(await request.get("/api/auth/session"), "auth session for CSRF");
  const state = await request.storageState();
  const csrfToken = state.cookies.find((cookie) => cookie.name === "platform_csrf")?.value;
  expect(csrfToken, "cookie-authenticated mutations should have a platform_csrf cookie").toBeTruthy();
  return {
    "X-Platform-CSRF-Token": csrfToken!
  };
}

async function saveDiscoveredSource(
  request: APIRequestContext,
  mutationHeaders: Record<string, string>,
  sourceTypeId: string
): Promise<DataConnectionSaveDiscoveredSourceResponse> {
  const discovered = await expectJson<DataConnectionConnectorDiscoverSourcesResponse>(
    await request.get(`/api/data-connection/discover?sourceTypeId=${encodeURIComponent(sourceTypeId)}&limit=10&${projectQuery}`),
    `Data Connection ${sourceTypeId} source discovery`
  );
  const source = discovered.sources[0];
  expect(source, `Data Connection ${sourceTypeId} discovery should return a source`).toBeTruthy();
  return await expectJson<DataConnectionSaveDiscoveredSourceResponse>(
    await request.post(`/api/data-connection/sources/save-discovered?${projectQuery}`, {
      headers: mutationHeaders,
      data: {
        sourceTypeId,
        objectRef: source!.objectRef,
        name: source!.name,
        type: source!.type,
        ...(source!.path ? { path: source!.path } : {}),
        ...(source!.description ? { description: source!.description } : {}),
        ...(source!.childCount !== undefined ? { childCount: source!.childCount } : {}),
        ...(source!.metadata ? { metadata: source!.metadata } : {})
      }
    }),
    `Data Connection ${sourceTypeId} save discovered source`
  );
}

test("Data Connection schedule, credential, and webhook operations survive authenticated smoke", async ({ page, request }) => {
  test.setTimeout(120_000);

  await useEnglishProjectContext(page);
  await openFoundrySection(page, "dataConnection", { projectId });
  await expect(page.getByRole("heading", { name: "Data Connectors" })).toBeVisible();
  await expect(page.locator(".dc-app")).toBeVisible();
  await expect(page.locator(".dc-home-surface, .dc-workbench")).toBeVisible();

  const mutationHeaders = await platformMutationHeaders(request);
  const savedRestSource = await saveDiscoveredSource(request, mutationHeaders, restApiSourceTypeId);
  const savedS3Source = await saveDiscoveredSource(request, mutationHeaders, s3SourceTypeId);
  expect(savedRestSource.source.sourceId).toBeTruthy();
  expect(savedS3Source.source.sourceId).toBeTruthy();

  const registry = await expectJson<DataConnectionRegistryResponse>(
    await request.get(`/api/data-connection?${projectQuery}`),
    "Data Connection registry"
  );
  expect(registry.sources.length, "registry should expose connector sources").toBeGreaterThan(0);
  expect(registry.syncs.length, "registry should expose sync definitions").toBeGreaterThan(0);
  expect(registry.webhooks.length, "registry should expose webhook definitions").toBeGreaterThan(0);

  const sourceById = new Map(registry.sources.map((source) => [source.id, source]));
  const runnableSync = registry.syncs.find((sync) => {
    const source = sourceById.get(sync.sourceId);
    return source && source.status !== "blocked" && sync.status !== "blocked";
  });
  expect(runnableSync, "smoke needs at least one non-blocked sync").toBeTruthy();

  const scheduleId = `playwright-dc-smoke-${Date.now()}`;
  const dueAt = new Date(Date.now() - 60_000).toISOString();
  const scheduleResponse = await expectJson<DataConnectionSyncScheduleResponse>(
    await request.post(`/api/data-connection/sync-schedules?${projectQuery}`, {
      headers: mutationHeaders,
      data: {
        scheduleId,
        syncId: runnableSync!.id,
        intervalMs: 60_000,
        nextRunAt: dueAt,
        status: "active",
        dryRun: true,
        requestedBy: "playwright-data-connection-smoke"
      }
    }),
    "Data Connection sync schedule upsert"
  );
  expect(scheduleResponse.schedule.scheduleId).toBe(scheduleId);
  expect(scheduleResponse.schedule.status).toBe("active");
  expect(scheduleResponse.schedule.dryRun).toBe(true);

  const drainResponse = await expectJson<DataConnectionSyncScheduleDrainResponse>(
    await request.post(`/api/data-connection/sync-schedules/drain?${projectQuery}`, {
      headers: mutationHeaders,
      data: {
        dryRun: true,
        limit: 25,
        now: new Date().toISOString(),
        requestedBy: "playwright-data-connection-smoke"
      }
    }),
    "Data Connection sync schedule drain"
  );
  const drainedSchedule = drainResponse.schedules.find((schedule) => schedule.scheduleId === scheduleId);
  const drainResult = drainResponse.results.find((result) => result.scheduleId === scheduleId);
  expect(drainResponse.summary.drained, "drain should process at least the smoke schedule").toBeGreaterThanOrEqual(1);
  expect(drainedSchedule, "drain response should return the updated smoke schedule").toBeTruthy();
  expect(drainResult?.status).toBe("completed");
  expect(drainedSchedule?.lastRunAt).toBeTruthy();
  expect(drainedSchedule?.lastRunId).toBeTruthy();
  expect(drainedSchedule?.lastStatus).toBe("completed");

  const scheduleList = await expectJson<DataConnectionSyncSchedulesResponse>(
    await request.get(`/api/data-connection/sync-schedules?limit=100&${projectQuery}`),
    "Data Connection sync schedule list"
  );
  const persistedSchedule = scheduleList.schedules.find((schedule) => schedule.scheduleId === scheduleId);
  expect(persistedSchedule?.lastRunId).toBe(drainedSchedule?.lastRunId);
  expect(persistedSchedule?.nextRunAt).not.toBe(dueAt);

  const credentialsBefore = await expectJson<DataConnectionSourceCredentialsResponse>(
    await request.get(`/api/data-connection/source-credentials?${projectQuery}`),
    "Data Connection source credential list"
  );
  const requiredCredential = credentialsBefore.credentials.find((credential) => credential.required);
  expect(requiredCredential, "registry should expose at least one platform-managed source credential").toBeTruthy();

  const secretValue = `playwright-secret-${Date.now()}`;
  const rotateResponse = await expectJson<DataConnectionSourceCredentialRotateResponse>(
    await request.post(`/api/data-connection/source-credentials/rotate?${projectQuery}`, {
      headers: mutationHeaders,
      data: {
        sourceId: requiredCredential!.sourceId,
        value: secretValue,
        label: "Playwright Data Connection smoke credential",
        rotationIntervalDays: 30,
        requestedBy: "playwright-data-connection-smoke"
      }
    }),
    "Data Connection source credential rotate"
  );
  expect(rotateResponse.credential.sourceId).toBe(requiredCredential!.sourceId);
  expect(rotateResponse.credential.status).toBe("configured");
  expect(JSON.stringify(rotateResponse)).not.toContain(secretValue);

  const credentialsAfter = await expectJson<DataConnectionSourceCredentialsResponse>(
    await request.get(`/api/data-connection/source-credentials?${projectQuery}`),
    "Data Connection source credential list after rotate"
  );
  const persistedCredential = credentialsAfter.credentials.find((credential) => credential.sourceId === requiredCredential!.sourceId);
  expect(persistedCredential?.status).toBe("configured");
  expect(JSON.stringify(persistedCredential)).not.toContain(secretValue);

  const outboundWebhook = registry.webhooks.find((webhook) => webhook.direction === "outbound" && webhook.execution);
  expect(outboundWebhook, "registry should expose an outbound webhook execution policy").toBeTruthy();
  const idempotencyKey = `playwright-dc-smoke-${Date.now()}`;
  const webhookOperation = await expectJson<DataConnectionOperationResponse>(
    await request.post(`/api/data-connection/operations?${projectQuery}`, {
      headers: mutationHeaders,
      data: {
        operationType: "test_webhook",
        targetId: outboundWebhook!.id,
        dryRun: true,
        idempotencyKey,
        payload: {
          eventType: "playwright.data_connection.smoke",
          projectId,
          scheduleId,
          sourceId: requiredCredential!.sourceId
        },
        requestedBy: "playwright-data-connection-smoke"
      }
    }),
    "Data Connection webhook operation"
  );
  expect(webhookOperation.ok).toBe(true);
  expect(webhookOperation.operation.targetKind).toBe("webhook");
  expect(webhookOperation.operation.targetId).toBe(outboundWebhook!.id);
  expect(webhookOperation.operation.status).toBe("completed");
  expect(webhookOperation.operation.webhookDispatch?.dryRun).toBe(true);
  expect(webhookOperation.operation.webhookDispatch?.schemaValidated).toBe(true);
  expect(webhookOperation.operation.webhookDispatch?.payloadBytes).toBeGreaterThan(2);
  expect(webhookOperation.operation.webhookDispatch?.idempotencyKey).toBe(idempotencyKey);

  const operations = await expectJson<DataConnectionOperationsResponse>(
    await request.get(`/api/data-connection/operations?limit=30&${projectQuery}`),
    "Data Connection operation list"
  );
  const persistedOperation = operations.operations.find((operation) => operation.operationId === webhookOperation.operation.operationId);
  expect(persistedOperation?.webhookDispatch?.idempotencyKey).toBe(idempotencyKey);
});

test("Data Connection source catalog exposes MATLAB Engine", async ({ page, request }) => {
  await useEnglishProjectContext(page);

  const registry = await expectJson<DataConnectionRegistryResponse>(
    await request.get(`/api/data-connection?${projectQuery}`),
    "Data Connection registry"
  );
  expect(
    registry.sourceTypes?.some((sourceType) => sourceType.id === matlabSourceTypeId),
    "registry should expose the MATLAB Engine source type"
  ).toBeTruthy();

  await openFoundrySection(page, "dataConnection", { projectId });
  await expect(page.locator(".dc-app")).toBeVisible();
  await page.locator(".dc-new-source-action").click();
  await expect(page.locator(".dc-source-catalog-surface")).toBeVisible();

  const search = page.getByPlaceholder("Search for source...");
  await search.fill("matlab workspace");

  const matlabCard = page.locator(".dc-source-type-card.source-type-matlab-engine");
  await expect(matlabCard).toBeVisible();
  await expect(matlabCard).toContainText("MATLAB Engine");
  await expect(matlabCard).toContainText("Workspace variables");
  await expect(matlabCard).toContainText("Controlled computations");
  await expect(matlabCard.locator("img.dc-connector-logo-img")).toHaveAttribute("src", "/assets/data-connection/matlab.png");

  await matlabCard.click();
  const wizardHero = page.locator(".dc-source-wizard-hero");
  await expect(wizardHero).toBeVisible();
  await expect(wizardHero).toContainText("Creating a New Source");
  await expect(wizardHero.locator("img.dc-connector-logo-img")).toHaveAttribute("src", "/assets/data-connection/matlab.png");
});
