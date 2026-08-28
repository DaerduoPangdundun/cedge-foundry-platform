import assert from "node:assert/strict";
import test from "node:test";
import type {
  PipelineDeploymentArtifact,
  PipelineProjectBinding
} from "#shared/pipeline";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import {
  PIPELINE_OUTPUT_DATASET_PERSISTENCE_CONCURRENCY,
  persistPipelineCheckpointOutputDataArtifacts,
  persistPipelineOutputDatasetArtifacts
} from "./output_dataset_persistence.js";
import { outputWriteTestService } from "./output_dataset_write_mode_test_support.js";

const binding: PipelineProjectBinding = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline",
  resourceName: "Pipeline"
};

function artifact(
  nodeKind: PipelineDeploymentArtifact["nodeKind"] = "output"
): PipelineDeploymentArtifact {
  return {
    targetId: nodeKind === "checkpoint" ? "transform-checkpoint" : "output-orders",
    nodeKind,
    ...(nodeKind === "checkpoint"
      ? { checkpoint: { strategy: "outputData", jobGroupIds: ["shared"] } }
      : {}),
    datasetName: nodeKind === "checkpoint" ? "Orders checkpoint" : "Orders",
    materializedAt: "2026-07-30T00:00:00.000Z",
    rowCount: 1,
    columns: [{ key: "name", label: "Name", type: "string" }],
    rows: [["A, B"]],
    ...(nodeKind === "output" ? {
      outputContract: {
        schemaMode: "configured",
        configuredColumnCount: 1,
        droppedColumnCount: 0,
        writeMode: "default",
        expectationDefinitions: [{
          id: "non-null:name",
          kind: "columnNonNull",
          columnKey: "name"
        }],
        expectations: []
      }
    } : {}),
    provenance: {
      provider: "pipeline_test",
      sourceIds: ["source-1"],
      syncIds: ["sync-1"],
      security: { markings: ["restricted"] },
      diagnostics: []
    }
  };
}

function testService(initial?: PlatformProjectResourceRecord) {
  const resources = new Map<string, PlatformProjectResourceRecord>();
  const createdFiles: unknown[] = [];
  const replacedFiles: unknown[] = [];
  if (initial) resources.set(initial.resourceId, initial);

  const service = {
    getResource: async (projectId: string, resourceId: string) => {
      const resource = resources.get(resourceId);
      if (!resource) {
        const error = new Error("not found") as Error & { status?: number };
        error.status = 404;
        throw error;
      }
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource };
    },
    createResource: async (projectId: string, request: Record<string, unknown>) => {
      const now = "2026-07-30T00:00:00.000Z";
      const resource: PlatformProjectResourceRecord = {
        projectId,
        resourceId: String(request.resourceId),
        name: String(request.name),
        kind: "file",
        resourceType: String(request.resourceType),
        status: "active",
        icon: String(request.icon),
        section: String(request.section),
        createdAt: now,
        createdBy: String(request.actor),
        updatedAt: now,
        updatedBy: String(request.actor),
        tags: request.tags as string[],
        metadata: request.metadata as Record<string, unknown>
      };
      resources.set(resource.resourceId, resource);
      createdFiles.push(request.files);
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource };
    },
    replaceResourceFiles: async (
      _projectId: string,
      resourceId: string,
      request: Record<string, unknown>
    ) => {
      replacedFiles.push(request.files);
      const current = resources.get(resourceId)!;
      resources.set(resourceId, {
        ...current,
        updatedAt: "2026-07-30T00:01:00.000Z"
      });
      return {};
    },
    updateResource: async (
      _projectId: string,
      resourceId: string,
      request: Record<string, unknown>
    ) => {
      const current = resources.get(resourceId)!;
      assert.equal(request.expectedUpdatedAt, current.updatedAt);
      const resource: PlatformProjectResourceRecord = {
        ...current,
        name: String(request.name),
        metadata: request.metadata as Record<string, unknown>,
        updatedAt: "2026-07-30T00:02:00.000Z"
      };
      resources.set(resourceId, resource);
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource };
    }
  } as unknown as PlatformProjectService;

  return { service, resources, createdFiles, replacedFiles };
}

test("ordinary output creates a stable first-class dataset and replaces it in place", async () => {
  const state = testService();
  const first = await persistPipelineOutputDatasetArtifacts(
    state.service,
    binding,
    [artifact()],
    "tester",
    "execution-1"
  );
  const second = await persistPipelineOutputDatasetArtifacts(
    state.service,
    binding,
    [{ ...artifact(), rows: [["C"]], materializedAt: "2026-07-30T00:03:00.000Z" }],
    "tester",
    "execution-2"
  );

  assert.equal(state.resources.size, 1);
  assert.equal(state.createdFiles.length, 1);
  assert.equal(state.replacedFiles.length, 1);
  assert.match(first[0]?.datasetResourceId ?? "", /^pipeline-output-/);
  assert.equal(second[0]?.datasetResourceId, first[0]?.datasetResourceId);
  const resource = state.resources.get(first[0]!.datasetResourceId!)!;
  assert.equal(resource.resourceType, "dataset");
  assert.equal((resource.metadata?.pipelineOutput as { executionId?: string }).executionId, "execution-2");
  assert.equal(
    (resource.metadata?.pipelineOutput as {
      outputContract?: { expectations?: unknown[] };
    }).outputContract?.expectations?.length,
    1
  );
  const csv = Buffer.from(
    (state.createdFiles[0] as Array<{ contentBase64: string }>)[0]!.contentBase64,
    "base64"
  ).toString("utf8");
  assert.equal(csv, "Name\n\"A, B\"\n");
});

test("data branches receive distinct stable dataset identities", async () => {
  const state = testService();
  const main = await persistPipelineOutputDatasetArtifacts(
    state.service,
    binding,
    [artifact()],
    "tester",
    "execution-main"
  );
  const branch = await persistPipelineOutputDatasetArtifacts(
    state.service,
    binding,
    [artifact()],
    "tester",
    "execution-branch",
    {},
    "proposal-data",
    "proposal"
  );

  assert.notEqual(main[0]?.datasetResourceId, branch[0]?.datasetResourceId);
  assert.equal(state.resources.size, 2);
});

test("stable output identity refuses a resource owned by another producer", async () => {
  const seed = testService();
  const first = await persistPipelineOutputDatasetArtifacts(
    seed.service,
    binding,
    [artifact()],
    "tester",
    "execution-1"
  );
  const resourceId = first[0]!.datasetResourceId!;
  const collision = {
    ...seed.resources.get(resourceId)!,
    metadata: { pipelineOutputKey: "another-pipeline:output-orders" }
  };
  const state = testService(collision);

  await assert.rejects(
    persistPipelineOutputDatasetArtifacts(
      state.service,
      binding,
      [artifact()],
      "tester",
      "execution-2"
    ),
    /owned by another resource/
  );
});

test("checkpoint outputData persistence remains isolated and linked", async () => {
  const state = testService();
  const persisted = await persistPipelineCheckpointOutputDataArtifacts(
    state.service,
    binding,
    [artifact("checkpoint")],
    "tester"
  );

  assert.match(persisted[0]?.checkpoint?.datasetResourceId ?? "", /^pipeline-checkpoint-/);
  assert.equal(state.resources.size, 1);
  assert.equal([...state.resources.values()][0]?.resourceType, "upload-files");
});

test("persists independent output datasets with bounded concurrency and stable result order", async () => {
  let activeCreates = 0;
  let peakCreates = 0;
  const state = outputWriteTestService({
    onCreateResource: async () => {
      activeCreates += 1;
      peakCreates = Math.max(peakCreates, activeCreates);
      await Promise.resolve();
      activeCreates -= 1;
    }
  });
  const artifacts = Array.from(
    { length: PIPELINE_OUTPUT_DATASET_PERSISTENCE_CONCURRENCY * 2 + 1 },
    (_, index) => ({
      ...artifact(),
      targetId: `output-${index}`,
      datasetName: `Output ${index}`
    })
  );

  const persisted = await persistPipelineOutputDatasetArtifacts(
    state.api,
    binding,
    artifacts,
    "tester",
    "execution-many"
  );

  assert.equal(peakCreates, PIPELINE_OUTPUT_DATASET_PERSISTENCE_CONCURRENCY);
  assert.deepEqual(
    persisted.map((item) => item.targetId),
    artifacts.map((item) => item.targetId)
  );
  assert.equal(state.resources.size, artifacts.length);
});
