#!/usr/bin/env node

import process from "node:process";
import {
  loadPlatformDotEnv,
  platformRequestJson,
} from "../../lib/platform_authenticated_api.mjs";

const appId = "mainland-china-shrimp-mobile";
const productId = "mainland-china-shrimp-operations";
const requiredObjectTypeIds = [
  "AquacultureFarm", "CultureUnit", "ShrimpBatch", "SensorDevice", "WaterQualityReading",
  "FeedingEvent", "HealthEvent", "EquipmentWorkOrder", "HarvestPlan", "CustomerOrder",
];
const requiredActionTypeIds = [
  "mcsp.record-feeding", "mcsp.record-water-quality", "mcsp.record-health-event",
  "mcsp.create-equipment-work-order",
];
const requiredFunctionIds = [
  "ri.cedgeco.main.logic-function.mcsp.record-feeding.plan",
  "ri.cedgeco.main.logic-function.mcsp.record-water-quality.plan",
  "ri.cedgeco.main.logic-function.mcsp.record-health-event.plan",
  "ri.cedgeco.main.logic-function.mcsp.create-equipment-work-order.plan",
];

await loadPlatformDotEnv(new URL("../../../.env", import.meta.url));

const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const organizationId = process.env.PLATFORM_AUTH_ADMIN_ORGANIZATION_ID ?? "platform";
const spaceId = process.env.PLATFORM_AUTH_ADMIN_SPACE_ID ?? "platform-default";
const username = process.env.PLATFORM_AUTH_ADMIN_USERNAME
  ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME
  ?? "admin";
const password = process.env.PLATFORM_AUTH_ADMIN_PASSWORD
  ?? process.env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD;
if (!password) throw new Error("A configured platform administrator password is required for runtime verification.");

const login = await platformRequestJson(apiBase, "/api/v1/auth/native/login", {
  method: "POST",
  body: {
    organizationId,
    spaceId,
    usernameOrEmail: username,
    password,
    device: {
      deviceId: "mainland-china-shrimp-runtime-verifier",
      deviceName: "Mainland China Shrimp runtime verifier",
      platform: "android",
      appId,
      appVersion: "0.1.3",
    },
  },
});
if (!login.ok) throw new Error(`Native login returned HTTP ${login.status}: ${publicBody(login.body)}`);
const accessToken = requiredString(login.body?.accessToken, "native access token");

let provisioning;
for (let attempt = 0; attempt < 3; attempt += 1) {
  const response = await nativeRequest("/api/v1/mobile/workspace-provisioning", {
    method: "POST",
    body: {},
  });
  provisioning = response.provisioning;
  if (provisioning?.status !== "installing") break;
}
if (!provisioning || typeof provisioning !== "object") {
  throw new Error("Mobile provisioning did not return a provisioning record.");
}

const projectId = typeof provisioning.projectId === "string" ? provisioning.projectId : undefined;
let installation;
let actionTestRuns = [];
let logicRuns = [];
let directFunctionProbe = null;
let directArtifactProbe = null;
let functionDefinitionProbe = null;
let buildProbe = null;
let generatedDrafts = [];
let installedSurfaceProbe = null;
let governedMobileWriteProbe = null;
if (projectId) {
  const query = new URLSearchParams({ projectId, productId, limit: "20" });
  const page = await nativeRequest(`/api/v1/marketplace/installations?${query.toString()}`);
  installation = Array.isArray(page.items)
    ? page.items.find((item) => item?.installationId === provisioning.installationId)
    : undefined;
  for (const draftId of installation?.generatedDraftIds ?? []) {
    const draftResponse = await platformRequestJson(
      apiBase,
      `/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}?projectId=${encodeURIComponent(projectId)}`,
      { authorization: `Bearer ${accessToken}` },
    );
    const draft = draftResponse.body?.draft;
    generatedDrafts.push(draftResponse.ok ? {
      draftId: draft?.draftId,
      kind: draft?.kind,
      status: draft?.status,
      revision: draft?.revision,
      validation: draft?.validation,
      workingState: draft?.ontologyWorkingState ? {
        affectedResources: draft.ontologyWorkingState.affectedResources?.length ?? 0,
        mergeChecks: draft.ontologyWorkingState.mergeChecks,
        canPublish: draft.ontologyWorkingState.canPublish,
      } : undefined,
      payloadKeys: draft?.payload && typeof draft.payload === "object" ? Object.keys(draft.payload) : [],
      payloadIdentity: draft?.payload && typeof draft.payload === "object" ? {
        id: draft.payload.id,
        productId: draft.payload.productId,
        installationId: draft.payload.installationId,
      } : undefined,
    } : { draftId, httpStatus: draftResponse.status, error: draftResponse.body?.error });
  }
  const projectQuery = `projectId=${encodeURIComponent(projectId)}`;
  const [objectTypes, links, actions, functions, resources, shrimpBatches] = await Promise.all([
    optionalNativeRequest(`/api/v1/ontology/object-types?${projectQuery}`),
    optionalNativeRequest(`/api/v1/ontology/links?${projectQuery}`),
    optionalNativeRequest(`/api/v1/action-types?${projectQuery}`),
    optionalNativeRequest(`/api/v1/logic/functions?${projectQuery}`),
    optionalNativeRequest(`/api/v1/projects/${encodeURIComponent(projectId)}/resources?limit=100`),
    optionalNativeRequest("/api/v1/objects/query-page", {
      method: "POST",
      body: { projectId, objectTypeId: "ShrimpBatch", limit: 5 },
    }),
  ]);
  installedSurfaceProbe = {
    objectTypes: objectTypes.objectTypes?.length ?? 0,
    links: links.links?.length ?? 0,
    actions: actions.actionTypes?.length ?? 0,
    stableFunctions: (functions.functions ?? []).filter((definition) => definition?.status === "stable").length,
    projectResources: resources.items?.length ?? 0,
    resourceTypes: [...new Set((resources.items ?? []).map((resource) => resource?.resourceType).filter(Boolean))].sort(),
    dataPipelines: (resources.items ?? [])
      .filter((resource) => resource?.resourceType === "data-pipeline")
      .map((resource) => ({
        resourceId: resource.resourceId,
        name: resource.name,
        sourceResourceId: resource.marketplace?.sourceResourceId,
        productId: resource.marketplace?.productId,
        installationId: resource.marketplace?.installationId,
      })),
    shrimpBatches: shrimpBatches.total ?? shrimpBatches.items?.length ?? 0,
    shrimpBatchIds: (shrimpBatches.items ?? []).map((item) => item?.objectId).filter(Boolean),
    requiredObjectTypesPresent: requiredObjectTypeIds.every((id) =>
      (objectTypes.objectTypes ?? []).some((definition) => definition?.id === id)),
    requiredActionsPresent: requiredActionTypeIds.every((id) =>
      (actions.actionTypes ?? []).some((definition) => definition?.id === id)),
    requiredFunctionsPresent: requiredFunctionIds.every((id) =>
      (functions.functions ?? []).some((definition) => definition?.id === id && definition?.status === "stable")),
    bootstrapPipelinePresent: (installation?.resourceStates ?? []).some((state) =>
      state?.kind === "data_pipeline"
      && state?.resourceId === "mainland-china-shrimp-synthetic-bootstrap"
      && state?.status === "materialized"
      && (resources.items ?? []).some((resource) =>
        resource?.resourceId === state.resolvedResourceId
        && resource?.resourceType === "data-pipeline")),
  };
  const proposalMarker = "移动端运行时验收：治理式投喂提案";
  const proposalQuery = new URLSearchParams({ projectId, limit: "100" });
  const existingProposals = await optionalNativeRequest(
    `/api/v1/actions/proposals?${proposalQuery.toString()}`,
  );
  let proposal = (existingProposals.proposals ?? []).find((candidate) => candidate?.question === proposalMarker);
  let created = false;
  if (!proposal) {
    const actionTargetId = "MCSP-MOBILE-RUNTIME-FEED-001";
    const actionTargetSetId = `mobile-action-target:${projectId}:FeedingEvent:${actionTargetId}`;
    const targetSetResponse = await platformRequestJson(
      apiBase,
      `/api/v1/object-sets/save?projectId=${encodeURIComponent(projectId)}`,
      {
        method: "POST",
        authorization: `Bearer ${accessToken}`,
        body: {
          objectSetId: actionTargetSetId,
          name: `Mobile Action target FeedingEvent/${actionTargetId}`,
          description: "Ontology-stable target for a governed mobile create Action proposal.",
          projectId,
          requireNonEmpty: false,
          query: {
            objectTypeId: "FeedingEvent",
            filters: { feedingEventId: actionTargetId },
            projectId,
            scope: "project",
            limit: 1,
          },
        },
      },
    );
    const savedObjectSetId = targetSetResponse.body?.objectSet?.objectSetId;
    const proposalResponse = targetSetResponse.ok && savedObjectSetId
      ? await platformRequestJson(
      apiBase,
      `/api/v1/actions/proposals?projectId=${encodeURIComponent(projectId)}`,
      {
        method: "POST",
        authorization: `Bearer ${accessToken}`,
        body: {
          question: proposalMarker,
          actionTypeId: "mcsp.record-feeding",
          projectId,
          target: `FeedingEvent/${actionTargetId}`,
          savedObjectSetId,
          rationale: "由已认证移动端运行时提交，保留独立审批后执行。",
          persist: true,
          parameters: {
            feedingEventId: actionTargetId,
            batchId: "MCSP-BATCH-2026-A01",
            unitId: "MCSP-POND-A01",
            feedProductName: "移动端运行时验收饲料",
            actualAmountKg: 1,
            occurredAt: "2026-08-26T00:00:00.000Z",
            feedingMethod: "manual",
            dataClassification: "operational",
          },
        },
      },
    ) : targetSetResponse;
    if (!proposalResponse.ok) {
      governedMobileWriteProbe = {
        httpStatus: proposalResponse.status,
        error: proposalResponse.body?.error,
        details: proposalResponse.body?.details,
      };
    } else {
      proposal = proposalResponse.body?.proposal;
      created = true;
    }
  }
  if (proposal) {
    const persistedProposals = await optionalNativeRequest(
      `/api/v1/actions/proposals?${proposalQuery.toString()}`,
    );
    const persisted = (persistedProposals.proposals ?? []).find(
      (candidate) => candidate?.proposalId === proposal.proposalId,
    );
    governedMobileWriteProbe = {
      created,
      persisted: Boolean(persisted),
      proposalId: proposal.proposalId,
      actionTypeId: proposal.actionTypeId,
      status: persisted?.status ?? proposal.status,
      projectId: persisted?.projectId ?? proposal.projectId,
      target: persisted?.target ?? proposal.target,
    };
  }
  const testRunPage = await optionalNativeRequest(
    `/api/v1/action-types/mcsp.record-feeding/test-runs?projectId=${encodeURIComponent(projectId)}&limit=5`,
  );
  actionTestRuns = (Array.isArray(testRunPage.items) ? testRunPage.items : [])
    .slice(0, 5)
    .map(safeActionTestRun);
  const logicRunPage = await optionalNativeRequest(
    `/api/v1/logic/runs?projectId=${encodeURIComponent(projectId)}&limit=10`,
  );
  logicRuns = (Array.isArray(logicRunPage.runs) ? logicRunPage.runs : [])
    .filter((run) => run?.functionId === "ri.cedgeco.main.logic-function.mcsp.record-feeding.plan")
    .slice(0, 5)
    .map(safeLogicRun);
  const probe = await platformRequestJson(
    apiBase,
    `/api/v1/logic/runs?projectId=${encodeURIComponent(projectId)}`,
    {
      method: "POST",
      authorization: `Bearer ${accessToken}`,
      body: {
        functionId: "ri.cedgeco.main.logic-function.mcsp.record-feeding.plan",
        version: "1.0.2",
        dryRun: true,
        input: {
          feedingEventId: "mobile-runtime-test-feeding",
          batchId: "batch-mcsp-001",
          unitId: "unit-mcsp-pond-01",
          feedProductName: "Runtime verification feed",
          actualAmountKg: 1,
          occurredAt: "2026-08-26T00:00:00.000Z",
          dataClassification: "operational",
        },
      },
    },
  );
  directFunctionProbe = probe.ok
    ? { httpStatus: probe.status, run: safeLogicRun(probe.body?.run) }
    : { httpStatus: probe.status, error: probe.body?.error, details: probe.body?.details };
  const buildId = "ri.cedgeco.main.logic-function.mcsp.record-feeding.plan.build.1.0.2";
  const definitionResponse = await platformRequestJson(
    apiBase,
    `/api/v1/logic/functions/${encodeURIComponent("ri.cedgeco.main.logic-function.mcsp.record-feeding.plan")}?projectId=${encodeURIComponent(projectId)}`,
    { authorization: `Bearer ${accessToken}` },
  );
  functionDefinitionProbe = definitionResponse.ok ? {
    httpStatus: definitionResponse.status,
    definition: definitionResponse.body?.function ? {
      id: definitionResponse.body.function.id,
      version: definitionResponse.body.function.version,
      status: definitionResponse.body.function.status,
      runtime: definitionResponse.body.function.runtime,
      source: definitionResponse.body.function.source,
    } : undefined,
  } : { httpStatus: definitionResponse.status, error: definitionResponse.body?.error };
  const buildResponse = await platformRequestJson(
    apiBase,
    `/api/v1/code/builds/${encodeURIComponent(buildId)}`,
    { authorization: `Bearer ${accessToken}` },
  );
  buildProbe = buildResponse.ok ? {
    httpStatus: buildResponse.status,
    build: buildResponse.body?.build ? {
      buildId: buildResponse.body.build.buildId,
      repoId: buildResponse.body.build.repoId,
      status: buildResponse.body.build.status,
      artifact: buildResponse.body.build.artifact,
    } : undefined,
  } : { httpStatus: buildResponse.status, error: buildResponse.body?.error };
  const artifactProbe = await platformRequestJson(
    apiBase,
    `/api/v1/code/builds/${encodeURIComponent(buildId)}/execute`,
    {
      method: "POST",
      authorization: `Bearer ${accessToken}`,
      body: {
        entrypoint: "main.js",
        functionName: "default",
        input: {
          feedingEventId: "mobile-runtime-test-feeding",
          batchId: "batch-mcsp-001",
          unitId: "unit-mcsp-pond-01",
          feedProductName: "Runtime verification feed",
          actualAmountKg: 1,
          occurredAt: "2026-08-26T00:00:00.000Z",
          dataClassification: "operational",
        },
        arguments: [
          "mobile-runtime-test-feeding",
          "batch-mcsp-001",
          "unit-mcsp-pond-01",
          "Runtime verification feed",
          undefined,
          1,
          "2026-08-26T00:00:00.000Z",
          undefined,
          undefined,
          "operational",
        ],
      },
    },
  );
  directArtifactProbe = artifactProbe.ok ? {
    httpStatus: artifactProbe.status,
    status: artifactProbe.body?.status,
    error: artifactProbe.body?.error,
    output: artifactProbe.body?.output,
    stderr: artifactProbe.body?.stderr,
  } : {
    httpStatus: artifactProbe.status,
    error: artifactProbe.body?.error,
    details: artifactProbe.body?.details,
  };
}

const runtimeOk = provisioning.status === "ready"
  && installation?.status === "installed"
  && installation?.activation?.status === "active"
  && installation?.job?.phase === "completed"
  && installation?.build?.status === "succeeded"
  && generatedDrafts.length === 5
  && generatedDrafts.every((draft) => draft?.status === "published" && draft?.validation?.ok === true)
  && directFunctionProbe?.httpStatus === 200
  && directFunctionProbe?.run?.status === "completed"
  && directArtifactProbe?.httpStatus === 200
  && directArtifactProbe?.status === "succeeded"
  && installedSurfaceProbe?.requiredObjectTypesPresent === true
  && installedSurfaceProbe?.requiredActionsPresent === true
  && installedSurfaceProbe?.requiredFunctionsPresent === true
  && installedSurfaceProbe?.bootstrapPipelinePresent === true
  && installedSurfaceProbe?.shrimpBatches >= 2
  && governedMobileWriteProbe?.persisted === true
  && governedMobileWriteProbe?.status === "draft";

console.log(JSON.stringify({
  ok: runtimeOk,
  kind: "mainland_china_shrimp_mobile_runtime_verification",
  nativeSession: {
    credentialSource: login.body?.session?.credentialSource,
    appId: login.body?.session?.nativeDevice?.appId,
    organizationId: login.body?.session?.organizationId,
    spaceId: login.body?.session?.spaceId,
  },
  provisioning: {
    status: provisioning.status,
    blockCode: provisioning.blockCode,
    projectId: provisioning.projectId,
    projectName: provisioning.projectName,
    installationId: provisioning.installationId,
    installationStatus: provisioning.installationStatus,
    message: provisioning.message,
    issues: provisioning.issues,
  },
  installation: installation ? {
    status: installation.status,
    version: installation.version,
    activationStatus: installation.activation?.status,
    jobPhase: installation.job?.phase,
    buildStatus: installation.build?.status,
    generatedDrafts: installation.generatedDraftIds?.length ?? 0,
    resourceStates: installation.resourceStates?.length ?? 0,
    failureReason: installation.failureReason,
  } : null,
  actionTestRuns,
  logicRuns,
  directFunctionProbe,
  directArtifactProbe,
  functionDefinitionProbe,
  buildProbe,
  installedSurfaceProbe,
  governedMobileWriteProbe,
  generatedDrafts,
}, null, 2));

if (!runtimeOk) process.exitCode = 1;

async function nativeRequest(path, options = {}) {
  const response = await platformRequestJson(apiBase, path, {
    ...options,
    authorization: `Bearer ${accessToken}`,
  });
  if (!response.ok) {
    throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${publicBody(response.body)}`);
  }
  return response.body;
}

async function optionalNativeRequest(path, options = {}) {
  const response = await platformRequestJson(apiBase, path, {
    ...options,
    authorization: `Bearer ${accessToken}`,
  });
  return response.ok && response.body && typeof response.body === "object" ? response.body : {};
}

function requiredString(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is missing.`);
  return value;
}

function publicBody(value) {
  if (!value || typeof value !== "object") return JSON.stringify(value);
  const safe = { ...value };
  delete safe.accessToken;
  delete safe.refreshToken;
  return JSON.stringify(safe);
}

function safeActionTestRun(run) {
  return {
    testRunId: run?.testRunId,
    status: run?.status,
    resultComputed: run?.resultComputed,
    functionRunId: run?.functionRunId,
    blockers: run?.blockers,
    warnings: run?.warnings,
  };
}

function safeLogicRun(run) {
  return {
    runId: run?.runId,
    functionId: run?.functionId,
    functionVersion: run?.functionVersion,
    status: run?.status,
    problems: run?.problems,
    providerError: run?.providerError,
    outputKeys: run?.outputs && typeof run.outputs === "object" ? Object.keys(run.outputs) : [],
  };
}
