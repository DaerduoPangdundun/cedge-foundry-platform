#!/usr/bin/env node

import { readFile } from "node:fs/promises";

const API_BASE = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/, "");
const blueprintPath = process.env.ENGINEERING_COST_PIPELINE_BLUEPRINT?.trim();
if (!blueprintPath) throw new Error("Set ENGINEERING_COST_PIPELINE_BLUEPRINT to an authorized blueprint JSON file.");
const apply = process.argv.includes("--apply");
const blueprintText = await readFile(blueprintPath, "utf8");
const blueprint = JSON.parse(blueprintText);
const PROJECT_ID = blueprint.projectId;
const PIPELINE_ID = blueprint.pipelineId;
const RESOURCE_TYPE = blueprint.resourceType;
const SOURCE_ID = blueprint.inputs[0].sourceId;
const CONNECTOR_SYNC_ID = blueprint.inputs[0].syncId;
const OUTPUT_NAME = blueprint.outputs[0].outputName;
const OBJECT_TYPE_ID = blueprint.outputs[0].objectTypeId;
const DRAFT_ID = `mapping-blueprint:${PIPELINE_ID}:fire-extinguisher-takeoff`;

let cookie = "";
let csrfToken = "";
await loadDotEnv();
await authenticate();

const projectScope = new URLSearchParams({ projectId: PROJECT_ID });
const [registry, mirrorResponse, resources] = await Promise.all([
  requestJson(`/api/v1/data-connection/sources?${projectScope}`),
  requestJson(`/api/v1/data-connection/source-mirrors?${new URLSearchParams({ projectId: PROJECT_ID, sourceId: SOURCE_ID, targetObjectTypeId: "CadTakeoffSummary", limit: "200" })}`),
  allProjectResources()
]);
const source = (registry.sources ?? []).find((candidate) => candidate.id === SOURCE_ID);
assert(source?.status === "ready" || source?.status === "partial", `CAD Source ${SOURCE_ID} is not available.`);
const summarySyncId = (source.syncIds ?? []).find((id) => id === CONNECTOR_SYNC_ID || id.endsWith(`:${CONNECTOR_SYNC_ID}`));
assert(summarySyncId, `CAD Source ${SOURCE_ID} has no configured ${CONNECTOR_SYNC_ID} sync.`);
const mirrors = (mirrorResponse.mirrors ?? []).filter((mirror) => mirror.sourceId === SOURCE_ID
  && mirror.targetObjectTypeId === "CadTakeoffSummary");
assert(mirrors.length === 1, `Expected one CadTakeoffSummary mirror; found ${mirrors.length}.`);
const mirror = mirrors[0];
assert(mirror.status === "healthy" && mirror.rowsMirrored > 0 && mirror.lastSuccessfulRunId,
  "CadTakeoffSummary mirror is not healthy and committed.");
const existing = resources.find((resource) => resource.resourceId === PIPELINE_ID);
if (existing) {
  assert(existing.resourceType === RESOURCE_TYPE, `Existing resource ${PIPELINE_ID} has the wrong type.`);
  assert(existing.metadata?.architectureRole === "lightweight-engineering-cost-business-pipeline",
    `Existing resource ${PIPELINE_ID} is not owned by this architecture contract.`);
}

const report = {
  ok: true,
  kind: "engineering_cost_fire_extinguisher_pipeline_deployment",
  mode: apply ? "apply" : "dry_run",
  projectId: PROJECT_ID,
  resourceId: PIPELINE_ID,
  sourceId: SOURCE_ID,
  syncId: summarySyncId,
  sourceMirror: {
    mirrorId: mirror.mirrorId,
    targetObjectTypeId: mirror.targetObjectTypeId,
    rowsMirrored: mirror.rowsMirrored,
    activeViewTransactionId: mirror.lastSuccessfulRunId
  },
  plan: {
    action: existing ? "reconcile_materialize_redeploy" : "create_materialize_deploy",
    connectorRole: "cad_parsing_spatial_evidence_symbol_candidates_quantity_primitives_summary",
    platformRole: "project_business_rules_review_gate_ontology_publication",
    outputName: OUTPUT_NAME,
    objectTypeId: OBJECT_TYPE_ID
  },
  result: null
};

if (apply) report.result = await deploy(existing);
console.log(JSON.stringify(report, null, 2));

async function deploy(existingResource) {
  const newlyCreated = !existingResource;
  let workspaceSaved = false;
  if (newlyCreated) {
    await requestJson(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources`, {
      method: "POST",
      body: {
        resourceId: PIPELINE_ID,
        name: blueprint.name,
        kind: "workspace",
        resourceType: RESOURCE_TYPE,
        status: "active",
        icon: "flow-branch",
        section: "data",
        tags: ["engineering-cost", "cad", "fire-protection", "governed"],
        metadata: {
          architectureRole: "lightweight-engineering-cost-business-pipeline",
          heavyConnectorId: "platform.cad-takeoff-open-source",
          sourceId: SOURCE_ID,
          inputObjectTypeId: "CadTakeoffSummary",
          outputObjectTypeId: OBJECT_TYPE_ID,
          managedBy: "tools/integrations/cad-takeoff/deploy_engineering_cost_fire_extinguisher_pipeline.mjs"
        }
      }
    }, [201]);
  }
  const scope = new URLSearchParams({ projectId: PROJECT_ID, resourceId: PIPELINE_ID, resourceType: RESOURCE_TYPE });
  const originalResponse = await requestJson(`/api/v1/pipeline/workspace?${scope}`);
  const original = originalResponse.workspace;
  try {
    assert(!(original.localUploads ?? []).length && !(original.localTransforms ?? []).length
      && !(original.localJoins ?? []).length && !(original.localUnions ?? []).length,
    `Pipeline ${PIPELINE_ID} contains unrelated local workspace state.`);
    const candidate = {
      ...original,
      layout: { ...(original.layout ?? {}), pipelineStarted: true, localDeploymentStatus: "dirty" },
      mappingBlueprints: [{
        id: DRAFT_ID,
        name: blueprint.name,
        importedAt: new Date().toISOString(),
        sourceJson: blueprintText,
        inputSourceIds: [SOURCE_ID],
        outputNames: [OUTPUT_NAME],
        targetObjectTypeId: OBJECT_TYPE_ID,
        maxObservationAgeMinutes: blueprint.freshnessPolicy.maxSourceAgeMinutes,
        status: "prepared"
      }],
      localOutputs: (original.localOutputs ?? []).filter((output) => output.targetName !== OUTPUT_NAME)
    };
    await requestJson(`/api/v1/pipeline/workspace?${scope}`, {
      method: "PUT",
      body: { workspace: candidate, expectedResourceUpdatedAt: originalResponse.resource.updatedAt }
    });
    workspaceSaved = true;
    const materializedResponse = await requestJson(`/api/v1/pipeline/mapping-blueprints/materialize?${scope}`, {
      method: "POST",
      body: { draftId: DRAFT_ID }
    });
    const materialized = materializedResponse.workspace;
    const output = materialized.localOutputs?.find((candidateOutput) => candidateOutput.targetName === OUTPUT_NAME);
    assert(output?.ontologyOutput?.objectTypeId === OBJECT_TYPE_ID, `Pipeline did not materialize ${OBJECT_TYPE_ID}.`);
    assert(output.preview?.rowCount === output.preview?.rows?.length && output.preview.rowCount >= 2,
      "Pipeline did not materialize a complete engineering quantity candidate output.");
    assert(output.materializationProvenance?.activeViewTransactionIds?.includes(mirror.lastSuccessfulRunId),
      "Pipeline output is missing Dataset Kernel active-view proof from the CAD summary mirror.");
    const columns = new Map(output.preview.columns.map((column, index) => [column.key, index]));
    const byLayer = new Map(output.preview.rows.map((row) => [row[columns.get("sourceLayer")], row]));
    const included = byLayer.get("AI_独立灭火器_计入");
    const excluded = byLayer.get("AI_箱自带_不计");
    assert(included?.[columns.get("positionCount")] === "39" && included?.[columns.get("quantity")] === "78",
      "Independent extinguisher W17 mapping did not produce 39 positions / 78 units.");
    assert(excluded?.[columns.get("positionCount")] === "30" && excluded?.[columns.get("quantity")] === "0"
      && excluded?.[columns.get("decision")] === "exclude",
    "Cabinet-contained extinguisher W17 exclusion did not produce 30 excluded positions.");
    assert(output.preview.rows.every((row) => row[columns.get("boqMappingStatus")] === "candidate_required"),
      "Pipeline fabricated or prematurely approved a BOQ mapping.");
    const deploymentScope = {
      mode: "allOutputs",
      joinCount: 0,
      joinIds: [],
      outputCount: 1,
      outputIds: [output.id],
      syncCount: 1,
      syncIds: [summarySyncId]
    };
    const deployed = (await requestJson(`/api/v1/pipeline/deploy?${scope}`, {
      method: "POST",
      body: {
        workspace: materialized,
        scope: deploymentScope,
        expectedResourceUpdatedAt: materializedResponse.resource.updatedAt
      }
    })).workspace;
    const artifact = deployed.deployment?.artifacts?.find((candidateArtifact) => candidateArtifact.targetId === output.id);
    assert(deployed.deployment?.status === "succeeded" && artifact?.rowCount === output.preview.rowCount,
      "Engineering cost Pipeline deployment did not publish the complete governed output.");
    assert(artifact.provenance?.sourceIds?.includes(SOURCE_ID)
      && artifact.provenance?.syncIds?.includes(summarySyncId),
    "Deployment artifact lost CAD Source or summary Sync lineage.");
    return {
      deploymentId: deployed.deployment.id,
      deploymentStatus: deployed.deployment.status,
      outputId: output.id,
      objectTypeId: output.ontologyOutput.objectTypeId,
      rowCount: artifact.rowCount,
      includedExtinguisherPositions: 39,
      includedExtinguisherQuantity: 78,
      excludedCabinetPositions: 30,
      reviewRequiredRows: output.preview.rows.filter((row) => row[columns.get("reviewStatus")] === "review_required").length,
      boqCandidateRows: output.preview.rows.filter((row) => row[columns.get("boqMappingStatus")] === "candidate_required").length,
      sourceIds: artifact.provenance.sourceIds,
      syncIds: artifact.provenance.syncIds,
      activeViewTransactionIds: output.materializationProvenance.activeViewTransactionIds
    };
  } catch (error) {
    if (newlyCreated && !workspaceSaved) {
      await requestJson(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources/${encodeURIComponent(PIPELINE_ID)}`, {
        method: "DELETE",
        body: {}
      }).catch(() => undefined);
    } else if (!newlyCreated) {
      await requestJson(`/api/v1/pipeline/workspace?${scope}`, { method: "PUT", body: { workspace: original } }).catch(() => undefined);
    }
    throw error;
  }
}

async function allProjectResources() {
  const resources = [];
  let cursor;
  do {
    const query = new URLSearchParams({ limit: "200" });
    if (cursor) query.set("cursor", cursor);
    const body = await requestJson(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources?${query}`);
    resources.push(...(body.resources ?? []));
    cursor = body.nextCursor;
  } while (cursor);
  return resources;
}

async function loadDotEnv() {
  let content = "";
  try { content = await readFile(new URL("../../../.env", import.meta.url), "utf8"); } catch { return; }
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    if (process.env[key] !== undefined) continue;
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.env[key] = value;
  }
}

function captureCookies(headers) {
  const values = typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [headers.get("set-cookie")].filter(Boolean);
  const pairs = values.map((value) => value.split(";", 1)[0]).filter(Boolean);
  cookie = pairs.join("; ");
  const csrf = pairs.find((value) => value.startsWith("platform_csrf="));
  csrfToken = csrf ? decodeURIComponent(csrf.slice("platform_csrf=".length)) : "";
}

async function authenticate() {
  const status = await requestJson("/api/v1/auth/status");
  if (!status.requireLogin) return;
  const username = process.env.PLATFORM_AUTH_ADMIN_USERNAME ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME ?? "admin";
  const password = process.env.PLATFORM_AUTH_ADMIN_PASSWORD ?? process.env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD;
  assert(password, "A local platform admin password is required in .env.");
  const endpoint = status.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
  const body = status.bootstrapRequired ? { username, displayName: "Platform Admin", password } : { usernameOrEmail: username, password };
  const response = await requestJson(endpoint, { method: "POST", body, returnResponse: true }, [200, 201]);
  captureCookies(response.headers);
  assert(cookie, "Authentication succeeded without returning a session cookie.");
}

async function requestJson(path, options = {}, expectedStatuses = [200]) {
  const method = options.method ?? "GET";
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      "X-Requested-With": "XMLHttpRequest",
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(csrfToken && method !== "GET" ? { "X-Platform-CSRF-Token": csrfToken } : {})
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
  const text = await response.text();
  let body = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { error: "non-JSON response" }; }
  if (!expectedStatuses.includes(response.status)) {
    throw new Error(`${method} ${path} returned HTTP ${response.status}: ${body.error ?? body.message ?? "request failed"}`);
  }
  return options.returnResponse ? { body, headers: response.headers } : body;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
