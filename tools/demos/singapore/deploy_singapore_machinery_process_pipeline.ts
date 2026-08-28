#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson,
} from "../../lib/platform_authenticated_api.mjs";

const PROJECT_ID = "project-singapore-maritime-operations-english-86949451";
const PIPELINE_ID = `${PROJECT_ID}-data-pipeline-machinery-port-call`;
const SOURCE_ID = `data-connection-${PROJECT_ID}-source-en-oceans-x-vessel-movements`;
const BLUEPRINT_PATH = resolve(
  process.cwd(),
  "tools/demos/singapore/blueprints/sg-oceansx-machinery-vessel-movements.json",
);
const apply = process.argv.includes("--apply");
const apiBase = (
  process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790"
).replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
const blueprintText = await readFile(BLUEPRINT_PATH, "utf8");
const blueprint = JSON.parse(blueprintText) as Blueprint;
validateBlueprint();

const project = record(
  (await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}`)).project,
);
const sources = array(
  (
    await request(
      `/api/v1/data-connection/sources?projectId=${encodeURIComponent(PROJECT_ID)}`,
    )
  ).sources,
).map(record);
const source = sources.find((candidate) => text(candidate.id) === SOURCE_ID);
if (!source || text(source.status) !== "ready")
  throw new Error("The current OCEANS-X Vessel Movements Source is not ready.");
const syncIds = array(source.syncIds).map(text).filter(Boolean);
if (syncIds.length !== 1)
  throw new Error("The movement Source must own exactly one sync.");

if (!apply) {
  console.log(
    JSON.stringify(
      {
        ok: true,
        mode: "dry_run",
        projectId: PROJECT_ID,
        projectName: text(project.name),
        resourceId: PIPELINE_ID,
        sourceId: SOURCE_ID,
        syncId: syncIds[0],
        outputs: blueprint.outputs.map((output) => ({
          objectTypeId: output.objectTypeId,
          outputName: output.outputName,
        })),
        actions: [
          "mark Source as licensed/oceans-x",
          "refresh complete Source mirror",
          "materialize and deploy three ontology outputs",
        ],
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

const securityResult = await ensureSourceSecurity();
const syncRun = await refreshSourceMirror(syncIds[0]!);
const mirror = await exactHealthyMirror();
await ensurePipelineResource();
const deployment = await materializeAndDeploy(syncIds[0]!, mirror);
const objectCounts = await readObjectCounts(deployment.outputs);

console.log(
  JSON.stringify(
    {
      ok: true,
      mode: "apply",
      projectId: PROJECT_ID,
      projectName: text(project.name),
      resourceId: PIPELINE_ID,
      sourceSecurity: securityResult,
      syncRun,
      mirror: {
        status: text(mirror.status),
        rowsMirrored: number(mirror.rowsMirrored),
        targetDatasetId: text(mirror.targetDatasetId),
        lastSuccessfulRunId: text(mirror.lastSuccessfulRunId),
        markings: array(record(mirror.security).markings).map(text),
      },
      deployment,
      objectCounts,
    },
    null,
    2,
  ),
);

async function ensureSourceSecurity() {
  const security = record(source!.security);
  const markings = new Set(array(security.markings).map(text));
  if (markings.has("licensed") && markings.has("oceans-x")) {
    return { status: "already_governed", markings: [...markings] };
  }
  const response = await request(
    `/api/v1/data-connection/sources/${encodeURIComponent(SOURCE_ID)}/security?projectId=${encodeURIComponent(PROJECT_ID)}`,
    {
      method: "PATCH",
      body: { security: { markings: ["licensed", "oceans-x"] } },
    },
  );
  return {
    status: "updated",
    markings: array(record(response.security).markings).map(text),
  };
}

async function refreshSourceMirror(syncId: string) {
  const response = await request(
    `/api/v1/data-connection/syncs/run?projectId=${encodeURIComponent(PROJECT_ID)}`,
    {
      method: "POST",
      body: { dryRun: false, transactionType: "snapshot", syncIds: [syncId] },
    },
  );
  const summary = record(response.summary);
  const runs = array(response.runs).map(record);
  if (
    number(summary.requested) !== 1 ||
    number(summary.completed) !== 1 ||
    number(summary.blocked) !== 0 ||
    number(summary.queued) !== 0 ||
    text(runs[0]?.status) !== "completed" ||
    runs[0]?.dryRun !== false
  ) {
    throw new Error(
      `Movement Source mirror refresh failed: ${JSON.stringify(summary)}`,
    );
  }
  return {
    runId: text(runs[0]?.runId),
    status: text(runs[0]?.status),
    rows: number(runs[0]?.rows),
    dryRun: runs[0]?.dryRun,
  };
}

async function exactHealthyMirror() {
  const response = await request(
    `/api/v1/data-connection/source-mirrors?projectId=${encodeURIComponent(PROJECT_ID)}&limit=200`,
  );
  const matches = array(response.mirrors)
    .map(record)
    .filter((candidate) => text(candidate.sourceId) === SOURCE_ID);
  if (matches.length !== 1)
    throw new Error(
      `Movement Source must own exactly one mirror; found ${matches.length}.`,
    );
  const mirror = matches[0]!;
  const markings = new Set(array(record(mirror.security).markings).map(text));
  if (
    text(mirror.status) !== "healthy" ||
    number(mirror.rowsMirrored) < 1 ||
    !text(mirror.targetDatasetId) ||
    !text(mirror.lastSuccessfulRunId) ||
    !markings.has("licensed") ||
    !markings.has("oceans-x")
  ) {
    throw new Error(
      `Movement Source mirror is not a complete governed snapshot: ${JSON.stringify(mirror)}`,
    );
  }
  return mirror;
}

async function ensurePipelineResource() {
  const resources = array(
    (
      await request(
        `/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources?limit=500`,
      )
    ).resources,
  ).map(record);
  const existing = resources.find(
    (candidate) => text(candidate.resourceId) === PIPELINE_ID,
  );
  if (existing) {
    if (
      text(existing.resourceType) !== "data-pipeline" ||
      text(existing.status) === "deleted"
    ) {
      throw new Error(
        "The deterministic Machinery Pipeline resource identity is occupied by an incompatible resource.",
      );
    }
    return;
  }
  await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources`, {
    method: "POST",
    expectedStatus: 201,
    body: {
      resourceId: PIPELINE_ID,
      name: "OCEANS-X Machinery port-call process",
      kind: "workspace",
      resourceType: "data-pipeline",
      icon: "flows",
      status: "active",
      section: "pipeline",
      tags: ["machinery", "oceans-x", "licensed", "port-call"],
      metadata: {
        source: "machinery",
        sourceId: SOURCE_ID,
        mappingKind: blueprint.mappingKind,
        outputs: blueprint.outputs.map((output) => output.outputName),
      },
    },
  });
}

async function materializeAndDeploy(
  syncId: string,
  mirror: Record<string, unknown>,
) {
  const query = new URLSearchParams({
    projectId: PROJECT_ID,
    resourceId: PIPELINE_ID,
    resourceType: "data-pipeline",
  });
  const loaded = await request(`/api/v1/pipeline/workspace?${query}`);
  const original = record(loaded.workspace);
  const originalResourceUpdatedAt = text(record(loaded.resource).updatedAt);
  const draftId = `mapping-blueprint:${PIPELINE_ID}:vessel-movements`;
  const candidate = {
    ...original,
    projectBinding: {
      projectId: PROJECT_ID,
      resourceId: PIPELINE_ID,
      resourceType: "data-pipeline",
    },
    layout: {
      ...record(original.layout),
      pipelineStarted: true,
      localDeploymentStatus: "dirty",
    },
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [],
    mappingBlueprints: [
      {
        id: draftId,
        name: blueprint.name,
        importedAt: new Date().toISOString(),
        sourceJson: blueprintText,
        inputSourceIds: [SOURCE_ID],
        outputNames: blueprint.outputs.map((output) => output.outputName),
        targetObjectTypeId: blueprint.outputs
          .map((output) => output.objectTypeId)
          .join(" + "),
        maxObservationAgeMinutes:
          blueprint.freshnessPolicy.maxObservationAgeMinutes,
        status: "prepared",
      },
    ],
  };
  try {
    await request(`/api/v1/pipeline/workspace?${query}`, {
      method: "PUT",
      body: {
        workspace: candidate,
        expectedResourceUpdatedAt: originalResourceUpdatedAt,
      },
    });
    const materializedResponse = await request(
      `/api/v1/pipeline/mapping-blueprints/materialize?${query}`,
      {
        method: "POST",
        body: { draftId },
      },
    );
    const materialized = record(materializedResponse.workspace);
    const materializedResourceUpdatedAt = text(
      record(materializedResponse.resource).updatedAt,
    );
    const outputs = array(materialized.localOutputs).map(record);
    assertOutputContract(outputs, mirror, syncId);
    const scope = {
      mode: "allOutputs",
      joinCount: 0,
      joinIds: [],
      outputCount: outputs.length,
      outputIds: outputs.map((output) => text(output.id)),
      syncCount: 1,
      syncIds: [syncId],
    };
    const deployed = record(
      (
        await request(`/api/v1/pipeline/deploy?${query}`, {
          method: "POST",
          body: {
            workspace: materialized,
            scope,
            expectedResourceUpdatedAt: materializedResourceUpdatedAt,
          },
        })
      ).workspace,
    );
    const deployment = record(deployed.deployment);
    if (text(deployment.status) !== "succeeded")
      throw new Error("Machinery process Pipeline deployment did not succeed.");
    const schedules = await ensureBuildSchedules(
      array(deployed.localOutputs).map(record),
      syncId,
    );
    assertOutputContract(
      array(deployed.localOutputs).map(record),
      mirror,
      syncId,
    );
    return {
      status: text(deployment.status),
      schedules,
      outputs: outputs.map((output) => ({
        objectTypeId: text(record(output.ontologyOutput).objectTypeId),
        outputName: text(output.targetName),
        rowCount: number(record(output.preview).rowCount),
        artifactId: text(output.id),
      })),
    };
  } catch (error) {
    const current = await request(`/api/v1/pipeline/workspace?${query}`).catch(
      () => undefined,
    );
    if (current) {
      await request(`/api/v1/pipeline/workspace?${query}`, {
        method: "PUT",
        body: {
          workspace: original,
          expectedResourceUpdatedAt: text(record(current.resource).updatedAt),
        },
      }).catch(() => undefined);
    }
    throw error;
  }
}

async function ensureBuildSchedules(
  outputs: Record<string, unknown>[],
  parentResourceId: string,
) {
  const query = new URLSearchParams({
    projectId: PROJECT_ID,
    resourceId: PIPELINE_ID,
    resourceType: "data-pipeline",
  });
  const current = array((await request(`/api/v1/pipeline/schedules?${query}`)).schedules)
    .map(record);
  let created = 0;
  for (const output of outputs) {
    const targetOutputId = text(output.id);
    if (!targetOutputId) continue;
    const existing = current.find((schedule) =>
      text(schedule.targetOutputId) === targetOutputId
      && record(schedule.trigger).kind === "parent_update"
      && text(record(schedule.trigger).parentResourceId) === parentResourceId
      && schedule.enabled !== false,
    );
    if (existing) continue;
    await request(`/api/v1/pipeline/schedules?${query}`, {
      method: "POST",
      body: {
        operation: "create",
        targetOutputId,
        enabled: true,
        trigger: { kind: "parent_update", parentResourceId },
      },
    });
    created += 1;
  }
  const persisted = array((await request(`/api/v1/pipeline/schedules?${query}`)).schedules)
    .map(record);
  const missing = outputs
    .map((output) => text(output.id))
    .filter(Boolean)
    .filter((targetOutputId) => !persisted.some((schedule) =>
      text(schedule.targetOutputId) === targetOutputId
      && record(schedule.trigger).kind === "parent_update"
      && text(record(schedule.trigger).parentResourceId) === parentResourceId
      && schedule.enabled !== false,
    ));
  if (missing.length > 0) {
    throw new Error(
      `Machinery build schedules were not persisted for outputs: ${missing.join(", ")}`,
    );
  }
  return { existing: current.length, created, total: persisted.length };
}

function assertOutputContract(
  outputs: Record<string, unknown>[],
  mirror: Record<string, unknown>,
  syncId: string,
) {
  const expectedRows = new Map([
    ["Vessel", 1],
    ["PortCall", 1],
    ["PortCallProcessLog", number(mirror.rowsMirrored)],
  ]);
  if (outputs.length !== expectedRows.size)
    throw new Error(
      `Expected three Machinery outputs; found ${outputs.length}.`,
    );
  for (const output of outputs) {
    const objectTypeId = text(record(output.ontologyOutput).objectTypeId);
    const rowCount = number(record(output.preview).rowCount);
    const expected = expectedRows.get(objectTypeId);
    const provenance = record(output.materializationProvenance);
    const markings = new Set(
      array(record(provenance.security).markings).map(text),
    );
    if (
      expected === undefined ||
      rowCount !== expected ||
      !array(provenance.sourceIds).map(text).includes(SOURCE_ID) ||
      !array(provenance.syncIds).map(text).includes(syncId) ||
      !array(provenance.snapshotIds).map(text).filter(Boolean).length ||
      !array(provenance.activeViewTransactionIds).map(text).filter(Boolean)
        .length ||
      !markings.has("licensed") ||
      !markings.has("oceans-x")
    ) {
      throw new Error(
        `Machinery output contract failed for ${objectTypeId}: ${JSON.stringify(output)}`,
      );
    }
  }
}

async function readObjectCounts(
  outputs: Array<{ objectTypeId: string; rowCount: number }>,
) {
  const minimums = new Map(
    outputs.map((output) => [output.objectTypeId, output.rowCount]),
  );
  let result: Record<string, number> = {};
  let lastTransientError = "";
  for (let attempt = 0; attempt < 40; attempt += 1) {
    result = {};
    let transientFailure = false;
    for (const objectTypeId of minimums.keys()) {
      const query = new URLSearchParams({
        projectId: PROJECT_ID,
        objectTypeId,
        limit: "100",
      });
      try {
        const response = await request(`/api/v1/objects?${query}`);
        result[objectTypeId] = array(response.records).length;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes("HTTP 503") || !message.includes("Object Index")) {
          throw error;
        }
        transientFailure = true;
        lastTransientError = message;
        result[objectTypeId] = 0;
      }
    }
    if (!transientFailure &&
      [...minimums].every(
        ([objectTypeId, minimum]) => result[objectTypeId]! >= minimum,
      )
    ) {
      return result;
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, transientFailure ? 500 : 250));
  }
  throw new Error(
    `Object index did not expose all deployed Machinery rows: ${JSON.stringify({
      minimums: Object.fromEntries(minimums),
      result,
      ...(lastTransientError ? { lastTransientError } : {}),
    })}`,
  );
}

function validateBlueprint() {
  if (
    blueprint.schemaVersion !== 1 ||
    blueprint.mappingKind !== "vessel_movements" ||
    blueprint.projectId !== PROJECT_ID ||
    blueprint.pipelineId !== PIPELINE_ID ||
    blueprint.inputs.length !== 1 ||
    blueprint.inputs[0]?.sourceId !== SOURCE_ID ||
    blueprint.outputs.length !== 3
  ) {
    throw new Error(
      "The Machinery movement blueprint is outside the current governed project contract.",
    );
  }
}

async function request(
  path: string,
  options: { method?: string; body?: unknown; expectedStatus?: number } = {},
) {
  const response = await platformSessionRequestJson(session, path, {
    method: options.method,
    body: options.body,
  });
  const expectedStatus = options.expectedStatus ?? 200;
  if (response.status !== expectedStatus) {
    throw new Error(
      `${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`,
    );
  }
  return record(response.body);
}

type Blueprint = {
  schemaVersion: number;
  mappingKind: string;
  projectId: string;
  pipelineId: string;
  name: string;
  freshnessPolicy: { maxObservationAgeMinutes: number };
  inputs: Array<{ sourceId: string }>;
  outputs: Array<{ outputName: string; objectTypeId: string }>;
};

function record(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
