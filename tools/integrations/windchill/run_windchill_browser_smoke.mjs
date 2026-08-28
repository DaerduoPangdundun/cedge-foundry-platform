#!/usr/bin/env node

import { spawn } from "node:child_process";
import { isIP } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import {
  assert,
  compactTimestamp,
  displayValue,
  envList,
  freePort,
  normalizeApiRoot,
  normalizeBaseUrl,
  odataStringLiteral,
  pushOutput,
  unique,
  waitForJson,
  waitForText
} from "./run_windchill_browser_smoke_runtime.mjs";

const scriptPath = fileURLToPath(import.meta.url);
const root = dirname(dirname(dirname(dirname(scriptPath))));
const foundryWebCwd = join(root, "apps", "foundry-web");
const tsxRequire = join(root, "node_modules", "tsx", "dist", "preflight.cjs");
const tsxLoader = `file:///${join(root, "node_modules", "tsx", "dist", "loader.mjs").replace(/\\/g, "/")}`;
const viteBin = join(root, "node_modules", "vite", "bin", "vite.js");

const windchillBaseUrl = normalizeBaseUrl(requiredEnvironment("WINDCHILL_BASE_URL", "PLATFORM_WINDCHILL_SOURCE_BASE_URL"));
const windchillUsername = requiredEnvironment("WINDCHILL_USERNAME", "PLATFORM_WINDCHILL_SOURCE_USERNAME");
const windchillPassword = requiredEnvironment("WINDCHILL_PASSWORD", "PLATFORM_WINDCHILL_SOURCE_PASSWORD");
const windchillWrsApiRoot = normalizeApiRoot(process.env.WINDCHILL_WRS_API_ROOT ?? process.env.PLATFORM_WINDCHILL_WRS_API_ROOT ?? "/Windchill/servlet/odata");
const platformUsername = process.env.PLATFORM_SMOKE_USERNAME ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME ?? "admin";
const platformPassword = requiredEnvironment("PLATFORM_SMOKE_PASSWORD", "PLATFORM_AUTH_DEV_ADMIN_PASSWORD");
const projectId = requiredProjectId();
const realWritePreflightMode = process.env.WINDCHILL_BROWSER_REAL_WRITE_ENABLED === "true";
const validationFailureMode = process.env.WINDCHILL_BROWSER_VALIDATION_FAILURE_ENABLED === "true";
const successWriteMode = process.env.WINDCHILL_BROWSER_SUCCESS_WRITE_ENABLED === "true";
const sourceId = "source-windchill-wrs-core";
const sourceTypeId = "windchill-wrs";
const partsObjectRef = process.env.WINDCHILL_BROWSER_PREVIEW_OBJECT_REF ?? "entityset:ProdMgmt/Parts";
const partsObjectSearch = process.env.WINDCHILL_BROWSER_PREVIEW_SEARCH ?? "Parts";
const syncIds = envList("WINDCHILL_SMOKE_SYNC_IDS");
const selectedSyncIds = syncIds.length ? syncIds : [
  "sync-windchill-parts-bom",
  "sync-windchill-documents-content",
  "sync-windchill-cad-relationships",
  "sync-windchill-change-traceability"
];

const result = {
  ok: false,
  kind: "windchill_browser_smoke",
  generatedAt: new Date().toISOString(),
  windchillBaseUrl,
  windchillWrsApiRoot,
  windchillUsername,
  projectId,
  sourceId,
  sourceTypeId,
  previewObjectRef: partsObjectRef,
  syncIds: selectedSyncIds,
  realWritePreflightMode,
  validationFailureMode,
  successWriteMode,
  checks: {}
};

const children = [];
let browser;

try {
  if (successWriteMode && (realWritePreflightMode || validationFailureMode)) {
    throw new Error("WINDCHILL_BROWSER_SUCCESS_WRITE_ENABLED must run without WINDCHILL_BROWSER_REAL_WRITE_ENABLED or WINDCHILL_BROWSER_VALIDATION_FAILURE_ENABLED.");
  }
  const apiPort = await freePort(Number(process.env.PLATFORM_API_PORT) || 8812);
  const webPort = await freePort(Number(process.env.PLAYWRIGHT_FOUNDRY_PORT) || 5176);
  const apiBaseUrl = `http://127.0.0.1:${apiPort}`;
  const webBaseUrl = `http://127.0.0.1:${webPort}`;
  result.apiBaseUrl = apiBaseUrl;
  result.webBaseUrl = webBaseUrl;

  const api = startNodeService({
    name: "platform-api",
    cwd: root,
    script: "apps/api/src/server.ts",
    env: {
      PLATFORM_API_PORT: String(apiPort),
      PLATFORM_API_HOST: "127.0.0.1",
      PLATFORM_PERSISTENCE_MODE: "memory",
      PLATFORM_PRESET_ID: "foundry-platform",
      PLATFORM_STORAGE_ROOT: join(root, ".tmp", "windchill-browser-smoke"),
      PLATFORM_PLUGIN_REGISTRY_PATH: join(root, "docs", "connectors", "windchill", "platform-plugin-registry.example.json"),
      PLATFORM_AUTH_DEV_ADMIN_USERNAME: platformUsername,
      PLATFORM_AUTH_DEV_ADMIN_PASSWORD: platformPassword,
      PLATFORM_AUTH_DEV_ADMIN_BYPASS: "true",
      PLATFORM_REQUIRE_SAVED_OBJECT_SET_TARGETS: "false",
      WINDCHILL_PROJECT_IDS: projectId,
      WINDCHILL_BASE_URL: windchillBaseUrl,
      WINDCHILL_USERNAME: windchillUsername,
      WINDCHILL_PASSWORD: windchillPassword,
      WINDCHILL_WRS_API_ROOT: windchillWrsApiRoot,
      PLATFORM_WINDCHILL_SOURCE_EGRESS_POLICY_ID: "windchill-browser-direct",
      DATA_CONNECTION_NETWORK_EGRESS_POLICIES_JSON: directEgressPolicyJson(windchillBaseUrl, "windchill-browser-direct"),
      ...(realWritePreflightMode || validationFailureMode || successWriteMode ? { WINDCHILL_REAL_WRITE_ENABLED: "true" } : {})
    }
  });
  children.push(api);
  await waitForJson(`${apiBaseUrl}/api/v1/auth/status`, 60000);

  const web = startCommandService({
    name: "foundry-web",
    cwd: foundryWebCwd,
    command: process.execPath,
    args: [viteBin, "--host", "127.0.0.1", "--port", String(webPort)],
    env: {
      FOUNDRY_API_PROXY_TARGET: apiBaseUrl,
      PLATFORM_FOUNDRY_API_PROXY_TARGET: apiBaseUrl
    }
  });
  children.push(web);
  await waitForText(`${webBaseUrl}/`, 60000, "html");

  const platform = createPlatformClient(apiBaseUrl);
  await platform.login();
  result.checks.platformLogin = { ok: true, user: platformUsername };

  const plugins = await platform.get("/api/v1/runtime/plugins");
  const catalog = await platform.get(withProject("/api/v1/data-connection"));
  const actionRegistry = await platform.get(withProject("/api/v1/action-types"));
  const createPartValidation = await platform.post(withProject("/api/v1/action-types/create_part/validate"), {
    operation: "create_part",
    parameters: {
      partNumber: "WCAI-BROWSER-SMOKE-PART"
    },
    phase: "proposal"
  });
  const discovered = await platform.get(withProject(`/api/v1/data-connection/discover?sourceTypeId=${encodeURIComponent(sourceTypeId)}&limit=50`));
  const objectSchema = await platform.get(withProject(`/api/v1/data-connection/connector-objects/${encodeURIComponent(partsObjectRef)}/schema?sourceTypeId=${encodeURIComponent(sourceTypeId)}`));
  const objectPreview = await platform.post(withProject(`/api/v1/data-connection/connector-objects/${encodeURIComponent(partsObjectRef)}/preview?sourceTypeId=${encodeURIComponent(sourceTypeId)}`), {
    limit: 5
  });
  assert(objectPreview.rows?.length > 0, `Windchill object preview for ${partsObjectRef} returned no rows`);
  const expectedPreviewPartNumber = windchillPreviewPartNumber(objectPreview.rows?.[0]);
  assert(expectedPreviewPartNumber, "Windchill object preview did not expose a part number in the first row.");
  assert(plugins.registry?.loadedPluginIds?.includes("windchill-connector"), "Windchill plugin was not loaded by the platform registry");
  assert(catalog.sources?.some((source) => source.id === sourceId), "Windchill source was not visible in Data Connection catalog");
  const actionIds = (actionRegistry.actionTypes ?? []).map((action) => action.id);
  for (const actionId of ["create_part", "update_document", "update_bom"]) {
    assert(actionIds.includes(actionId), `Windchill action registry did not include ${actionId}`);
  }
  assert(createPartValidation.ok === false, "Windchill create_part validation should block missing required parameters");
  assert(createPartValidation.missingParameters?.includes("name"), "Windchill create_part validation did not require name");
  assert(createPartValidation.missingParameters?.includes("contextId"), "Windchill create_part validation did not require contextId");
  const proposalCreate = await platform.post(withProject("/api/v1/proposals"), {
    question: "Create a governed Windchill part proposal for browser smoke",
    operation: "create_part",
    target: "WindchillPart WCAI-BROWSER-SMOKE-PART",
    rationale: "Browser smoke proves proposal-only Windchill write governance without external mutation.",
    parameters: {
      partNumber: "WCAI-BROWSER-SMOKE-PART",
      name: "Browser smoke proposal part",
      contextId: "Demo Product",
      traceCode: "WINDCHILL-BROWSER-SMOKE"
    }
  });
  assert(proposalCreate.proposal?.status === "draft", "Windchill proposal was not created as a draft");
  assert(proposalCreate.proposal?.actionTypeId === "create_part", "Windchill proposal was not bound to create_part");
  const proposalId = proposalCreate.proposal.proposalId;
  const proposalList = await platform.get(withProject("/api/v1/proposals?limit=20"));
  assert(proposalList.proposals?.some((proposal) => proposal.proposalId === proposalId), "Windchill proposal was not listable");
  const proposalApproval = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/approve`), {
    approvalSecret: "browser-smoke",
    comment: "Approved by Windchill browser smoke"
  });
  assert(proposalApproval.proposal?.status === "approved", "Windchill proposal approval did not move to approved");
  const proposalDryRun = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/dry-run`), {});
  assert(proposalDryRun.ok === true, "Windchill proposal dry-run failed");
  assert(proposalDryRun.steps?.some((step) => step.blocked === true), "Windchill proposal dry-run did not stay blocked from mutation");
  assert(/Executor readiness checks passed/i.test(proposalDryRun.validation?.summary ?? ""), "Windchill proposal dry-run did not report executor readiness checks");
  assert(proposalDryRun.steps?.some((step) => (step.notes ?? []).some((note) => /ActionType requires approval/i.test(note))), "Windchill proposal dry-run did not include approval readiness notes");
  let proposalExecute = null;
  let executionOutbox = null;
  let outboxDrain = null;
  let drainedOutbox = null;
  if (!realWritePreflightMode && !validationFailureMode && !successWriteMode) {
    proposalExecute = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/execute`), {
      approvalSecret: "browser-smoke",
      confirmRealWrite: true
    });
    assert(proposalExecute.ok === false, "Windchill proposal execution should remain blocked");
    assert(proposalExecute.executed === false, "Windchill proposal execution reported an external mutation");
    assert(proposalExecute.realWriteEnabled === false, "Windchill proposal real-write flag should remain false in smoke");
    assert(proposalExecute.result?.outbox?.status === "waiting_enablement", `Windchill proposal execution did not record a waiting enablement outbox: ${proposalExecute.result?.outbox?.status}`);
    assert(proposalExecute.result?.outbox?.executorAttached === true, "Windchill proposal execution did not attach the dry-run executor");
    assert(proposalExecute.result?.executorDryRun?.executorName === "windchill-governed-write-executor-v0", "Windchill executor dry-run contract was not returned");
    assert(proposalExecute.result?.executorDryRun?.mutationSubmitted === false, "Windchill executor dry-run reported a mutation submission");
    const proposalOutbox = await platform.get(withProject("/api/v1/proposals/execution-outbox?limit=20"));
    executionOutbox = (proposalOutbox.outbox ?? []).find((outbox) => outbox.outboxId === proposalExecute.result?.outbox?.outboxId);
    assert(executionOutbox?.status === "waiting_enablement", `Windchill execution outbox was not listable: ${executionOutbox?.status}`);
    outboxDrain = await platform.post(withProject("/api/v1/proposals/execution-outbox/drain"), {
      limit: 20,
      force: true
    });
    drainedOutbox = (outboxDrain.outbox ?? []).find((outbox) => outbox.outboxId === proposalExecute.result?.outbox?.outboxId);
    assert(outboxDrain.summary?.processed === 0, `Windchill disabled executor outbox should not drain: ${outboxDrain.summary?.processed}`);
    assert(!drainedOutbox, "Windchill disabled executor outbox should not be returned as drained");
  }
  const staleRetryEvidence = realWritePreflightMode
    ? await createStaleVersionRetryEvidence(platform)
    : null;
  const bomStaleRetryEvidence = realWritePreflightMode
    ? await createBomStaleVersionRetryEvidence(platform, expectedPreviewPartNumber)
    : null;
  const validationFailureEvidence = validationFailureMode
    ? await createValidationFailureEvidence(platform)
    : null;
  const bomUsageMissingEvidence = validationFailureMode
    ? await createBomUsageMissingEvidence(platform, expectedPreviewPartNumber)
    : null;
  const successWriteEvidence = successWriteMode
    ? await createBrowserSuccessWriteEvidence(platform)
    : null;
  assert(discovered.sources?.some((source) => source.objectRef === partsObjectRef), `Windchill discovery did not include ${partsObjectRef}`);
  result.checks.apiCatalog = {
    ok: true,
    loadedPlugins: plugins.registry?.loadedPluginIds ?? [],
    sourceIds: (catalog.sources ?? []).map((source) => source.id),
    actionIds,
    createPartValidation: {
      ok: createPartValidation.ok,
      missingParameters: createPartValidation.missingParameters ?? [],
      warnings: createPartValidation.warnings ?? []
    },
    proposal: {
      proposalId,
      status: proposalApproval.proposal?.status,
      dryRunOk: proposalDryRun.ok,
      dryRunSummary: proposalDryRun.validation?.summary,
      executeOk: proposalExecute?.ok ?? null,
      executed: proposalExecute?.executed ?? null,
      realWriteEnabled: proposalExecute?.realWriteEnabled ?? (realWritePreflightMode || validationFailureMode),
      executeBlockedReason: proposalExecute?.blockedReason ?? null,
      outbox: proposalExecute?.result?.outbox ?? null,
      executorDryRun: proposalExecute?.result?.executorDryRun ?? null,
      listedOutboxStatus: executionOutbox?.status,
      drainSummary: outboxDrain?.summary ?? null,
      drainedOutbox: drainedOutbox ?? null
    },
    staleRetryEvidence,
    bomStaleRetryEvidence,
    validationFailureEvidence,
    bomUsageMissingEvidence,
    successWriteEvidence,
    discoveredCount: discovered.sources?.length ?? 0,
    previewFieldCount: objectPreview.fields?.length ?? 0,
    previewRowCount: objectPreview.rows?.length ?? 0,
    previewFirstRow: objectPreview.rows?.[0] ?? null,
    expectedPreviewPartNumber,
    schemaFieldCount: objectSchema.fields?.length ?? 0
  };

  browser = await chromium.launch({ headless: process.env.WINDCHILL_BROWSER_HEADLESS !== "false" });
  const context = await browser.newContext({
    baseURL: webBaseUrl,
    viewport: { width: 1440, height: 900 }
  });
  await loginBrowserContext(context, webBaseUrl);
  const page = await context.newPage();
  await page.addInitScript(({ initProjectId, initSourceId }) => {
    window.localStorage.setItem("platform-foundry-locale", "en-US");
    window.localStorage.setItem("platform-foundry-project-context", initProjectId);
    window.localStorage.setItem(`platform-foundry-data-connection-recents:${initProjectId}`, JSON.stringify([initSourceId]));
    window.localStorage.setItem("platform-foundry-data-connection-recents:global", JSON.stringify([initSourceId]));
  }, { initProjectId: projectId, initSourceId: sourceId });

  await page.goto("/foundry/?section=dataConnection", { waitUntil: "domcontentloaded" });
  await page.locator(".dc-app").waitFor({ state: "visible", timeout: 30000 });
  const sourceButton = page.getByRole("button", { name: /Windchill WRS\/OData/i }).first();
  await sourceButton.waitFor({ state: "visible", timeout: 30000 });
  await sourceButton.click();
  await page.getByRole("button", { name: "Explore source" }).click();
  await page.getByPlaceholder("Filter files...").fill(partsObjectSearch);
  await page.getByText(partsObjectRef).waitFor({ state: "visible", timeout: 30000 });
  await page.locator(".dc-explore-resource-name", { hasText: /^Parts$/ }).first().click();
  await page.getByLabel("Previewing source").waitFor({ state: "visible", timeout: 30000 });
  await page.getByLabel("Previewing source").getByText(partsObjectRef).first().waitFor({ state: "visible", timeout: 30000 });
  await page.getByLabel("Previewing source").getByText(expectedPreviewPartNumber).waitFor({ state: "visible", timeout: 30000 });
  const browserPreviewText = await page.getByLabel("Previewing source").innerText();
  assert(browserPreviewText.includes(expectedPreviewPartNumber), "Windchill Source Live preview did not render the live preview part number.");
  await page.getByRole("button", { name: "Logs" }).click();
  await page.getByLabel("Governed proposals").waitFor({ state: "visible", timeout: 30000 });
  await page.getByLabel("Governed proposals").getByText(proposalId).waitFor({ state: "visible", timeout: 30000 });
  let browserOutboxDrainEvidence = null;
  if (!realWritePreflightMode && !validationFailureMode && !successWriteMode) {
    await page.getByLabel("Governed proposals").getByRole("button", { name: "Drain" }).click();
    const browserDrainText = "Outbox drain: 0 executed, 0 failed, 0 rescheduled";
    await page.getByLabel("Governed proposals").getByText(browserDrainText).waitFor({ state: "visible", timeout: 30000 });
    browserOutboxDrainEvidence = {
      clicked: true,
      summaryText: browserDrainText
    };
  }
  if (staleRetryEvidence) {
    await retryStaleOutboxFromBrowser(page, platform, staleRetryEvidence, "Browser smoke confirmed stale document preflight did not submit mutation.");
  }
  if (bomStaleRetryEvidence) {
    await retryStaleOutboxFromBrowser(page, platform, bomStaleRetryEvidence, "Browser smoke confirmed stale BOM parent preflight did not submit mutation.");
  }
  if (validationFailureEvidence) {
    await retrySubmittedFailureWithExternalReviewFromBrowser(page, platform, validationFailureEvidence, {
      failureText: "Failure windchill_validation_error",
      guidanceText: "Fix the proposal payload or target binding before retrying.",
      reason: "Browser smoke confirmed Windchill audit trail before retry."
    });
  }
  if (bomUsageMissingEvidence) {
    await retrySubmittedFailureWithExternalReviewFromBrowser(page, platform, bomUsageMissingEvidence, {
      failureText: "Failure windchill_bom_usage_missing",
      guidanceText: "Inspect the parent BOM structure and confirm whether the child usage still exists.",
      reason: "Browser smoke confirmed BOM usage missing after Windchill review."
    });
  }
  if (successWriteEvidence) {
    await page.getByLabel("Governed proposals").getByText(successWriteEvidence.proposalId).waitFor({ state: "visible", timeout: 30000 });
    await page.getByLabel("Governed proposals").getByText("Outbox waiting_executor").waitFor({ state: "visible", timeout: 30000 });
    await page.getByLabel("Governed proposals").getByRole("button", { name: "Drain" }).click();
    const successDrainText = "Outbox drain: 1 executed, 0 failed, 0 rescheduled";
    await page.getByLabel("Governed proposals").getByText(successDrainText).waitFor({ state: "visible", timeout: 30000 });
    const executed = await platform.get(withProject("/api/v1/proposals/execution-outbox?limit=20"));
    const executedOutbox = (executed.outbox ?? []).find((outbox) => outbox.outboxId === successWriteEvidence.outboxId);
    assert(executedOutbox?.status === "executed", `Browser success write drain did not execute outbox: ${executedOutbox?.status}`);
    assert(executedOutbox.executorExecution?.mutationSubmitted === true, "Browser success write drain did not submit a mutation.");
    assert(executedOutbox.executorExecution?.mutationAudit?.outcome === "succeeded", `Browser success write mutation outcome was ${executedOutbox.executorExecution?.mutationAudit?.outcome}`);
    const createdPart = await windchillPartRecord(successWriteEvidence.partNumber);
    assert(createdPart?.Number === successWriteEvidence.partNumber, `Browser success write readback did not find ${successWriteEvidence.partNumber}.`);
    successWriteEvidence.browserDrainStatus = executedOutbox.status;
    successWriteEvidence.browserDrainSummaryText = successDrainText;
    successWriteEvidence.browserMutationSubmitted = executedOutbox.executorExecution?.mutationSubmitted;
    successWriteEvidence.browserMutationOutcome = executedOutbox.executorExecution?.mutationAudit?.outcome;
    successWriteEvidence.readback = {
      id: createdPart.ID,
      number: createdPart.Number,
      name: createdPart.Name,
      state: displayValue(createdPart.State),
      version: createdPart.Version
    };
  }
  const governedProposalReviewText = await page.getByLabel("Governed proposals").innerText();
  assert(/Create Windchill part proposal/i.test(governedProposalReviewText), "Windchill governed proposal review did not render the proposal title");
  result.checks.browserSourceLive = {
    ok: true,
    pageUrl: page.url(),
    previewObjectRef: partsObjectRef,
    previewTextSample: browserPreviewText.slice(0, 500),
    governedProposalReview: {
      proposalId,
      browserOutboxDrainEvidence,
      staleRetryEvidence,
      bomStaleRetryEvidence,
      validationFailureEvidence,
      bomUsageMissingEvidence,
      successWriteEvidence,
      textSample: governedProposalReviewText.slice(0, 500)
    }
  };

  const plan = await platform.post(withProject("/api/v1/data-connection/syncs/plan"), {
    dryRun: true,
    syncIds: selectedSyncIds,
    objectRefs: [sourceId]
  });
  assert(plan.ok === true, "Windchill sync plan failed after browser Source Live preview");
  const run = await platform.post(withProject("/api/v1/data-connection/syncs/run"), {
    dryRun: true,
    syncIds: selectedSyncIds
  });
  assert(run.summary?.completed === selectedSyncIds.length, `Windchill sync completed ${run.summary?.completed ?? 0}/${selectedSyncIds.length}`);
  assert(run.summary?.blocked === 0, `Windchill sync reported ${run.summary?.blocked ?? 0} blocked runs`);
  result.checks.syncRun = {
    ok: true,
    completed: run.summary?.completed ?? 0,
    blocked: run.summary?.blocked ?? 0,
    runs: (run.runs ?? []).map((item) => ({
      syncId: item.syncId,
      status: item.status,
      rows: item.rows,
      blockers: item.blockers ?? []
    }))
  };

  const partsObjects = await platform.get(withProject(`/api/v1/objects?objectTypeId=WindchillPart&q=${encodeURIComponent(expectedPreviewPartNumber)}&limit=5`));
  const docsObjects = await platform.get(withProject("/api/v1/objects?objectTypeId=WindchillDocument&q=CREO&limit=5"));
  const cadObjects = await platform.get(withProject("/api/v1/objects?objectTypeId=WindchillCadDocument&q=ECAD&limit=5"));
  const savedObjectSetDocumentDescription = `Browser smoke saved ObjectSet live update ${compactTimestamp(new Date().toISOString())}`;
  const savedObjectSetProposalEvidence = await createSavedObjectSetProposalEvidence(platform, {
    descriptionValue: savedObjectSetDocumentDescription,
    execute: successWriteMode
      ? "enabled"
      : (!realWritePreflightMode && !validationFailureMode ? "disabled" : false)
  });
  if (successWriteMode) {
    await ensureGovernedProposalPanel(page);
    await page.getByLabel("Governed proposals").getByRole("button", { name: "Refresh" }).click();
    await page.getByLabel("Governed proposals").getByText(savedObjectSetProposalEvidence.proposalId).waitFor({ state: "visible", timeout: 30000 });
    await page.getByLabel("Governed proposals").getByText("Outbox waiting_executor").waitFor({ state: "visible", timeout: 30000 });
    const documentDrainResponsePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && response.url().includes("/api/v1/proposals/execution-outbox/drain"),
      { timeout: 30000 }
    );
    await page.getByLabel("Governed proposals").getByRole("button", { name: "Drain" }).click();
    const documentDrainResponse = await documentDrainResponsePromise;
    assert(documentDrainResponse.ok(), `Saved ObjectSet document UI drain failed with HTTP ${documentDrainResponse.status()}`);
    const documentDrainBody = await documentDrainResponse.json();
    const documentDrainText = "Outbox drain: 1 executed, 0 failed, 0 rescheduled";
    await page.getByLabel("Governed proposals").getByText(documentDrainText).waitFor({ state: "visible", timeout: 30000 });
    const documentOutbox = (documentDrainBody.outbox ?? []).find((outbox) => outbox.outboxId === savedObjectSetProposalEvidence.outboxId);
    assert(documentOutbox?.status === "executed", `Saved ObjectSet document UI drain did not execute outbox: ${documentOutbox?.status}`);
    assert(documentOutbox.executorExecution?.mutationSubmitted === true, "Saved ObjectSet document UI drain did not submit a mutation.");
    assert(documentOutbox.executorExecution?.mutationAudit?.outcome === "succeeded", `Saved ObjectSet document mutation outcome was ${documentOutbox.executorExecution?.mutationAudit?.outcome}`);
    const documentReadback = await windchillDocumentRecord(savedObjectSetProposalEvidence.objectNumber);
    assert(documentReadback?.Description === savedObjectSetDocumentDescription, `Saved ObjectSet document readback did not match updated Description for ${savedObjectSetProposalEvidence.objectNumber}.`);
    savedObjectSetProposalEvidence.browserDrainStatus = documentOutbox.status;
    savedObjectSetProposalEvidence.browserDrainSummaryText = documentDrainText;
    savedObjectSetProposalEvidence.browserMutationSubmitted = documentOutbox.executorExecution?.mutationSubmitted;
    savedObjectSetProposalEvidence.browserMutationOutcome = documentOutbox.executorExecution?.mutationAudit?.outcome;
    savedObjectSetProposalEvidence.readback = {
      id: documentReadback.ID,
      number: documentReadback.Number,
      description: documentReadback.Description ?? null,
      state: displayValue(documentReadback.State),
      version: documentReadback.Version
    };
    result.checks.browserBomAddUse = await createBrowserBomAddUseEvidence(platform, page, successWriteEvidence, {
      fallbackParentNumber: expectedPreviewPartNumber
    });
  }
  result.checks.objectReadback = {
    ok: true,
    partsQuery: expectedPreviewPartNumber,
    parts: objectReadbackSummary(partsObjects),
    documents: objectReadbackSummary(docsObjects),
    cadDocuments: objectReadbackSummary(cadObjects)
  };
  result.checks.savedObjectSetProposal = savedObjectSetProposalEvidence;
  assert(result.checks.objectReadback.parts.total > 0, "WindchillPart object readback returned no records");
  assert(result.checks.objectReadback.documents.total > 0, "WindchillDocument object readback returned no records");
  assert(result.checks.objectReadback.cadDocuments.total > 0, "WindchillCadDocument object readback returned no records");

  result.ok = true;
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  result.error = error instanceof Error ? error.message : String(error);
  result.childLogs = Object.fromEntries(children.map((child) => [child.name, child.output()]));
  console.error(JSON.stringify(result, null, 2));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => undefined);
  for (const child of children.reverse()) {
    child.stop();
  }
}

async function ensureGovernedProposalPanel(page) {
  await page.waitForLoadState("domcontentloaded").catch(() => undefined);
  const panel = page.getByLabel("Governed proposals");
  if (await panel.isVisible().catch(() => false)) return;
  const logsButton = page.getByRole("button", { name: "Logs" });
  if (await logsButton.isVisible().catch(() => false)) {
    await logsButton.click();
  }
  await panel.waitFor({ state: "visible", timeout: 30000 });
}

async function createBrowserBomAddUseEvidence(platform, page, parentEvidence, options = {}) {
  const stamp = compactTimestamp(new Date().toISOString());
  const childNumber = process.env.WINDCHILL_BROWSER_SUCCESS_BOM_CHILD_NUMBER?.trim() || `WCAI-BROWSER-CHILD-${stamp}`;
  const parentNumber = parentEvidence.partNumber;
  const childEvidence = await createBrowserCreatePartOutbox(platform, {
    partNumber: childNumber,
    name: `WCAI browser BOM child ${stamp}`,
    traceCode: `WINDCHILL-BROWSER-BOM-CHILD-${stamp}`
  });
  await drainSingleOutboxInBrowser(page, childEvidence.proposalId, childEvidence.outboxId, "Browser BOM child");
  const childReadback = await windchillPartRecord(childNumber);
  assert(childReadback?.Number === childNumber, `Browser BOM child readback did not find ${childNumber}.`);

  const parentObjectSet = await saveWindchillPartObjectSet(platform, parentNumber, options.fallbackParentNumber);
  const bomProposal = await platform.post(withProject("/api/v1/proposals"), {
    question: `Add browser-smoke BOM usage ${parentNumber} -> ${childNumber}`,
    operation: "update_bom",
    savedObjectSetId: parentObjectSet.savedObjectSetId,
    rationale: "Browser smoke proves saved ObjectSet parent binding reaches governed Windchill BOM add_use execution.",
    parameters: {
      childNumber,
      bomAction: "add_use",
      quantity: 2,
      unit: "ea",
      findNumber: "B900",
      lineNumber: 900,
      traceCode: `WINDCHILL-BROWSER-BOM-ADD-${stamp}`
    }
  });
  const proposalId = bomProposal.proposal?.proposalId;
  assert(proposalId, "Browser BOM add_use proposal did not return proposalId.");
  assert(bomProposal.proposal?.executionTarget?.kind === "saved_object_set", "Browser BOM add_use proposal did not retain saved ObjectSet target.");
  await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/approve`), {
    approvalSecret: "browser-smoke",
    comment: "Approved browser BOM add_use by Windchill browser smoke."
  });
  const dryRun = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/dry-run`), {});
  assert(dryRun.ok === true, `Browser BOM add_use dry-run failed: ${dryRun.blockedReason ?? "unknown"}`);
  const execute = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/execute`), {
    approvalSecret: "browser-smoke",
    confirmRealWrite: true
  });
  assert(execute.result?.outbox?.status === "waiting_executor", `Browser BOM add_use expected waiting_executor, got ${execute.result?.outbox?.status}`);
  assert(execute.result?.executorDryRun?.preflight?.objectNumber === parentObjectSet.objectNumber, "Browser BOM add_use preflight did not use saved parent number.");
  assert(execute.result?.executorDryRun?.preflight?.expectedVersion === parentObjectSet.version, "Browser BOM add_use preflight did not use saved parent version.");

  const outboxId = execute.result.outbox.outboxId;
  const drained = await drainSingleOutboxInBrowser(page, proposalId, outboxId, "Browser BOM add_use");
  const addedUseEvidence = await findWindchillBomUse(parentObjectSet.objectNumber, childNumber);
  const parentAfterAdd = addedUseEvidence.parent;
  const addedUse = addedUseEvidence.use;
  assert(addedUse, `Browser BOM add_use WRS readback did not find child ${childNumber}.`);
  const updateEvidence = await createBrowserBomUpdateQuantityEvidence(platform, page, {
    parentNumber: parentObjectSet.objectNumber,
    childNumber,
    expectedVersion: parentAfterAdd.Version,
    expectedState: displayValue(parentAfterAdd.State),
    stamp
  });
  const removeEvidence = await createBrowserBomRemoveUseEvidence(platform, page, {
    parentNumber: parentObjectSet.objectNumber,
    childNumber,
    expectedVersion: updateEvidence.readback.parentVersion,
    expectedState: updateEvidence.readback.parentState,
    stamp
  });
  return {
    ok: true,
    requestedParentNumber: parentNumber,
    parentNumber: parentObjectSet.objectNumber,
    childNumber,
    savedObjectSetId: parentObjectSet.savedObjectSetId,
    proposalId,
    outboxId,
    dryRunOk: dryRun.ok,
    browserDrainStatus: drained.status,
    browserMutationSubmitted: drained.executorExecution?.mutationSubmitted,
    browserMutationOutcome: drained.executorExecution?.mutationAudit?.outcome,
    preflight: drained.executorExecution?.preflight,
    readback: {
      parentId: parentAfterAdd.ID,
      parentVersion: parentAfterAdd.Version,
      childNumber: addedUse.Uses?.Number,
      quantity: addedUse.Quantity ?? addedUse.quantity ?? null,
      findNumber: addedUse.FindNumber ?? null,
      usageLinkId: addedUse.ID ?? null
    },
    update: updateEvidence,
    remove: removeEvidence
  };
}

async function createBrowserBomUpdateQuantityEvidence(platform, page, options) {
  assert(options.expectedVersion, `Browser BOM update_quantity expected a live parent Version for ${options.parentNumber}.`);
  const updateProposal = await platform.post(withProject("/api/v1/proposals"), {
    question: `Update browser-smoke BOM quantity ${options.parentNumber} -> ${options.childNumber}`,
    operation: "update_bom",
    target: `WindchillPart ${options.parentNumber}`,
    rationale: "Browser smoke proves governed Windchill BOM usage quantity update from Source Live.",
    parameters: {
      parentNumber: options.parentNumber,
      childNumber: options.childNumber,
      expectedVersion: options.expectedVersion,
      expectedState: options.expectedState,
      bomAction: "update_quantity",
      quantity: 5,
      unit: "ea",
      findNumber: "B905",
      lineNumber: 905,
      traceCode: `WINDCHILL-BROWSER-BOM-UPDATE-${options.stamp}`
    }
  });
  const proposalId = updateProposal.proposal?.proposalId;
  assert(proposalId, "Browser BOM update_quantity proposal did not return proposalId.");
  await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/approve`), {
    approvalSecret: "browser-smoke",
    comment: "Approved browser BOM update_quantity by Windchill browser smoke."
  });
  const dryRun = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/dry-run`), {});
  assert(dryRun.ok === true, `Browser BOM update_quantity dry-run failed: ${dryRun.blockedReason ?? "unknown"}`);
  const execute = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/execute`), {
    approvalSecret: "browser-smoke",
    confirmRealWrite: true
  });
  assert(execute.result?.outbox?.status === "waiting_executor", `Browser BOM update_quantity expected waiting_executor, got ${execute.result?.outbox?.status}`);
  assert(execute.result?.executorDryRun?.preflight?.objectNumber === options.parentNumber, "Browser BOM update_quantity preflight did not use the expected parent number.");
  assert(execute.result?.executorDryRun?.preflight?.expectedVersion === options.expectedVersion, "Browser BOM update_quantity preflight did not use the post-add parent version.");

  const outboxId = execute.result.outbox.outboxId;
  const drained = await drainSingleOutboxInBrowser(page, proposalId, outboxId, "Browser BOM update_quantity");
  const updatedUseEvidence = await findLatestWindchillBomUse(options.parentNumber, options.childNumber);
  const parentAfterUpdate = updatedUseEvidence.parent;
  const updatedUse = updatedUseEvidence.use;
  assert(updatedUse, `Browser BOM update_quantity WRS readback did not find child ${options.childNumber}.`);
  assert(Number(updatedUse.Quantity ?? updatedUse.quantity) === 5, `Browser BOM update_quantity readback quantity was ${updatedUse.Quantity ?? updatedUse.quantity}.`);
  return {
    ok: true,
    proposalId,
    outboxId,
    dryRunOk: dryRun.ok,
    browserDrainStatus: drained.status,
    browserMutationSubmitted: drained.executorExecution?.mutationSubmitted,
    browserMutationOutcome: drained.executorExecution?.mutationAudit?.outcome,
    preflight: drained.executorExecution?.preflight,
    readback: {
      parentId: parentAfterUpdate.ID,
      parentVersion: parentAfterUpdate.Version,
      parentState: displayValue(parentAfterUpdate.State),
      childNumber: updatedUse.Uses?.Number,
      quantity: updatedUse.Quantity ?? updatedUse.quantity ?? null,
      findNumber: updatedUse.FindNumber ?? null,
      usageLinkId: updatedUse.ID ?? null
    }
  };
}

async function createBrowserBomRemoveUseEvidence(platform, page, options) {
  assert(options.expectedVersion, `Browser BOM remove_use expected a live parent Version for ${options.parentNumber}.`);
  const removeProposal = await platform.post(withProject("/api/v1/proposals"), {
    question: `Remove browser-smoke BOM usage ${options.parentNumber} -> ${options.childNumber}`,
    operation: "update_bom",
    target: `WindchillPart ${options.parentNumber}`,
    rationale: "Browser smoke proves governed Windchill BOM remove_use execution from Source Live.",
    parameters: {
      parentNumber: options.parentNumber,
      childNumber: options.childNumber,
      expectedVersion: options.expectedVersion,
      expectedState: options.expectedState,
      bomAction: "remove_use",
      traceCode: `WINDCHILL-BROWSER-BOM-REMOVE-${options.stamp}`
    }
  });
  const proposalId = removeProposal.proposal?.proposalId;
  assert(proposalId, "Browser BOM remove_use proposal did not return proposalId.");
  await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/approve`), {
    approvalSecret: "browser-smoke",
    comment: "Approved browser BOM remove_use by Windchill browser smoke."
  });
  const dryRun = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/dry-run`), {});
  assert(dryRun.ok === true, `Browser BOM remove_use dry-run failed: ${dryRun.blockedReason ?? "unknown"}`);
  const execute = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/execute`), {
    approvalSecret: "browser-smoke",
    confirmRealWrite: true
  });
  assert(execute.result?.outbox?.status === "waiting_executor", `Browser BOM remove_use expected waiting_executor, got ${execute.result?.outbox?.status}`);
  assert(execute.result?.executorDryRun?.preflight?.objectNumber === options.parentNumber, "Browser BOM remove_use preflight did not use the expected parent number.");
  assert(execute.result?.executorDryRun?.preflight?.expectedVersion === options.expectedVersion, "Browser BOM remove_use preflight did not use the post-add parent version.");

  const outboxId = execute.result.outbox.outboxId;
  const drained = await drainSingleOutboxInBrowser(page, proposalId, outboxId, "Browser BOM remove_use");
  const latestParent = await latestWindchillPartRecord(options.parentNumber);
  assert(latestParent?.ID, `Browser BOM remove_use could not read latest parent ${options.parentNumber}.`);
  const usesAfterRemove = await windchillPartUsesRecords(latestParent.ID);
  assert(
    !usesAfterRemove.some((use) => use?.Uses?.Number === options.childNumber),
    `Browser BOM remove_use WRS readback still found child ${options.childNumber} on latest parent ${latestParent.Version}.`
  );
  return {
    ok: true,
    proposalId,
    outboxId,
    dryRunOk: dryRun.ok,
    browserDrainStatus: drained.status,
    browserMutationSubmitted: drained.executorExecution?.mutationSubmitted,
    browserMutationOutcome: drained.executorExecution?.mutationAudit?.outcome,
    preflight: drained.executorExecution?.preflight,
    readback: {
      parentId: latestParent.ID,
      parentVersion: latestParent.Version,
      childPresent: false
    }
  };
}

async function createBrowserCreatePartOutbox(platform, options) {
  const containerName = process.env.WINDCHILL_BROWSER_SUCCESS_CONTEXT_NAME?.trim() || "WCAI Robotics Platform";
  const container = await windchillContainerRecord(containerName);
  assert(container?.ID, `Windchill container ${containerName} was not found for browser create_part smoke.`);
  const existing = await windchillPartRecords(options.partNumber);
  assert(existing.length === 0, `Refusing browser create_part because Windchill part ${options.partNumber} already exists.`);
  const proposal = await platform.post(withProject("/api/v1/proposals"), {
    question: `Create safe Windchill browser part ${options.partNumber}`,
    operation: "create_part",
    target: `WindchillPart ${options.partNumber}`,
    rationale: "Browser smoke prepares a governed Windchill part for downstream execution evidence.",
    parameters: {
      partNumber: options.partNumber,
      name: options.name,
      contextId: container.ID,
      contextBind: `${windchillWrsApiRoot}/DataAdmin/Containers('${odataStringLiteral(container.ID)}')`,
      traceCode: options.traceCode
    }
  });
  const proposalId = proposal.proposal?.proposalId;
  assert(proposalId, `Browser create_part proposal for ${options.partNumber} did not return proposalId.`);
  await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/approve`), {
    approvalSecret: "browser-smoke",
    comment: "Approved browser create_part by Windchill browser smoke."
  });
  const execute = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/execute`), {
    approvalSecret: "browser-smoke",
    confirmRealWrite: true
  });
  assert(execute.result?.outbox?.status === "waiting_executor", `Browser create_part ${options.partNumber} expected waiting_executor, got ${execute.result?.outbox?.status}`);
  return {
    proposalId,
    outboxId: execute.result.outbox.outboxId,
    partNumber: options.partNumber,
    executorDryRun: execute.result.executorDryRun
  };
}

async function drainSingleOutboxInBrowser(page, proposalId, outboxId, label) {
  await ensureGovernedProposalPanel(page);
  await page.getByLabel("Governed proposals").getByRole("button", { name: "Refresh" }).click();
  await page.getByLabel("Governed proposals").getByText(proposalId).waitFor({ state: "visible", timeout: 30000 });
  await page.getByLabel("Governed proposals").getByText("Outbox waiting_executor").waitFor({ state: "visible", timeout: 30000 });
  const drainResponsePromise = page.waitForResponse((response) =>
    response.request().method() === "POST" && response.url().includes("/api/v1/proposals/execution-outbox/drain"),
    { timeout: 30000 }
  );
  await page.getByLabel("Governed proposals").getByRole("button", { name: "Drain" }).click();
  const drainResponse = await drainResponsePromise;
  assert(drainResponse.ok(), `${label} UI drain failed with HTTP ${drainResponse.status()}`);
  const drainBody = await drainResponse.json();
  const drained = (drainBody.outbox ?? []).find((outbox) => outbox.outboxId === outboxId);
  assert(drained?.status === "executed", `${label} UI drain did not execute outbox: ${drained?.status}`);
  assert(drained.executorExecution?.mutationSubmitted === true, `${label} UI drain did not submit mutation.`);
  assert(drained.executorExecution?.mutationAudit?.outcome === "succeeded", `${label} mutation outcome was ${drained.executorExecution?.mutationAudit?.outcome}`);
  return drained;
}

async function saveWindchillPartObjectSet(platform, partNumber, fallbackPartNumber) {
  let saved;
  let matchedQuery = partNumber;
  const candidates = unique([partNumber, fallbackPartNumber, ""]);
  for (const candidate of candidates) {
    saved = await platform.post(withProject("/api/v1/object-sets/save"), {
      name: `Windchill browser smoke BOM parent ${candidate || "first-part"}`,
      description: "Saved ObjectSet parent used by Windchill browser BOM smoke.",
      owner: "windchill-browser-smoke",
      query: {
        objectTypeId: "WindchillPart",
        ...(candidate ? { query: candidate } : {}),
        limit: 1
      }
    });
    if ((saved.objectSet?.total ?? 0) > 0) {
      matchedQuery = candidate;
      break;
    }
  }
  const savedObjectSetId = saved.objectSet?.objectSetId;
  const firstRecord = saved.records?.[0];
  const objectNumber = targetProperty(firstRecord, "Number", "number") ?? firstRecord?.objectId;
  const version = targetProperty(firstRecord, "Version", "version", "Revision", "revision");
  const state = targetProperty(firstRecord, "State", "state");
  assert(savedObjectSetId, "Saved WindchillPart ObjectSet did not return an objectSetId.");
  assert(saved.objectSet?.total > 0, "Saved WindchillPart ObjectSet did not capture any records.");
  assert(objectNumber, "Saved WindchillPart ObjectSet target did not expose a Number/objectId.");
  assert(version, "Saved WindchillPart ObjectSet target did not expose Version.");
  return {
    savedObjectSetId,
    query: matchedQuery,
    objectId: firstRecord.objectId,
    objectNumber,
    version,
    state: state ?? null
  };
}

async function createSavedObjectSetProposalEvidence(platform, options = {}) {
  const descriptionValue = options.descriptionValue ?? "Browser smoke saved ObjectSet dry-run target";
  const saved = await platform.post(withProject("/api/v1/object-sets/save"), {
    name: "Windchill browser smoke document target",
    description: "Saved ObjectSet target used by the Windchill browser smoke governed proposal.",
    owner: "windchill-browser-smoke",
    query: {
      objectTypeId: "WindchillDocument",
      query: "CREO",
      limit: 1
    }
  });
  const savedObjectSetId = saved.objectSet?.objectSetId;
  const firstRecord = saved.records?.[0];
  const targetNumber = targetProperty(firstRecord, "Number", "number") ?? firstRecord?.objectId;
  const targetVersion = targetProperty(firstRecord, "Version", "version", "Revision", "revision");
  assert(savedObjectSetId, "Saved WindchillDocument ObjectSet did not return an objectSetId.");
  assert(saved.objectSet?.total > 0, "Saved WindchillDocument ObjectSet did not capture any records.");
  assert(targetNumber, "Saved WindchillDocument ObjectSet target did not expose a Number/objectId.");
  assert(targetVersion, "Saved WindchillDocument ObjectSet target did not expose Version for governed preflight.");

  const proposal = await platform.post(withProject("/api/v1/proposals"), {
    question: "Update a Windchill document through a saved ObjectSet target for browser smoke",
    operation: "update_document",
    savedObjectSetId,
    rationale: "Browser smoke proves saved ObjectSet target binding reaches governed Windchill proposal readiness.",
    parameters: {
      propertyName: "Description",
      value: descriptionValue,
      traceCode: "WINDCHILL-BROWSER-SAVED-OBJECTSET"
    }
  });
  const proposalId = proposal.proposal?.proposalId;
  assert(proposalId, "Saved ObjectSet Windchill proposal did not return proposalId.");
  assert(proposal.proposal?.executionTarget?.kind === "saved_object_set", "Saved ObjectSet Windchill proposal did not retain executionTarget.");
  assert(proposal.proposal?.targetValidation?.ok === true, "Saved ObjectSet Windchill proposal target validation did not pass.");
  assert(proposal.proposal?.targetValidation?.summary?.savedObjectSetBound === true, "Saved ObjectSet Windchill proposal target validation was not bound.");

  const approval = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/approve`), {
    approvalSecret: "browser-smoke",
    comment: "Approved saved ObjectSet target dry-run by Windchill browser smoke."
  });
  assert(approval.proposal?.status === "approved", "Saved ObjectSet Windchill proposal approval did not move to approved.");

  const dryRun = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/dry-run`), {});
  assert(dryRun.ok === true, `Saved ObjectSet Windchill proposal dry-run failed: ${dryRun.blockedReason ?? "unknown"}`);
  assert(!(dryRun.steps ?? []).some((step) => (step.notes ?? []).some((note) => /Missing required parameter/.test(note))), "Saved ObjectSet Windchill proposal dry-run still reported missing required parameters.");

  let execute = null;
  if (options.execute) {
    execute = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/execute`), {
      approvalSecret: "browser-smoke",
      confirmRealWrite: true
    });
    const expectedOutboxStatus = options.execute === "enabled" ? "waiting_executor" : "waiting_enablement";
    assert(execute.result?.outbox?.status === expectedOutboxStatus, `Saved ObjectSet Windchill proposal should park at ${expectedOutboxStatus}, got ${execute.result?.outbox?.status}`);
    assert(execute.result?.executorDryRun?.preflight?.objectNumber, "Saved ObjectSet Windchill executor dry-run did not resolve an object number.");
    assert(execute.result?.executorDryRun?.preflight?.expectedVersion === targetVersion, "Saved ObjectSet Windchill executor dry-run did not use the bound Version.");
    assert(execute.result?.executorDryRun?.mutationSubmitted === false, "Saved ObjectSet Windchill executor dry-run submitted a mutation.");
  }

  return {
    ok: true,
    savedObjectSetId,
    objectId: firstRecord.objectId,
    objectNumber: targetNumber,
    version: targetVersion,
    proposalId,
    outboxId: execute?.result?.outbox?.outboxId ?? null,
    descriptionValue,
    dryRunOk: dryRun.ok,
    executed: execute?.executed ?? null,
    outboxStatus: execute?.result?.outbox?.status ?? null,
    executorPreflight: execute?.result?.executorDryRun?.preflight ?? null
  };
}

function targetProperty(record, ...keys) {
  for (const key of keys) {
    const value = record?.properties?.[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

async function createStaleVersionRetryEvidence(platform) {
  const staleProposal = await platform.post(withProject("/api/v1/proposals"), {
    question: "Reject stale Windchill document version for browser retry smoke",
    operation: "update_document",
    target: "WindchillDocument 0000000085",
    rationale: "Browser smoke proves failed governed outbox retry without submitting a Windchill mutation.",
    parameters: {
      documentNumber: "0000000085",
      expectedVersion: "BROWSER-SMOKE-STALE",
      expectedState: "In Work",
      propertyName: "Description",
      value: "SHOULD-NOT-BE-WRITTEN-BROWSER-SMOKE",
      traceCode: "WINDCHILL-BROWSER-STALE-RETRY"
    }
  });
  const staleProposalId = staleProposal.proposal?.proposalId;
  assert(staleProposalId, "Stale-version retry proposal did not return proposalId.");
  await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(staleProposalId)}/approve`), {
    approvalSecret: "browser-smoke",
    comment: "Approved stale-version negative path by Windchill browser smoke."
  });
  const staleExecute = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(staleProposalId)}/execute`), {
    approvalSecret: "browser-smoke",
    confirmRealWrite: true
  });
  assert(staleExecute.result?.outbox?.status === "waiting_executor", `Stale proposal did not create a waiting executor outbox: ${staleExecute.result?.outbox?.status}`);
  const staleDrain = await platform.post(withProject("/api/v1/proposals/execution-outbox/drain"), {
    limit: 20,
    force: true
  });
  const staleOutbox = (staleDrain.outbox ?? []).find((outbox) => outbox.proposalId === staleProposalId);
  assert(staleOutbox?.status === "failed", `Stale proposal outbox did not fail: ${staleOutbox?.status}`);
  assert(staleOutbox.executorExecution?.mutationSubmitted === false, "Stale proposal unexpectedly submitted a mutation.");
  assert(staleOutbox.executorExecution?.mutationAudit?.failureKind === "windchill_version_conflict", `Stale proposal failure kind was ${staleOutbox.executorExecution?.mutationAudit?.failureKind}`);
  return {
    proposalId: staleProposalId,
    outboxId: staleOutbox.outboxId,
    status: staleOutbox.status,
    attempt: staleOutbox.attempt,
    failureKind: staleOutbox.executorExecution?.mutationAudit?.failureKind,
    mutationSubmitted: staleOutbox.executorExecution?.mutationSubmitted,
    retryGuidance: staleOutbox.executorExecution?.mutationAudit?.retryGuidance ?? [],
    drainSummary: staleDrain.summary
  };
}

async function createBomStaleVersionRetryEvidence(platform, parentNumber) {
  const staleProposal = await platform.post(withProject("/api/v1/proposals"), {
    question: `Reject stale Windchill BOM parent version for ${parentNumber}`,
    operation: "update_bom",
    target: `WindchillPart ${parentNumber}`,
    rationale: "Browser smoke proves failed governed BOM outbox retry without submitting a Windchill mutation.",
    parameters: {
      parentNumber,
      childNumber: parentNumber,
      expectedVersion: "BROWSER-SMOKE-STALE",
      expectedState: "In Work",
      bomAction: "update_quantity",
      quantity: 5,
      unit: "ea",
      traceCode: "WINDCHILL-BROWSER-BOM-STALE-RETRY"
    }
  });
  const staleProposalId = staleProposal.proposal?.proposalId;
  assert(staleProposalId, "BOM stale-version retry proposal did not return proposalId.");
  await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(staleProposalId)}/approve`), {
    approvalSecret: "browser-smoke",
    comment: "Approved BOM stale-version negative path by Windchill browser smoke."
  });
  const staleExecute = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(staleProposalId)}/execute`), {
    approvalSecret: "browser-smoke",
    confirmRealWrite: true
  });
  assert(staleExecute.result?.outbox?.status === "waiting_executor", `BOM stale proposal did not create a waiting executor outbox: ${staleExecute.result?.outbox?.status}`);
  const staleDrain = await platform.post(withProject("/api/v1/proposals/execution-outbox/drain"), {
    limit: 20,
    force: true
  });
  const staleOutbox = (staleDrain.outbox ?? []).find((outbox) => outbox.proposalId === staleProposalId);
  assert(staleOutbox?.status === "failed", `BOM stale proposal outbox did not fail: ${staleOutbox?.status}`);
  assert(staleOutbox.executorExecution?.mutationSubmitted === false, "BOM stale proposal unexpectedly submitted a mutation.");
  assert(staleOutbox.executorExecution?.mutationAudit?.failureKind === "windchill_version_conflict", `BOM stale proposal failure kind was ${staleOutbox.executorExecution?.mutationAudit?.failureKind}`);
  return {
    proposalId: staleProposalId,
    outboxId: staleOutbox.outboxId,
    status: staleOutbox.status,
    attempt: staleOutbox.attempt,
    parentNumber,
    failureKind: staleOutbox.executorExecution?.mutationAudit?.failureKind,
    mutationSubmitted: staleOutbox.executorExecution?.mutationSubmitted,
    retryGuidance: staleOutbox.executorExecution?.mutationAudit?.retryGuidance ?? [],
    drainSummary: staleDrain.summary
  };
}

async function retryStaleOutboxFromBrowser(page, platform, evidence, reason) {
  const panel = page.getByLabel("Governed proposals");
  const row = panel.locator("article", { hasText: evidence.proposalId });
  await row.waitFor({ state: "visible", timeout: 30000 });
  await row.getByText("Failure windchill_version_conflict").waitFor({ state: "visible", timeout: 30000 });
  await page.getByLabel("Manual retry reason").fill(reason);
  await row.getByRole("button", { name: "Retry outbox" }).click();
  await page.getByText(`Retry queued ${evidence.outboxId}`).waitFor({ state: "visible", timeout: 30000 });
  const retried = await platform.get(withProject("/api/v1/proposals/execution-outbox?limit=20"));
  const retriedOutbox = (retried.outbox ?? []).find((outbox) => outbox.outboxId === evidence.outboxId);
  assert(retriedOutbox?.status === "ready_for_retry", `Browser retry did not move failed outbox to ready_for_retry: ${retriedOutbox?.status}`);
  evidence.browserRetryStatus = retriedOutbox.status;
  evidence.browserRetryBlockedReason = retriedOutbox.blockedReason;
  await panel.getByRole("button", { name: "Drain" }).click();
  const retryDrainText = "Outbox drain: 0 executed, 1 failed, 0 rescheduled";
  await panel.getByText(retryDrainText).waitFor({ state: "visible", timeout: 30000 });
  const retryDrained = await platform.get(withProject("/api/v1/proposals/execution-outbox?limit=20"));
  const retryDrainedOutbox = (retryDrained.outbox ?? []).find((outbox) => outbox.outboxId === evidence.outboxId);
  assert(retryDrainedOutbox?.status === "failed", `Browser retry drain did not fail the stale outbox again: ${retryDrainedOutbox?.status}`);
  assert((retryDrainedOutbox.attempt ?? 0) > (evidence.attempt ?? 0), `Browser retry drain did not advance attempt count: ${retryDrainedOutbox.attempt}`);
  assert(retryDrainedOutbox.executorExecution?.mutationSubmitted === false, "Browser retry drain submitted a stale-version mutation.");
  assert(retryDrainedOutbox.executorExecution?.mutationAudit?.failureKind === "windchill_version_conflict", `Browser retry drain failure kind was ${retryDrainedOutbox.executorExecution?.mutationAudit?.failureKind}`);
  evidence.browserRetryDrainStatus = retryDrainedOutbox.status;
  evidence.browserRetryDrainAttempt = retryDrainedOutbox.attempt;
  evidence.browserRetryDrainSummaryText = retryDrainText;
  evidence.browserRetryDrainMutationSubmitted = retryDrainedOutbox.executorExecution?.mutationSubmitted;
  return evidence;
}

async function createValidationFailureEvidence(platform) {
  const documentNumber = process.env.WINDCHILL_BROWSER_VALIDATION_DOCUMENT_NUMBER ?? "0000000085";
  const before = await windchillDocumentRecord(documentNumber);
  assert(before?.Version, `Windchill document ${documentNumber} did not expose Version for validation failure smoke.`);
  const invalidPayload = `SHOULD-NOT-BE-WRITTEN-BROWSER-VALIDATION-${compactTimestamp(new Date().toISOString())}`;
  const validationProposal = await platform.post(withProject("/api/v1/proposals"), {
    question: "Reject invalid Windchill document payload for browser validation smoke",
    operation: "update_document",
    target: `WindchillDocument ${documentNumber}`,
    rationale: "Browser smoke proves submitted Windchill validation failures render with rollback and retry guidance.",
    parameters: {
      documentNumber,
      expectedVersion: before.Version,
      expectedState: displayValue(before.State),
      propertyName: "Description",
      value: { invalidSmokePayload: invalidPayload },
      traceCode: "WINDCHILL-BROWSER-VALIDATION-FAILURE"
    }
  });
  const proposalId = validationProposal.proposal?.proposalId;
  assert(proposalId, "Validation failure proposal did not return proposalId.");
  await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/approve`), {
    approvalSecret: "browser-smoke",
    comment: "Approved validation-failure negative path by Windchill browser smoke."
  });
  const execute = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/execute`), {
    approvalSecret: "browser-smoke",
    confirmRealWrite: true
  });
  assert(execute.result?.outbox?.status === "waiting_executor", `Validation failure proposal did not create a waiting executor outbox: ${execute.result?.outbox?.status}`);
  const drain = await platform.post(withProject("/api/v1/proposals/execution-outbox/drain"), {
    limit: 20,
    force: true
  });
  const outbox = (drain.outbox ?? []).find((item) => item.proposalId === proposalId);
  assert(outbox?.status === "failed", `Validation failure outbox did not fail: ${outbox?.status}`);
  assert(outbox.executorExecution?.mutationSubmitted === true, "Validation failure did not reach the external mutation stage.");
  assert(outbox.executorExecution?.mutationAudit?.failureKind === "windchill_validation_error", `Validation failure kind was ${outbox.executorExecution?.mutationAudit?.failureKind}`);
  assert(outbox.executorExecution?.responsePreview?.undoCheckout?.ok === true, "Validation failure did not record successful UndoCheckOut cleanup.");
  const after = await windchillDocumentRecord(documentNumber);
  assert(after?.Description === before.Description, `Validation failure unexpectedly changed document ${documentNumber}.`);
  assert(after?.CheckoutState === "Checked in", `Validation failure left document ${documentNumber} checked out.`);
  return {
    proposalId,
    outboxId: outbox.outboxId,
    status: outbox.status,
    failureKind: outbox.executorExecution?.mutationAudit?.failureKind,
    mutationSubmitted: outbox.executorExecution?.mutationSubmitted,
    undoCheckoutOk: outbox.executorExecution?.responsePreview?.undoCheckout?.ok,
    rollbackStatus: outbox.executorExecution?.mutationAudit?.rollback?.status,
    retryGuidance: outbox.executorExecution?.mutationAudit?.retryGuidance ?? [],
    before: {
      id: before.ID,
      version: before.Version,
      description: before.Description ?? null,
      checkoutState: before.CheckoutState ?? null
    },
    after: {
      id: after.ID,
      version: after.Version,
      description: after.Description ?? null,
      checkoutState: after.CheckoutState ?? null
    },
    drainSummary: drain.summary
  };
}

async function createBomUsageMissingEvidence(platform, parentNumber) {
  const before = await latestWindchillPartRecord(parentNumber);
  assert(before?.Version, `Windchill BOM parent ${parentNumber} did not expose Version for usage-missing smoke.`);
  const childNumber = `WCAI-BROWSER-MISSING-CHILD-${compactTimestamp(new Date().toISOString())}`;
  const missingProposal = await platform.post(withProject("/api/v1/proposals"), {
    question: `Reject missing Windchill BOM usage ${parentNumber} -> ${childNumber}`,
    operation: "update_bom",
    target: `WindchillPart ${parentNumber}`,
    rationale: "Browser smoke proves submitted BOM usage-link failures require external review before retry.",
    parameters: {
      parentNumber,
      childNumber,
      expectedVersion: before.Version,
      expectedState: displayValue(before.State),
      bomAction: "update_quantity",
      quantity: 5,
      unit: "ea",
      traceCode: "WINDCHILL-BROWSER-BOM-USAGE-MISSING"
    }
  });
  const proposalId = missingProposal.proposal?.proposalId;
  assert(proposalId, "BOM usage-missing proposal did not return proposalId.");
  await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/approve`), {
    approvalSecret: "browser-smoke",
    comment: "Approved BOM usage-missing negative path by Windchill browser smoke."
  });
  const execute = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/execute`), {
    approvalSecret: "browser-smoke",
    confirmRealWrite: true
  });
  assert(execute.result?.outbox?.status === "waiting_executor", `BOM usage-missing proposal did not create a waiting executor outbox: ${execute.result?.outbox?.status}`);
  const drain = await platform.post(withProject("/api/v1/proposals/execution-outbox/drain"), {
    limit: 20,
    force: true
  });
  const outbox = (drain.outbox ?? []).find((item) => item.proposalId === proposalId);
  assert(outbox?.status === "failed", `BOM usage-missing outbox did not fail: ${outbox?.status}`);
  assert(outbox.executorExecution?.mutationSubmitted === true, "BOM usage-missing failure did not reach the external mutation stage.");
  assert(outbox.executorExecution?.mutationAudit?.failureKind === "windchill_bom_usage_missing", `BOM usage-missing failure kind was ${outbox.executorExecution?.mutationAudit?.failureKind}`);
  assert(outbox.executorExecution?.mutationAudit?.rollback?.status === "manual_review_required", "BOM usage-missing failure did not require manual review.");
  assert(outbox.executorExecution?.responsePreview?.undoCheckout?.ok === true, "BOM usage-missing failure did not record successful UndoCheckOut cleanup.");
  const after = await latestWindchillPartRecord(parentNumber);
  assert(after?.CheckoutState === "Checked in", `BOM usage-missing left parent ${parentNumber} checked out.`);
  return {
    proposalId,
    outboxId: outbox.outboxId,
    parentNumber,
    childNumber,
    status: outbox.status,
    failureKind: outbox.executorExecution?.mutationAudit?.failureKind,
    mutationSubmitted: outbox.executorExecution?.mutationSubmitted,
    rollbackStatus: outbox.executorExecution?.mutationAudit?.rollback?.status,
    undoCheckoutOk: outbox.executorExecution?.responsePreview?.undoCheckout?.ok,
    retryGuidance: outbox.executorExecution?.mutationAudit?.retryGuidance ?? [],
    before: {
      id: before.ID,
      version: before.Version,
      checkoutState: before.CheckoutState ?? null
    },
    after: {
      id: after.ID,
      version: after.Version,
      checkoutState: after.CheckoutState ?? null
    },
    drainSummary: drain.summary
  };
}

async function retrySubmittedFailureWithExternalReviewFromBrowser(page, platform, evidence, options) {
  const panel = page.getByLabel("Governed proposals");
  const row = panel.locator("article", { hasText: evidence.proposalId });
  await row.waitFor({ state: "visible", timeout: 30000 });
  await row.getByText(options.failureText).waitFor({ state: "visible", timeout: 30000 });
  await row.getByText("Rollback manual_review_required").waitFor({ state: "visible", timeout: 30000 });
  await row.getByText(options.guidanceText).waitFor({ state: "visible", timeout: 30000 });
  await page.getByLabel("External Windchill review confirmed").uncheck().catch(() => undefined);
  await page.getByLabel("Manual retry reason").fill(options.reason);
  const retryButton = row.getByRole("button", { name: "Retry outbox" });
  assert(await retryButton.isDisabled(), `${options.failureText} retry was enabled before external Windchill review confirmation.`);
  await page.getByLabel("External Windchill review confirmed").check();
  await retryButton.click();
  await page.getByText(`Retry queued ${evidence.outboxId}`).waitFor({ state: "visible", timeout: 30000 });
  const retried = await platform.get(withProject("/api/v1/proposals/execution-outbox?limit=20"));
  const retriedOutbox = (retried.outbox ?? []).find((outbox) => outbox.outboxId === evidence.outboxId);
  assert(retriedOutbox?.status === "ready_for_retry", `${options.failureText} retry did not move outbox to ready_for_retry: ${retriedOutbox?.status}`);
  evidence.browserRetryStatus = retriedOutbox.status;
  evidence.browserRetryBlockedReason = retriedOutbox.blockedReason;
  evidence.browserExternalReviewConfirmed = true;
  return evidence;
}

async function createBrowserSuccessWriteEvidence(platform) {
  const stamp = compactTimestamp(new Date().toISOString());
  const partNumber = process.env.WINDCHILL_BROWSER_SUCCESS_PART_NUMBER?.trim() || `WCAI-BROWSER-LIVE-${stamp}`;
  const containerName = process.env.WINDCHILL_BROWSER_SUCCESS_CONTEXT_NAME?.trim() || "WCAI Robotics Platform";
  const container = await windchillContainerRecord(containerName);
  assert(container?.ID, `Windchill container ${containerName} was not found for browser success write smoke.`);
  const existing = await windchillPartRecords(partNumber);
  assert(existing.length === 0, `Refusing browser success write because Windchill part ${partNumber} already exists.`);
  const proposal = await platform.post(withProject("/api/v1/proposals"), {
    question: `Create safe Windchill browser success part ${partNumber}`,
    operation: "create_part",
    target: `WindchillPart ${partNumber}`,
    rationale: "Browser smoke proves Source Live Drain can execute an approved governed Windchill mutation.",
    parameters: {
      partNumber,
      name: `WCAI browser success write ${stamp}`,
      contextId: container.ID,
      contextBind: `${windchillWrsApiRoot}/DataAdmin/Containers('${odataStringLiteral(container.ID)}')`,
      traceCode: `WINDCHILL-BROWSER-SUCCESS-${stamp}`
    }
  });
  const proposalId = proposal.proposal?.proposalId;
  assert(proposalId, "Browser success write proposal did not return proposalId.");
  await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/approve`), {
    approvalSecret: "browser-smoke",
    comment: "Approved browser success write by Windchill browser smoke."
  });
  const execute = await platform.post(withProject(`/api/v1/proposals/${encodeURIComponent(proposalId)}/execute`), {
    approvalSecret: "browser-smoke",
    confirmRealWrite: true
  });
  assert(execute.result?.outbox?.status === "waiting_executor", `Browser success write expected waiting_executor, got ${execute.result?.outbox?.status}`);
  assert(execute.result?.executorDryRun?.realWriteEnabled === true, "Browser success write dry-run did not see real writes enabled.");
  assert(execute.result?.executorDryRun?.mutationSubmitted === false, "Browser success write dry-run unexpectedly submitted a mutation.");
  return {
    proposalId,
    outboxId: execute.result.outbox.outboxId,
    partNumber,
    containerId: container.ID,
    executeStatus: execute.result.outbox.status,
    executorDryRun: execute.result.executorDryRun
  };
}

async function windchillDocumentRecord(documentNumber) {
  const endpoint = `${windchillWrsApiRoot}/DocMgmt/Documents?$filter=Number eq '${odataStringLiteral(documentNumber)}'&$top=1`;
  const response = await fetch(`${windchillBaseUrl}${endpoint}`, {
    headers: {
      accept: "application/json",
      authorization: `Basic ${Buffer.from(`${windchillUsername}:${windchillPassword}`).toString("base64")}`
    }
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (!response.ok) {
    throw new Error(`Windchill document lookup failed with HTTP ${response.status}: ${text}`);
  }
  return Array.isArray(body.value) ? body.value[0] : undefined;
}

async function windchillPartRecord(partNumber) {
  const records = await windchillPartRecords(partNumber);
  return records[0];
}

async function windchillPartRecords(partNumber) {
  const endpoint = `${windchillWrsApiRoot}/ProdMgmt/Parts?$filter=Number eq '${odataStringLiteral(partNumber)}'&$top=5`;
  const body = await windchillJson(endpoint, `Windchill part lookup ${partNumber}`);
  return Array.isArray(body.value) ? body.value : [];
}

async function latestWindchillPartRecord(partNumber) {
  const records = await windchillPartRecords(partNumber);
  return newestWindchillRecord(records);
}

async function windchillPartUsesRecords(partId) {
  const endpoint = `${windchillWrsApiRoot}/ProdMgmt/Parts('${encodeURIComponent(partId)}')/Uses?$expand=Uses`;
  const body = await windchillJson(endpoint, `Windchill part uses lookup ${partId}`);
  return Array.isArray(body.value) ? body.value : [];
}

async function findWindchillBomUse(parentNumber, childNumber) {
  const parentRecords = await windchillPartRecords(parentNumber);
  const orderedParents = [...parentRecords].sort((left, right) => compareWindchillRecords(right, left));
  for (const parent of orderedParents) {
    if (!parent?.ID) continue;
    const uses = await windchillPartUsesRecords(parent.ID);
    const use = uses.find((entry) => entry?.Uses?.Number === childNumber);
    if (use) return { parent, use };
  }
  return { parent: newestWindchillRecord(parentRecords), use: undefined };
}

async function findLatestWindchillBomUse(parentNumber, childNumber) {
  const parent = await latestWindchillPartRecord(parentNumber);
  if (!parent?.ID) return { parent, use: undefined };
  const uses = await windchillPartUsesRecords(parent.ID);
  return {
    parent,
    use: uses.find((entry) => entry?.Uses?.Number === childNumber)
  };
}

function newestWindchillRecord(records) {
  return [...records].sort((left, right) => compareWindchillRecords(right, left))[0];
}

function compareWindchillRecords(left, right) {
  if (Boolean(left?.Latest) !== Boolean(right?.Latest)) return left?.Latest ? 1 : -1;
  const versionComparison = compareWindchillVersions(String(left?.Version ?? ""), String(right?.Version ?? ""));
  if (versionComparison !== 0) return versionComparison;
  return String(left?.LastModified ?? left?.CreatedOn ?? "").localeCompare(String(right?.LastModified ?? right?.CreatedOn ?? ""));
}

function compareWindchillVersions(left, right) {
  const leftParts = windchillVersionParts(left);
  const rightParts = windchillVersionParts(right);
  const revision = leftParts.revision.localeCompare(rightParts.revision);
  if (revision !== 0) return revision;
  return leftParts.iteration - rightParts.iteration;
}

function windchillVersionParts(version) {
  const match = /^([A-Za-z]+)\.(\d+)$/.exec(version.trim());
  return {
    revision: match?.[1] ?? version,
    iteration: match ? Number(match[2]) : 0
  };
}

async function windchillContainerRecord(containerName) {
  const endpoint = `${windchillWrsApiRoot}/DataAdmin/Containers?$filter=Name eq '${odataStringLiteral(containerName)}'&$top=1`;
  const body = await windchillJson(endpoint, `Windchill container lookup ${containerName}`);
  return Array.isArray(body.value) ? body.value[0] : undefined;
}

async function windchillJson(endpoint, label) {
  const response = await fetch(`${windchillBaseUrl}${endpoint}`, {
    headers: {
      accept: "application/json",
      authorization: `Basic ${Buffer.from(`${windchillUsername}:${windchillPassword}`).toString("base64")}`
    }
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (!response.ok) {
    throw new Error(`${label} failed with HTTP ${response.status}: ${text}`);
  }
  return body;
}

function createPlatformClient(apiBaseUrl) {
  let cookie = "";
  return {
    login: async () => {
      const status = await request("/api/v1/auth/status");
      const endpoint = status.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
      return request(endpoint, {
        method: "POST",
        body: JSON.stringify(status.bootstrapRequired ? {
          username: platformUsername,
          password: platformPassword,
          displayName: process.env.PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME ?? "Platform Admin",
          email: process.env.PLATFORM_AUTH_DEV_ADMIN_EMAIL
        } : {
          usernameOrEmail: platformUsername,
          password: platformPassword
        })
      });
    },
    get: (path) => request(path),
    post: (path, body) => request(path, {
      method: "POST",
      body: JSON.stringify(body)
    })
  };

  async function request(path, options = {}) {
    const response = await fetch(`${apiBaseUrl}${path}`, {
      ...options,
      headers: {
        "content-type": "application/json",
        "x-requested-with": "XMLHttpRequest",
        ...(cookie ? { cookie } : {}),
        ...(options.headers ?? {})
      }
    });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) cookie = setCookie.split(";")[0];
    const text = await response.text();
    const body = text ? JSON.parse(text) : {};
    if (!response.ok) throw new Error(`${options.method ?? "GET"} ${path} failed with HTTP ${response.status}: ${text}`);
    return body;
  }
}

async function loginBrowserContext(context, webBaseUrl) {
  const statusResponse = await context.request.get(`${webBaseUrl}/api/v1/auth/status`, {
    headers: { "x-requested-with": "XMLHttpRequest" }
  });
  assert(statusResponse.ok(), `Browser auth status failed with HTTP ${statusResponse.status()}`);
  const status = await statusResponse.json();
  const endpoint = status.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
  const response = await context.request.post(`${webBaseUrl}${endpoint}`, {
    data: status.bootstrapRequired ? {
      username: platformUsername,
      password: platformPassword,
      displayName: process.env.PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME ?? "Platform Admin",
      email: process.env.PLATFORM_AUTH_DEV_ADMIN_EMAIL
    } : {
      usernameOrEmail: platformUsername,
      password: platformPassword
    },
    headers: { "x-requested-with": "XMLHttpRequest" }
  });
  assert(response.ok(), `Browser login failed with HTTP ${response.status()}: ${await response.text()}`);
}

function objectReadbackSummary(response) {
  const records = Array.isArray(response.records) ? response.records : [];
  return {
    total: response.total ?? records.length,
    objectIds: records.map((record) => record.objectId),
    firstObject: records[0] ? {
      objectId: records[0].objectId,
      objectTypeId: records[0].objectTypeId,
      state: records[0].properties?.state,
      latestSyncSnapshotId: records[0].source?.latestSyncSnapshotId
    } : null
  };
}

function startNodeService(options) {
  return startCommandService({
    name: options.name,
    cwd: options.cwd,
    command: process.execPath,
    args: [
      "--require",
      tsxRequire,
      "--import",
      tsxLoader,
      options.script
    ],
    env: options.env
  });
}

function startCommandService(options) {
  const output = [];
  const child = spawn(options.command, options.args, {
    cwd: options.cwd,
    env: {
      ...process.env,
      ...options.env
    },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });
  child.stdout.on("data", (chunk) => pushOutput(output, chunk));
  child.stderr.on("data", (chunk) => pushOutput(output, chunk));
  return {
    name: options.name,
    stop: () => {
      if (!child.killed && child.exitCode === null) child.kill("SIGTERM");
    },
    output: () => output.slice(-80)
  };
}

function withProject(path) {
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}projectId=${encodeURIComponent(projectId)}`;
}

function directEgressPolicyJson(baseUrl, policyId) {
  const url = new URL(baseUrl);
  const protocol = url.protocol === "http:" ? "http" : "https";
  const port = Number(url.port || (protocol === "http" ? 80 : 443));
  return JSON.stringify([{
    kind: "data_connection_network_egress_policy",
    policyId,
    name: "Windchill browser direct streaming smoke",
    mode: "direct_egress",
    status: "active",
    address: { type: isIP(url.hostname) ? "ip" : "dns", value: url.hostname },
    ports: { from: port, to: port },
    protocols: [protocol],
    agentIds: [],
    tcpLevelAllowlisting: true,
    markings: [],
    importers: { actors: [], groups: ["windchill-smoke"] },
    createdAt: new Date().toISOString()
  }]);
}

function requiredProjectId() {
  const projectId = process.env.WINDCHILL_SMOKE_PROJECT_ID?.trim() || process.env.FOUNDRY_PROJECT_ID?.trim();
  if (!projectId) throw new Error("WINDCHILL_SMOKE_PROJECT_ID or FOUNDRY_PROJECT_ID is required; use the current project id.");
  return projectId;
}

function requiredEnvironment(...names) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  throw new Error(`Set one of: ${names.join(", ")}`);
}

function windchillPreviewPartNumber(row) {
  if (!Array.isArray(row)) return undefined;
  for (const candidate of [row[1], row[0]]) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  return undefined;
}
