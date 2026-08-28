#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createWriteStream, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import net from "node:net";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const DEFAULT_WRS_API_ROOT = "/Windchill/servlet/odata";
const DEFAULT_SOURCE_ID = "source-windchill-wrs-core";
const PARTS_SYNC_ID = "sync-windchill-parts-bom";
const DOCUMENT_SYNC_ID = "sync-windchill-documents-content";
const REQUEST_TIMEOUT_MS = positiveInt(process.env.WINDCHILL_ENABLED_WRITE_REQUEST_TIMEOUT_MS, 240000);
const STARTUP_TIMEOUT_MS = positiveInt(process.env.WINDCHILL_ENABLED_WRITE_STARTUP_TIMEOUT_MS, 90000);

const generatedAt = new Date().toISOString();
const partNumber = process.env.WINDCHILL_ENABLED_WRITE_PART_NUMBER?.trim() || `WCAI-LIVE-${compactTimestamp(generatedAt)}`;
const bomChildPartNumber = process.env.WINDCHILL_ENABLED_WRITE_BOM_CHILD_PART_NUMBER?.trim() || `WCAI-LC-${compactTimestamp(generatedAt)}`;
const savedObjectSetBomParentQuery = process.env.WINDCHILL_ENABLED_WRITE_OBJECTSET_BOM_PARENT_QUERY?.trim() || "OpenTorque";
const documentNumber = process.env.WINDCHILL_ENABLED_WRITE_DOCUMENT_NUMBER?.trim() || "0000000085";
const savedObjectSetDocumentQuery = process.env.WINDCHILL_ENABLED_WRITE_OBJECTSET_DOCUMENT_QUERY?.trim() || "CREO";
const savedObjectSetDocumentDescription = process.env.WINDCHILL_ENABLED_WRITE_OBJECTSET_DOCUMENT_DESCRIPTION?.trim() ||
  `WCAI enabled write saved ObjectSet document smoke ${generatedAt}`;
const documentDescription = process.env.WINDCHILL_ENABLED_WRITE_DOCUMENT_DESCRIPTION?.trim() || `WCAI enabled write document smoke ${generatedAt}`;
const projectId = requiredProjectId();
const sourceId = envValue("WINDCHILL_SMOKE_SOURCE_ID") ?? DEFAULT_SOURCE_ID;
const contextName = process.env.WINDCHILL_ENABLED_WRITE_CONTEXT_NAME?.trim() || "WCAI Robotics Platform";
const windchillBaseUrl = requiredEnvValue("WINDCHILL_BASE_URL", "PLATFORM_WINDCHILL_SOURCE_BASE_URL");
const windchillUsername = requiredEnvValue("WINDCHILL_USERNAME", "PLATFORM_WINDCHILL_SOURCE_USERNAME");
const windchillPassword = requiredEnvValue("WINDCHILL_PASSWORD", "PLATFORM_WINDCHILL_SOURCE_PASSWORD");
const windchillWrsApiRoot = envValue("WINDCHILL_WRS_API_ROOT", "PLATFORM_WINDCHILL_WRS_API_ROOT") ?? DEFAULT_WRS_API_ROOT;
const checkoutConflictEnabled = process.env.WINDCHILL_ENABLED_WRITE_CHECKOUT_CONFLICT_ENABLED === "true";
const checkoutConflictHolderUsername = envValue("WINDCHILL_CHECKOUT_CONFLICT_HOLDER_USERNAME");
const checkoutConflictHolderPassword = envValue("WINDCHILL_CHECKOUT_CONFLICT_HOLDER_PASSWORD");
const smokeRoot = mkdtempSync(join(tmpdir(), "foundry-windchill-enabled-write-"));
const logs = {
  apiOut: join(smokeRoot, "api.out.log"),
  apiErr: join(smokeRoot, "api.err.log")
};

const result = {
  ok: false,
  kind: "windchill_enabled_write_smoke",
  generatedAt,
  projectId,
  windchillBaseUrl,
  windchillWrsApiRoot,
  windchillUsername,
  partNumber,
  checks: {},
  logs
};
const children = [];

try {
  if (process.env.WINDCHILL_REAL_WRITE_ENABLED !== "true") {
    throw new Error("WINDCHILL_REAL_WRITE_ENABLED=true is required for enabled-write smoke.");
  }
  if (checkoutConflictEnabled) {
    assert(checkoutConflictHolderUsername, "WINDCHILL_CHECKOUT_CONFLICT_HOLDER_USERNAME is required when checkout conflict smoke is enabled.");
    assert(checkoutConflictHolderPassword, "WINDCHILL_CHECKOUT_CONFLICT_HOLDER_PASSWORD is required when checkout conflict smoke is enabled.");
    assert(checkoutConflictHolderUsername !== windchillUsername, "Checkout conflict smoke requires a holder user different from the executor user.");
    const holderProbe = await windchillCredentialProbe(checkoutConflictHolderUsername, checkoutConflictHolderPassword);
    assert(holderProbe.ok, `Checkout conflict holder credential probe failed: HTTP ${holderProbe.status} ${JSON.stringify(holderProbe.responsePreview)}`);
    result.checks.checkoutConflictHolderProbe = holderProbe;
  }

  const apiPort = await freePort();
  const apiBase = `http://127.0.0.1:${apiPort}`;
  result.apiUrl = apiBase;

  const registryPath = resolve(REPO_ROOT, "docs/connectors/windchill/platform-plugin-registry.example.json");
  const api = startProcess("foundry-api", [
    "apps/api/src/server.ts"
  ], {
    PLATFORM_API_PORT: String(apiPort),
    PLATFORM_API_HOST: "127.0.0.1",
    PLATFORM_PERSISTENCE_MODE: "memory",
    PLATFORM_STORAGE_ROOT: join(smokeRoot, "platform-storage"),
    PLATFORM_PLUGIN_REGISTRY_PATH: registryPath,
    PLATFORM_PRESET_ID: "foundry-platform",
    PLATFORM_APPROVAL_SECRET: "windchill-enabled-write-smoke",
    PLATFORM_REQUIRE_SAVED_OBJECT_SET_TARGETS: "false",
    WINDCHILL_PROJECT_IDS: projectId,
    WINDCHILL_BASE_URL: windchillBaseUrl,
    WINDCHILL_USERNAME: windchillUsername,
    WINDCHILL_PASSWORD: windchillPassword,
    WINDCHILL_WRS_API_ROOT: windchillWrsApiRoot,
    PLATFORM_WINDCHILL_SOURCE_EGRESS_POLICY_ID: "windchill-enabled-write-direct",
    DATA_CONNECTION_NETWORK_EGRESS_POLICIES_JSON: directEgressPolicyJson(windchillBaseUrl, "windchill-enabled-write-direct"),
    WINDCHILL_REAL_WRITE_ENABLED: "true"
  }, logs.apiOut, logs.apiErr);
  children.push(api);

  const apiHealth = await waitForJson(`${apiBase}/api/health`, STARTUP_TIMEOUT_MS);
  const session = await bootstrap(apiBase);
  const cookie = session.cookie;
  const plugins = await requestJson(`${apiBase}/api/v1/runtime/plugins`, { cookie });
  const actionRegistry = await requestJson(`${apiBase}/api/v1/action-types?projectId=${encodeURIComponent(projectId)}`, { cookie });
  const container = await windchillContainerLookup(contextName);
  const beforeLookup = await windchillPartLookup(partNumber);
  if (windchillRecords(beforeLookup).length) {
    throw new Error(`Refusing enabled-write smoke because Windchill part ${partNumber} already exists.`);
  }
  const beforeChildLookup = await windchillPartLookup(bomChildPartNumber);
  if (windchillRecords(beforeChildLookup).length) {
    throw new Error(`Refusing enabled-write smoke because Windchill child part ${bomChildPartNumber} already exists.`);
  }

  const proposal = await requestJson(`${apiBase}/api/v1/proposals?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    cookie,
    body: {
      question: `Create safe Windchill enabled-write smoke part ${partNumber}`,
      operation: "create_part",
      target: `WindchillPart ${partNumber}`,
      rationale: "Enabled-write smoke for governed Windchill executor; unique smoke part proves WRS mutation path.",
      parameters: {
        partNumber,
        name: `WCAI enabled write smoke ${generatedAt}`,
        contextId: container.ID,
        contextBind: `${normalizeApiRoot(windchillWrsApiRoot)}/DataAdmin/Containers('${odataStringLiteral(container.ID)}')`,
        traceCode: `WINDCHILL-ENABLED-WRITE-${compactTimestamp(generatedAt)}`
      }
    }
  });
  const proposalId = proposal.proposal?.proposalId;
  assert(proposalId, "Enabled-write proposal did not return proposalId.");
  const approval = await requestJson(`${apiBase}/api/v1/proposals/${encodeURIComponent(proposalId)}/approve?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    cookie,
    body: {
      approvalSecret: "windchill-enabled-write-smoke",
      comment: "Approved by controlled enabled-write smoke."
    }
  });
  const dryRun = await requestJson(`${apiBase}/api/v1/proposals/${encodeURIComponent(proposalId)}/dry-run?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    cookie,
    body: {}
  });
  const execute = await requestJson(`${apiBase}/api/v1/proposals/${encodeURIComponent(proposalId)}/execute?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    cookie,
    body: {
      approvalSecret: "windchill-enabled-write-smoke",
      confirmRealWrite: true
    }
  });
  assert(execute.result?.outbox?.status === "waiting_executor", `Expected waiting_executor outbox, got ${execute.result?.outbox?.status}`);
  assert(execute.result?.executorDryRun?.realWriteEnabled === true, "Executor dry-run did not see real writes enabled.");
  assert(execute.result?.executorDryRun?.mutationSubmitted === false, "Dry-run unexpectedly submitted a mutation.");

  const drain = await requestJson(`${apiBase}/api/v1/proposals/execution-outbox/drain?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    cookie,
    body: {
      limit: 5,
      force: true
    }
  });
  const drained = (drain.outbox ?? []).find((outbox) => outbox.proposalId === proposalId);
  result.checks = {
    apiHealth,
    loadedPlugins: plugins.registry?.loadedPluginIds ?? [],
    actionIds: (actionRegistry.actionTypes ?? []).map((action) => action.id),
    container: {
      name: container.Name,
      id: container.ID
    },
    beforeLookupRecords: windchillRecords(beforeLookup).length,
    proposal: {
      proposalId,
      approvalStatus: approval.proposal?.status,
      dryRunOk: dryRun.ok,
      executeOk: execute.ok,
      executeStatus: execute.result?.outbox?.status,
      executorDryRun: execute.result?.executorDryRun ?? null
    },
    drainSummary: drain.summary,
    drainedOutbox: drained ? {
      outboxId: drained.outboxId,
      status: drained.status,
      attempt: drained.attempt,
      blockedReason: drained.blockedReason,
      executorExecution: drained.executorExecution
    } : null
  };
  assert(drained, "Enabled-write outbox was not drained.");
  assert(drained.status === "executed", `Enabled-write outbox did not execute: ${drained.status}`);
  assert(drained.executorExecution?.mutationSubmitted === true, "Executor execution did not submit mutation.");
  assert(drained.executorExecution?.mutationAudit?.outcome === "succeeded", `Unexpected mutation audit outcome: ${drained.executorExecution?.mutationAudit?.outcome}`);
  assert(drained.executorExecution?.mutationAudit?.rollback?.status === "not_required", "Successful enabled write did not record not_required rollback.");

  const afterLookup = await windchillPartLookup(partNumber);
  const createdRecords = windchillRecords(afterLookup);
  assert(createdRecords.length > 0, `Windchill readback did not find created part ${partNumber}.`);
  const childPartWrite = await runGovernedWrite({
    apiBase,
    cookie,
    projectId,
    question: `Create safe Windchill enabled-write smoke child part ${bomChildPartNumber}`,
    operation: "create_part",
    target: `WindchillPart ${bomChildPartNumber}`,
    rationale: "Enabled-write smoke child part for governed Windchill BOM usage mutation.",
    parameters: {
      partNumber: bomChildPartNumber,
      name: `WCAI enabled write BOM child ${generatedAt}`,
      contextId: container.ID,
      contextBind: `${normalizeApiRoot(windchillWrsApiRoot)}/DataAdmin/Containers('${odataStringLiteral(container.ID)}')`,
      traceCode: `WINDCHILL-BOM-CHILD-${compactTimestamp(generatedAt)}`
    }
  });
  assert(childPartWrite.drained?.status === "executed", `BOM child create_part outbox did not execute: ${childPartWrite.drained?.status}`);
  assert(childPartWrite.drained?.executorExecution?.mutationAudit?.outcome === "succeeded", "BOM child create_part mutation audit did not succeed.");
  const childLookup = await windchillPartLookup(bomChildPartNumber);
  const childRecords = windchillRecords(childLookup);
  assert(childRecords.length > 0, `Windchill readback did not find created child part ${bomChildPartNumber}.`);

  const savedBomParentSync = await syncWindchillObjectsForObjectSet({
    apiBase,
    cookie,
    projectId,
    sourceId,
    syncId: PARTS_SYNC_ID,
    label: "parts"
  });
  const savedBomParentTarget = await saveWindchillPartObjectSet({
    apiBase,
    cookie,
    projectId,
    query: savedObjectSetBomParentQuery
  });
  const parentBeforeBomRecord = windchillRecords(await windchillPartLookup(savedBomParentTarget.objectNumber))[0];
  assert(parentBeforeBomRecord?.Version, `Saved ObjectSet BOM parent ${savedBomParentTarget.objectNumber} did not expose a live Version.`);
  const bomAddWrite = await runGovernedWrite({
    apiBase,
    cookie,
    projectId,
    question: `Add Windchill BOM usage ${savedBomParentTarget.objectNumber} -> ${bomChildPartNumber}`,
    operation: "update_bom",
    savedObjectSetId: savedBomParentTarget.savedObjectSetId,
    rationale: "Enabled-write smoke proves a saved ObjectSet parent target can drive governed Windchill BOM add_use.",
    parameters: {
      childNumber: bomChildPartNumber,
      bomAction: "add_use",
      quantity: 2,
      unit: "ea",
      findNumber: "900",
      lineNumber: 900,
      traceCode: `WINDCHILL-BOM-ADD-${compactTimestamp(generatedAt)}`
    }
  });
  assert(bomAddWrite.drained?.status === "executed", `update_bom add_use outbox did not execute: ${bomAddWrite.drained?.status}`);
  assert(bomAddWrite.drained?.executorExecution?.mutationAudit?.outcome === "succeeded", "update_bom add_use mutation audit did not succeed.");
  assert(
    bomAddWrite.drained?.executorExecution?.preflight?.objectNumber === savedBomParentTarget.objectNumber,
    "saved ObjectSet update_bom did not use the bound parent number in preflight."
  );
  assert(
    bomAddWrite.drained?.executorExecution?.preflight?.expectedVersion === savedBomParentTarget.version,
    "saved ObjectSet update_bom did not use the bound parent version in preflight."
  );
  const parentAfterAddRecord = windchillRecords(await windchillPartLookup(savedBomParentTarget.objectNumber))[0];
  const usesAfterAdd = windchillRecords(await windchillPartUsesLookup(parentAfterAddRecord.ID));
  const addedUse = usesAfterAdd.find((use) => use?.Uses?.Number === bomChildPartNumber);
  assert(addedUse, `Windchill BOM add_use readback did not find child ${bomChildPartNumber}.`);

  const bomRemoveWrite = await runGovernedWrite({
    apiBase,
    cookie,
    projectId,
    question: `Remove Windchill BOM usage ${savedBomParentTarget.objectNumber} -> ${bomChildPartNumber}`,
    operation: "update_bom",
    target: `WindchillPart ${savedBomParentTarget.objectNumber}`,
    rationale: "Enabled-write smoke for governed Windchill BOM remove_use executor.",
    parameters: {
      parentNumber: savedBomParentTarget.objectNumber,
      childNumber: bomChildPartNumber,
      expectedVersion: parentAfterAddRecord.Version,
      expectedState: displayValue(parentAfterAddRecord.State),
      bomAction: "remove_use",
      traceCode: `WINDCHILL-BOM-REMOVE-${compactTimestamp(generatedAt)}`
    }
  });
  assert(bomRemoveWrite.drained?.status === "executed", `update_bom remove_use outbox did not execute: ${bomRemoveWrite.drained?.status}`);
  assert(bomRemoveWrite.drained?.executorExecution?.mutationAudit?.outcome === "succeeded", "update_bom remove_use mutation audit did not succeed.");
  const parentAfterRemoveRecord = windchillRecords(await windchillPartLookup(savedBomParentTarget.objectNumber))[0];
  const usesAfterRemove = windchillRecords(await windchillPartUsesLookup(parentAfterRemoveRecord.ID));
  assert(!usesAfterRemove.some((use) => use?.Uses?.Number === bomChildPartNumber), `Windchill BOM remove_use readback still found child ${bomChildPartNumber}.`);

  const beforeDocument = await windchillDocumentLookup(documentNumber);
  const beforeDocumentRecord = windchillRecords(beforeDocument)[0];
  assert(beforeDocumentRecord?.Version, `Windchill document ${documentNumber} did not expose Version for preflight.`);

  const savedObjectSetSync = await syncWindchillObjectsForObjectSet({
    apiBase,
    cookie,
    projectId,
    sourceId,
    syncId: DOCUMENT_SYNC_ID,
    label: "documents"
  });
  const savedDocumentTarget = await saveWindchillDocumentObjectSet({
    apiBase,
    cookie,
    projectId,
    query: savedObjectSetDocumentQuery
  });
  let savedObjectSetDocumentWrite = null;
  let afterSavedObjectSetDocumentRecord = null;
  if (!savedDocumentTarget.skipped) {
    savedObjectSetDocumentWrite = await runGovernedWrite({
      apiBase,
      cookie,
      projectId,
      question: `Update Windchill document ${savedDocumentTarget.objectNumber} through a saved ObjectSet target`,
      operation: "update_document",
      savedObjectSetId: savedDocumentTarget.savedObjectSetId,
      rationale: "Enabled-write smoke proves a saved ObjectSet target can drive real Windchill document mutation.",
      parameters: {
        propertyName: "Description",
        value: savedObjectSetDocumentDescription,
        traceCode: `WINDCHILL-DOC-OBJECTSET-WRITE-${compactTimestamp(generatedAt)}`
      }
    });
    assert(savedObjectSetDocumentWrite.drained?.status === "executed", `saved ObjectSet update_document outbox did not execute: ${savedObjectSetDocumentWrite.drained?.status}`);
    assert(savedObjectSetDocumentWrite.drained?.executorExecution?.mutationSubmitted === true, "saved ObjectSet update_document did not submit a mutation.");
    assert(savedObjectSetDocumentWrite.drained?.executorExecution?.mutationAudit?.outcome === "succeeded", "saved ObjectSet update_document mutation audit did not succeed.");
    assert(
      savedObjectSetDocumentWrite.drained?.executorExecution?.preflight?.objectNumber === savedDocumentTarget.objectNumber,
      "saved ObjectSet update_document did not use the bound document number in preflight."
    );
    assert(
      savedObjectSetDocumentWrite.drained?.executorExecution?.preflight?.expectedVersion === savedDocumentTarget.version,
      "saved ObjectSet update_document did not use the bound document version in preflight."
    );
    const afterSavedObjectSetDocument = await windchillDocumentLookup(savedDocumentTarget.objectNumber);
    afterSavedObjectSetDocumentRecord = windchillRecords(afterSavedObjectSetDocument)[0];
    assert(afterSavedObjectSetDocumentRecord?.Description === savedObjectSetDocumentDescription, `saved ObjectSet update_document did not update document ${savedDocumentTarget.objectNumber}.`);
  }

  const documentWrite = await runGovernedWrite({
    apiBase,
    cookie,
    projectId,
    question: `Update safe Windchill document description for ${documentNumber}`,
    operation: "update_document",
    target: `WindchillDocument ${documentNumber}`,
    rationale: "Enabled-write smoke for governed Windchill document update executor.",
    parameters: {
      documentNumber,
      expectedVersion: beforeDocumentRecord.Version,
      expectedState: displayValue(beforeDocumentRecord.State),
      propertyName: "Description",
      value: documentDescription,
      traceCode: `WINDCHILL-DOC-ENABLED-WRITE-${compactTimestamp(generatedAt)}`
    }
  });
  result.checks = {
    ...result.checks,
    documentUpdateAttempt: {
      documentNumber,
      before: {
        id: beforeDocumentRecord.ID,
        version: beforeDocumentRecord.Version,
        description: beforeDocumentRecord.Description ?? null
      },
      savedObjectSet: {
        sync: savedObjectSetSync,
        target: savedDocumentTarget,
        ...(savedObjectSetDocumentWrite ? {
          proposal: savedObjectSetDocumentWrite.proposal,
          drainSummary: savedObjectSetDocumentWrite.drain.summary,
          drainedOutbox: savedObjectSetDocumentWrite.drainedSummary
        } : {}),
        ...(afterSavedObjectSetDocumentRecord ? { after: {
          id: afterSavedObjectSetDocumentRecord.ID,
          version: afterSavedObjectSetDocumentRecord.Version,
          description: afterSavedObjectSetDocumentRecord.Description ?? null
        } } : {})
      },
      proposal: documentWrite.proposal,
      drainSummary: documentWrite.drain.summary,
      drainedOutbox: documentWrite.drainedSummary
    }
  };
  assert(documentWrite.drained?.status === "executed", `update_document outbox did not execute: ${documentWrite.drained?.status}`);
  assert(documentWrite.drained?.executorExecution?.mutationAudit?.outcome === "succeeded", "update_document mutation audit did not succeed.");
  const afterDocument = await windchillDocumentLookup(documentNumber);
  const afterDocumentRecord = windchillRecords(afterDocument)[0];
  assert(afterDocumentRecord?.Description === documentDescription, `Windchill document ${documentNumber} description was not updated.`);
  const staleVersionWrite = await runGovernedWrite({
    apiBase,
    cookie,
    projectId,
    question: `Reject stale Windchill document version for ${documentNumber}`,
    operation: "update_document",
    target: `WindchillDocument ${documentNumber}`,
    rationale: "Enabled-write smoke negative path for governed Windchill live version preflight.",
    parameters: {
      documentNumber,
      expectedVersion: beforeDocumentRecord.Version,
      expectedState: displayValue(beforeDocumentRecord.State),
      propertyName: "Description",
      value: `SHOULD-NOT-BE-WRITTEN-${compactTimestamp(generatedAt)}`,
      traceCode: `WINDCHILL-DOC-STALE-VERSION-${compactTimestamp(generatedAt)}`
    }
  });
  assert(staleVersionWrite.drained?.status === "failed", `stale update_document outbox should fail before submit, got ${staleVersionWrite.drained?.status}`);
  assert(staleVersionWrite.drained?.executorExecution?.mutationSubmitted === false, "stale update_document unexpectedly submitted a mutation.");
  assert(staleVersionWrite.drained?.executorExecution?.mutationAudit?.outcome === "blocked_before_submit", "stale update_document mutation audit was not blocked_before_submit.");
  assert(staleVersionWrite.drained?.executorExecution?.mutationAudit?.failureKind === "windchill_version_conflict", `stale update_document failureKind was ${staleVersionWrite.drained?.executorExecution?.mutationAudit?.failureKind}`);
  const afterStaleDocumentRecord = windchillRecords(await windchillDocumentLookup(documentNumber))[0];
  assert(afterStaleDocumentRecord?.Description === documentDescription, `stale update_document unexpectedly changed document ${documentNumber}.`);
  const validationFailureWrite = await runGovernedWrite({
    apiBase,
    cookie,
    projectId,
    question: `Reject invalid Windchill document field for ${documentNumber}`,
    operation: "update_document",
    target: `WindchillDocument ${documentNumber}`,
    rationale: "Enabled-write smoke negative path for a Windchill validation error after live preflight passes.",
    parameters: {
      documentNumber,
      expectedVersion: afterStaleDocumentRecord.Version,
      expectedState: displayValue(afterStaleDocumentRecord.State),
      propertyName: "Description",
      value: { invalidSmokePayload: `SHOULD-NOT-BE-WRITTEN-VALIDATION-${compactTimestamp(generatedAt)}` },
      traceCode: `WINDCHILL-DOC-VALIDATION-FAILURE-${compactTimestamp(generatedAt)}`
    }
  });
  assert(validationFailureWrite.drained?.status === "failed", `validation update_document outbox should fail after submit, got ${validationFailureWrite.drained?.status}`);
  assert(validationFailureWrite.drained?.executorExecution?.mutationSubmitted === true, "validation update_document did not reach the external mutation stage.");
  assert(validationFailureWrite.drained?.executorExecution?.mutationAudit?.outcome === "failed", `validation update_document mutation audit outcome was ${validationFailureWrite.drained?.executorExecution?.mutationAudit?.outcome}`);
  assert(validationFailureWrite.drained?.executorExecution?.mutationAudit?.failureKind === "windchill_validation_error", `validation update_document failureKind was ${validationFailureWrite.drained?.executorExecution?.mutationAudit?.failureKind}`);
  assert(validationFailureWrite.drained?.executorExecution?.responsePreview?.undoCheckout?.ok === true, "validation update_document did not record a successful UndoCheckOut cleanup.");
  const afterValidationDocumentRecord = windchillRecords(await windchillDocumentLookup(documentNumber))[0];
  assert(afterValidationDocumentRecord?.Description === documentDescription, `validation update_document unexpectedly changed document ${documentNumber}.`);
  assert(afterValidationDocumentRecord?.CheckoutState === "Checked in", `validation update_document left document ${documentNumber} checked out.`);

  const checkoutConflict = checkoutConflictEnabled
    ? await runCheckoutConflictSmoke({
      apiBase,
      cookie,
      projectId,
      documentNumber,
      currentDocumentRecord: afterStaleDocumentRecord,
      expectedDescription: documentDescription
    })
    : await checkoutConflictAvailabilityProbe();

  result.ok = true;
  result.checks = {
    ...result.checks,
    readback: {
      count: createdRecords.length,
      firstRecord: createdRecords[0] ?? null
    },
    bomUpdate: {
      parentNumber: savedBomParentTarget.objectNumber,
      childNumber: bomChildPartNumber,
      childCreate: childPartWrite.proposal,
      childReadback: childRecords[0] ?? null,
      addUse: {
        before: {
          id: parentBeforeBomRecord.ID,
          version: parentBeforeBomRecord.Version
        },
        savedObjectSet: {
          sync: savedBomParentSync,
          target: savedBomParentTarget
        },
        proposal: bomAddWrite.proposal,
        drainSummary: bomAddWrite.drain.summary,
        drainedOutbox: bomAddWrite.drainedSummary,
        after: {
          id: parentAfterAddRecord.ID,
          version: parentAfterAddRecord.Version,
          matchingUse: addedUse
        }
      },
      removeUse: {
        before: {
          id: parentAfterAddRecord.ID,
          version: parentAfterAddRecord.Version
        },
        proposal: bomRemoveWrite.proposal,
        drainSummary: bomRemoveWrite.drain.summary,
        drainedOutbox: bomRemoveWrite.drainedSummary,
        after: {
          id: parentAfterRemoveRecord.ID,
          version: parentAfterRemoveRecord.Version,
          usesCount: usesAfterRemove.length
        }
      }
    },
    documentUpdate: {
      documentNumber,
      before: {
        id: beforeDocumentRecord.ID,
        version: beforeDocumentRecord.Version,
        description: beforeDocumentRecord.Description ?? null
      },
      savedObjectSet: {
        sync: savedObjectSetSync,
        target: savedDocumentTarget,
        ...(savedObjectSetDocumentWrite ? {
          proposal: savedObjectSetDocumentWrite.proposal,
          drainSummary: savedObjectSetDocumentWrite.drain.summary,
          drainedOutbox: savedObjectSetDocumentWrite.drainedSummary
        } : {}),
        ...(afterSavedObjectSetDocumentRecord ? { after: {
          id: afterSavedObjectSetDocumentRecord.ID,
          version: afterSavedObjectSetDocumentRecord.Version,
          description: afterSavedObjectSetDocumentRecord.Description ?? null
        } } : {})
      },
      proposal: documentWrite.proposal,
      drainSummary: documentWrite.drain.summary,
      drainedOutbox: documentWrite.drainedSummary,
      after: {
        id: afterDocumentRecord.ID,
        version: afterDocumentRecord.Version,
        description: afterDocumentRecord.Description ?? null
      }
    },
    staleVersionPreflight: {
      documentNumber,
      expectedVersion: beforeDocumentRecord.Version,
      currentVersion: afterDocumentRecord.Version,
      proposal: staleVersionWrite.proposal,
      drainSummary: staleVersionWrite.drain.summary,
      drainedOutbox: staleVersionWrite.drainedSummary,
      readbackAfterBlockedAttempt: {
        id: afterStaleDocumentRecord.ID,
        version: afterStaleDocumentRecord.Version,
        description: afterStaleDocumentRecord.Description ?? null
      }
    },
    validationFailure: {
      documentNumber,
      expectedVersion: afterStaleDocumentRecord.Version,
      proposal: validationFailureWrite.proposal,
      drainSummary: validationFailureWrite.drain.summary,
      drainedOutbox: validationFailureWrite.drainedSummary,
      readbackAfterFailedAttempt: {
        id: afterValidationDocumentRecord.ID,
        version: afterValidationDocumentRecord.Version,
        description: afterValidationDocumentRecord.Description ?? null,
        checkoutState: afterValidationDocumentRecord.CheckoutState ?? null
      }
    },
    checkoutConflict
  };
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  result.error = error instanceof Error ? error.message : String(error);
  console.error(JSON.stringify(result, null, 2));
  process.exitCode = 1;
} finally {
  await stopChildren(children);
}

async function runCheckoutConflictSmoke({
  apiBase,
  cookie,
  projectId,
  documentNumber,
  currentDocumentRecord,
  expectedDescription
}) {
  assert(currentDocumentRecord?.ID, `Windchill document ${documentNumber} did not expose an ID for checkout conflict smoke.`);

  let heldCheckout;
  try {
    heldCheckout = await windchillCheckoutDocumentAs({
      documentId: currentDocumentRecord.ID,
      username: checkoutConflictHolderUsername,
      password: checkoutConflictHolderPassword
    });
    assert(heldCheckout.ok, `Holder checkout failed: HTTP ${heldCheckout.status} ${JSON.stringify(heldCheckout.responsePreview)}`);
    assert(heldCheckout.workingCopyId, "Holder checkout did not return a working copy ID.");

    const conflictValue = `SHOULD-NOT-BE-WRITTEN-CHECKOUT-${compactTimestamp(new Date().toISOString())}`;
    const conflictWrite = await runGovernedWrite({
      apiBase,
      cookie,
      projectId,
      question: `Reject Windchill checkout-owner conflict for ${documentNumber}`,
      operation: "update_document",
      target: `WindchillDocument ${documentNumber}`,
      rationale: "Enabled-write smoke negative path for governed Windchill checkout-owner conflict classification.",
      parameters: {
        documentNumber,
        expectedVersion: currentDocumentRecord.Version,
        expectedState: displayValue(currentDocumentRecord.State),
        propertyName: "Description",
        value: conflictValue,
        traceCode: `WINDCHILL-DOC-CHECKOUT-CONFLICT-${compactTimestamp(new Date().toISOString())}`
      }
    });
    assert(conflictWrite.drained?.status === "failed", `checkout conflict update_document outbox should fail, got ${conflictWrite.drained?.status}`);
    assert(conflictWrite.drained?.executorExecution?.mutationSubmitted === true, "checkout conflict update_document did not reach the external mutation stage.");
    assert(conflictWrite.drained?.executorExecution?.mutationAudit?.outcome === "failed", `checkout conflict mutation audit outcome was ${conflictWrite.drained?.executorExecution?.mutationAudit?.outcome}`);
    assert(conflictWrite.drained?.executorExecution?.mutationAudit?.failureKind === "windchill_checkout_conflict", `checkout conflict failureKind was ${conflictWrite.drained?.executorExecution?.mutationAudit?.failureKind}`);

    const readback = windchillRecords(await windchillDocumentLookup(documentNumber))[0];
    assert(readback?.Description === expectedDescription, `checkout conflict unexpectedly changed document ${documentNumber}.`);
    return {
      enabled: true,
      holderUsername: checkoutConflictHolderUsername,
      heldCheckout: {
        status: heldCheckout.status,
        workingCopyId: heldCheckout.workingCopyId,
        checkoutState: heldCheckout.checkoutState
      },
      proposal: conflictWrite.proposal,
      drainSummary: conflictWrite.drain.summary,
      drainedOutbox: conflictWrite.drainedSummary,
      readbackAfterBlockedAttempt: {
        id: readback.ID,
        version: readback.Version,
        description: readback.Description ?? null,
        checkoutState: readback.CheckoutState ?? null
      }
    }
  } finally {
    if (heldCheckout?.workingCopyId) {
      result.checks = {
        ...result.checks,
        checkoutConflictCleanup: await windchillUndoCheckoutDocumentAs({
          documentId: heldCheckout.workingCopyId,
          username: checkoutConflictHolderUsername,
          password: checkoutConflictHolderPassword
        })
      };
    }
  }
}

async function checkoutConflictAvailabilityProbe() {
  const principalUsers = await windchillPrincipalUsersProbe();
  const holderConfigured = Boolean(checkoutConflictHolderUsername && checkoutConflictHolderPassword);
  const holderProbe = holderConfigured
    ? await windchillCredentialProbe(checkoutConflictHolderUsername, checkoutConflictHolderPassword)
    : null;
  const blockers = [];
  if ((principalUsers.total ?? 0) < 2) {
    blockers.push("PrincipalMgmt/Users exposes fewer than two Windchill users to the executor account.");
  }
  if (!holderConfigured) {
    blockers.push("Checkout-conflict holder credentials are not configured.");
  } else if (checkoutConflictHolderUsername === windchillUsername) {
    blockers.push("Checkout-conflict holder username must differ from the executor username.");
  } else if (holderProbe?.ok !== true) {
    blockers.push(`Configured checkout-conflict holder credentials did not authenticate: HTTP ${holderProbe?.status ?? "unknown"}.`);
  }
  return {
    enabled: false,
    available: blockers.length === 0,
    reason: blockers.length
      ? blockers.join(" ")
      : "Set WINDCHILL_ENABLED_WRITE_CHECKOUT_CONFLICT_ENABLED=true to run the live checkout-owner conflict path.",
    principalUsers,
    holderProbe: holderProbe ? {
      username: checkoutConflictHolderUsername,
      ok: holderProbe.ok,
      status: holderProbe.status,
      statusText: holderProbe.statusText
    } : null
  };
}

async function windchillPrincipalUsersProbe() {
  const response = await fetch(`${normalizeBaseUrl(windchillBaseUrl)}${normalizeApiRoot(windchillWrsApiRoot)}/PrincipalMgmt/Users?$top=20`, {
    headers: {
      accept: "application/json",
      authorization: basicAuth(windchillUsername, windchillPassword)
    }
  });
  const responsePreview = await readJsonResponse(response);
  const records = windchillRecords(responsePreview);
  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    total: response.ok ? records.length : 0,
    users: response.ok
      ? records.map((record) => ({
        id: record.ID ?? null,
        name: record.Name ?? null,
        fullName: record.FullName ?? null
      }))
      : []
  };
}

async function runGovernedWrite({
  apiBase,
  cookie,
  projectId,
  question,
  operation,
  target,
  savedObjectSetId,
  rationale,
  parameters
}) {
  const proposal = await requestJson(`${apiBase}/api/v1/proposals?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    cookie,
    body: {
      question,
      operation,
      ...(target ? { target } : {}),
      ...(savedObjectSetId ? { savedObjectSetId } : {}),
      rationale,
      parameters
    }
  });
  const proposalId = proposal.proposal?.proposalId;
  assert(proposalId, `${operation} proposal did not return proposalId.`);
  const approval = await requestJson(`${apiBase}/api/v1/proposals/${encodeURIComponent(proposalId)}/approve?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    cookie,
    body: {
      approvalSecret: "windchill-enabled-write-smoke",
      comment: `Approved ${operation} by controlled enabled-write smoke.`
    }
  });
  const dryRun = await requestJson(`${apiBase}/api/v1/proposals/${encodeURIComponent(proposalId)}/dry-run?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    cookie,
    body: {}
  });
  const execute = await requestJson(`${apiBase}/api/v1/proposals/${encodeURIComponent(proposalId)}/execute?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    cookie,
    body: {
      approvalSecret: "windchill-enabled-write-smoke",
      confirmRealWrite: true
    }
  });
  assert(execute.result?.outbox?.status === "waiting_executor", `${operation} expected waiting_executor outbox, got ${execute.result?.outbox?.status}`);
  const drain = await requestJson(`${apiBase}/api/v1/proposals/execution-outbox/drain?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    cookie,
    body: { limit: 5, force: true }
  });
  const drained = (drain.outbox ?? []).find((outbox) => outbox.proposalId === proposalId);
  assert(drained, `${operation} outbox was not drained.`);
  return {
    proposal: {
      proposalId,
      approvalStatus: approval.proposal?.status,
      dryRunOk: dryRun.ok,
      executeOk: execute.ok,
      executeStatus: execute.result?.outbox?.status,
      executorDryRun: execute.result?.executorDryRun ?? null
    },
    drain,
    drained,
    drainedSummary: {
      outboxId: drained.outboxId,
      status: drained.status,
      attempt: drained.attempt,
      executorExecution: drained.executorExecution
    }
  };
}

async function syncWindchillObjectsForObjectSet({ apiBase, cookie, projectId, sourceId, syncId, label }) {
  const syncQuery = `projectId=${encodeURIComponent(projectId)}`;
  const plan = await requestJson(`${apiBase}/api/v1/data-connection/syncs/plan?${syncQuery}`, {
    method: "POST",
    cookie,
    body: {
      dryRun: true,
      syncIds: [syncId],
      objectRefs: [sourceId]
    }
  });
  assert(plan.ok === true, `Windchill ${label} sync plan failed before saved ObjectSet write.`);
  const run = await requestJson(`${apiBase}/api/v1/data-connection/syncs/run?${syncQuery}`, {
    method: "POST",
    cookie,
    body: {
      dryRun: true,
      syncIds: [syncId]
    }
  });
  const syncRun = (run.runs ?? []).find((entry) => entry.syncId === syncId);
  assert(syncRun?.status === "completed", `Windchill ${label} sync did not complete before saved ObjectSet write: ${syncRun?.status}`);
  assert((syncRun.rows ?? 0) > 0, `Windchill ${label} sync did not materialize any rows before saved ObjectSet write.`);
  return {
    ok: true,
    syncId,
    planCount: plan.syncs?.length ?? 0,
    status: syncRun.status,
    rows: syncRun.rows ?? 0
  };
}

async function saveWindchillPartObjectSet({ apiBase, cookie, projectId, query, expectedPartNumber }) {
  let saved;
  let matchedQuery = query;
  const readback = await readWindchillObjectLayerAttempts({
    apiBase,
    cookie,
    projectId,
    objectTypeId: "WindchillPart",
    queries: [query, expectedPartNumber, "WCAI-ROB-OT-ACTUATOR", ""]
  });
  const objectLayerCandidates = readback.flatMap((entry) => entry.objectIds);
  for (const candidate of unique([query, expectedPartNumber, "WCAI-ROB-OT-ACTUATOR", ...objectLayerCandidates, ""])) {
    saved = await requestJson(`${apiBase}/api/v1/object-sets/save?projectId=${encodeURIComponent(projectId)}`, {
      method: "POST",
      cookie,
      body: {
        name: `Windchill enabled-write BOM parent target ${candidate || "first-part"}`,
        description: "Saved WindchillPart ObjectSet parent target used by enabled-write BOM smoke.",
        owner: "windchill-enabled-write-smoke",
        query: {
          objectTypeId: "WindchillPart",
          ...(candidate ? { query: candidate } : {}),
          limit: 1
        }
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
  assert(saved.objectSet?.total > 0, `Saved WindchillPart ObjectSet did not capture any parts for query ${query}.`);
  if (expectedPartNumber) {
    assert(objectNumber === expectedPartNumber, `Saved WindchillPart ObjectSet bound ${objectNumber}, expected ${expectedPartNumber}.`);
  } else {
    assert(objectNumber, "Saved WindchillPart ObjectSet target did not expose a Number/objectId.");
  }
  assert(version, "Saved WindchillPart ObjectSet target did not expose Version.");
  return {
    savedObjectSetId,
    query: matchedQuery,
    readback,
    objectId: firstRecord.objectId,
    objectNumber,
    version,
    state: state ?? null
  };
}

async function saveWindchillDocumentObjectSet({ apiBase, cookie, projectId, query }) {
  let saved;
  let matchedQuery = query;
  const readback = await readWindchillObjectLayerAttempts({
    apiBase,
    cookie,
    projectId,
    objectTypeId: "WindchillDocument",
    queries: [query, "0000000086", ""]
  });
  const objectLayerCandidates = readback.flatMap((entry) => entry.objectIds);
  const attempts = [
    ...unique([query, "0000000086", ...objectLayerCandidates, ""])
      .map((candidate) => ({ label: candidate || "first-document", query: candidate })),
    { label: "number-filter-0000000086", filters: { number: "0000000086" } },
    { label: "Number-filter-0000000086", filters: { Number: "0000000086" } }
  ];
  for (const candidate of attempts) {
    saved = await requestJson(`${apiBase}/api/v1/object-sets/save?projectId=${encodeURIComponent(projectId)}`, {
      method: "POST",
      cookie,
      body: {
        name: `Windchill enabled-write document target ${candidate.label}`,
        description: "Saved ObjectSet target used by enabled-write Windchill smoke.",
        owner: "windchill-enabled-write-smoke",
        query: {
          objectTypeId: "WindchillDocument",
          ...(candidate.query ? { query: candidate.query } : {}),
          ...(candidate.filters ? { filters: candidate.filters } : {}),
          limit: 1
        }
      }
    });
    if ((saved.objectSet?.total ?? 0) > 0) {
      matchedQuery = candidate.label;
      break;
    }
  }
  const savedObjectSetId = saved.objectSet?.objectSetId;
  const firstRecord = saved.records?.[0];
  const objectNumber = targetProperty(firstRecord, "Number", "number") ?? firstRecord?.objectId;
  const version = targetProperty(firstRecord, "Version", "version", "Revision", "revision");
  const state = targetProperty(firstRecord, "State", "state");
  assert(savedObjectSetId, "Saved WindchillDocument ObjectSet did not return an objectSetId.");
  if ((saved.objectSet?.total ?? 0) <= 0) {
    return {
      skipped: true,
      reason: `Saved WindchillDocument ObjectSet did not capture any documents for query ${query}.`,
      query: matchedQuery,
      readback
    };
  }
  assert(objectNumber, "Saved WindchillDocument ObjectSet target did not expose a Number/objectId.");
  assert(version, "Saved WindchillDocument ObjectSet target did not expose Version.");
  return {
    savedObjectSetId,
    query: matchedQuery,
    readback,
    objectId: firstRecord.objectId,
    objectNumber,
    version,
    state: state ?? null
  };
}

function unique(values) {
  return Array.from(new Set(values.filter((value) => typeof value === "string")));
}

function targetProperty(record, ...keys) {
  for (const key of keys) {
    const value = record?.properties?.[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

async function readWindchillObjectLayerAttempts({ apiBase, cookie, projectId, objectTypeId, queries, limit = 5 }) {
  const attempts = [];
  for (const query of unique(queries)) {
    const response = await readWindchillObjectLayer({
      apiBase,
      cookie,
      projectId,
      objectTypeId,
      query,
      limit
    });
    attempts.push({
      query: query || "",
      ...objectLayerSummary(response)
    });
  }
  return attempts;
}

async function readWindchillObjectLayer({ apiBase, cookie, projectId, objectTypeId, query, limit = 5 }) {
  const search = new URLSearchParams({
    projectId,
    objectTypeId,
    limit: String(limit)
  });
  if (query) search.set("q", query);
  return requestJson(`${apiBase}/api/v1/objects?${search.toString()}`, { cookie });
}

function objectLayerSummary(response) {
  const records = Array.isArray(response?.records) ? response.records : [];
  const objectIds = records
    .map((record) => record?.objectId)
    .filter((objectId) => typeof objectId === "string" && objectId.trim())
    .map((objectId) => objectId.trim());
  const firstRecord = records[0] ?? null;
  return {
    total: response?.total ?? records.length,
    objectIds,
    firstObject: firstRecord ? {
      objectId: firstRecord.objectId,
      objectTypeId: firstRecord.objectTypeId,
      number: targetProperty(firstRecord, "Number", "number") ?? firstRecord.objectId ?? null,
      version: targetProperty(firstRecord, "Version", "version", "Revision", "revision") ?? null,
      state: targetProperty(firstRecord, "State", "state") ?? null
    } : null
  };
}

async function windchillPartLookup(number) {
  const endpoint = `${normalizeApiRoot(windchillWrsApiRoot)}/ProdMgmt/Parts?$filter=Number eq '${odataStringLiteral(number)}'&$top=5`;
  const url = `${normalizeBaseUrl(windchillBaseUrl)}${endpoint}`;
  return requestJson(url, {
    headers: {
      authorization: `Basic ${Buffer.from(`${windchillUsername}:${windchillPassword}`).toString("base64")}`
    }
  });
}

async function windchillPartUsesLookup(partId) {
  const endpoint = `${normalizeApiRoot(windchillWrsApiRoot)}/ProdMgmt/Parts('${encodeURIComponent(partId)}')/Uses?$expand=Uses`;
  const url = `${normalizeBaseUrl(windchillBaseUrl)}${endpoint}`;
  return requestJson(url, {
    headers: {
      authorization: `Basic ${Buffer.from(`${windchillUsername}:${windchillPassword}`).toString("base64")}`
    }
  });
}

async function windchillDocumentLookup(number) {
  const endpoint = `${normalizeApiRoot(windchillWrsApiRoot)}/DocMgmt/Documents?$filter=Number eq '${odataStringLiteral(number)}'&$top=5`;
  const url = `${normalizeBaseUrl(windchillBaseUrl)}${endpoint}`;
  return requestJson(url, {
    headers: {
      authorization: `Basic ${Buffer.from(`${windchillUsername}:${windchillPassword}`).toString("base64")}`
    }
  });
}

async function windchillCredentialProbe(username, password) {
  const response = await fetch(`${normalizeBaseUrl(windchillBaseUrl)}${normalizeApiRoot(windchillWrsApiRoot)}/DataAdmin/Containers?$top=1`, {
    headers: {
      accept: "application/json",
      authorization: basicAuth(username, password)
    }
  });
  const responsePreview = await readJsonResponse(response);
  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    responsePreview: response.ok ? { count: windchillRecords(responsePreview).length } : responsePreview
  };
}

async function windchillCheckoutDocumentAs({ documentId, username, password }) {
  const headers = await windchillCsrfHeaders(username, password);
  const endpoint = `${normalizeApiRoot(windchillWrsApiRoot)}/DocMgmt/Documents('${encodeURIComponent(documentId)}')/PTC.DocMgmt.CheckOut`;
  const response = await fetch(`${normalizeBaseUrl(windchillBaseUrl)}${endpoint}`, {
    method: "POST",
    headers,
    body: "{}"
  });
  const responsePreview = await readJsonResponse(response);
  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    responsePreview,
    workingCopyId: responsePreview?.ID,
    checkoutState: responsePreview?.CheckoutState
  };
}

async function windchillUndoCheckoutDocumentAs({ documentId, username, password }) {
  const headers = await windchillCsrfHeaders(username, password);
  const endpoint = `${normalizeApiRoot(windchillWrsApiRoot)}/DocMgmt/Documents('${encodeURIComponent(documentId)}')/PTC.DocMgmt.UndoCheckOut`;
  const response = await fetch(`${normalizeBaseUrl(windchillBaseUrl)}${endpoint}`, {
    method: "POST",
    headers,
    body: "{}"
  });
  const responsePreview = await readJsonResponse(response);
  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    responsePreview,
    checkoutState: responsePreview?.CheckoutState
  };
}

async function windchillCsrfHeaders(username, password) {
  const authorization = basicAuth(username, password);
  const response = await fetch(`${normalizeBaseUrl(windchillBaseUrl)}/Windchill/servlet/odata/v3/PTC/GetCSRFToken()`, {
    headers: {
      accept: "application/json, */*;q=0.5",
      authorization
    }
  });
  const body = await readJsonResponse(response);
  if (!response.ok) {
    throw new Error(`Windchill CSRF nonce request for ${username} returned HTTP ${response.status}: ${JSON.stringify(body)}`);
  }
  if (!body?.NonceKey || !body?.NonceValue) {
    throw new Error(`Windchill CSRF nonce response for ${username} did not include NonceKey and NonceValue.`);
  }
  return {
    accept: "application/json, */*;q=0.5",
    authorization,
    "content-type": "application/json",
    [body.NonceKey]: body.NonceValue,
    ...cookieHeaderFromResponse(response)
  };
}

function cookieHeaderFromResponse(response) {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) return {};
  const cookie = setCookie
    .split(/,(?=\s*[^;,=\s]+=[^;,]+)/)
    .map((entry) => entry.split(";")[0]?.trim())
    .filter(Boolean)
    .join("; ");
  return cookie ? { cookie } : {};
}

function basicAuth(username, password) {
  return `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
}

async function windchillContainerLookup(name) {
  const endpoint = `${normalizeApiRoot(windchillWrsApiRoot)}/DataAdmin/Containers?$filter=Name eq '${odataStringLiteral(name)}'&$top=5`;
  const url = `${normalizeBaseUrl(windchillBaseUrl)}${endpoint}`;
  const response = await requestJson(url, {
    headers: {
      authorization: `Basic ${Buffer.from(`${windchillUsername}:${windchillPassword}`).toString("base64")}`
    }
  });
  const records = windchillRecords(response);
  const exact = records.find((record) => record?.Name === name);
  if (!exact?.ID) {
    throw new Error(`Windchill container '${name}' was not found.`);
  }
  return exact;
}

function windchillRecords(response) {
  return Array.isArray(response?.value) ? response.value : [];
}

async function bootstrap(apiBase) {
  const response = await fetch(`${apiBase}/api/v1/auth/bootstrap`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-requested-with": "XMLHttpRequest"
    },
    body: JSON.stringify({
      username: "windchill_enabled_write_admin",
      email: "windchill-enabled-write@example.com",
      displayName: "Windchill Enabled Write Admin",
      password: "WindchillEnabledWrite!2026"
    })
  });
  const body = await readJsonResponse(response);
  if (!response.ok) {
    throw new Error(`Auth bootstrap failed: ${response.status} ${JSON.stringify(body)}`);
  }
  return {
    body,
    cookie: response.headers.get("set-cookie")?.split(";")[0]
  };
}

async function requestJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers: {
        accept: "application/json",
        ...(options.body ? { "content-type": "application/json", "x-requested-with": "XMLHttpRequest" } : {}),
        ...(options.cookie ? { cookie: options.cookie } : {}),
        ...(options.headers ?? {})
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal
    });
    const body = await readJsonResponse(response);
    if (!response.ok) {
      throw new Error(`${options.method ?? "GET"} ${url} failed: ${response.status} ${JSON.stringify(body)}`);
    }
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

async function readJsonResponse(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { raw: text };
  }
}

async function waitForJson(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      return await requestJson(url);
    } catch (error) {
      lastError = error;
      await sleep(750);
    }
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

function startProcess(name, args, env, stdoutPath, stderrPath) {
  const child = spawn(process.execPath, [tsxCliPath(), ...args], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      ...env
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  child.stdout.pipe(createWriteStream(stdoutPath, { flags: "a" }));
  child.stderr.pipe(createWriteStream(stderrPath, { flags: "a" }));
  child.once("exit", (code, signal) => {
    if (!child.stopping && code !== 0 && signal === null) {
      console.error(`${name} exited with code ${code}; see ${stderrPath}`);
    }
  });
  return child;
}

async function stopChildren(items) {
  await Promise.all(items.map((child) => {
    child.stopping = true;
    return stopProcessTree(child.pid);
  }));
}

function stopProcessTree(pid) {
  if (!pid) return Promise.resolve();
  return new Promise((resolveStop) => {
    const killer = process.platform === "win32"
      ? spawn("taskkill", ["/pid", String(pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" })
      : spawn("kill", ["-TERM", `-${pid}`], { stdio: "ignore" });
    killer.once("exit", () => resolveStop());
    killer.once("error", () => resolveStop());
  });
}

function freePort() {
  return new Promise((resolveFree, rejectFree) => {
    const server = net.createServer();
    server.once("error", rejectFree);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === "object") resolveFree(address.port);
        else rejectFree(new Error("Could not allocate a local port."));
      });
    });
  });
}

function envValue(...names) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function requiredEnvValue(...names) {
  const value = envValue(...names);
  if (value) return value;
  throw new Error(`Set one of: ${names.join(", ")}`);
}

function directEgressPolicyJson(baseUrl, policyId) {
  const url = new URL(baseUrl);
  const protocol = url.protocol === "http:" ? "http" : "https";
  const port = Number(url.port || (protocol === "http" ? 80 : 443));
  return JSON.stringify([{
    kind: "data_connection_network_egress_policy",
    policyId,
    name: "Windchill enabled-write direct streaming smoke",
    mode: "direct_egress",
    status: "active",
    address: { type: net.isIP(url.hostname) ? "ip" : "dns", value: url.hostname },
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
  const projectId = envValue("WINDCHILL_SMOKE_PROJECT_ID", "FOUNDRY_PROJECT_ID");
  if (!projectId) throw new Error("WINDCHILL_SMOKE_PROJECT_ID or FOUNDRY_PROJECT_ID is required; use the current project id.");
  return projectId;
}

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function compactTimestamp(value) {
  return value.replace(/\D/g, "").slice(0, 14);
}

function normalizeBaseUrl(value) {
  return value.trim().replace(/\/+$/, "");
}

function normalizeApiRoot(value) {
  const trimmed = value.trim();
  return `/${trimmed.replace(/^\/+|\/+$/g, "")}`;
}

function odataStringLiteral(value) {
  return value.replace(/'/g, "''");
}

function displayValue(value) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    return value.Display ?? value.Value ?? "";
  }
  return "";
}

function tsxCliPath() {
  return resolve(REPO_ROOT, "node_modules/tsx/dist/cli.mjs");
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
