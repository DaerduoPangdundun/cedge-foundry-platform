#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const apply = process.argv.includes("--apply");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const blueprintPathValue = process.env.CAD_PIPELINE_BLUEPRINT?.trim();
if (!blueprintPathValue) throw new Error("Set CAD_PIPELINE_BLUEPRINT to an authorized blueprint JSON file.");
const blueprintPath = resolve(blueprintPathValue);

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
const blueprintText = await readFile(blueprintPath, "utf8");
const blueprint = record(JSON.parse(blueprintText));
const projectId = requiredText(blueprint.projectId, "blueprint.projectId");
const pipelineId = requiredText(blueprint.pipelineId, "blueprint.pipelineId");
const resourceType = requiredText(blueprint.resourceType, "blueprint.resourceType");
const input = record(recordArray(blueprint.inputs)[0]);
const outputContract = record(recordArray(blueprint.outputs)[0]);
const sourceId = requiredText(input.sourceId, "blueprint input sourceId");
const connectorSyncId = requiredText(input.syncId, "blueprint input syncId");
const objectTypeId = requiredText(outputContract.objectTypeId, "blueprint output objectTypeId");
const outputName = requiredText(outputContract.outputName, "blueprint output outputName");
const draftId = `mapping-blueprint:${pipelineId}:cad-drawing-evidence`;
const scope = new URLSearchParams({ projectId });

const [registry, mirrorsResponse, resourcesResponse] = await Promise.all([
  request(`/api/v1/data-connection/sources?${scope}`),
  request(`/api/v1/data-connection/source-mirrors?${new URLSearchParams({
    projectId, sourceId, targetObjectTypeId: "CadTakeoffSummary", limit: "200"
  })}`),
  request(`/api/v1/projects/${encodeURIComponent(projectId)}/resources?limit=500`)
]);
const source = recordArray(registry.sources).find((candidate) => text(candidate.id) === sourceId);
assert(source && ["ready", "partial"].includes(text(source.status)), `CAD source ${sourceId} is unavailable.`);
const syncId = recordArray(registry.syncs).find((candidate) => text(candidate.sourceId) === sourceId
  && (text(candidate.id) === connectorSyncId || text(candidate.connectorSyncId) === connectorSyncId))?.id
  ?? array(source.syncIds).map(text).find((candidate) => candidate === connectorSyncId || candidate.endsWith(`:${connectorSyncId}`));
assert(syncId, `CAD source ${sourceId} has no ${connectorSyncId} sync.`);
const mirror = recordArray(mirrorsResponse.mirrors).find((candidate) =>
  text(candidate.sourceId) === sourceId && text(candidate.targetObjectTypeId) === "CadTakeoffSummary"
);
assert(mirror && text(mirror.status) === "healthy" && number(mirror.rowsMirrored) > 0 && text(mirror.lastSuccessfulRunId),
  "The governed CadTakeoffSummary mirror is not healthy and row-complete.");
const resources = recordArray(resourcesResponse.resources);
let pipeline = resources.find((candidate) => text(candidate.resourceId) === pipelineId);
if (pipeline) {
  assert(text(pipeline.resourceType) === resourceType, `Existing ${pipelineId} has the wrong resource type.`);
  assert(text(record(pipeline.metadata).architectureRole) === "lightweight-generic-cad-evidence-projection",
    `Existing ${pipelineId} is outside this deployment contract.`);
}

const plan = {
  ok: true,
  kind: "general_cad_drawing_evidence_pipeline_deployment",
  mode: apply ? "apply" : "plan",
  projectId,
  pipelineId,
  sourceId,
  syncId,
  mirror: {
    mirrorId: text(mirror.mirrorId),
    rows: number(mirror.rowsMirrored),
    activeViewTransactionId: text(mirror.lastSuccessfulRunId)
  },
  objectTypeId,
  existing: Boolean(pipeline),
  result: null
};

if (apply) plan.result = await deploy();
console.log(JSON.stringify(plan, null, 2));

async function deploy() {
  const newlyCreated = !pipeline;
  if (!pipeline) {
    const created = await request(`/api/v1/projects/${encodeURIComponent(projectId)}/resources`, {
      method: "POST",
      expectedStatus: 201,
      body: {
        resourceId: pipelineId,
        name: requiredText(blueprint.name, "blueprint.name"),
        kind: "workspace",
        resourceType,
        status: "active",
        icon: "flow-branch",
        section: "data",
        tags: ["engineering", "cad", "generic-evidence", "governed"],
        metadata: {
          architectureRole: "lightweight-generic-cad-evidence-projection",
          heavyConnectorId: "platform.cad-takeoff-open-source",
          sourceId,
          inputObjectTypeId: "CadTakeoffSummary",
          outputObjectTypeId: objectTypeId,
          managedBy: "tools/integrations/cad-takeoff/deploy_general_cad_drawing_evidence_pipeline.mjs"
        }
      }
    });
    pipeline = record(created.resource);
  }
  const pipelineScope = new URLSearchParams({ projectId, resourceId: pipelineId, resourceType });
  const originalResponse = await request(`/api/v1/pipeline/workspace?${pipelineScope}`);
  const original = record(originalResponse.workspace);
  try {
    assert(!array(original.localUploads).length && !array(original.localTransforms).length
      && !array(original.localJoins).length && !array(original.localUnions).length,
    `Pipeline ${pipelineId} contains unrelated local workspace state.`);
    const candidate = {
      ...original,
      layout: { ...record(original.layout), pipelineStarted: true, localDeploymentStatus: "dirty" },
      mappingBlueprints: [{
        id: draftId,
        name: requiredText(blueprint.name, "blueprint.name"),
        importedAt: new Date().toISOString(),
        sourceJson: blueprintText,
        inputSourceIds: [sourceId],
        outputNames: [outputName],
        targetObjectTypeId: objectTypeId,
        maxObservationAgeMinutes: number(record(blueprint.freshnessPolicy).maxSourceAgeMinutes),
        status: "prepared"
      }],
      localOutputs: array(original.localOutputs).filter((candidateOutput) => text(record(candidateOutput).targetName) !== outputName)
    };
    const saved = await request(`/api/v1/pipeline/workspace?${pipelineScope}`, {
      method: "PUT",
      body: { workspace: candidate, expectedResourceUpdatedAt: text(record(originalResponse.resource).updatedAt) }
    });
    const materializedResponse = await request(`/api/v1/pipeline/mapping-blueprints/materialize?${pipelineScope}`, {
      method: "POST",
      body: { draftId }
    });
    const materialized = record(materializedResponse.workspace);
    const output = recordArray(materialized.localOutputs).find((item) => text(item.targetName) === outputName);
    assert(output && text(record(output.ontologyOutput).objectTypeId) === objectTypeId,
      `Pipeline did not materialize ${objectTypeId}.`);
    const preview = record(output.preview);
    const rows = array(preview.rows);
    const columns = recordArray(preview.columns);
    assert(number(preview.rowCount) === rows.length && rows.length > 0,
      "Generic CAD evidence output is empty or incomplete.");
    const columnKeys = new Set(columns.map((column) => text(column.key)));
    for (const key of ["drawingSourceSha256", "aggregateCount", "layersJson", "entityTypesJson", "metricKindsJson", "summaryIdsJson", "evidenceRowsJson", "interpretationStatus"]) {
      assert(columnKeys.has(key), `Generic CAD evidence output is missing ${key}.`);
    }
    for (const forbidden of ["quantity", "decision", "boqMappingStatus", "componentName"]) {
      assert(!columnKeys.has(forbidden), `Generic CAD evidence output fabricated business field ${forbidden}.`);
    }
    const provenance = record(output.materializationProvenance);
    assert(array(provenance.activeViewTransactionIds).map(text).includes(text(mirror.lastSuccessfulRunId)),
      "Generic CAD evidence output lost Dataset Kernel active-view proof.");
    const deployedResponse = await request(`/api/v1/pipeline/deploy?${pipelineScope}`, {
      method: "POST",
      body: {
        workspace: materialized,
        scope: {
          mode: "allOutputs",
          joinCount: 0,
          joinIds: [],
          outputCount: 1,
          outputIds: [requiredText(output.id, "materialized output id")],
          syncCount: 1,
          syncIds: [text(syncId)]
        },
        expectedResourceUpdatedAt: text(record(materializedResponse.resource).updatedAt)
      }
    });
    const deployed = record(deployedResponse.workspace);
    const artifact = recordArray(record(deployed.deployment).artifacts)
      .find((candidate) => text(candidate.targetId) === text(output.id));
    assert(text(record(deployed.deployment).status) === "succeeded" && number(artifact?.rowCount) === rows.length,
      "Generic CAD evidence deployment did not publish the complete output.");
    const objects = await request(`/api/v1/objects/query-page?${new URLSearchParams({ projectId })}`, {
      method: "POST",
      body: { projectId, objectTypeId, limit: 100 }
    });
    const records = recordArray(objects.records);
    assert(number(objects.total) === rows.length && records.length === rows.length,
      `Published ${objectTypeId} parity failed: ${records.length}/${rows.length}.`);
    const drawingHashes = unique(records.map((item) => text(record(item.properties).drawingSourceSha256)));
    const drawingIds = unique(records.map((item) => text(record(item.properties).drawingId)));
    assert(drawingHashes.length === 1 && /^[a-f0-9]{64}$/iu.test(drawingHashes[0]),
      "Published CAD evidence does not resolve to one immutable drawing SHA-256.");
    assert(records.every((item) => text(record(item.properties).interpretationStatus) === "evidence_only_review_required"),
      "Published CAD evidence bypassed the interpretation review gate.");
    return {
      deploymentId: text(record(deployed.deployment).id),
      deploymentStatus: text(record(deployed.deployment).status),
      outputId: text(output.id),
      objectTypeId,
      rows: records.length,
      drawingIds,
      drawingSourceSha256: drawingHashes[0],
      aggregateCount: records.reduce((total, item) => total + number(record(item.properties).aggregateCount), 0),
      metricKinds: unique(records.flatMap((item) => JSON.parse(text(record(item.properties).metricKindsJson)))),
      interpretationStatus: "evidence_only_review_required",
      activeViewTransactionIds: array(provenance.activeViewTransactionIds).map(text)
    };
  } catch (error) {
    if (newlyCreated) {
      await request(`/api/v1/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(pipelineId)}`, {
        method: "DELETE",
        body: {}
      }).catch(() => undefined);
    }
    throw error;
  }
}

async function request(path, options = {}) {
  const response = await platformSessionRequestJson(session, path, {
    ...(options.method ? { method: options.method } : {}),
    ...(options.body !== undefined ? { body: options.body } : {})
  });
  if (!response.ok || (options.expectedStatus !== undefined && response.status !== options.expectedStatus)) {
    throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return record(response.body);
}

function assert(condition, message) { if (!condition) throw new Error(message); }
function requiredText(value, label) { const result = text(value); if (!result) throw new Error(`${label} is required.`); return result; }
function text(value) { return typeof value === "string" ? value.trim() : String(value ?? "").trim(); }
function number(value) { const result = Number(value); return Number.isFinite(result) ? result : 0; }
function array(value) { return Array.isArray(value) ? value : []; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function recordArray(value) { return array(value).map(record).filter((item) => Object.keys(item).length); }
function unique(values) { return [...new Set(values.filter(Boolean))]; }
