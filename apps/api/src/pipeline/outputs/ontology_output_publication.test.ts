import assert from "node:assert/strict";
import test from "node:test";
import type {
  PipelineDeploymentArtifact,
  PipelineLocalOutputRecord,
  PipelineOntologyLinkOutputDefinition,
  PipelineProjectBinding
} from "#shared/pipeline";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";
import {
  PIPELINE_ONTOLOGY_OUTPUT_MAX_RESOURCES,
  preparePipelineOntologyOutputs,
  publishPipelineOntologyOutputs
} from "./ontology_output_publication.js";

const binding: PipelineProjectBinding = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline"
};
const tenant = { organizationId: "org-1", spaceId: "space-1" };

function output(
  id: string,
  objectTypeId: string,
  primaryKey: string,
  columns: Array<{ key: string; label: string; type: string }>,
  rows: string[][]
): PipelineLocalOutputRecord {
  return {
    id,
    sourceNodeId: `source-${id}`,
    targetName: objectTypeId,
    createdAt: "2026-08-01T00:00:00.000Z",
    preview: {
      kind: "tabular",
      fileName: `${id}.csv`,
      sizeBytes: 10,
      columns,
      rows,
      rowCount: rows.length,
      datasetName: objectTypeId
    },
    ontologyOutput: { objectTypeId, objectTypeName: objectTypeId, primaryKeyColumnKey: primaryKey }
  };
}

const outputs = [
  output("vessels", "Vessel", "vessel_id", [
    { key: "vessel_id", label: "vesselId", type: "String" },
    { key: "port_id", label: "portId", type: "String" }
  ], [["V-1", "P-1"]]),
  output("ports", "Port", "port_id", [
    { key: "port_id", label: "portId", type: "String" }
  ], [["P-1"]])
];

function artifact(source: PipelineLocalOutputRecord): PipelineDeploymentArtifact {
  return {
    targetId: source.id,
    nodeKind: "localOutput",
    datasetName: source.preview.datasetName,
    datasetResourceId: `dataset-${source.id}`,
    materializedAt: source.createdAt,
    rowCount: source.preview.rowCount,
    columns: source.preview.columns,
    rows: source.preview.rows,
    ontologyOutput: source.ontologyOutput,
    provenance: {
      provider: "test",
      sourceIds: [],
      syncIds: [],
      security: { markings: [] },
      diagnostics: []
    }
  };
}

const artifacts = outputs.map(artifact);
const definitions: PipelineOntologyLinkOutputDefinition[] = [{
  id: "vessel-port",
  label: "Vessel at port",
  fromOutputId: "vessels",
  toOutputId: "ports",
  fromSide: { displayName: "Port", apiName: "port" },
  toSide: { displayName: "Vessels", apiName: "vessels" },
  joinMethod: "foreign_key",
  cardinality: "many_to_one",
  sourcePropertyColumnKey: "port_id",
  targetPropertyColumnKey: "port_id",
  unresolvedTargetPolicy: "reject"
}];

test("publishes all Pipeline Object and Link types through one governed Ontology draft", async () => {
  let createCalls = 0;
  let publishCalls = 0;
  let payload: Record<string, unknown> | undefined;
  const reviewed: string[] = [];
  const affectedResources = [
    { kind: "object_type" as const, id: "Port", projectId: "project-1" },
    { kind: "object_type" as const, id: "Vessel", projectId: "project-1" },
    { kind: "link_type" as const, id: "vessel-port", projectId: "project-1" }
  ];
  const draft = (status: "draft" | "validated" | "in_review" | "published", revision: number) => ({
    draftId: "pipeline-ontology-v1-bundle",
    kind: "ontology" as const,
    title: "Pipeline Ontology outputs",
    status,
    revision,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: `2026-08-01T00:00:0${revision}.000Z`,
    createdBy: "pipeline:pipeline-1",
    payload: payload ?? {},
    ontologyWorkingState: {
      baseVersion: "ontology-v1",
      affectedResources,
      baseSnapshots: [],
      conflicts: []
    }
  });
  const service = {
    forTenant: () => service,
    createDraft: async (request: { payload: Record<string, unknown> }) => {
      createCalls += 1;
      payload = request.payload;
      return { draft: draft("draft", 1) };
    },
    validateDraft: async () => ({
      draft: draft("validated", 2),
      validation: { ok: true, checkedAt: "2026-08-01T00:00:02.000Z", errors: [], warnings: [] }
    }),
    requestReview: async () => ({ draft: draft("in_review", 3) }),
    reviewOntologyWorkingStateResource: async (_draftId: string, request: { resource: { id: string } }) => {
      reviewed.push(request.resource.id);
      return { workingState: { revision: 3 + reviewed.length } };
    },
    getDraft: async () => draft("in_review", 6),
    publishDraft: async () => {
      publishCalls += 1;
      return { draft: { ...draft("published", 7), publishedVersion: "ontology-v2" } };
    }
  } as unknown as PlatformFoundryConfigService;

  const prepared = await preparePipelineOntologyOutputs({
    actor: "builder",
    artifacts,
    binding,
    branchName: "main",
    definitions,
    foundryConfig: service,
    outputs,
    tenant
  });
  const published = await publishPipelineOntologyOutputs({
    actor: "builder",
    artifacts,
    binding,
    branchName: "main",
    definitions,
    foundryConfig: service,
    outputs,
    prepared,
    tenant
  });

  assert.equal(createCalls, 1);
  assert.equal(publishCalls, 1);
  assert.equal((payload?.objectTypes as unknown[])?.length, 2);
  assert.equal((payload?.links as unknown[])?.length, 1);
  assert.deepEqual(reviewed, ["Port", "Vessel", "vessel-port"]);
  assert.deepEqual(
    published.artifacts.map((item) => item.ontologyPublication?.draftId),
    ["pipeline-ontology-v1-bundle", "pipeline-ontology-v1-bundle"]
  );
  assert.deepEqual(
    published.linkPublications.map((item) => item.publishedVersion),
    ["ontology-v2"]
  );
});

test("branch previews produce publication evidence without touching Foundry Config", async () => {
  const published = await publishPipelineOntologyOutputs({
    actor: "builder",
    artifacts,
    binding,
    branchName: "feature/atomic-ontology",
    definitions,
    outputs,
    tenant
  });

  assert.deepEqual(published.artifacts.map((item) => item.ontologyPublication?.status), ["branchPreview", "branchPreview"]);
  assert.deepEqual(published.linkPublications.map((item) => item.status), ["branchPreview"]);
});

test("fails before publication when the atomic Ontology draft is invalid", async () => {
  let publishCalls = 0;
  const baseDraft = {
    draftId: "pipeline-ontology-invalid",
    kind: "ontology" as const,
    title: "Pipeline Ontology outputs",
    status: "draft" as const,
    revision: 1,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:01.000Z",
    createdBy: "pipeline:pipeline-1",
    payload: {}
  };
  const service = {
    forTenant: () => service,
    createDraft: async () => ({ draft: baseDraft }),
    validateDraft: async () => ({
      draft: baseDraft,
      validation: {
        ok: false,
        checkedAt: "2026-08-01T00:00:02.000Z",
        errors: ["Link type references an unavailable Object type"],
        warnings: []
      }
    }),
    publishDraft: async () => {
      publishCalls += 1;
      throw new Error("invalid drafts must not publish");
    }
  } as unknown as PlatformFoundryConfigService;

  await assert.rejects(() => preparePipelineOntologyOutputs({
    actor: "builder",
    artifacts,
    binding,
    branchName: "main",
    definitions,
    foundryConfig: service,
    outputs,
    tenant
  }), /unavailable Object type/);
  assert.equal(publishCalls, 0);
});

test("retries rejected deterministic bundles and rebases only a stale unchanged base", async () => {
  const attemptedDraftIds: string[] = [];
  let validationCalls = 0;
  let rebaseCalls = 0;
  const draft = (
    draftId: string,
    status: "rejected" | "draft" | "validated" | "in_review",
    revision: number,
    conflicts: Array<Record<string, unknown>> = []
  ) => ({
    draftId,
    kind: "ontology" as const,
    title: "Pipeline Ontology outputs",
    status,
    revision,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: `2026-08-01T00:00:0${revision}.000Z`,
    createdBy: "pipeline:pipeline-1",
    payload: {},
    ontologyWorkingState: {
      baseVersion: revision < 4 ? "ontology-v1" : "ontology-v2",
      affectedResources: [],
      baseSnapshots: [],
      conflicts
    }
  });
  const staleConflict = {
    code: "base_version_stale",
    severity: "error",
    resource: { kind: "ontology", id: "ontology" },
    baseVersion: "ontology-v1",
    currentVersion: "ontology-v2",
    fieldPaths: [],
    detail: "The active ontology advanced without changing this bundle.",
    blocksPublication: true
  };
  const service = {
    forTenant: () => service,
    createDraft: async (_request: unknown, options?: { deterministicDraftId?: string }) => {
      const draftId = options?.deterministicDraftId ?? "";
      attemptedDraftIds.push(draftId);
      return { draft: draft(draftId, attemptedDraftIds.length === 1 ? "rejected" : "draft", attemptedDraftIds.length) };
    },
    validateDraft: async (draftId: string) => {
      validationCalls += 1;
      const stale = validationCalls === 1;
      return {
        draft: draft(draftId, stale ? "draft" : "validated", stale ? 2 : 4, stale ? [staleConflict] : []),
        validation: {
          ok: !stale,
          checkedAt: "2026-08-01T00:00:04.000Z",
          errors: stale ? ["ontology working state conflict (base_version_stale)"] : [],
          warnings: []
        }
      };
    },
    rebaseOntologyWorkingState: async (_draftId: string, request: { expectedRevision?: number }) => {
      rebaseCalls += 1;
      assert.equal(request.expectedRevision, 2);
      return { workingState: { revision: 3 } };
    },
    requestReview: async (draftId: string) => ({ draft: draft(draftId, "in_review", 5) }),
    getDraft: async (draftId: string) => draft(draftId, "in_review", 5)
  } as unknown as PlatformFoundryConfigService;

  const prepared = await preparePipelineOntologyOutputs({
    actor: "builder",
    artifacts,
    binding,
    branchName: "main",
    definitions,
    foundryConfig: service,
    outputs,
    tenant
  });

  assert.equal(attemptedDraftIds.length, 2);
  assert.match(attemptedDraftIds[0] ?? "", /^pipeline-ontology-v1-[a-f0-9]{32}$/);
  assert.equal(attemptedDraftIds[1], `${attemptedDraftIds[0]}-retry-1`);
  assert.equal(rebaseCalls, 1);
  assert.equal(validationCalls, 2);
  assert.equal(prepared?.draftId, attemptedDraftIds[1]);
});

test("rejects oversized Ontology change sets before contract or service fanout", async () => {
  const oversized = Array.from(
    { length: PIPELINE_ONTOLOGY_OUTPUT_MAX_RESOURCES + 1 },
    () => artifacts[0]!
  );
  await assert.rejects(() => preparePipelineOntologyOutputs({
    actor: "builder",
    artifacts: oversized,
    binding,
    branchName: "main",
    definitions: [],
    foundryConfig: {} as PlatformFoundryConfigService,
    outputs,
    tenant
  }), /at most 100 Ontology Object and Link outputs/);
});
