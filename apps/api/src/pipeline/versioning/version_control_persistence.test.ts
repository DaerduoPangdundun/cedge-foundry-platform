import assert from "node:assert/strict";
import test from "node:test";
import type {
  PipelineVersionControlState,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type { PlatformPersistenceService, PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectResourceUpdateRequest,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import {
  persistPipelineVersionControlResourceUpdate,
  pipelineVersionControlStateFromUnknown,
  resolvePipelineVersionControlState
} from "./version_control.js";
import {
  PIPELINE_VERSION_CONTROL_MAX_BRANCHES,
  PIPELINE_VERSION_CONTROL_MAX_REVISIONS,
  pipelineVersionControlStateReplaceOperation,
  pipelineVersionControlStorageProjection,
  pipelineWorkspaceDigest
} from "./version_control_persistence.js";

test("Pipeline version-control storage de-duplicates immutable workspace payloads", () => {
  const state = versionControlState();
  const projection = pipelineVersionControlStorageProjection(state);

  assert.equal(projection.revisions.length, 2);
  assert.equal(projection.branches.length, 1);
  assert.equal(projection.workspaces.length, 1);
  assert.equal(projection.revisions[0]?.workspaceDigest, projection.revisions[1]?.workspaceDigest);
  assert.equal(projection.branches[0]?.workspaceDigest, projection.revisions[1]?.workspaceDigest);
  assert.equal(projection.workspaces[0]?.digest, pipelineWorkspaceDigest(workspace()));
  assert.equal(projection.totalUniqueWorkspaceBytes, projection.workspaces[0]?.logicalBytes);
});

test("Pipeline version-control initial state keeps immutable workspace digests after a JSONB round trip", async () => {
  const resource = pipelineResource();
  const resolved = await resolvePipelineVersionControlState(resource, {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType
  });
  const before = pipelineVersionControlStorageProjection(resolved.state);
  const roundTripped = pipelineVersionControlStateFromUnknown(
    resource,
    JSON.parse(JSON.stringify(resolved.state))
  );

  assert.ok(roundTripped);
  const after = pipelineVersionControlStorageProjection(roundTripped);
  assert.deepEqual(
    after.revisions.map((revision) => revision.workspaceDigest),
    before.revisions.map((revision) => revision.workspaceDigest)
  );
});

test("Pipeline version-control storage rejects missing immutable parents", () => {
  const state = versionControlState();
  state.revisions[1]!.parentRevisionId = "revision-missing";

  assert.throws(
    () => pipelineVersionControlStorageProjection(state),
    /references missing parent revision-missing/
  );
});

test("Pipeline version-control storage enforces a per-resource revision quota", () => {
  const state = versionControlState();
  state.revisions = Array.from({ length: PIPELINE_VERSION_CONTROL_MAX_REVISIONS + 1 }, (_, index) => ({
    revisionId: `revision-${index}`,
    branchName: "main",
    ...(index ? { parentRevisionId: `revision-${index - 1}` } : {}),
    kind: "workspace_saved" as const,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
    createdBy: "builder",
    workspace: workspace()
  }));

  assert.throws(
    () => pipelineVersionControlStorageProjection(state),
    new RegExp(`supports 1-${PIPELINE_VERSION_CONTROL_MAX_REVISIONS} revisions`)
  );
});

test("Pipeline version-control storage bounds fallback rules before projection writes", () => {
  const state = versionControlState();
  state.fallbackBranches = Array.from(
    { length: PIPELINE_VERSION_CONTROL_MAX_BRANCHES + 1 },
    () => ({ branchName: "main", fallbackBranchNames: [] })
  );

  assert.throws(
    () => pipelineVersionControlStorageProjection(state),
    new RegExp(`supports at most ${PIPELINE_VERSION_CONTROL_MAX_BRANCHES} fallback rules`)
  );
});

test("Pipeline version-control storage rejects fallback references outside the branch set", () => {
  const state = versionControlState();
  state.fallbackBranches = [{ branchName: "main", fallbackBranchNames: ["missing"] }];

  assert.throws(
    () => pipelineVersionControlStorageProjection(state),
    /references unknown branch missing/
  );
});

test("Pipeline version-control replacement requires optimistic state revision", () => {
  const operation = pipelineVersionControlStateReplaceOperation({
    organizationId: "org-one",
    spaceId: "space-one",
    namespace: "foundry-platform",
    projectId: "project-one",
    resourceId: "pipeline-one",
    expectedStateRevision: 0,
    state: versionControlState(),
    updatedAt: "2026-08-07T00:00:00.000Z",
    updatedBy: "builder"
  });

  assert.equal(operation.kind, "pipeline-version-control.state.replace");
  assert.equal(operation.expectedStateRevision, 0);
  assert.throws(
    () => pipelineVersionControlStateReplaceOperation({ ...operation, expectedStateRevision: -1 }),
    /non-negative safe integer/
  );
});

test("Pipeline version-control persistence atomically replaces normalized state with the resource head", async () => {
  const current = pipelineResource();
  const state = versionControlState();
  const projectOperation: PlatformPersistenceWriteOperation = {
    kind: "value.set",
    key: {
      namespace: "test",
      area: "pipeline-version-control-test",
      key: "resource-head"
    },
    payload: { resourceId: current.resourceId }
  };
  let preparedRequest: PlatformProjectResourceUpdateRequest | undefined;
  const batches: PlatformPersistenceWriteOperation[][] = [];
  const projects = {
    getResourceUpdateOperations: async (
      _projectId: string,
      _resourceId: string,
      request: PlatformProjectResourceUpdateRequest
    ) => {
      preparedRequest = request;
      return {
        resource: {
          ...current,
          metadata: request.metadata ?? current.metadata,
          updatedAt: "2026-08-07T00:05:00.000Z",
          updatedBy: "builder"
        },
        operations: [projectOperation]
      };
    }
  } as unknown as PlatformProjectService;
  const persistence = {
    pipelineVersionControl: {
      getState: async () => null
    },
    writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
      batches.push(operations);
    }
  } as unknown as PlatformPersistenceService;

  const updated = await persistPipelineVersionControlResourceUpdate(
    projects,
    ({
      projectId: current.projectId,
      resourceId: current.resourceId,
      resourceType: current.resourceType,
      organizationId: "org-one",
      spaceId: "space-one"
    } as unknown as Parameters<typeof persistPipelineVersionControlResourceUpdate>[1]),
    current,
    {
      expectedUpdatedAt: current.updatedAt,
      actor: "builder",
      metadata: {
        ...current.metadata,
        pipelineVersionControl: state,
        pipelineWorkspace: workspace()
      }
    },
    state,
    0,
    "builder",
    "2026-08-07T00:05:00.000Z",
    { namespace: "foundry-platform", persistence }
  );

  assert.equal(batches.length, 1);
  assert.equal(batches[0]?.length, 2);
  assert.equal(batches[0]?.[0], projectOperation);
  assert.equal(batches[0]?.[1]?.kind, "pipeline-version-control.state.replace");
  assert.equal((batches[0]?.[1] as { expectedStateRevision?: number }).expectedStateRevision, 0);
  const preparedMetadata = preparedRequest?.metadata as Record<string, unknown> | undefined;
  assert.equal(preparedMetadata?.pipelineVersionControl, undefined);
  assert.deepEqual(preparedMetadata?.pipelineVersionControlRef, {
    kind: "platform.pipeline-version-control",
    storage: "postgres",
    version: 1,
    stateRevision: 1,
    revisionCount: 2,
    branchCount: 1,
    proposalCount: 0,
    uniqueWorkspaceCount: 1,
    uniqueWorkspaceBytes: pipelineVersionControlStorageProjection(state).totalUniqueWorkspaceBytes,
    updatedAt: "2026-08-07T00:05:00.000Z",
    updatedBy: "builder"
  });
  assert.equal((updated.metadata as Record<string, unknown> | undefined)?.pipelineVersionControl, undefined);
});

function versionControlState(): PipelineVersionControlState {
  const first = workspace();
  const second = structuredClone(first);
  return {
    version: 1,
    defaultBranch: "main",
    branches: [{
      name: "main",
      globalBranchName: "main",
      status: "active",
      protected: false,
      createdAt: "2026-08-07T00:00:00.000Z",
      createdBy: "builder",
      headRevisionId: "revision-two",
      workspace: second
    }],
    revisions: [{
      revisionId: "revision-one",
      branchName: "main",
      kind: "workspace_saved",
      createdAt: "2026-08-07T00:00:00.000Z",
      createdBy: "builder",
      workspace: first
    }, {
      revisionId: "revision-two",
      branchName: "main",
      parentRevisionId: "revision-one",
      kind: "workspace_saved",
      createdAt: "2026-08-07T00:01:00.000Z",
      createdBy: "builder",
      workspace: second
    }],
    proposals: [],
    fallbackBranches: [],
    approvalRequired: false,
    proposalTemplate: ""
  };
}

function workspace(): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline",
      resourceName: "Pipeline one"
    },
    layout: {},
    dataConnectionInputs: [],
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localUnions: [],
    localOutputs: []
  };
}

function pipelineResource(): PlatformProjectResourceRecord {
  return {
    projectId: "project-one",
    resourceId: "pipeline-one",
    name: "Pipeline one",
    kind: "workspace",
    resourceType: "data-pipeline",
    status: "draft",
    icon: "flow-linear",
    createdAt: "2026-08-07T00:00:00.000Z",
    createdBy: "builder",
    updatedAt: "2026-08-07T00:00:00.000Z",
    updatedBy: "builder",
    tags: [],
    metadata: {}
  };
}
