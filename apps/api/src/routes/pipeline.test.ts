import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  PipelineBuildScheduleMutationRequest,
  PipelineEventReplaySourceApprovalRequest,
  PipelineEventReplaySourceOnboardRequest,
  PipelineGraphRequest,
  PipelineGraphResponse,
  PipelineMappingBlueprintMaterializeRequest,
  PipelinePreviewRequest,
  PipelinePreviewResponse,
  PipelineVersionControlMutationRequest,
  PipelineVersionControlResponse,
  PipelineWorkspaceDeployRequest,
  PipelineWorkspaceDeployResponse,
  PipelineWorkspaceResponse,
  PipelineWorkspaceSaveRequest,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type {
  PlatformPipelineOntologyAuthorization,
  PlatformPipelineService
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectContextFilters } from "../platform/projects/project_context_filtering.js";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handlePipelineRoutes } from "./pipeline.js";

type JsonObject = Record<string, unknown>;

const DATA_PIPELINE_RESOURCE_TYPE = "data-pipeline";

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

interface PipelineCaptures {
  graph: Array<{ request: PipelineGraphRequest; filters: PlatformProjectContextFilters }>;
  preview: Array<{ request: PipelinePreviewRequest; filters: PlatformProjectContextFilters }>;
  workspace: PlatformProjectContextFilters[];
  saves: Array<{ request: PipelineWorkspaceSaveRequest; filters: PlatformProjectContextFilters }>;
  deploys: Array<{
    request: PipelineWorkspaceDeployRequest;
    filters: PlatformProjectContextFilters;
    ontologyAuthorization?: PlatformPipelineOntologyAuthorization;
  }>;
  materializations: Array<{ request: PipelineMappingBlueprintMaterializeRequest; filters: PlatformProjectContextFilters }>;
  eventReplayOnboardings: Array<{ request: PipelineEventReplaySourceOnboardRequest; filters: PlatformProjectContextFilters }>;
  eventReplayApprovalRequests: Array<{ request: PipelineEventReplaySourceApprovalRequest; filters: PlatformProjectContextFilters }>;
  eventReplayGovernance: PlatformProjectContextFilters[];
  versionControl: PlatformProjectContextFilters[];
  versionControlMutations: Array<{
    request: PipelineVersionControlMutationRequest;
    actor: string;
    filters: PlatformProjectContextFilters;
  }>;
  schedules: PlatformProjectContextFilters[];
  scheduleMutations: Array<{
    request: PipelineBuildScheduleMutationRequest;
    actor: string;
    filters: PlatformProjectContextFilters;
  }>;
}

describe("pipeline routes", () => {
  it("accepts governed save and deployment workspaces larger than the generic one-megabyte JSON limit", async () => {
    const captures = pipelineCaptures();
    await withPipelineApi(async ({ request }) => {
      const workspace = {
        ...workspaceState(),
        deploymentPayloadProbe: "x".repeat(1_100_000)
      };
      const saved = await request(`/api/pipeline/workspace?projectId=project-one&resourceId=pipeline-one&resourceType=${DATA_PIPELINE_RESOURCE_TYPE}`, {
        method: "POST",
        body: { workspace }
      });
      assert.equal(saved.status, 200);
      assert.equal(captures.saves.length, 1);
      const deployed = await request(`/api/pipeline/deploy?projectId=project-one&resourceId=pipeline-one&resourceType=${DATA_PIPELINE_RESOURCE_TYPE}`, {
        method: "POST",
        body: { workspace }
      });
      assert.equal(deployed.status, 200);
      assert.equal(captures.deploys.length, 1);
    }, {
      pipeline: pipelineService(captures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("enforces project membership before scoped Pipeline reads and writes", async () => {
    const viewerCaptures = pipelineCaptures();
    await withPipelineApi(async ({ request }) => {
      const graph = await request("/api/pipeline/graph?projectId=project-one", {
        method: "POST",
        body: {
          limit: 3
        }
      });
      assert.equal(graph.status, 200);
      assert.equal(graph.body.kind, "pipeline_graph");
      assert.deepEqual(viewerCaptures.graph[0]?.filters, pipelineFilter("project-one", "viewer_user"));

      const blockedWrite = await request("/api/pipeline/workspace?projectId=project-one", {
        method: "PUT",
        body: {
          workspace: workspaceState(),
          savedBy: "body-spoof"
        }
      });
      assert.equal(blockedWrite.status, 403);
      assert.equal(blockedWrite.body.error, "pipeline project write access is forbidden");
      assert.equal(viewerCaptures.saves.length, 0);
    }, {
      pipeline: pipelineService(viewerCaptures),
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user")
    });

    const memberCaptures = pipelineCaptures();
    await withPipelineApi(async ({ request }) => {
      const saved = await request(`/api/pipeline/workspace?projectId=project-one&resourceId=pipeline-one&resourceType=${DATA_PIPELINE_RESOURCE_TYPE}`, {
        method: "PUT",
        body: {
          workspace: workspaceState(),
          savedBy: "body-spoof"
        }
      });
      assert.equal(saved.status, 200);
      assert.equal(saved.body.kind, "pipeline_workspace");
      assert.equal(memberCaptures.saves[0]?.request.savedBy, "member_user");
      assert.deepEqual(memberCaptures.saves[0]?.filters, {
        projectId: "project-one",
        resourceId: "pipeline-one",
        resourceType: DATA_PIPELINE_RESOURCE_TYPE,
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default"
      });

      const deployed = await request(`/api/pipeline/deploy?projectId=project-one&resourceId=pipeline-one&resourceType=${DATA_PIPELINE_RESOURCE_TYPE}`, {
        method: "POST",
        body: {
          workspace: workspaceState(),
          deployedBy: "body-spoof"
        }
      });
      assert.equal(deployed.status, 200);
      assert.equal(deployed.body.kind, "pipeline_workspace_deploy");
      assert.equal(memberCaptures.deploys[0]?.request.deployedBy, "member_user");
      assert.deepEqual(memberCaptures.deploys[0]?.filters, {
        projectId: "project-one",
        resourceId: "pipeline-one",
        resourceType: DATA_PIPELINE_RESOURCE_TYPE,
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default"
      });
      assert.deepEqual(memberCaptures.deploys[0]?.ontologyAuthorization, {
        principalId: "member_user",
        source: "verified_session",
        capabilities: { edit: false, review: false, publish: false }
      });

      const materialized = await request(`/api/pipeline/mapping-blueprints/materialize?projectId=project-one&resourceId=pipeline-one&resourceType=${DATA_PIPELINE_RESOURCE_TYPE}`, {
        method: "POST",
        body: { draftId: "weather-blueprint", materializedBy: "body-spoof" }
      });
      assert.equal(materialized.status, 200);
      assert.equal(memberCaptures.materializations[0]?.request.draftId, "weather-blueprint");
      assert.equal(memberCaptures.materializations[0]?.request.materializedBy, "member_user");

      const governance = await request(`/api/pipeline/event-replay-sources/governance?projectId=project-one&resourceId=pipeline-one&resourceType=${DATA_PIPELINE_RESOURCE_TYPE}`);
      assert.equal(governance.status, 200);
      assert.equal(governance.body.kind, "pipeline_event_replay_source_governance");
      assert.deepEqual(memberCaptures.eventReplayGovernance[0], {
        ...pipelineFilter("project-one", "member_user"),
        resourceId: "pipeline-one",
        resourceType: DATA_PIPELINE_RESOURCE_TYPE
      });

      const approvalRequested = await request(`/api/pipeline/event-replay-sources/approval-requests?projectId=project-one&resourceId=pipeline-one&resourceType=${DATA_PIPELINE_RESOURCE_TYPE}`, {
        method: "POST",
        body: {
          action: "onboard",
          ...eventReplayOnboardRequest(),
          requestedBy: "body-spoof"
        }
      });
      assert.equal(approvalRequested.status, 200);
      assert.equal(approvalRequested.body.kind, "pipeline_event_replay_source_approval");
      assert.equal(memberCaptures.eventReplayApprovalRequests[0]?.request.requestedBy, "member_user");

      const onboarded = await request(`/api/pipeline/event-replay-sources/onboard?projectId=project-one&resourceId=pipeline-one&resourceType=${DATA_PIPELINE_RESOURCE_TYPE}`, {
        method: "POST",
        body: eventReplayOnboardRequest("body-spoof")
      });
      assert.equal(onboarded.status, 200);
      assert.equal(onboarded.body.kind, "pipeline_event_replay_source_onboard");
      assert.equal(memberCaptures.eventReplayOnboardings[0]?.request.registeredBy, "member_user");
    }, {
      pipeline: pipelineService(memberCaptures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("rejects scoped Pipeline access for non-members", async () => {
    const captures = pipelineCaptures();
    await withPipelineApi(async ({ request }) => {
      const response = await request("/api/pipeline/workspace?projectId=project-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "pipeline project access is forbidden");
      assert.equal(captures.workspace.length, 0);
    }, {
      pipeline: pipelineService(captures),
      auth: authService("outsider_user"),
      projects: projectService("viewer", "viewer_user")
    });
  });

  it("routes governed version-control reads and mutations with the verified project actor", async () => {
    const captures = pipelineCaptures();
    await withPipelineApi(async ({ request }) => {
      const scopedPath = `/api/pipeline/version-control?projectId=project-one&resourceId=pipeline-one&resourceType=${DATA_PIPELINE_RESOURCE_TYPE}`;
      const loaded = await request(scopedPath);
      assert.equal(loaded.status, 200);
      assert.equal(loaded.body.kind, "pipeline_version_control");

      const mutated = await request(scopedPath, {
        method: "POST",
        body: {
          operation: "createBranch",
          name: "feature/route-test",
          fromBranch: "main"
        }
      });
      assert.equal(mutated.status, 200);
      assert.equal(mutated.body.kind, "pipeline_version_control_mutation");
      assert.equal(captures.versionControlMutations[0]?.actor, "member_user");
      assert.deepEqual(captures.versionControl[0], pipelineFilter("project-one", "member_user", "pipeline-one"));
      assert.deepEqual(captures.versionControlMutations[0]?.filters, pipelineFilter("project-one", "member_user", "pipeline-one"));
    }, {
      pipeline: pipelineService(captures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("routes build schedule reads and mutations with project scope and the verified actor", async () => {
    const captures = pipelineCaptures();
    await withPipelineApi(async ({ request }) => {
      const scopedPath = `/api/pipeline/schedules?projectId=project-one&resourceId=pipeline-one&resourceType=${DATA_PIPELINE_RESOURCE_TYPE}`;
      const loaded = await request(scopedPath);
      assert.equal(loaded.status, 200);
      assert.equal(loaded.body.kind, "pipeline_build_schedules");

      const mutated = await request(scopedPath, {
        method: "POST",
        body: {
          operation: "create",
          targetOutputId: "output-one",
          trigger: {
            kind: "time",
            cadence: "daily",
            interval: 1,
            hour: 6,
            minute: 30,
            timezone: "Asia/Shanghai"
          }
        }
      });
      assert.equal(mutated.status, 200);
      assert.equal(mutated.body.kind, "pipeline_build_schedule_mutation");
      assert.equal(captures.scheduleMutations[0]?.actor, "member_user");
      assert.deepEqual(captures.schedules[0], pipelineFilter("project-one", "member_user", "pipeline-one"));
      assert.deepEqual(captures.scheduleMutations[0]?.filters, pipelineFilter("project-one", "member_user", "pipeline-one"));
    }, {
      pipeline: pipelineService(captures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("requires project scope for Pipeline writes when auth is configured", async () => {
    const captures = pipelineCaptures();
    await withPipelineApi(async ({ request }) => {
      const response = await request("/api/pipeline/workspace", {
        method: "PUT",
        body: {
          workspace: workspaceState()
        }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "pipeline write access requires projectId");
      assert.equal(captures.saves.length, 0);
    }, {
      pipeline: pipelineService(captures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("requires project scope for Pipeline reads when auth is configured", async () => {
    const captures = pipelineCaptures();
    await withPipelineApi(async ({ request }) => {
      const workspace = await request("/api/pipeline/workspace");
      assert.equal(workspace.status, 400);
      assert.equal(workspace.body.error, "pipeline read access requires projectId");
      assert.equal(captures.workspace.length, 0);

      const graph = await request("/api/pipeline/graph", {
        method: "POST",
        body: { limit: 1 }
      });
      assert.equal(graph.status, 400);
      assert.equal(graph.body.error, "pipeline read access requires projectId");
      assert.equal(captures.graph.length, 0);
    }, {
      pipeline: pipelineService(captures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });
});

function pipelineFilter(projectId: string, actor: string, resourceId?: string): JsonObject {
  return {
    projectId,
    ...(resourceId ? { resourceId, resourceType: DATA_PIPELINE_RESOURCE_TYPE } : {}),
    actor,
    organizationId: "platform",
    spaceId: "platform-default"
  };
}

async function withPipelineApi(
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  services: {
    pipeline: PlatformPipelineService;
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
  }
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handlePipelineRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        services
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody ? { "Content-Type": "application/json" } : undefined,
          body: hasBody ? JSON.stringify(options.body) : undefined
        });
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await close(server);
  }
}

function pipelineCaptures(): PipelineCaptures {
  return {
    graph: [],
    preview: [],
    workspace: [],
    saves: [],
    deploys: [],
    materializations: [],
    eventReplayOnboardings: [],
    eventReplayApprovalRequests: [],
    eventReplayGovernance: [],
    versionControl: [],
    versionControlMutations: [],
    schedules: [],
    scheduleMutations: []
  };
}

function pipelineService(captures: PipelineCaptures): PlatformPipelineService {
  return {
    graph: async (request, filters = {}) => {
      captures.graph.push({ request, filters });
      return graphResponse(request);
    },
    preview: async (request, filters = {}) => {
      captures.preview.push({ request, filters });
      return previewResponse(request);
    },
    workspace: async (filters = {}) => {
      captures.workspace.push(filters);
      return workspaceResponse();
    },
    saveWorkspace: async (request, filters = {}) => {
      captures.saves.push({ request, filters });
      return workspaceResponse(request.workspace);
    },
    schedules: async (filters = {}) => {
      captures.schedules.push(filters);
      return {
        ok: true,
        kind: "pipeline_build_schedules",
        generatedAt: "2026-06-05T00:00:00.000Z",
        projectBinding: workspaceState().projectBinding,
        schedules: []
      };
    },
    mutateSchedule: async (request, actor, filters = {}) => {
      captures.scheduleMutations.push({ request, actor, filters });
      return {
        ok: true,
        kind: "pipeline_build_schedule_mutation",
        generatedAt: "2026-06-05T00:00:00.000Z",
        projectBinding: workspaceState().projectBinding,
        schedules: []
      };
    },
    versionControl: async (filters = {}) => {
      captures.versionControl.push(filters);
      return versionControlResponse();
    },
    mutateVersionControl: async (request, actor, filters = {}) => {
      captures.versionControlMutations.push({ request, actor, filters });
      return {
        ...versionControlResponse(),
        kind: "pipeline_version_control_mutation",
        operation: request.operation
      };
    },
    requestEventReplaySourceApproval: async (request, filters = {}) => {
      captures.eventReplayApprovalRequests.push({ request, filters });
      const now = "2026-06-05T00:00:00.000Z";
      return {
        ok: true,
        kind: "pipeline_event_replay_source_approval",
        generatedAt: now,
        approval: {
          approvalId: "approval-route-test",
          kind: "control_panel_approval",
          moduleId: "pipeline-event-replay",
          title: "Onboard asset events",
          status: "pending",
          createdAt: now,
          updatedAt: now,
          requestedAt: now,
          requestedBy: request.requestedBy
        }
      };
    },
    eventReplaySourceGovernance: async (filters = {}) => {
      captures.eventReplayGovernance.push(filters);
      return {
        ok: true,
        kind: "pipeline_event_replay_source_governance",
        generatedAt: "2026-06-05T00:00:00.000Z",
        projectBinding: {
          projectId: filters.projectId ?? "project-one",
          resourceId: filters.resourceId ?? "pipeline-one",
          resourceType: DATA_PIPELINE_RESOURCE_TYPE as "data-pipeline"
        },
        items: [],
        summary: { total: 0, active: 0, expiring: 0, expired: 0, revoked: 0, invalid: 0, unconsumedApprovals: 0 }
      };
    },
    onboardEventReplaySource: async (request, filters = {}) => {
      captures.eventReplayOnboardings.push({ request, filters });
      const workspace = workspaceState();
      const registration = {
        version: 1 as const,
        projectId: workspace.projectBinding.projectId,
        resourceId: workspace.projectBinding.resourceId,
        outputId: request.outputId,
        outputCreatedAt: request.expectedOutputCreatedAt,
        declarationDigest: "declaration-digest",
        contractDigest: "contract-digest",
        registeredAt: "2026-06-05T00:00:00.000Z",
        registeredBy: request.registeredBy ?? "route-test"
      };
      return {
        ...workspaceResponse(workspace),
        kind: "pipeline_event_replay_source_onboard" as const,
        registration,
        deploymentRequired: true as const
      };
    },
    materializeMappingBlueprint: async (request, filters = {}) => {
      captures.materializations.push({ request, filters });
      return workspaceResponse();
    },
    deployWorkspace: async (request, filters = {}, ontologyAuthorization) => {
      captures.deploys.push({ request, filters, ...(ontologyAuthorization ? { ontologyAuthorization } : {}) });
      return deployResponse(request.workspace ?? workspaceState(), request.deployedBy);
    }
  };
}

function eventReplayOnboardRequest(registeredBy?: string): PipelineEventReplaySourceOnboardRequest {
  return {
    outputId: "asset-events",
    expectedOutputCreatedAt: "2026-06-05T00:00:00.000Z",
    ...(registeredBy ? { registeredBy } : {}),
    declaration: {
      mode: "change_log",
      payloadMode: "full_object_state",
      eventTimeColumnKey: "eventAt",
      completenessWatermarkColumnKey: "watermarkAt",
      objectIdentityColumnKeys: ["assetId"],
      sequenceColumnKey: "sequence",
      operationColumnKey: "operation",
      allowedUse: "operational_replay",
      sourceContract: {
        version: 1,
        licence: {
          policyId: "policy-1",
          grantId: "grant-1",
          validFrom: "2026-01-01T00:00:00.000Z",
          validUntil: "2099-01-01T00:00:00.000Z"
        },
        retention: {
          policyId: "retention-1",
          mode: "append_only",
          retentionStartColumnKey: "retentionStartAt",
          minimumRetentionDays: 1
        }
      }
    }
  };
}

function graphResponse(request: PipelineGraphRequest): PipelineGraphResponse {
  return {
    ok: true,
    kind: "pipeline_graph",
    generatedAt: "2026-06-05T00:00:00.000Z",
    ...(request.query ? { query: request.query } : {}),
    nodes: [],
    edges: [],
    outputs: [],
    summary: {
      sources: 0,
      syncs: 0,
      outputs: 0,
      joins: 0,
      trainedModels: 0
    },
    provenance: {
      providers: [],
      diagnostics: []
    }
  };
}

function previewResponse(request: PipelinePreviewRequest): PipelinePreviewResponse {
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt: "2026-06-05T00:00:00.000Z",
    nodeKind: request.nodeKind,
    title: "Preview",
    datasetName: "Preview",
    columns: [],
    rows: [],
    rowCount: 0,
    masked: false,
    provenance: {
      provider: "registry_projection",
      actionable: false,
      actionability: "non_actionable_registry_projection",
      sourceIds: [],
      syncIds: [],
      security: { markings: [] },
      diagnostics: []
    }
  };
}

function workspaceResponse(workspace: PipelineWorkspaceState = workspaceState()): PipelineWorkspaceResponse {
  return {
    ok: true,
    kind: "pipeline_workspace",
    generatedAt: "2026-06-05T00:00:00.000Z",
    persisted: true,
    projectBinding: workspace.projectBinding,
    workspace,
    resource: pipelineResourceSummary(workspace)
  };
}

function versionControlResponse(): PipelineVersionControlResponse {
  const workspace = workspaceState();
  const revision = {
    revisionId: "revision-main",
    branchName: "main",
    kind: "workspace_saved" as const,
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "route-test",
    workspace
  };
  return {
    ok: true,
    kind: "pipeline_version_control",
    generatedAt: revision.createdAt,
    persisted: true,
    projectBinding: workspace.projectBinding,
    resource: pipelineResourceSummary(workspace),
    state: {
      version: 1,
      defaultBranch: "main",
      branches: [{
        name: "main",
        globalBranchName: "main",
        status: "active",
        protected: false,
        createdAt: revision.createdAt,
        createdBy: revision.createdBy,
        headRevisionId: revision.revisionId,
        workspace
      }],
      revisions: [revision],
      proposals: [],
      fallbackBranches: [],
      approvalRequired: false,
      proposalTemplate: ""
    }
  };
}

function deployResponse(
  workspace: PipelineWorkspaceState,
  deployedBy = "route-test"
): PipelineWorkspaceDeployResponse {
  const deployment = {
    status: "succeeded" as const,
    deployedAt: "2026-06-05T00:00:00.000Z",
    deployedBy
  };
  const deployedWorkspace = {
    ...workspace,
    deployment
  };
  return {
    ok: true,
    kind: "pipeline_workspace_deploy",
    generatedAt: "2026-06-05T00:00:00.000Z",
    persisted: true,
    projectBinding: deployedWorkspace.projectBinding,
    workspace: deployedWorkspace,
    resource: pipelineResourceSummary(deployedWorkspace),
    deployment
  };
}

function pipelineResourceSummary(workspace: PipelineWorkspaceState) {
  return {
    projectId: workspace.projectBinding.projectId,
    resourceId: workspace.projectBinding.resourceId,
    resourceType: workspace.projectBinding.resourceType,
    name: workspace.projectBinding.resourceName ?? "Orders pipeline",
    status: "active",
    updatedAt: "2026-06-05T00:00:00.000Z"
  };
}

function workspaceState(): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: DATA_PIPELINE_RESOURCE_TYPE,
      resourceName: "Orders pipeline"
    },
    layout: {
      pipelineStarted: true
    },
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: []
  };
}

function authService(userId: string): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username: userId,
        displayName: userId,
        status: "active",
        organizationId: "platform",
        defaultSpaceId: "platform-default",
        roles: [],
        groups: [],
        permissions: [],
        createdAt: "2026-06-05T00:00:00.000Z",
        updatedAt: "2026-06-05T00:00:00.000Z"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions: [],
        source: "verified_session"
      },
      auth: {
        ok: true
      }
    })
  } as unknown as PlatformAuthService;
}

function projectService(role: PlatformProjectRole, memberUserId: string): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-05T00:00:00.000Z",
      project: options.unrestricted || options.actor === memberUserId
        ? projectRecord(projectId, memberUserId, role)
        : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-05T00:00:00.000Z",
      total: projectId === "project-one" ? 1 : 0,
      items: projectId === "project-one"
        ? [projectResource(options.actor ?? memberUserId)]
        : [],
      page: { limit: 100, nextCursor: null }}),
    getResource: async (_projectId, _resourceId, options = {}) => ({
      ok: true,
      kind: "platform_project_resource",
      generatedAt: "2026-06-05T00:00:00.000Z",
      resource: projectResource(options.actor ?? memberUserId)
    }),
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function projectRecord(projectId: string, memberUserId: string, role: PlatformProjectRole): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "owner_user",
    tags: [],
    members: [{
      principalId: memberUserId,
      role,
      capabilities: ["ontology.edit", "ontology.review", "ontology.publish"],
      addedAt: "2026-06-05T00:00:00.000Z",
      addedBy: "owner_user"
    }]
  };
}

function projectResource(actor: string): PlatformProjectResourceRecord {
  return {
    projectId: "project-one",
    resourceId: "pipeline-one",
    name: "Orders pipeline",
    kind: "workspace",
    resourceType: DATA_PIPELINE_RESOURCE_TYPE,
    status: "active",
    icon: "workflow",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: actor,
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: actor,
    tags: []
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}
