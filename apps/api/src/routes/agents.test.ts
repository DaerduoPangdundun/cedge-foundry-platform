import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentDraftResponse,
  PlatformAgentHarnessRunRecord,
  PlatformAgentHarnessRunResponse,
  PlatformAgentHarnessRunsResponse,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentHarnessSuiteResponse,
  PlatformAgentHarnessSuitesResponse,
  PlatformAgentJobRecord,
  PlatformAgentJobExecutionResponse,
  PlatformAgentJobResponse,
  PlatformAgentJobsResponse,
  PlatformAgentListResponse,
  PlatformAgentProviderUsageAlertsResponse,
  PlatformAgentProviderUsageSnapshotResponse,
  PlatformAgentPublishedAppResponse,
  PlatformAgentPublishedAppsResponse,
  PlatformAgentPublishedAppSummary,
  PlatformAgentRuntimeBudgetPolicyResponse,
  PlatformAgentRuntimeDynamicNodeArtifactRef,
  PlatformAgentRuntimeDynamicNodeQueueResponse,
  PlatformAgentRunRecord,
  PlatformAgentRunsResponse,
  PlatformAgentRunFeedbackResponse,
  PlatformAgentRunResponse,
  PlatformAgentSessionCleanupResponse,
  PlatformAgentSessionFileRecord,
  PlatformAgentSessionFilesResponse,
  PlatformAgentSessionIngestJobResponse,
  PlatformAgentSessionRecord,
  PlatformAgentSessionResponse,
  PlatformAgentTestRunResponse,
  PlatformAgentValidationResult
} from "#shared/agents";
import type { AnalysisWorkspaceResponse } from "#shared/analysis";
import type { SqlStudioWorkspaceResponse } from "#shared/sql-studio";
import type { ModelStudioWorkspaceResponse } from "#shared/models";
import {
  normalizeWorkshopDraftPayload,
  WORKSHOP_DRAFT_SCHEMA_VERSION,
  type WorkshopDraftPayload,
  type WorkshopDraftRecord,
  type WorkshopPublishedAppRecord
} from "#shared/workshop";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { PlatformApplicationsResponse } from "#shared/applications";
import type { PlatformAssetGraphQueryResponse, PlatformAssetGraphResponse } from "#shared/asset-graph";
import type { PlatformModelResourceRegistryResponse } from "#shared/model-resources";
import type { ActionTypeDefinition, ActionTypeRegistryResponse } from "#shared/actions";
import type { McpToolSurfaceResponse } from "#shared/mcp";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { ResourceManagementAipUsageRecord } from "#shared/resource-management";
import type { PipelineGraphResponse } from "#shared/pipeline";
import type {
  FoundryConfigDraftRecord,
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigWorkspaceResponse
} from "#shared/foundry-config";
import type {
  CodeBranch,
  CodeBuildRecord,
  CodeChangeSummary,
  CodeCheck,
  CodeLineage,
  CodeProjectContext,
  CodeRepository
} from "#shared/code";
import type {
  PlatformAgentOperationContext,
  PlatformAgentStudioService
} from "../platform/agents/platform_agent_contract.js";
import {
  PLATFORM_PERMISSION_AGENT_MANAGE,
  PLATFORM_PERMISSION_AGENT_RUN,
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import type {
  PlatformObjectQueryRequest,
  PlatformActionService,
  PlatformAnalysisService,
  PlatformApplicationRegistryService,
  PlatformAssetGraphService,
  PlatformDataConnectionService,
  PlatformFoundryConfigService,
  PlatformFoundryCodeService,
  PlatformLogicService,
  PlatformMemoryService,
  PlatformMcpService,
  PlatformModelStudioService,
  PlatformModelResourceRegistryService,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformPipelineService,
  PlatformSqlStudioService,
  PlatformSystemService,
  PlatformWorkshopService,
  PlatformWorkflowLineageService
} from "../core/runtime/platform_runtime_services.js";
import { DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS } from "../presets/core/platform_core_runtime_model.js";
import { createPlatformCoreToolService } from "../presets/core/platform_core_runtime_tools.js";
import { createPlatformAgentAwarenessProvider } from "../platform/agents/platform_agent_awareness_context.js";
import {
  PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME
} from "../platform/agents/platform_agent_awareness_tool_names.js";
import type { PlatformResourceManagementService } from "../platform/resource-management/platform_resource_management.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { createPlatformAgentStudioService } from "../platform/agents/platform_agents.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { handleAgentRoutes } from "./agents.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface RawApiResponse {
  status: number;
  headers: Headers;
  body: string;
}

describe("agent routes", () => {
  it("reads voice media through the injected blob dependency", async () => {
    const blobRef = `memory://platform-blobs/foundry/aip-media/${"a".repeat(64)}`;
    let requestedRef = "";
    await withAgentApi(
      agentService(),
      async ({ rawRequest }) => {
        const response = await rawRequest(
          `/api/agents/agent-one/voice-media?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&blobRef=${encodeURIComponent(blobRef)}&contentType=audio%2Fmpeg`
        );
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("content-type"), "audio/mpeg");
        assert.equal(response.headers.get("x-content-type-options"), "nosniff");
        assert.equal(response.body, "voice-bytes");
        assert.equal(requestedRef, blobRef);
      },
      undefined,
      undefined,
      {
        readVoiceMedia: async (ref) => {
          requestedRef = ref;
          return new TextEncoder().encode("voice-bytes");
        }
      }
    );
  });

  it("returns a capability error when voice media storage is unavailable", async () => {
    const blobRef = `memory://platform-blobs/foundry/aip-media/${"b".repeat(64)}`;
    await withAgentApi(agentService(), async ({ request }) => {
      const response = await request(
        `/api/agents/agent-one/voice-media?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&blobRef=${encodeURIComponent(blobRef)}`
      );
      assert.equal(response.status, 501);
      assert.equal(response.body.error, "agent voice media is not available");
    });
  });

  it("scopes draft reads to the requested project resource", async () => {
    await withAgentApi(agentService(), async ({ request }) => {
      const missingScope = await request("/api/agents/agent-one/draft");
      assert.equal(missingScope.status, 400);
      assert.equal(
        missingScope.body.error,
        "agent resource read requires projectId, resourceId, and resourceType runtime-agent"
      );

      const scoped = await request(
        "/api/agents/agent-one/draft?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
      );
      const draft = scoped.body.draft as PlatformAgentDraftRecord;

      assert.equal(scoped.status, 200);
      assert.equal(draft.agentId, "agent-one");
      assert.equal(draft.resourceId, "resource-one");

      const hidden = await request(
        "/api/agents/agent-one/draft?projectId=project-one&resourceId=resource-two&resourceType=runtime-agent"
      );
      assert.equal(hidden.status, 404);
      assert.equal(hidden.body.error, "agent draft not found in requested project scope");
    });
  });

  it("scopes published app details and run history reads", async () => {
    await withAgentApi(agentService(), async ({ request }) => {
      const missingListScope = await request("/api/agents/apps");
      assert.equal(missingListScope.status, 400);
      assert.equal(missingListScope.body.error, "agent list requires projectId and resourceType runtime-agent");

      const missingRegistryScope = await request("/api/agents");
      assert.equal(missingRegistryScope.status, 400);
      assert.equal(missingRegistryScope.body.error, "agent list requires projectId and resourceType runtime-agent");

      const app = await request(
        "/api/agents/apps/agent-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
      );
      assert.equal(app.status, 200);
      assert.equal((app.body.app as PlatformAgentPublishedAppSummary).resourceId, "resource-one");

      const missingAppScope = await request("/api/agents/apps/agent-one");
      assert.equal(missingAppScope.status, 400);
      assert.equal(
        missingAppScope.body.error,
        "agent resource read requires projectId, resourceId, and resourceType runtime-agent"
      );

      const hiddenApp = await request(
        "/api/agents/apps/agent-one?projectId=project-one&resourceId=resource-two&resourceType=runtime-agent"
      );
      assert.equal(hiddenApp.status, 200);
      assert.equal(hiddenApp.body.app, null);

      const runs = await request(
        "/api/agents/agent-one/runs?limit=8&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
      );
      assert.equal(runs.status, 200);
      assert.equal(runs.body.total, 1);
      assert.deepEqual(
        (runs.body.runs as PlatformAgentRunRecord[]).map((run) => run.runId),
        ["run-one"]
      );
      assert.equal("kernel" in runs.body, false);
      assert.equal("kernelRead" in runs.body, false);

      const hiddenRuns = await request(
        "/api/agents/agent-one/runs?limit=8&projectId=project-one&resourceId=resource-two&resourceType=runtime-agent"
      );
      assert.equal(hiddenRuns.status, 404);
      assert.equal(hiddenRuns.body.error, "agent draft not found in requested project scope");
    });
  });

  it("reads a durable runtime session through authenticated project scope", async () => {
    let captured: Record<string, unknown> | undefined;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      getRuntimeSession: async (agentId, runId, filters = {}) => {
        captured = { agentId, runId, ...filters };
        return {
          ok: true,
          kind: "agent_runtime_session",
          generatedAt: "2026-08-24T00:00:00.000Z",
          agentId,
          runId,
          conversationId: "conversation-one",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          status: "completed",
          session: {
            schemaVersion: "platform.agent-runtime-session/v1",
            sessionId: "runtime-session-one",
            events: []
          },
          transcript: []
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/agent-one/runs/run-one/runtime-session?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );

        assert.equal(response.status, 200, JSON.stringify(response.body));
        assert.equal(response.body.kind, "agent_runtime_session");
        assert.equal((response.body.session as JsonObject).sessionId, "runtime-session-one");
        assert.equal(captured?.agentId, "agent-one");
        assert.equal(captured?.runId, "run-one");
        assert.equal(captured?.projectId, "project-one");
        assert.equal(captured?.resourceId, "resource-one");
        assert.equal(captured?.resourceType, "runtime-agent");
        assert.equal(captured?.organizationId, "org-one");
        assert.equal(captured?.spaceId, "space-one");
      },
      authService("session-read-user", "session-read-user", {
        organizationId: "org-one",
        defaultSpaceId: "space-one"
      }),
      projectService("member", "session-read-user")
    );
  });

  it("routes scoped Agent Studio test-run cleanup through the platform service", async () => {
    let captured: Record<string, unknown> | undefined;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      deleteTestRun: async (agentId, runId, filters = {}) => {
        captured = { agentId, runId, ...filters };
        return {
          ok: true,
          kind: "agent_test_run_deleted",
          generatedAt: "2026-08-12T00:00:00.000Z",
          agentId,
          runId
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/agent-one/runs/run-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          { method: "DELETE" }
        );

        assert.equal(response.status, 200, JSON.stringify(response.body));
        assert.equal(response.body.kind, "agent_test_run_deleted");
        assert.equal(captured?.agentId, "agent-one");
        assert.equal(captured?.runId, "run-one");
        assert.equal(captured?.projectId, "project-one");
        assert.equal(captured?.resourceId, "resource-one");
        assert.equal(captured?.resourceType, "runtime-agent");
      },
      authService("run-cleanup-user", "run-cleanup-user", {
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projectService("member", "run-cleanup-user")
    );
  });

  it("routes scoped conversation deletion through the platform service", async () => {
    let captured: Record<string, unknown> | undefined;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      deleteConversation: async (agentId, conversationId, filters = {}) => {
        captured = { agentId, conversationId, ...filters };
        return {
          ok: true,
          kind: "agent_conversation_deleted",
          generatedAt: "2026-08-23T00:00:00.000Z",
          agentId,
          conversationId,
          deletedRunIds: ["run-one", "run-two"]
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/agent-one/conversations/conversation-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          { method: "DELETE" }
        );

        assert.equal(response.status, 200, JSON.stringify(response.body));
        assert.equal(response.body.kind, "agent_conversation_deleted");
        assert.deepEqual(response.body.deletedRunIds, ["run-one", "run-two"]);
        assert.equal(captured?.agentId, "agent-one");
        assert.equal(captured?.conversationId, "conversation-one");
        assert.equal(captured?.projectId, "project-one");
        assert.equal(captured?.resourceId, "resource-one");
      },
      authService("conversation-cleanup-user", "conversation-cleanup-user", {
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projectService("member", "conversation-cleanup-user")
    );
  });

  it("requires a complete Agent registry cursor and forwards the stable cursor pair", async () => {
    let capturedFilters: Record<string, unknown> | undefined;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      list: async (_limit, filters): Promise<PlatformAgentListResponse> => {
        capturedFilters = filters as Record<string, unknown>;
        return {
          ok: true,
          kind: "agent_registry",
          generatedAt: "2026-08-10T00:00:00.000Z",
          total: 0,
          items: [],
          page: { limit: 25, nextCursor: null }
        };
      }
    };

    await withAgentApi(service, async ({ request }) => {
      const incomplete = await request(
        "/api/agents?projectId=project-one&resourceType=runtime-agent&cursorAgentId=agent-025"
      );
      assert.equal(incomplete.status, 400);
      assert.equal(incomplete.body.error, "agent list cursor requires cursorUpdatedAt and cursorAgentId");

      const response = await request(
        "/api/agents?projectId=project-one&resourceType=runtime-agent&limit=25" +
          "&cursorUpdatedAt=2026-08-10T00%3A00%3A00.000Z&cursorAgentId=agent-025"
      );
      assert.equal(response.status, 200);
      assert.deepEqual(capturedFilters?.cursor, {
        updatedAt: "2026-08-10T00:00:00.000Z",
        agentId: "agent-025"
      });
      assert.equal(capturedFilters?.resourceId, undefined);
    });
  });

  it("reads scoped provider usage snapshots for the authenticated project member", async () => {
    let capturedFilters: unknown;
    let capturedActor: unknown;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      getProviderUsageSnapshot: async (
        _agentId,
        filters,
        actor
      ): Promise<PlatformAgentProviderUsageSnapshotResponse> => {
        capturedFilters = filters;
        capturedActor = actor;
        return {
          ok: true,
          kind: "agent_provider_usage_snapshot",
          generatedAt: "2026-05-31T00:00:00.000Z",
          agentId: "agent-one",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          model: "deepseek-v4-pro",
          provider: "openai-compatible",
          windows: [
            {
              reason: "estimated_cost_per_day",
              used: 0.08,
              limit: 0.1,
              usageRatio: 0.8,
              windowSeconds: 86400,
              resetAt: "2026-06-16T00:00:00.000Z",
              resetInSeconds: 3600
            }
          ]
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const missingScope = await request("/api/agents/agent-one/provider-usage");
        assert.equal(missingScope.status, 400);
        assert.equal(
          missingScope.body.error,
          "agent resource read requires projectId, resourceId, and resourceType runtime-agent"
        );

        const response = await request(
          "/api/agents/agent-one/provider-usage?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "agent_provider_usage_snapshot");
        assert.equal((response.body.windows as unknown[]).length, 1);
        assert.deepEqual(response.body.pressure, {
          status: "warning",
          reasons: ["estimated_cost_per_day"],
          windowCount: 1,
          maxUsageRatio: 0.8,
          warningWindows: 1,
          criticalWindows: 0,
          overLimitWindows: 0,
          limitingReason: "estimated_cost_per_day",
          limitingResetAt: "2026-06-16T00:00:00.000Z",
          limitingResetInSeconds: 3600
        });
        assert.deepEqual(capturedFilters, {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          organizationId: "foundry-org",
          spaceId: "foundry-space",
          actor: "member_user"
        });
        assert.deepEqual(capturedActor, {
          userId: "member_user",
          organizationId: "foundry-org"
        });
      },
      authService("member_user", "member-user", {
        organizationId: "foundry-org",
        defaultSpaceId: "foundry-space"
      }),
      projectService("member", "member_user")
    );
  });

  it("reads scoped provider usage alerts for project members", async () => {
    let capturedFilters: unknown;
    let capturedLimit: number | undefined;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      listProviderUsageAlerts: async (_agentId, limit, filters): Promise<PlatformAgentProviderUsageAlertsResponse> => {
        capturedLimit = limit;
        capturedFilters = filters;
        return {
          ok: true,
          kind: "agent_provider_usage_alerts",
          generatedAt: "2026-05-31T00:00:00.000Z",
          agentId: "agent-one",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          total: 1,
          alerts: [
            {
              alertId: "alert-one",
              generatedAt: "2026-05-31T00:00:00.000Z",
              reason: "estimated_cost_per_day",
              used: 0.08,
              limit: 0.1,
              usageRatio: 0.8,
              windowSeconds: 86400,
              resetAt: "2026-06-01T00:00:00.000Z",
              namespace: "default",
              projectId: "project-one",
              resourceId: "resource-one",
              resourceType: "runtime-agent",
              agentId: "agent-one",
              provider: "openai-compatible",
              model: "deepseek-v4-pro"
            }
          ]
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const missingScope = await request("/api/agents/agent-one/provider-usage/alerts");
        assert.equal(missingScope.status, 400);
        assert.equal(
          missingScope.body.error,
          "agent resource read requires projectId, resourceId, and resourceType runtime-agent"
        );

        const response = await request(
          "/api/agents/agent-one/provider-usage/alerts?limit=5&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "agent_provider_usage_alerts");
        assert.equal((response.body.alerts as unknown[]).length, 1);
        assert.deepEqual(response.body.summary, {
          status: "warning",
          reasons: ["estimated_cost_per_day"],
          alertCount: 1,
          maxUsageRatio: 0.8,
          warningAlerts: 1,
          criticalAlerts: 0,
          overLimitAlerts: 0,
          limitingReason: "estimated_cost_per_day",
          limitingResetAt: "2026-06-01T00:00:00.000Z",
          limitingAlertId: "alert-one"
        });
        assert.equal(capturedLimit, 5);
        assert.deepEqual(capturedFilters, {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          organizationId: "test-org",
          spaceId: "test-space",
          actor: "member_user"
        });
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("reads and updates scoped runtime budget policies for project members", async () => {
    let capturedReadFilters: unknown;
    let capturedWriteRequest: unknown;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      getRuntimeBudgetPolicy: async (_agentId, filters): Promise<PlatformAgentRuntimeBudgetPolicyResponse> => {
        capturedReadFilters = filters;
        return {
          ok: true,
          kind: "agent_runtime_budget_policy",
          generatedAt: "2026-05-31T00:00:00.000Z",
          agentId: "agent-one",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent"
          },
          policy: {
            maximumBudget: {
              maxProviderCalls: 2
            }
          }
        };
      },
      upsertRuntimeBudgetPolicy: async (_agentId, request): Promise<PlatformAgentRuntimeBudgetPolicyResponse> => {
        capturedWriteRequest = request;
        return {
          ok: true,
          kind: "agent_runtime_budget_policy",
          generatedAt: "2026-05-31T00:00:00.000Z",
          agentId: "agent-one",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent"
          },
          policy: {
            maximumBudget: {
              maxProviderCalls: 1
            }
          }
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const missingScope = await request("/api/agents/agent-one/runtime-budget-policy");
        assert.equal(missingScope.status, 400);
        assert.equal(
          missingScope.body.error,
          "agent resource read requires projectId, resourceId, and resourceType runtime-agent"
        );

        const read = await request(
          "/api/agents/agent-one/runtime-budget-policy?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(read.status, 200);
        assert.equal(read.body.kind, "agent_runtime_budget_policy");
        assert.deepEqual(capturedReadFilters, {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          organizationId: "test-org",
          spaceId: "test-space",
          actor: "member_user"
        });

        const write = await request(
          "/api/agents/agent-one/runtime-budget-policy?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "PUT",
            body: {
              actor: "spoofed-user",
              maximumBudget: {
                maxProviderCalls: 1,
                maxToolCalls: 2
              }
            }
          }
        );
        assert.equal(write.status, 200);
        assert.deepEqual(capturedWriteRequest, {
          actor: "member_user",
          credentialActor: {
            userId: "member_user",
            username: "member-user",
            displayName: "Session User",
            organizationId: "test-org",
            spaceId: "test-space"
          },
          organizationId: "test-org",
          spaceId: "test-space",
          maximumBudget: {
            maxProviderCalls: 1,
            maxToolCalls: 2
          },
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent"
          }
        });
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("uses the authenticated session user as the agent operation actor", async () => {
    let routedActor: string | undefined;
    let routedCredentialActor: unknown;
    let routedOrganizationId: string | undefined;
    let routedSpaceId: string | undefined;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      testRun: async (_agentId, request): Promise<PlatformAgentTestRunResponse> => {
        routedActor = request.actor;
        routedCredentialActor = request.credentialActor;
        const routedTenant = request as typeof request & {
          organizationId?: string;
          spaceId?: string;
        };
        routedOrganizationId = routedTenant.organizationId;
        routedSpaceId = routedTenant.spaceId;
        return agentTestRun(agentDraft(), request.actor ?? "missing");
      }
    };

    await withAgentApi(
      service,
      async ({ request, rawRequest }) => {
        const response = await request(
          "/api/agents/agent-one/test-run?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              input: "Run",
              actor: "spoofed-user",
              organizationId: "spoofed-org",
              spaceId: "spoofed-space",
              credentialActor: {
                userId: "spoofed-user",
                username: "spoofed"
              }
            }
          }
        );

        assert.equal(response.status, 200);
        assert.equal(routedActor, "user_session");
        assert.deepEqual(routedCredentialActor, {
          userId: "user_session",
          username: "session-user",
          displayName: "Session User",
          organizationId: "session-org",
          spaceId: "session-space",
          teamId: "ops-team",
          teamIds: ["ops-team", "planning-team"]
        });
        assert.equal(routedOrganizationId, "session-org");
        assert.equal(routedSpaceId, "session-space");
        assert.equal((response.body.audit as JsonObject).actor, "user_session");
      },
      authService("user_session", "session-user", {
        groups: ["ops-team", "ops-team", "planning-team", ""],
        organizationId: "session-org",
        defaultSpaceId: "session-space",
        principalPermissions: [PLATFORM_PERMISSION_AGENT_MANAGE]
      }),
      projectService("member", "user_session")
    );
  });

  it("runs an authenticated route test-run through platform awareness and account context search", async () => {
    const projects = awarenessRouteProjectService("user_session");
    const persistence = createMemoryPlatformPersistence();
    const observedSearchScopes: Array<Record<string, unknown> | undefined> = [];
    const {
      resourceManagement,
      observedUsageQueries: observedResourceManagementUsageQueries,
      observedQueueQueries: observedResourceManagementQueueQueries
    } = routeResourceManagementAwarenessStub();
    const observedObjectProviderScopes: unknown[] = [];
    const observedObjectProviderAccess: Array<PlatformObjectSetAccessRequest | undefined> = [];
    const observedObjectQueries: unknown[] = [];
    const observedObjectQueryAccess: Array<PlatformObjectSetAccessRequest | undefined> = [];
    const objects = {
      providers: async (scope: { projectId?: string } = {}, access?: PlatformObjectSetAccessRequest) => {
        observedObjectProviderScopes.push(scope);
        observedObjectProviderAccess.push(access);
        const projectId = scope.projectId ?? "global";
        const provider = {
          id: `provider-${projectId}`,
          objectTypeId: projectId === "supply-chain-control" ? "Supplier" : "Part",
          dataSourceId: `ontology:dataset:${projectId}`,
          mode: "dataset" as const,
          primaryKey: "id",
          displayField: "name",
          links: [{ linkTypeId: "depends_on" }]
        };
        return {
          ok: true,
          kind: "object_provider_registry" as const,
          generatedAt: "2026-06-19T00:00:00.000Z",
          summary: {
            providers: 1,
            objectTypes: 1,
            dataSources: 1,
            links: 1,
            modes: { dataset: 1 }
          },
          providers: [provider]
        };
      },
      query: async (request: PlatformObjectQueryRequest, access?: PlatformObjectSetAccessRequest) => {
        observedObjectQueries.push(request);
        observedObjectQueryAccess.push(access);
        return {
          ok: true,
          kind: "object_query" as const,
          generatedAt: "2026-06-19T00:00:00.000Z",
          objectTypeId: request.objectTypeId,
          query: request.query,
          queryMode: "search" as const,
          total: 1,
          items: [
            {
              objectTypeId: request.objectTypeId ?? "Supplier",
              objectId: `supplier-${request.projectId}`,
              title: `Supplier risk ${request.projectId}`,
              properties: {
                projectId: request.projectId,
                risk: request.projectId === "supply-chain-control" ? "high" : "medium"
              },
              source: {
                dataSourceId: `ontology:dataset:${request.projectId}`,
                providerId: `provider-${request.projectId}`
              }
            }
          ],
          page: { limit: 100, nextCursor: null }
        };
      }
    } as unknown as PlatformObjectService;
    const system: PlatformSystemService = {
      health: () => ({ ok: true, runtime: "test", llmConfigured: true }),
      summary: () => ({ ok: true, kind: "platform_system_summary" }),
      search: async (query, limit, _kind, searchScope) => {
        observedSearchScopes.push(searchScope as Record<string, unknown> | undefined);
        return {
          ok: true,
          query,
          limit,
          results: [
            {
              score: query ? 4 : 2,
              kind: query ? "project_resource" : "application",
              id: query ? "supply-risk-dashboard" : "agent-studio",
              title: query ? "Supply risk dashboard" : "Agent Studio",
              context: query ? "Supply Chain Control" : "Foundry application",
              text: query
                ? "cross-project supply risk context visible to the authenticated operator"
                : "agent studio and platform context search",
              raw: query ? { projectId: "supply-chain-control" } : {}
            }
          ]
        };
      },
      searchDiagnostics: async () => ({ ok: true, query: "", diagnostics: [] }),
      listSessions: async () => []
    };
    const tools = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "agent-route-awareness-tool-test" },
      persistence,
      { objects, projects: () => projects, system: () => system }
    );
    let modelCalls = 0;
    let firstModelPayload = "";
    let secondModelPayload = "";
    const service = createPlatformAgentStudioService(
      { namespace: "agent-route-awareness-integration-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        projects,
        tools,
        awareness: createPlatformAgentAwarenessProvider({
          runtimeId: "foundry-platform",
          projects,
          objects,
          system,
          resourceManagement,
          now: () => new Date("2026-06-19T00:00:00.000Z")
        }),
        chatFactory: () => ({
          async completeWithTools(messages) {
            modelCalls += 1;
            const serialized = JSON.stringify(messages);
            if (modelCalls === 1) {
              firstModelPayload = serialized;
              return {
                content: "",
                finishReason: "tool_calls",
                toolCalls: [
                  {
                    id: "route-search-account-platform-context",
                    name: "agent_search_platform_context",
                    arguments: {
                      query: "supply risk dashboard",
                      scope: "account",
                      limit: 5
                    }
                  }
                ]
              };
            }
            secondModelPayload = serialized;
            return {
              content: "Route test-run found the account-level Supply risk dashboard.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      name: "Route aware agent",
      toolBindings: [
        { toolName: PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME },
        { toolName: PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME }
      ],
      actor: "user_session",
      organizationId: "org-route",
      spaceId: "space-route",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      }
    });

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          `/api/agents/${created.draft.agentId}/test-run?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent`,
          {
            method: "POST",
            body: {
              input: "From this route session, search my account for supply risk context.",
              actor: "spoofed-user",
              credentialActor: {
                userId: "spoofed-user",
                username: "spoofed"
              }
            }
          }
        );
        const toolCalls = response.body.toolCalls as Array<Record<string, unknown>>;
        const trace = response.body.trace as Array<{
          type?: string;
          metadata?: Record<string, unknown>;
        }>;
        const awarenessTrace = trace.find((event) => event.type === "read_instructions")?.metadata
          ?.platformAwareness as Record<string, unknown> | undefined;

        assert.equal(response.status, 200);
        assert.equal(response.body.answer, "Route test-run found the account-level Supply risk dashboard.");
        assert.equal(response.body.status, "completed");
        assert.equal(response.body.audit && (response.body.audit as JsonObject).actor, "user_session");
        assert.equal(modelCalls, 2);
        assert.match(firstModelPayload, /Active platform awareness context/);
        assert.match(firstModelPayload, /Scope is limited to the current project by default/);
        assert.match(firstModelPayload, /Lightweight platform catalog signals/);
        assert.match(firstModelPayload, /ontology_object_providers: 1 object type\(s\)/);
        assert.match(firstModelPayload, /resource_management: usage status=connected/);
        assert.match(firstModelPayload, /Tool selection is staged/);
        assert.doesNotMatch(firstModelPayload, /Visible account projects: 2/);
        assert.doesNotMatch(firstModelPayload, /Supply risk dashboard\/supplier-risk-brief\.pdf/);
        assert.doesNotMatch(firstModelPayload, /Route Hidden/);
        assert.match(secondModelPayload, /Supply risk dashboard/);
        assert.equal(toolCalls.length, 1);
        assert.equal(toolCalls[0]?.name, "agent.search_platform_context");
        assert.equal(toolCalls[0]?.ok, true, JSON.stringify(toolCalls[0]));
        assert.equal((toolCalls[0]?.resultPreview as { scope?: string } | undefined)?.scope, "current_project");
        assert.ok(
          observedSearchScopes.some(
            (scope) =>
              scope?.projectId === "project-one" &&
              scope.actor === "user_session" &&
              scope.organizationId === "org-route" &&
              scope.spaceId === "space-route" &&
              Array.isArray(scope.actorGroups) &&
              scope.actorGroups.join(",") === "ops-team,planning-team"
          )
        );
        assert.equal(awarenessTrace?.actor, "user_session");
        assert.deepEqual(awarenessTrace?.actorGroups, ["ops-team", "planning-team"]);
        assert.equal(awarenessTrace?.organizationId, "org-route");
        assert.equal(awarenessTrace?.spaceId, "space-route");
      },
      authService("user_session", "session-user", {
        organizationId: "org-route",
        defaultSpaceId: "space-route",
        groups: ["ops-team", "ops-team", "planning-team", ""],
        principalPermissions: [PLATFORM_PERMISSION_AGENT_MANAGE]
      }),
      projects
    );
  });

  it("runs agent awareness", async () => {
    const projects = awarenessRouteProjectService("user_session");
    const persistence = createMemoryPlatformPersistence();
    const observedSearchScopes: Array<Record<string, unknown> | undefined> = [];
    const {
      resourceManagement,
      observedUsageQueries: observedResourceManagementUsageQueries,
      observedQueueQueries: observedResourceManagementQueueQueries
    } = routeResourceManagementAwarenessStub();
    const observedMemoryListScopes: Array<Parameters<PlatformMemoryService["listLongTurn"]>[0]> = [];
    const observedMemorySearchScopes: Array<Parameters<PlatformMemoryService["searchLongTurn"]>[3]> = [];
    const memory = {
      listLongTurn: async (scope: Parameters<PlatformMemoryService["listLongTurn"]>[0]) => {
        observedMemoryListScopes.push(scope);
        const projectId = scope.projectId;
        return {
          ok: true,
          generatedAt: "2026-06-19T00:00:00.000Z",
          datasets: [
            {
              datasetId: `${projectId}-route-memory`,
              title: projectId === "supply-chain-control" ? "Supply chain route memory" : "Project one route memory",
              organizationId: scope.organizationId,
              spaceId: scope.spaceId,
              projectId,
              resourceId: projectId === "supply-chain-control" ? "supply-risk-dashboard" : "resource-one",
              resourceType: "long-turn-memory",
              indexId: "platform_long_turn_memory",
              documents: 1,
              chunks: projectId === "supply-chain-control" ? 4 : 2,
              embedded: projectId === "supply-chain-control" ? 4 : 2,
              updatedAt: projectId === "supply-chain-control" ? "2026-06-19T00:00:00.000Z" : "2026-06-18T00:00:00.000Z"
            }
          ]
        };
      },
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3]
      ) => {
        observedMemorySearchScopes.push(scope);
        const projectId = scope.projectId;
        return {
          ok: true,
          query,
          datasetId,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          projectId,
          indexId: scope.indexId,
          retrieval: "keyword",
          results: [
            {
              chunkId: `${projectId}:supplier-memory:1`,
              datasetId: `${projectId}-route-memory`,
              organizationId: scope.organizationId,
              spaceId: scope.spaceId,
              projectId,
              indexId: scope.indexId,
              documentId: `${projectId}-supplier-brief`,
              documentTitle: `${projectId} supplier memory`,
              chunkIndex: 0,
              title: `${projectId} supplier memory #1`,
              text: `${projectId} remembered supplier escalation pattern.`,
              tags: ["supplier"],
              embedding: { status: "not_requested" },
              memoryId: `${projectId}-supplier-memory-id`,
              updatedAt: projectId === "supply-chain-control" ? "2026-06-19T00:00:00.000Z" : "2026-06-18T00:00:00.000Z",
              score: projectId === "supply-chain-control" ? 0.94 : 0.81
            }
          ].slice(0, limit)
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const observedLogicPreviewRequests: unknown[] = [];
    const supplierRiskLogic: LogicFunctionDefinition = {
      id: "logic.supplier-risk",
      title: { default: "Supplier risk scoring" },
      description: { default: "Scores supplier risk for route-aware agents." },
      version: "1",
      status: "stable",
      inputs: [
        {
          id: "supplierId",
          label: { default: "Supplier ID" },
          type: "string",
          required: true
        }
      ],
      outputs: [
        {
          id: "risk",
          label: { default: "Risk" },
          type: "object",
          required: true
        }
      ],
      blocks: [],
      toolBindings: [
        {
          toolName: "agent.query_objects",
          toolboxId: "platform.agent-studio",
          permission: "read",
          reason: { default: "Read suppliers." }
        }
      ],
      actionBindings: [],
      ontologyBinding: {
        objectTypeIds: ["Supplier"],
        readPolicy: "current_user"
      },
      publication: {
        ontologySpaceId: "route-ops",
        objectTypeIds: ["Supplier"],
        surfaces: ["agent_tool", "api"]
      },
      execution: {
        defaultMode: "read_only",
        allowedModes: ["read_only"],
        reviewPolicy: "none",
        auditLevel: "summary"
      },
      evalSuiteIds: [],
      tags: ["supplier"],
      projectBinding: {
        projectId: "project-one",
        resourceId: "logic-supplier-risk",
        resourceType: "runtime-logic"
      },
      updatedAt: "2026-06-19T00:00:00.000Z"
    };
    const logic = {
      registry: async () => ({
        ok: true,
        generatedAt: "2026-06-19T00:00:00.000Z",
        version: "route-logic",
        functions: [supplierRiskLogic],
        evalSuites: [],
        gaps: [],
        nextActions: []
      }),
      getFunction: async (functionId: string) => (functionId === supplierRiskLogic.id ? supplierRiskLogic : null),
      previewFunction: async (request: unknown) => {
        observedLogicPreviewRequests.push(request);
        return {
          ok: true,
          kind: "logic_preview",
          generatedAt: "2026-06-19T00:00:00.000Z",
          functionId: "logic.supplier-risk",
          status: "completed",
          output: {
            risk: "high",
            note: "Logic preview found supplier escalation memory."
          },
          trace: [],
          problems: [],
          metrics: {
            durationMs: 3,
            tokens: { prompt: 0, completion: 0, total: 0 }
          }
        };
      },
      updateFunctionPublicationSurfaces: async () => {
        throw new Error("not used");
      },
      updateFunctionRuntimeConfiguration: async () => {
        throw new Error("not used");
      },
      listDrafts: async () => [],
      getDraft: async () => null,
      upsertDraft: async () => {
        throw new Error("not used");
      },
      deleteDraft: async () => {
        throw new Error("not used");
      },
      listRuns: async () => [],
      getRun: async () => null,
      listEvalRuns: async () => [],
      getEvalRun: async () => null,
      compareEvalRuns: async () => {
        throw new Error("not used");
      },
      runFunction: async () => {
        throw new Error("not used");
      },
      runEvalSuite: async () => {
        throw new Error("not used");
      }
    } as unknown as PlatformLogicService;
    const observedDataConnectionScopes: unknown[] = [];
    const dataConnection = {
      registry: async (scope) => {
        observedDataConnectionScopes.push(scope);
        return routeDataConnectionRegistry(scope?.projectId ?? "project-one");
      }
    } satisfies Pick<PlatformDataConnectionService, "registry">;
    const observedPipelineGraphRequests: Array<{
      request: unknown;
      scope: unknown;
    }> = [];
    const routePipelineGraph = (projectId: string): PipelineGraphResponse => ({
      ok: true,
      kind: "pipeline_graph",
      generatedAt: "2026-06-19T00:00:00.000Z",
      query: "supply risk",
      nodes: [
        {
          id: `source:${projectId}-source`,
          kind: "source",
          label: `${projectId} source`,
          subtitle: "database",
          status: "ready",
          x: 0,
          y: 0,
          sourceId: `${projectId}-source`,
          payload: {} as PipelineGraphResponse["nodes"][number]["payload"],
          provenance: {
            sourceContract: "route.pipeline.source",
            confidence: "declared"
          }
        },
        {
          id: `sync:${projectId}-sync`,
          kind: "sync",
          label: `${projectId} sync`,
          subtitle: "incremental",
          status: "ready",
          x: 1,
          y: 0,
          sourceId: `${projectId}-source`,
          syncId: `${projectId}-sync`,
          payload: {} as PipelineGraphResponse["nodes"][number]["payload"],
          provenance: {
            sourceContract: "route.pipeline.sync",
            confidence: "declared"
          }
        },
        {
          id: `output:${projectId}-ontology`,
          kind: "output",
          label: `${projectId} ontology output`,
          subtitle: "1 sync contract",
          status: "ready",
          x: 2,
          y: 0,
          target: `${projectId}-ontology`,
          payload: { target: `${projectId}-ontology`, syncs: [] },
          provenance: {
            sourceContract: "route.pipeline.target",
            confidence: "derived"
          }
        }
      ],
      edges: [
        {
          id: `edge:${projectId}-source-sync`,
          from: `source:${projectId}-source`,
          to: `sync:${projectId}-sync`,
          status: "ready",
          relationType: "source_syncs_to_output",
          provenance: {
            sourceContract: "route.pipeline.sourceId",
            confidence: "declared"
          }
        },
        {
          id: `edge:${projectId}-sync-output`,
          from: `sync:${projectId}-sync`,
          to: `output:${projectId}-ontology`,
          status: "ready",
          relationType: "sync_materializes_output",
          provenance: {
            sourceContract: "route.pipeline.target",
            confidence: "declared"
          }
        }
      ],
      outputs: [{ target: `${projectId}-ontology`, syncs: [] }],
      summary: {
        sources: 1,
        syncs: 1,
        outputs: 1,
        joins: projectId === "supply-chain-control" ? 1 : 0,
        trainedModels: projectId === "supply-chain-control" ? 1 : 0
      },
      provenance: {
        providers: ["route-pipeline"],
        diagnostics: [`${projectId} pipeline route diagnostic`]
      }
    });
    const pipeline = {
      graph: async (request, scope) => {
        observedPipelineGraphRequests.push({ request, scope });
        return routePipelineGraph(scope?.projectId ?? "project-one");
      }
    } satisfies Pick<PlatformPipelineService, "graph">;
    const routeFoundryConfigDraft = (projectId: string): FoundryConfigDraftRecord => {
      const supplyProject = projectId === "supply-chain-control";
      return {
        draftId: `${projectId}-config-draft`,
        kind: supplyProject ? "governance" : "ontology_object_type",
        title: supplyProject ? "Supply governance config" : "Project ontology config",
        status: supplyProject ? "published" : "in_review",
        revision: 4,
        createdAt: "2026-06-19T00:00:00.000Z",
        updatedAt: supplyProject ? "2026-06-19T01:00:00.000Z" : "2026-06-19T02:00:00.000Z",
        createdBy: "user_session",
        projectId,
        resourceId: `${projectId}-ontology`,
        resourceType: "ontology",
        resourceName: `${projectId} ontology`,
        projectBinding: {
          projectId,
          resourceId: `${projectId}-ontology`,
          resourceType: "ontology",
          resourceName: `${projectId} ontology`
        },
        payload: { objectTypeId: supplyProject ? "Supplier" : "Part" },
        notes: ["route config awareness"],
        validation: {
          ok: supplyProject,
          checkedAt: "2026-06-19T00:30:00.000Z",
          errors: supplyProject ? [] : ["missing lifecycle policy"],
          warnings: ["review action bindings"],
          promotion: {
            ok: supplyProject,
            generatedAt: "2026-06-19T00:30:00.000Z",
            draftId: `${projectId}-config-draft`,
            draftKind: supplyProject ? "governance" : "ontology_object_type",
            summary: {
              objectTypes: supplyProject ? 0 : 1,
              links: 0,
              dataSources: 0,
              sourceMappings: 0,
              queryPatterns: 0,
              sharedProperties: 0,
              groups: 0,
              interfaces: 0,
              valueTypes: 0,
              ontologyCodeRepositories: 0,
              errors: supplyProject ? 0 : 1,
              warnings: 1
            },
            promoted: {
              objectTypeIds: supplyProject ? [] : ["Part"],
              linkIds: [],
              dataSourceIds: [],
              sourceMappingIds: [],
              queryPatternIds: [],
              sharedPropertyIds: [],
              groupIds: [],
              interfaceIds: [],
              valueTypeIds: [],
              ontologyCodeRepositoryIds: []
            },
            issues: []
          }
        },
        ...(supplyProject
          ? {
              publishedAt: "2026-06-19T01:30:00.000Z",
              publishedBy: "architect-1",
              publishedVersion: "cfg-supply-v1"
            }
          : {
              review: {
                requestedBy: "user_session",
                requestedAt: "2026-06-19T00:45:00.000Z",
                reviewer: "architect-1",
                changeTicket: "CFG-ROUTE-1"
              }
            })
      };
    };
    const routeFoundryConfigWorkspace = (projectId: string): FoundryConfigWorkspaceResponse => {
      const drafts = [routeFoundryConfigDraft(projectId)];
      return {
        ok: true,
        kind: "foundry_config_workspace",
        generatedAt: "2026-06-19T03:00:00.000Z",
        root: "route-foundry-config",
        summary: {
          total: drafts.length,
          draft: 0,
          validated: 0,
          in_review: drafts.filter((draft) => draft.status === "in_review").length,
          published: drafts.filter((draft) => draft.status === "published").length,
          rejected: 0
        },
        latestPublished: {
          version: projectId === "supply-chain-control" ? "cfg-supply-v1" : "cfg-project-v2",
          publishedAt: "2026-06-19T01:30:00.000Z"
        },
        drafts,
        capabilities: ["ontology-overlays", "review-workflow"],
        nextActions: [`Review ${projectId} Foundry Config changes`]
      };
    };
    const routeFoundryConfigApproval: FoundryConfigOntologyOverlayApprovalRecord = {
      approvalId: "route-overlay-approval-1",
      kind: "foundry_config_ontology_overlay_approval",
      status: "approved",
      createdAt: "2026-06-19T00:00:00.000Z",
      updatedAt: "2026-06-19T00:00:00.000Z",
      approvedAt: "2026-06-19T00:00:00.000Z",
      approvedBy: "architect-1",
      changeTicket: "CFG-ROUTE-2",
      notes: ["route approved overlay"],
      artifact: {
        artifactId: "route-overlay-artifact-1",
        digestAlgorithm: "sha256",
        digest: "abc123",
        digestVerified: true,
        signaturePolicy: "optional",
        signatureConfigured: true,
        signatureProvided: true,
        signatureVerified: true
      },
      preview: {
        generatedAt: "2026-06-19T00:00:00.000Z",
        overlays: 2,
        promoted: {
          objectTypeIds: ["Part", "Supplier"],
          linkIds: [],
          dataSourceIds: [],
          sourceMappingIds: [],
          queryPatternIds: [],
          sharedPropertyIds: [],
          groupIds: [],
          interfaceIds: [],
          valueTypeIds: [],
          ontologyCodeRepositoryIds: []
        },
        diff: { added: 1, updated: 1, deleted: 0, unchanged: 0, total: 2 },
        warnings: ["route overlay warning"]
      }
    };
    const observedFoundryConfigWorkspaceOptions: unknown[] = [];
    const observedFoundryConfigDraftOptions: unknown[] = [];
    const observedFoundryConfigApprovalOptions: unknown[] = [];
    const foundryConfig = {
      workspace: async (options) => {
        observedFoundryConfigWorkspaceOptions.push(options);
        return routeFoundryConfigWorkspace(options?.projectId ?? "project-one");
      },
      listDrafts: async (options) => {
        observedFoundryConfigDraftOptions.push(options);
        return [routeFoundryConfigDraft(options.projectId ?? "project-one")];
      },
      listOntologyOverlayApprovals: async (options) => {
        observedFoundryConfigApprovalOptions.push(options);
        return [routeFoundryConfigApproval];
      }
    } satisfies Pick<PlatformFoundryConfigService, "workspace" | "listDrafts" | "listOntologyOverlayApprovals">;
    const observedCodeRepositoryContexts: Array<CodeProjectContext | undefined> = [];
    const observedCodeBranchRequests: Array<{
      repoId: string;
      projectContext?: CodeProjectContext;
    }> = [];
    const observedCodeCheckRepoIds: string[] = [];
    const observedCodeBuildOptions: Array<{ repoId?: string; limit: number }> = [];
    const observedCodeChangeRequests: Array<{
      repoId: string;
      projectContext?: CodeProjectContext;
    }> = [];
    const observedCodeLineageRepoIds: string[] = [];
    const routeCodeRepository = (projectContext: CodeProjectContext): CodeRepository => ({
      repoId: `${projectContext.projectId}-code`,
      name:
        projectContext.projectId === "supply-chain-control"
          ? "Supply risk transform code"
          : "Route project transform code",
      description: "Published-route agent-visible code repository",
      branch: "main",
      root: `/code/${projectContext.projectId}`,
      managed: true,
      kind: "pipeline",
      status: "active",
      entrypoint: "transforms/main.py",
      languages: ["python", "sql"],
      updatedAt: projectContext.projectId === "project-one" ? "2026-06-19T02:00:00.000Z" : "2026-06-19T01:00:00.000Z",
      capabilities: ["checks", "lineage"],
      tags: ["route"],
      projectContext,
      projectId: projectContext.projectId,
      resourceId: `${projectContext.projectId}-code-resource`,
      resourceType: "code-repository",
      projectBinding: {
        projectId: projectContext.projectId,
        resourceId: `${projectContext.projectId}-code-resource`,
        resourceType: "code-repository"
      }
    });
    const routeCodeBranches = (repoId: string): CodeBranch[] => [
      {
        name: "main",
        current: true,
        protected: true,
        lastCommitAt: "2026-06-19T02:00:00.000Z",
        ahead: repoId.includes("project-one") ? 1 : 0,
        behind: 0,
        description: "Main branch"
      },
      {
        name: "feature/supplier-risk",
        current: false,
        protected: false,
        ahead: 2,
        behind: 1,
        description: "Supplier risk work"
      }
    ];
    const routeCodeChecks = (repoId: string): CodeCheck[] => [
      {
        checkId: `${repoId}-unit`,
        name: "Unit checks",
        status: repoId.includes("project-one") ? "failed" : "passing",
        category: "repository",
        description: "Repository checks",
        target: "main",
        updatedAt: "2026-06-19T02:00:00.000Z",
        diagnostics: repoId.includes("project-one")
          ? [
              {
                severity: "error",
                message: "route transform test failed",
                path: "transforms/main.py",
                line: 9
              }
            ]
          : []
      }
    ];
    const routeCodeLineage = (repoId: string): CodeLineage => ({
      repoId,
      generatedAt: "2026-06-19T02:00:00.000Z",
      transforms: [
        {
          transformId: `${repoId}-transform`,
          name: `${repoId} transform`,
          path: "transforms/main.py",
          language: "python",
          functionName: "compute",
          inputs: [`${repoId}-input`],
          outputs: [`${repoId}-output`],
          diagnostics: []
        }
      ],
      nodes: [
        {
          id: `${repoId}-input`,
          kind: "dataset",
          label: `${repoId} input`
        },
        {
          id: `${repoId}-output`,
          kind: "dataset",
          label: `${repoId} output`
        }
      ],
      edges: [
        {
          id: `${repoId}-edge`,
          from: `${repoId}-input`,
          to: `${repoId}-output`,
          label: "materializes"
        }
      ],
      diagnostics: repoId.includes("project-one") ? [{ severity: "warning", message: "route lineage warning" }] : []
    });
    const routeCodeBuild = (repoId: string): CodeBuildRecord => ({
      buildId: `${repoId}-build`,
      repoId,
      branch: "main",
      status: repoId.includes("project-one") ? "failed" : "succeeded",
      requestedAt: "2026-06-19T01:00:00.000Z",
      completedAt: "2026-06-19T01:01:00.000Z",
      requestedBy: "user_session",
      durationMs: 60000,
      summary: {
        filesChecked: 3,
        transforms: 1,
        inputs: 1,
        outputs: 1,
        diagnostics: repoId.includes("project-one") ? 1 : 0,
        errors: repoId.includes("project-one") ? 1 : 0,
        warnings: 0
      },
      diagnostics: repoId.includes("project-one") ? [{ severity: "error", message: "route build failed" }] : [],
      transforms: routeCodeLineage(repoId).transforms,
      lineage: routeCodeLineage(repoId),
      logs: ["route build log"]
    });
    const routeCodeChanges = (repoId: string): CodeChangeSummary => ({
      repoId,
      branch: "main",
      dirty: repoId.includes("project-one"),
      generatedAt: "2026-06-19T02:00:00.000Z",
      files: repoId.includes("project-one")
        ? [
            {
              path: "transforms/main.py",
              status: "modified",
              language: "python",
              modifiedAt: "2026-06-19T02:00:00.000Z"
            },
            {
              path: "README.md",
              status: "added",
              language: "markdown",
              modifiedAt: "2026-06-19T02:00:00.000Z"
            }
          ]
        : [
            {
              path: "transforms/supplier.sql",
              status: "modified",
              language: "sql",
              modifiedAt: "2026-06-19T01:00:00.000Z"
            }
          ],
      summary: {
        changedFiles: repoId.includes("project-one") ? 2 : 1,
        checksFailed: repoId.includes("project-one") ? 1 : 0
      }
    });
    const code = {
      listRepositories: async (projectContext?: CodeProjectContext) => {
        observedCodeRepositoryContexts.push(projectContext);
        return projectContext ? [routeCodeRepository(projectContext)] : [];
      },
      listBranches: async (repoId: string, projectContext?: CodeProjectContext) => {
        observedCodeBranchRequests.push({ repoId, projectContext });
        return routeCodeBranches(repoId);
      },
      listChecks: async (repoId: string) => {
        observedCodeCheckRepoIds.push(repoId);
        return routeCodeChecks(repoId);
      },
      listBuilds: async (options: { repoId?: string; limit: number }) => {
        observedCodeBuildOptions.push(options);
        return options.repoId ? [routeCodeBuild(options.repoId)] : [];
      },
      getChanges: async (repoId: string, projectContext?: CodeProjectContext) => {
        observedCodeChangeRequests.push({ repoId, projectContext });
        return routeCodeChanges(repoId);
      },
      getLineage: async (repoId: string) => {
        observedCodeLineageRepoIds.push(repoId);
        return routeCodeLineage(repoId);
      }
    } satisfies Pick<
      PlatformFoundryCodeService,
      "listRepositories" | "listBranches" | "listChecks" | "listBuilds" | "getChanges" | "getLineage"
    >;
    const observedApplicationOptions: Array<Parameters<PlatformApplicationRegistryService["list"]>[0]> = [];
    const applications = {
      list: async (options) => {
        observedApplicationOptions.push(options);
        return routeApplicationRegistryResponse(String(options?.projectId ?? "project-one"));
      }
    } satisfies Pick<PlatformApplicationRegistryService, "list">;
    const observedWorkshopDraftOptions: Array<Parameters<PlatformWorkshopService["listDrafts"]>[0]> = [];
    const observedWorkshopPublishedOptions: Array<Parameters<PlatformWorkshopService["listPublishedApps"]>[0]> = [];
    const workshop = {
      listDrafts: async (options) => {
        observedWorkshopDraftOptions.push(options);
        return [routeWorkshopDraftRecord(String(options?.projectId ?? "project-one"))];
      },
      listPublishedApps: async (options) => {
        observedWorkshopPublishedOptions.push(options);
        return [routeWorkshopPublishedRecord(String(options?.projectId ?? "project-one"))];
      }
    } satisfies Pick<PlatformWorkshopService, "listDrafts" | "listPublishedApps">;
    const observedAnalysisOptions: Array<Parameters<PlatformAnalysisService["workspace"]>[0]> = [];
    const analysis = {
      workspace: async (options) => {
        observedAnalysisOptions.push(options);
        return routeAnalysisWorkspaceResponse(String(options?.projectId ?? "project-one"));
      }
    } satisfies Pick<PlatformAnalysisService, "workspace">;
    const observedSqlStudioOptions: Array<Parameters<PlatformSqlStudioService["workspace"]>[0]> = [];
    const sqlStudio = {
      workspace: async (options) => {
        observedSqlStudioOptions.push(options);
        return routeSqlStudioWorkspaceResponse(String(options?.projectId ?? "project-one"));
      }
    } satisfies Pick<PlatformSqlStudioService, "workspace">;
    const observedModelStudioOptions: Array<Parameters<PlatformModelStudioService["workspace"]>[0]> = [];
    const modelStudio = {
      workspace: async (options) => {
        observedModelStudioOptions.push(options);
        return routeModelStudioWorkspaceResponse(String(options?.projectId ?? "project-one"));
      }
    } satisfies Pick<PlatformModelStudioService, "workspace">;
    let observedModelResourceReads = 0;
    const modelResources = {
      registry: async () => {
        observedModelResourceReads += 1;
        return routeModelResourceRegistry();
      }
    } satisfies Pick<PlatformModelResourceRegistryService, "registry">;
    const observedActionRegistryScopes: unknown[] = [];
    const observedActionRegistryAccess: Array<PlatformObjectSetAccessRequest | undefined> = [];
    const routeActionTypes = [
      routeActionType("route.action.create-part-review", "project-one", "Part"),
      routeActionType("route.action.update-supplier-risk", "supply-chain-control", "Supplier"),
      routeActionType("route.action.hidden", "hidden-project", "Hidden")
    ];
    const routeActionValidation = () => ({
      ok: true,
      generatedAt: "2026-06-19T00:00:00.000Z",
      summary: {
        actionTypes: routeActionTypes.length,
        errors: 0,
        warnings: 0
      },
      issues: []
    });
    const actions: PlatformActionService = {
      registry: (access?: PlatformObjectSetAccessRequest) => {
        observedActionRegistryScopes.push({});
        observedActionRegistryAccess.push(access);
        return routeActionRegistry([]);
      },
      validateRegistry: routeActionValidation,
      get: (actionTypeId) => {
        const action = routeActionTypes.find((candidate) => candidate.id === actionTypeId);
        if (!action) throw new Error(`missing action ${actionTypeId}`);
        return action;
      },
      listValidations: async () => [],
      getValidation: async () => {
        throw new Error("not used");
      },
      validate: async () => {
        throw new Error("not used");
      },
      registryForScope: (scope, access) => {
        observedActionRegistryScopes.push(scope);
        observedActionRegistryAccess.push(access);
        return routeActionRegistry(routeActionTypes.filter((action) => action.projectId === scope?.projectId));
      },
      validateRegistryForScope: routeActionValidation,
      getForScope: (actionTypeId, scope) =>
        routeActionTypes.find(
          (candidate) => candidate.id === actionTypeId && (!scope?.projectId || candidate.projectId === scope.projectId)
        ) ?? null,
      validateRequest: async () => {
        throw new Error("not used");
      }
    };
    const observedMcpSurfaceOptions: unknown[] = [];
    const mcp: PlatformMcpService = {
      toolSurface: async (options = {}) => {
        observedMcpSurfaceOptions.push(options);
        return routeMcpToolSurface(String(options.projectId ?? "project-one"), options.includeRuntimeTools === true);
      }
    };
    const routeAssetGraph: PlatformAssetGraphResponse = {
      ok: true,
      kind: "platform_asset_graph",
      generatedAt: "2026-06-19T00:00:00.000Z",
      nodes: [
        {
          id: "platform_application:workshop:supply-chain-control-route-app",
          kind: "platform_application",
          sourceId: "workshop:supply-chain-control-route-app",
          label: "Supplier Risk Route App",
          status: "published",
          route: "/api/workshop/apps/supply-chain-control-route-app",
          source: "applications.registry",
          visibility: "public"
        },
        {
          id: "data_connection_source:supply-chain-control-source",
          kind: "data_connection_source",
          sourceId: "supply-chain-control-source",
          label: "supply-chain-control source",
          status: "ready",
          source: "data-connection.registry",
          visibility: "internal"
        },
        {
          id: "tool:agent.run_supply-chain-control_supply_risk_agent",
          kind: "tool",
          sourceId: "agent.run_supply-chain-control_supply_risk_agent",
          label: "Supply Risk MCP Agent",
          status: "read",
          source: "tools.registry",
          visibility: "internal"
        }
      ],
      edges: [
        {
          id: "platform_application:workshop:supply-chain-control-route-app->data_connection_source:supply-chain-control-source",
          from: "platform_application:workshop:supply-chain-control-route-app",
          to: "data_connection_source:supply-chain-control-source",
          kind: "uses",
          label: "reads",
          required: true,
          source: "platform.asset-graph"
        },
        {
          id: "platform_application:workshop:supply-chain-control-route-app->tool:agent.run_supply-chain-control_supply_risk_agent",
          from: "platform_application:workshop:supply-chain-control-route-app",
          to: "tool:agent.run_supply-chain-control_supply_risk_agent",
          kind: "surfaces",
          label: "agent function",
          source: "platform.asset-graph"
        }
      ],
      summary: {
        nodes: 3,
        edges: 2,
        byKind: {
          platform_application: 1,
          data_connection_source: 1,
          tool: 1
        } as PlatformAssetGraphResponse["summary"]["byKind"],
        byEdgeKind: {
          uses: 1,
          surfaces: 1
        } as PlatformAssetGraphResponse["summary"]["byEdgeKind"]
      },
      validation: {
        ok: true,
        generatedAt: "2026-06-19T00:00:00.000Z",
        summary: { nodes: 3, edges: 2, errors: 0, warnings: 0 },
        issues: []
      },
      provenance: {
        source: "platform.asset-graph",
        runtimeId: "foundry-platform",
        diagnostics: ["route asset graph diagnostic"],
        visibility: {
          mode: "internal",
          nodes: 3,
          edges: 2,
          hiddenNodes: 1,
          hiddenEdges: 1,
          hiddenByLevel: { public: 0, internal: 0, restricted: 1 },
          hiddenReasons: { restricted_route_fixture: 1 }
        }
      }
    };
    const observedAssetGraphMaterializeRequests: unknown[] = [];
    const observedAssetGraphQueryRequests: Array<{
      request: unknown;
      locale?: string;
    }> = [];
    const assetGraph = {
      hasPersistedAssetGraph: () => false,
      materialize: async (request) => {
        observedAssetGraphMaterializeRequests.push(request);
        return routeAssetGraph;
      },
      query: async (request, locale) => {
        observedAssetGraphQueryRequests.push({ request, locale });
        return {
          ...routeAssetGraph,
          kind: "platform_asset_graph_query",
          query: request,
          validation: routeAssetGraph.validation!,
          provenance: {
            ...routeAssetGraph.provenance,
            scope: request.scope ?? "live"
          }
        } satisfies PlatformAssetGraphQueryResponse;
      }
    } satisfies Pick<PlatformAssetGraphService, "hasPersistedAssetGraph" | "materialize" | "query">;
    let observedWorkflowLineageLocale = "";
    let observedWorkflowLineageScope: unknown;
    const workflowLineage = {
      lineage: async (locale, scope) => {
        observedWorkflowLineageLocale = locale;
        observedWorkflowLineageScope = scope;
        return {
          ok: true,
          kind: "workflow_lineage",
          generatedAt: "2026-06-19T00:00:00.000Z",
          runtimeId: "foundry-platform",
          workflowName: "Published route workflow",
          settings: {
            workflowName: "Published route workflow",
            updatedAt: "2026-06-18T00:00:00.000Z"
          },
          workspaceLabel: "Route operations",
          workspaceDescription: "Published route lineage.",
          branchName: "main",
          nodes: [
            {
              id: "supply-source",
              kind: "source",
              label: "Supply source",
              subtitle: "Dataset",
              status: "ready",
              x: 0,
              y: 0,
              icon: "database",
              branchState: "live",
              resourceId: "supply-risk-dashboard",
              provenance: {
                sourceContract: "route-test",
                confidence: "declared",
                diagnostics: []
              }
            },
            {
              id: "published-agent",
              kind: "aip",
              label: "Published route aware agent",
              subtitle: "Agent",
              status: "partial",
              x: 1,
              y: 0,
              icon: "robot",
              branchState: "changed",
              resourceId: "resource-one",
              provenance: {
                sourceContract: "route-test",
                confidence: "derived",
                diagnostics: []
              }
            }
          ],
          edges: [
            {
              id: "supply-to-agent",
              from: "supply-source",
              to: "published-agent",
              label: "feeds",
              relationType: "feeds",
              branchState: "changed",
              provenance: {
                sourceContract: "route-test",
                confidence: "declared"
              }
            }
          ],
          branchResources: [
            {
              id: "published-agent",
              nodeId: "published-agent",
              name: "Published route aware agent",
              kind: "agent",
              status: "partial",
              change: "changed",
              owner: "user_session",
              updatedAt: "2026-06-19T00:00:00.000Z",
              summary: "Route-aware published agent changed on branch."
            }
          ],
          history: [],
          relationships: {
            relationships: [
              {
                id: "relationship-supply-agent",
                from: "supply-source",
                to: "published-agent",
                label: "feeds",
                relationType: "feeds",
                branchState: "changed",
                updatedAt: "2026-06-19T00:00:00.000Z",
                updatedBy: "user_session"
              }
            ],
            removedEdgeIds: [],
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "user_session"
          },
          stats: {
            resources: 1,
            changed: 1,
            blocked: 0,
            partial: 1
          },
          provenance: {
            providers: ["route-test"],
            diagnostics: []
          }
        };
      }
    } satisfies Pick<PlatformWorkflowLineageService, "lineage">;
    const observedObjectProviderScopes: unknown[] = [];
    const observedObjectProviderAccess: Array<PlatformObjectSetAccessRequest | undefined> = [];
    const observedObjectQueries: unknown[] = [];
    const observedObjectQueryAccess: Array<PlatformObjectSetAccessRequest | undefined> = [];
    const objects = {
      providers: async (scope: { projectId?: string } = {}, access?: PlatformObjectSetAccessRequest) => {
        observedObjectProviderScopes.push(scope);
        observedObjectProviderAccess.push(access);
        const projectId = scope.projectId ?? "global";
        const provider = {
          id: `provider-${projectId}`,
          objectTypeId: projectId === "supply-chain-control" ? "Supplier" : "Part",
          dataSourceId: `ontology:dataset:${projectId}`,
          mode: "dataset" as const,
          primaryKey: "id",
          displayField: "name",
          links: [{ linkTypeId: "depends_on" }]
        };
        return {
          ok: true,
          kind: "object_provider_registry" as const,
          generatedAt: "2026-06-19T00:00:00.000Z",
          summary: {
            providers: 1,
            objectTypes: 1,
            dataSources: 1,
            links: 1,
            modes: { dataset: 1 }
          },
          providers: [provider]
        };
      },
      query: async (request: PlatformObjectQueryRequest, access?: PlatformObjectSetAccessRequest) => {
        observedObjectQueries.push(request);
        observedObjectQueryAccess.push(access);
        return {
          ok: true,
          kind: "object_query" as const,
          generatedAt: "2026-06-19T00:00:00.000Z",
          objectTypeId: request.objectTypeId,
          query: request.query,
          queryMode: "search" as const,
          total: 1,
          items: [
            {
              objectTypeId: request.objectTypeId ?? "Supplier",
              objectId: `supplier-${request.projectId}`,
              title: `Supplier risk ${request.projectId}`,
              properties: {
                projectId: request.projectId,
                risk: request.projectId === "supply-chain-control" ? "high" : "medium"
              },
              source: {
                dataSourceId: `ontology:dataset:${request.projectId}`,
                providerId: `provider-${request.projectId}`
              }
            }
          ],
          page: { limit: 100, nextCursor: null }
        };
      }
    } as unknown as PlatformObjectService;
    const system: PlatformSystemService = {
      health: () => ({ ok: true, runtime: "test", llmConfigured: true }),
      summary: () => ({ ok: true, kind: "platform_system_summary" }),
      search: async (query, limit, _kind, searchScope) => {
        observedSearchScopes.push(searchScope as Record<string, unknown> | undefined);
        return {
          ok: true,
          query,
          limit,
          results: [
            {
              score: query ? 5 : 2,
              kind: query ? "project_resource" : "application",
              id: query ? "supply-risk-dashboard" : "agent-studio",
              title: query ? "Supply risk dashboard" : "Agent Studio",
              context: query ? "Supply Chain Control" : "Foundry application",
              text: query
                ? "published route run can inspect account-visible supply risk context"
                : "agent studio and platform context search",
              raw: query ? { projectId: "supply-chain-control" } : {}
            }
          ]
        };
      },
      searchDiagnostics: async () => ({ ok: true, query: "", diagnostics: [] }),
      listSessions: async () => []
    };
    let service: PlatformAgentStudioService;
    const tools = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "agent-route-published-awareness-tool-test" },
      persistence,
      {
        agents: () => service,
        actions: (): PlatformActionService => actions,
        analysis: () => analysis,
        applications: () => applications,
        assetGraph: () => assetGraph,
        code: () => code,
        dataConnection: () => dataConnection,
        foundryConfig: () => foundryConfig,
        logic: () => logic,
        memory: () => memory,
        mcp: () => mcp,
        modelStudio: () => modelStudio,
        modelResources: () => modelResources,
        objects,
        pipeline: () => pipeline,
        projects: () => projects,
        resourceManagement: () => resourceManagement,
        sqlStudio: () => sqlStudio,
        system: () => system,
        workshop: () => workshop,
        workflowLineage: () => workflowLineage
      }
    );
    let modelCalls = 0;
    let firstModelPayload = "";
    let secondModelPayload = "";
    service = createPlatformAgentStudioService(
      { namespace: "agent-route-published-awareness-integration-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        projects,
        tools,
        awareness: createPlatformAgentAwarenessProvider({
          runtimeId: "foundry-platform",
          projects,
          actions,
          analysis,
          applications,
          assetGraph,
          code,
          modelResources,
          dataConnection,
          foundryConfig,
          logic,
          memory,
          mcp,
          modelStudio,
          objects,
          pipeline,
          system,
          workshop,
          workflowLineage,
          resourceManagement,
          sqlStudio,
          agentOperations: () => service,
          now: () => new Date("2026-06-19T00:00:00.000Z")
        }),
        chatFactory: () => ({
          async completeWithTools(messages) {
            modelCalls += 1;
            const serialized = JSON.stringify(messages);
            if (modelCalls === 1) {
              firstModelPayload = serialized;
              return {
                content: "",
                finishReason: "tool_calls",
                toolCalls: [
                  {
                    id: "published-route-search-account-platform-context",
                    name: "agent_search_platform_context",
                    arguments: {
                      query: "published route supply risk dashboard",
                      scope: "account",
                      limit: 5
                    }
                  },
                  {
                    id: "published-route-list-agents",
                    name: "agent_list_agents",
                    arguments: {
                      scope: "account",
                      projectLimit: 2,
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-logic-functions",
                    name: "agent_list_logic_functions",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-workflow-lineage",
                    name: "agent_list_workflow_lineage",
                    arguments: {
                      projectId: "project-one",
                      resourceId: "resource-one",
                      resourceType: "runtime-agent",
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-call-supplier-risk-logic",
                    name: "agent_call_function",
                    arguments: {
                      functionId: "logic.supplier-risk",
                      projectId: "project-one",
                      logicResourceId: "logic-supplier-risk",
                      query: "score supplier risk",
                      variables: {
                        supplierId: "supplier-supply-chain-control"
                      }
                    }
                  },
                  {
                    id: "published-route-search-account-memory",
                    name: "agent_search_long_turn_memory",
                    arguments: {
                      query: "supplier escalation pattern",
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      limit: 5
                    }
                  },
                  {
                    id: "published-route-list-project-resources",
                    name: "agent_list_project_resources",
                    arguments: {
                      scope: "account",
                      includeFiles: true,
                      projectLimit: 2,
                      resourceLimit: 5,
                      fileLimit: 2
                    }
                  },
                  {
                    id: "published-route-list-applications",
                    name: "agent_list_applications",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-model-resources",
                    name: "agent_list_model_resources",
                    arguments: {
                      kind: "all",
                      includeEndpoints: true,
                      includeVectorIndexes: true,
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-action-types",
                    name: "agent_list_action_types",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      objectTypeId: "Supplier",
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-mcp-tools",
                    name: "agent_list_mcp_tools",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      kind: "agent_function",
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-asset-graph",
                    name: "agent_list_asset_graph",
                    arguments: {
                      scope: "account",
                      query: "supply risk",
                      nodeKind: "platform_application",
                      includeNeighbors: true,
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-data-connections",
                    name: "agent_list_data_connections",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-pipelines",
                    name: "agent_list_pipelines",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      query: "supply risk",
                      includeGraph: true,
                      includeWorkspace: false,
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-foundry-config",
                    name: "agent_list_foundry_config",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      includeWorkspace: true,
                      includeApprovals: true,
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-code",
                    name: "agent_list_code",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      includeBranches: true,
                      includeChecks: true,
                      includeBuilds: true,
                      includeChanges: true,
                      includeLineage: true,
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-object-providers",
                    name: "agent_list_object_providers",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-query-supplier-objects",
                    name: "agent_query_objects",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      objectTypeId: "Supplier",
                      query: "risk",
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-runtime-state",
                    name: "agent_list_runtime_state",
                    arguments: {
                      limit: 5,
                      includeRuns: true,
                      includeJobs: true,
                      includeHarness: true,
                      includeProviderUsage: true,
                      includeRuntimeBudgetPolicy: true
                    }
                  },
                  {
                    id: "published-route-list-resource-management",
                    name: "agent_list_resource_management",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      includeAipUsage: true,
                      includeResourceQueues: true,
                      limit: 100
                    }
                  },
                  {
                    id: "published-route-list-analysis",
                    name: "agent_list_analysis",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      limit: 10,
                      objectSetLimit: 25
                    }
                  },
                  {
                    id: "published-route-list-sql-studio",
                    name: "agent_list_sql_studio",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      includeSampleRows: false,
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-model-studio",
                    name: "agent_list_model_studio",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-list-workshop",
                    name: "agent_list_workshop",
                    arguments: {
                      scope: "account",
                      projectIds: ["project-one", "supply-chain-control"],
                      includeDrafts: true,
                      includePublished: true,
                      limit: 10
                    }
                  },
                  {
                    id: "published-route-read-resource-file",
                    name: "agent_read_resource_file",
                    arguments: {
                      projectId: "project-one",
                      resourceId: "resource-one",
                      resourceType: "runtime-agent",
                      fileId: "route-agent-doc",
                      maxBytes: 2000,
                      encoding: "text"
                    }
                  }
                ].slice(0, 1)
              };
            }
            secondModelPayload = serialized;
            return {
              content: "Published route run found the account-level Supply risk dashboard.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      name: "Published route aware agent",
      actor: "user_session",
      organizationId: "org-route",
      spaceId: "space-route",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      toolBindings: [
        {
          toolName: PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
          mode: "native"
        },
        {
          toolName: PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
          mode: "native"
        },
        {
          toolName: "agent.call_function",
          mode: "native",
          config: {
            functionId: "logic.supplier-risk",
            functionResourceId: "logic-supplier-risk",
            functionResourceType: "runtime-logic"
          }
        }
      ]
    });
    await service.publish(created.draft.agentId, {
      actor: "user_session",
      organizationId: "org-route",
      spaceId: "space-route",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      }
    });
    await service.upsertHarnessSuite(created.draft.agentId, {
      actor: "user_session",
      organizationId: "org-route",
      spaceId: "space-route",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      name: "Published route regression",
      description: "Regression suite visible to awareness.",
      cases: [
        {
          caseId: "route-context",
          input: "Check route context.",
          expect: {}
        }
      ],
      schedule: {
        enabled: true,
        intervalSeconds: 3600,
        nextRunAt: "2026-06-19T01:00:00.000Z",
        priority: 50,
        maxAttempts: 3
      }
    });
    await service.enqueueRunJob(created.draft.agentId, {
      actor: "user_session",
      organizationId: "org-route",
      spaceId: "space-route",
      input: "Queued route awareness job.",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      priority: 55
    });

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          `/api/agents/${created.draft.agentId}/runs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent`,
          {
            method: "POST",
            body: {
              input: "From this published route call, search my account for supply risk context.",
              actor: "spoofed-user",
              credentialActor: {
                userId: "spoofed-user",
                username: "spoofed"
              },
              runtimeBudget: {
                maxToolCalls: 25
              }
            }
          }
        );
        const toolCalls = response.body.toolCalls as Array<Record<string, unknown>>;
        const trace = response.body.trace as Array<{
          type?: string;
          metadata?: Record<string, unknown>;
        }>;
        const awarenessTrace = trace.find((event) => event.type === "read_instructions")?.metadata
          ?.platformAwareness as Record<string, unknown> | undefined;

        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "agent_run");
        assert.equal(response.body.answer, "Published route run found the account-level Supply risk dashboard.");
        assert.equal(response.body.status, "completed");
        assert.equal(response.body.projectId, "project-one");
        assert.equal(response.body.resourceId, "resource-one");
        assert.equal(response.body.resourceType, "runtime-agent");
        assert.equal(response.body.audit && (response.body.audit as JsonObject).actor, "user_session");
        assert.equal(modelCalls, 2);
        assert.match(firstModelPayload, /Active platform awareness context/);
        assert.match(firstModelPayload, /Scope is limited to the current project by default/);
        assert.match(firstModelPayload, /Lightweight platform catalog signals/);
        assert.match(firstModelPayload, /applications: 2 app\(s\)\./);
        assert.match(firstModelPayload, /logic_functions: 1 function\(s\)\./);
        assert.match(firstModelPayload, /long_turn_memory: 1 dataset\(s\)\./);
        assert.match(firstModelPayload, /Tool selection is staged/);
        assert.doesNotMatch(firstModelPayload, /Visible account projects: 2/);
        assert.doesNotMatch(firstModelPayload, /Supply risk dashboard\/supplier-risk-brief\.pdf/);
        assert.doesNotMatch(firstModelPayload, /Current project workflow lineage:/);
        assert.doesNotMatch(firstModelPayload, /supplier-risk-route-model/);
        assert.match(secondModelPayload, /Supply risk dashboard/);
        assert.equal(toolCalls.length, 1);
        assert.equal(toolCalls[0]?.name, "agent.search_platform_context");
        assert.equal(toolCalls[0]?.ok, true, JSON.stringify(toolCalls[0]));
        assert.equal((toolCalls[0]?.resultPreview as { scope?: string } | undefined)?.scope, "current_project");
        assert.ok(
          observedSearchScopes.some(
            (scope) =>
              scope?.projectId === "project-one" &&
              scope.actor === "user_session" &&
              scope.organizationId === "org-route" &&
              scope.spaceId === "space-route" &&
              Array.isArray(scope.actorGroups) &&
              scope.actorGroups.join(",") === "ops-team,planning-team"
          )
        );
        assert.equal(awarenessTrace?.actor, "user_session");
        assert.deepEqual(awarenessTrace?.actorGroups, ["ops-team", "planning-team"]);
        assert.equal(awarenessTrace?.organizationId, "org-route");
        assert.equal(awarenessTrace?.spaceId, "space-route");

        if (toolCalls.length > 1) {
          assert.match(secondModelPayload, /Supply risk dashboard/);
          assert.match(secondModelPayload, /Supplier Risk Route App/);
          assert.match(secondModelPayload, /Route GPT/);
          assert.match(secondModelPayload, /Route Update Supplier Risk/);
          assert.match(secondModelPayload, /Supply Risk MCP Agent/);
          assert.match(secondModelPayload, /route asset graph diagnostic/);
          assert.match(secondModelPayload, /supply-chain-control pipeline route diagnostic/);
          assert.match(secondModelPayload, /route-overlay-approval-1/);
          assert.match(secondModelPayload, /project-one-code/);
          assert.match(secondModelPayload, /project-one-code-build/);
          assert.match(secondModelPayload, /Route Supplier Risk Analysis/);
          assert.match(secondModelPayload, /analysis-object-set:supply-chain-control:Supplier/);
          assert.match(secondModelPayload, /Supplier Risk SQL Summary/);
          assert.match(secondModelPayload, /supplier_risk_sql_summary/);
          assert.match(secondModelPayload, /Supplier Risk Route Model/);
          assert.match(secondModelPayload, /supplier-risk-route-model/);
          assert.match(secondModelPayload, /Supplier Risk Workshop/);
          assert.match(secondModelPayload, /supply-chain-control-route-workshop/);
          assert.match(secondModelPayload, /Published route aware agent/);
          assert.match(secondModelPayload, /remembered supplier escalation pattern/);
          assert.match(secondModelPayload, /Supplier/);
          assert.equal(toolCalls.length, 25);
          assert.equal(toolCalls[0]?.name, "agent.search_platform_context");
          assert.equal(toolCalls[0]?.ok, true, JSON.stringify(toolCalls[0]));
          assert.equal((toolCalls[0]?.resultPreview as { scope?: string } | undefined)?.scope, "account");
          assert.equal(toolCalls[1]?.name, "agent.list_agents");
          assert.equal(toolCalls[1]?.ok, true, JSON.stringify(toolCalls[1]));
          assert.equal((toolCalls[1]?.resultPreview as { agentCount?: number } | undefined)?.agentCount, 1);
          assert.equal((toolCalls[1]?.resultPreview as { publishedCount?: number } | undefined)?.publishedCount, 1);
          assert.deepEqual(
            (
              toolCalls[1]?.resultPreview as { agents?: Array<{ name?: string; status?: string }> } | undefined
            )?.agents?.map((agent) => [agent.name, agent.status]),
            [["Published route aware agent", "published"]]
          );
          assert.equal(toolCalls[2]?.name, "agent.list_logic_functions");
          assert.equal(toolCalls[2]?.ok, true, JSON.stringify(toolCalls[2]));
          assert.equal((toolCalls[2]?.resultPreview as { functionCount?: number } | undefined)?.functionCount, 1);
          assert.equal(
            (toolCalls[2]?.resultPreview as { functions?: Array<{ functionId?: string }> } | undefined)?.functions?.[0]
              ?.functionId,
            "logic.supplier-risk"
          );
          assert.equal(toolCalls[3]?.name, "agent.list_workflow_lineage");
          assert.equal(toolCalls[3]?.ok, true, JSON.stringify(toolCalls[3]));
          assert.equal(
            (toolCalls[3]?.resultPreview as { workflowName?: string } | undefined)?.workflowName,
            "Published route workflow"
          );
          assert.equal((toolCalls[3]?.resultPreview as { nodeCount?: number } | undefined)?.nodeCount, 2);
          assert.equal(
            (toolCalls[3]?.resultPreview as { relationshipCount?: number } | undefined)?.relationshipCount,
            1
          );
          assert.equal(toolCalls[4]?.name, "agent.call_function");
          assert.equal(toolCalls[4]?.ok, true, JSON.stringify(toolCalls[4]));
          assert.equal(
            (toolCalls[4]?.resultPreview as { functionId?: string } | undefined)?.functionId,
            "logic.supplier-risk"
          );
          assert.equal(
            (toolCalls[4]?.resultPreview as { preview?: { outputs?: { risk?: { preview?: string } } } } | undefined)
              ?.preview?.outputs?.risk?.preview,
            "high"
          );
          assert.equal(toolCalls[5]?.name, "agent.search_long_turn_memory");
          assert.equal(toolCalls[5]?.ok, true, JSON.stringify(toolCalls[5]));
          assert.equal((toolCalls[5]?.resultPreview as { scope?: string } | undefined)?.scope, "account");
          assert.deepEqual((toolCalls[5]?.resultPreview as { projectIds?: string[] } | undefined)?.projectIds, [
            "project-one",
            "supply-chain-control"
          ]);
          assert.deepEqual(
            (toolCalls[5]?.resultPreview as { rows?: Array<{ projectId?: string }> } | undefined)?.rows?.map(
              (row) => row.projectId
            ),
            ["supply-chain-control", "project-one"]
          );
          assert.equal(toolCalls[6]?.name, "agent.list_project_resources");
          assert.equal(toolCalls[6]?.ok, true, JSON.stringify(toolCalls[6]));
          assert.equal((toolCalls[6]?.resultPreview as { projectCount?: number } | undefined)?.projectCount, 2);
          assert.equal((toolCalls[6]?.resultPreview as { resourceCount?: number } | undefined)?.resourceCount, 3);
          assert.equal((toolCalls[6]?.resultPreview as { filePreviewCount?: number } | undefined)?.filePreviewCount, 3);
          assert.equal(toolCalls[7]?.name, "agent.list_applications");
          assert.equal(toolCalls[7]?.ok, true, JSON.stringify(toolCalls[7]));
          assert.equal((toolCalls[7]?.resultPreview as { applicationCount?: number } | undefined)?.applicationCount, 4);
          assert.equal(
            (
              toolCalls[7]?.resultPreview as
                | {
                    summary?: {
                      workshop?: number;
                      agents?: number;
                      tools?: number;
                      variables?: number;
                    };
                  }
                | undefined
            )?.summary?.workshop,
            2
          );
          assert.equal(
            (
              toolCalls[7]?.resultPreview as
                | {
                    summary?: {
                      workshop?: number;
                      agents?: number;
                      tools?: number;
                      variables?: number;
                    };
                  }
                | undefined
            )?.summary?.agents,
            2
          );
          assert.equal(
            (
              toolCalls[7]?.resultPreview as
                | {
                    summary?: {
                      workshop?: number;
                      agents?: number;
                      tools?: number;
                      variables?: number;
                    };
                  }
                | undefined
            )?.summary?.tools,
            1
          );
          assert.equal(
            (
              toolCalls[7]?.resultPreview as
                | {
                    summary?: {
                      workshop?: number;
                      agents?: number;
                      tools?: number;
                      variables?: number;
                    };
                  }
                | undefined
            )?.summary?.variables,
            6
          );
          assert.deepEqual((toolCalls[7]?.resultPreview as { projectIds?: string[] } | undefined)?.projectIds, [
            "project-one",
            "supply-chain-control"
          ]);
          assert.deepEqual(
            (
              toolCalls[7]?.resultPreview as
                | {
                    applications?: Array<{
                      applicationId?: string;
                      producer?: string;
                    }>;
                  }
                | undefined
            )?.applications?.map((application) => [application.applicationId, application.producer]),
            [
              ["workshop:supply-chain-control-route-app", "workshop"],
              ["agent:supply-chain-control-agent-app", "agent"],
              ["agent:project-one-agent-app", "agent"],
              ["workshop:project-one-route-app", "workshop"]
            ]
          );
          assert.equal(toolCalls[8]?.name, "agent.list_model_resources");
          assert.equal(toolCalls[8]?.ok, true, JSON.stringify(toolCalls[8]));
          assert.equal(
            (
              toolCalls[8]?.resultPreview as
                | {
                    summary?: {
                      assets?: number;
                      endpoints?: number;
                      bindings?: number;
                      vectorIndexes?: number;
                    };
                  }
                | undefined
            )?.summary?.assets,
            2
          );
          assert.equal(
            (
              toolCalls[8]?.resultPreview as
                | {
                    summary?: {
                      assets?: number;
                      endpoints?: number;
                      bindings?: number;
                      vectorIndexes?: number;
                    };
                  }
                | undefined
            )?.summary?.endpoints,
            2
          );
          assert.equal(
            (
              toolCalls[8]?.resultPreview as
                | {
                    summary?: {
                      assets?: number;
                      endpoints?: number;
                      bindings?: number;
                      vectorIndexes?: number;
                    };
                  }
                | undefined
            )?.summary?.bindings,
            2
          );
          assert.equal(
            (
              toolCalls[8]?.resultPreview as
                | {
                    summary?: {
                      assets?: number;
                      endpoints?: number;
                      bindings?: number;
                      vectorIndexes?: number;
                    };
                  }
                | undefined
            )?.summary?.vectorIndexes,
            1
          );
          assert.deepEqual(
            (
              toolCalls[8]?.resultPreview as { assets?: Array<{ assetId?: string; kind?: string }> } | undefined
            )?.assets?.map((asset) => [asset.assetId, asset.kind]),
            [
              ["route-gpt", "chat"],
              ["route-embed", "embedding"]
            ]
          );
          assert.equal(toolCalls[9]?.name, "agent.list_action_types");
          assert.equal(toolCalls[9]?.ok, true, JSON.stringify(toolCalls[9]));
          assert.equal((toolCalls[9]?.resultPreview as { actionCount?: number } | undefined)?.actionCount, 1);
          assert.deepEqual((toolCalls[9]?.resultPreview as { projectIds?: string[] } | undefined)?.projectIds, [
            "project-one",
            "supply-chain-control"
          ]);
          assert.deepEqual(
            (
              toolCalls[9]?.resultPreview as
                | {
                    actionTypes?: Array<{
                      id?: string;
                      objectTypes?: string[];
                    }>;
                  }
                | undefined
            )?.actionTypes?.map((action) => [action.id, action.objectTypes]),
            [["route.action.update-supplier-risk", ["Supplier"]]]
          );
          assert.equal(toolCalls[10]?.name, "agent.list_mcp_tools");
          assert.equal(toolCalls[10]?.ok, true, JSON.stringify(toolCalls[10]));
          assert.equal((toolCalls[10]?.resultPreview as { toolCount?: number } | undefined)?.toolCount, 2);
          assert.deepEqual((toolCalls[10]?.resultPreview as { projectIds?: string[] } | undefined)?.projectIds, [
            "project-one",
            "supply-chain-control"
          ]);
          assert.deepEqual(
            (
              toolCalls[10]?.resultPreview as
                | {
                    tools?: Array<{
                      name?: string;
                      kind?: string;
                      projectId?: string;
                    }>;
                  }
                | undefined
            )?.tools?.map((tool) => [tool.name, tool.kind, tool.projectId]),
            [
              ["agent.run_project-one_supply_risk_agent", "agent_function", "project-one"],
              ["agent.run_supply-chain-control_supply_risk_agent", "agent_function", "supply-chain-control"]
            ]
          );
          assert.equal(toolCalls[11]?.name, "agent.list_asset_graph");
          assert.equal(toolCalls[11]?.ok, true, JSON.stringify(toolCalls[11]));
          assert.equal((toolCalls[11]?.resultPreview as { nodeCount?: number } | undefined)?.nodeCount, 3);
          assert.equal((toolCalls[11]?.resultPreview as { edgeCount?: number } | undefined)?.edgeCount, 2);
          assert.equal((toolCalls[11]?.resultPreview as { validationOk?: boolean } | undefined)?.validationOk, true);
          assert.deepEqual(
            (toolCalls[11]?.resultPreview as { nodes?: Array<{ id?: string; kind?: string }> } | undefined)?.nodes?.map(
              (node) => [node.id, node.kind]
            ),
            [
              ["platform_application:workshop:supply-chain-control-route-app", "platform_application"],
              ["data_connection_source:supply-chain-control-source", "data_connection_source"],
              ["tool:agent.run_supply-chain-control_supply_risk_agent", "tool"]
            ]
          );
          assert.equal(toolCalls[12]?.name, "agent.list_data_connections");
          assert.equal(toolCalls[12]?.ok, true, JSON.stringify(toolCalls[12]));
          assert.equal(
            (
              toolCalls[12]?.resultPreview as
                | {
                    summary?: {
                      sourceInstances?: number;
                      syncs?: number;
                      webhooks?: number;
                    };
                  }
                | undefined
            )?.summary?.sourceInstances,
            2
          );
          assert.equal(
            (
              toolCalls[12]?.resultPreview as
                | {
                    summary?: {
                      sourceInstances?: number;
                      syncs?: number;
                      webhooks?: number;
                    };
                  }
                | undefined
            )?.summary?.syncs,
            2
          );
          assert.equal(
            (
              toolCalls[12]?.resultPreview as
                | {
                    summary?: {
                      sourceInstances?: number;
                      syncs?: number;
                      webhooks?: number;
                    };
                  }
                | undefined
            )?.summary?.webhooks,
            2
          );
          assert.deepEqual((toolCalls[12]?.resultPreview as { projectIds?: string[] } | undefined)?.projectIds, [
            "project-one",
            "supply-chain-control"
          ]);
          assert.equal(toolCalls[13]?.name, "agent.list_pipelines");
          assert.equal(toolCalls[13]?.ok, true, JSON.stringify(toolCalls[13]));
          assert.equal((toolCalls[13]?.resultPreview as { graphCount?: number } | undefined)?.graphCount, 2);
          assert.equal(
            (
              toolCalls[13]?.resultPreview as
                | {
                    summary?: {
                      sources?: number;
                      syncs?: number;
                      outputs?: number;
                      joins?: number;
                      trainedModels?: number;
                    };
                  }
                | undefined
            )?.summary?.sources,
            2
          );
          assert.equal(
            (
              toolCalls[13]?.resultPreview as
                | {
                    summary?: {
                      sources?: number;
                      syncs?: number;
                      outputs?: number;
                      joins?: number;
                      trainedModels?: number;
                    };
                  }
                | undefined
            )?.summary?.syncs,
            2
          );
          assert.equal(
            (
              toolCalls[13]?.resultPreview as
                | {
                    summary?: {
                      sources?: number;
                      syncs?: number;
                      outputs?: number;
                      joins?: number;
                      trainedModels?: number;
                    };
                  }
                | undefined
            )?.summary?.outputs,
            2
          );
          assert.equal(
            (
              toolCalls[13]?.resultPreview as
                | {
                    summary?: {
                      sources?: number;
                      syncs?: number;
                      outputs?: number;
                      joins?: number;
                      trainedModels?: number;
                    };
                  }
                | undefined
            )?.summary?.joins,
            1
          );
          assert.equal(
            (
              toolCalls[13]?.resultPreview as
                | {
                    summary?: {
                      sources?: number;
                      syncs?: number;
                      outputs?: number;
                      joins?: number;
                      trainedModels?: number;
                    };
                  }
                | undefined
            )?.summary?.trainedModels,
            1
          );
          assert.deepEqual(
            (
              toolCalls[13]?.resultPreview as { graphs?: Array<{ outputs?: Array<{ target?: string }> }> } | undefined
            )?.graphs?.map((graph) => graph.outputs?.[0]?.target),
            ["project-one-ontology", "supply-chain-control-ontology"]
          );
          assert.equal(toolCalls[14]?.name, "agent.list_foundry_config");
          assert.equal(toolCalls[14]?.ok, true, JSON.stringify(toolCalls[14]));
          assert.equal((toolCalls[14]?.resultPreview as { draftCount?: number } | undefined)?.draftCount, 2);
          assert.equal((toolCalls[14]?.resultPreview as { workspaceCount?: number } | undefined)?.workspaceCount, 2);
          assert.equal((toolCalls[14]?.resultPreview as { approvalCount?: number } | undefined)?.approvalCount, 1);
          assert.equal(
            (
              toolCalls[14]?.resultPreview as
                | {
                    summary?: {
                      inReview?: number;
                      published?: number;
                      validationErrors?: number;
                      approvalCount?: number;
                    };
                  }
                | undefined
            )?.summary?.inReview,
            1
          );
          assert.equal(
            (
              toolCalls[14]?.resultPreview as
                | {
                    summary?: {
                      inReview?: number;
                      published?: number;
                      validationErrors?: number;
                      approvalCount?: number;
                    };
                  }
                | undefined
            )?.summary?.published,
            1
          );
          assert.equal(
            (
              toolCalls[14]?.resultPreview as
                | {
                    summary?: {
                      inReview?: number;
                      published?: number;
                      validationErrors?: number;
                      approvalCount?: number;
                    };
                  }
                | undefined
            )?.summary?.validationErrors,
            1
          );
          assert.equal(
            (
              toolCalls[14]?.resultPreview as
                | {
                    summary?: {
                      inReview?: number;
                      published?: number;
                      validationErrors?: number;
                      approvalCount?: number;
                    };
                  }
                | undefined
            )?.summary?.approvalCount,
            1
          );
          assert.deepEqual(
            (
              toolCalls[14]?.resultPreview as { drafts?: Array<{ draftId?: string; status?: string }> } | undefined
            )?.drafts?.map((draft) => [draft.draftId, draft.status]),
            [
              ["project-one-config-draft", "in_review"],
              ["supply-chain-control-config-draft", "published"]
            ]
          );
          assert.deepEqual(
            (
              toolCalls[14]?.resultPreview as
                | {
                    approvals?: Array<{
                      approvalId?: string;
                      artifactId?: string;
                    }>;
                  }
                | undefined
            )?.approvals?.map((approval) => [approval.approvalId, approval.artifactId]),
            [["route-overlay-approval-1", "route-overlay-artifact-1"]]
          );
          assert.equal(toolCalls[15]?.name, "agent.list_code");
          assert.equal(toolCalls[15]?.ok, true, JSON.stringify(toolCalls[15]));
          assert.equal((toolCalls[15]?.resultPreview as { repositoryCount?: number } | undefined)?.repositoryCount, 2);
          assert.equal((toolCalls[15]?.resultPreview as { branchCount?: number } | undefined)?.branchCount, 4);
          assert.equal((toolCalls[15]?.resultPreview as { checkCount?: number } | undefined)?.checkCount, 2);
          assert.equal(
            (toolCalls[15]?.resultPreview as { failingCheckCount?: number } | undefined)?.failingCheckCount,
            1
          );
          assert.equal((toolCalls[15]?.resultPreview as { buildCount?: number } | undefined)?.buildCount, 2);
          assert.equal(
            (toolCalls[15]?.resultPreview as { failedBuildCount?: number } | undefined)?.failedBuildCount,
            1
          );
          assert.equal(
            (toolCalls[15]?.resultPreview as { changedFileCount?: number } | undefined)?.changedFileCount,
            3
          );
          assert.equal(
            (toolCalls[15]?.resultPreview as { lineageNodeCount?: number } | undefined)?.lineageNodeCount,
            4
          );
          assert.deepEqual(
            (
              toolCalls[15]?.resultPreview as
                | {
                    repositories?: Array<{
                      repoId?: string;
                      failingCheckCount?: number;
                      failedBuildCount?: number;
                    }>;
                  }
                | undefined
            )?.repositories?.map((repo) => [repo.repoId, repo.failingCheckCount, repo.failedBuildCount]),
            [
              ["project-one-code", 1, 1],
              ["supply-chain-control-code", 0, 0]
            ]
          );
          assert.equal(toolCalls[16]?.name, "agent.list_object_providers");
          assert.equal(toolCalls[16]?.ok, true, JSON.stringify(toolCalls[16]));
          assert.equal(
            (toolCalls[16]?.resultPreview as { summary?: { objectTypes?: number } } | undefined)?.summary?.objectTypes,
            2
          );
          assert.deepEqual(
            (
              toolCalls[16]?.resultPreview as { providers?: Array<{ objectTypeId?: string }> } | undefined
            )?.providers?.map((provider) => provider.objectTypeId),
            ["Part", "Supplier"]
          );
          assert.equal(toolCalls[17]?.name, "agent.query_objects");
          assert.equal(toolCalls[17]?.ok, true, JSON.stringify(toolCalls[17]));
          assert.equal((toolCalls[17]?.resultPreview as { total?: number } | undefined)?.total, 2);
          assert.deepEqual(
            (toolCalls[17]?.resultPreview as { records?: Array<{ objectId?: string }> } | undefined)?.records?.map(
              (record) => record.objectId
            ),
            ["supplier-project-one", "supplier-supply-chain-control"]
          );
          assert.equal(toolCalls[18]?.name, "agent.list_runtime_state");
          assert.equal(toolCalls[18]?.ok, true, JSON.stringify(toolCalls[18]));
          assert.equal(
            (toolCalls[18]?.resultPreview as { agentId?: string } | undefined)?.agentId,
            created.draft.agentId
          );
          assert.equal(
            (toolCalls[18]?.resultPreview as { jobs?: { statusCounts?: Record<string, number> } } | undefined)?.jobs
              ?.statusCounts?.queued,
            1
          );
          assert.equal(
            (toolCalls[18]?.resultPreview as { harness?: { suiteTotal?: number } } | undefined)?.harness?.suiteTotal,
            1
          );
          assert.equal(toolCalls[19]?.name, "agent.list_resource_management");
          assert.equal(toolCalls[19]?.ok, true, JSON.stringify(toolCalls[19]));
          assert.equal(
            (
              toolCalls[19]?.resultPreview as
                | {
                    aipUsage?: {
                      totals?: { requests?: number; totalTokens?: number };
                    };
                  }
                | undefined
            )?.aipUsage?.totals?.requests,
            5
          );
          assert.equal(
            (
              toolCalls[19]?.resultPreview as
                | {
                    aipUsage?: {
                      totals?: { requests?: number; totalTokens?: number };
                    };
                  }
                | undefined
            )?.aipUsage?.totals?.totalTokens,
            1900
          );
          assert.equal(
            (toolCalls[19]?.resultPreview as { resourceQueues?: { queues?: unknown[] } } | undefined)?.resourceQueues
              ?.queues?.length,
            3
          );
          assert.equal(toolCalls[20]?.name, "agent.list_analysis");
          assert.equal(toolCalls[20]?.ok, true, JSON.stringify(toolCalls[20]));
          assert.equal((toolCalls[20]?.resultPreview as { workspaceCount?: number } | undefined)?.workspaceCount, 2);
          assert.equal(
            (toolCalls[20]?.resultPreview as { objectMetricCount?: number } | undefined)?.objectMetricCount,
            4
          );
          assert.equal(
            (toolCalls[20]?.resultPreview as { relationshipMetricCount?: number } | undefined)?.relationshipMetricCount,
            2
          );
          assert.equal(
            (toolCalls[20]?.resultPreview as { scenarioMetricCount?: number } | undefined)?.scenarioMetricCount,
            2
          );
          assert.equal((toolCalls[20]?.resultPreview as { totalSamples?: number } | undefined)?.totalSamples, 240);
          assert.deepEqual(
            (
              toolCalls[20]?.resultPreview as
                | {
                    objects?: Array<{
                      objectTypeId?: string;
                      projectId?: string;
                      sampleCount?: number;
                    }>;
                  }
                | undefined
            )?.objects?.map((object) => [object.objectTypeId, object.projectId, object.sampleCount]),
            [
              ["Supplier", "supply-chain-control", 100],
              ["Part", "project-one", 60],
              ["Part", "supply-chain-control", 50],
              ["ProductionRun", "project-one", 30]
            ]
          );
          assert.deepEqual(
            (
              toolCalls[20]?.resultPreview as
                | {
                    scenarios?: Array<{
                      scenarioId?: string;
                      projectId?: string;
                    }>;
                  }
                | undefined
            )?.scenarios?.map((scenario) => [scenario.scenarioId, scenario.projectId]),
            [
              ["scenario.route.part-review", "project-one"],
              ["scenario.route.supplier-risk", "supply-chain-control"]
            ]
          );
          assert.equal(toolCalls[21]?.name, "agent.list_sql_studio");
          assert.equal(toolCalls[21]?.ok, true, JSON.stringify(toolCalls[21]));
          assert.equal((toolCalls[21]?.resultPreview as { workspaceCount?: number } | undefined)?.workspaceCount, 2);
          assert.equal((toolCalls[21]?.resultPreview as { tableCount?: number } | undefined)?.tableCount, 4);
          assert.equal(
            (toolCalls[21]?.resultPreview as { analyticsTableCount?: number } | undefined)?.analyticsTableCount,
            2
          );
          assert.equal((toolCalls[21]?.resultPreview as { worksheetCount?: number } | undefined)?.worksheetCount, 2);
          assert.equal((toolCalls[21]?.resultPreview as { buildCount?: number } | undefined)?.buildCount, 2);
          assert.deepEqual(
            (
              toolCalls[21]?.resultPreview as
                | {
                    tables?: Array<{
                      tableId?: string;
                      projectId?: string;
                      folder?: string;
                    }>;
                  }
                | undefined
            )?.tables?.map((table) => [table.tableId, table.projectId, table.folder]),
            [
              ["part_review_sql_summary", "project-one", "analytics_tables"],
              ["supplier_risk_sql_summary", "supply-chain-control", "analytics_tables"],
              ["part_events", "project-one", "raw_data"],
              ["supplier_events", "supply-chain-control", "raw_data"]
            ]
          );
          assert.deepEqual(
            (
              toolCalls[21]?.resultPreview as
                | {
                    worksheets?: Array<{
                      worksheetId?: string;
                      projectId?: string;
                    }>;
                  }
                | undefined
            )?.worksheets?.map((worksheet) => [worksheet.worksheetId, worksheet.projectId]),
            [
              ["supply-chain-control-worksheet-route-summary", "supply-chain-control"],
              ["project-one-worksheet-route-summary", "project-one"]
            ]
          );
          assert.equal(toolCalls[22]?.name, "agent.list_model_studio");
          assert.equal(toolCalls[22]?.ok, true, JSON.stringify(toolCalls[22]));
          assert.equal((toolCalls[22]?.resultPreview as { workspaceCount?: number } | undefined)?.workspaceCount, 2);
          assert.equal((toolCalls[22]?.resultPreview as { modelCount?: number } | undefined)?.modelCount, 2);
          assert.equal(
            (toolCalls[22]?.resultPreview as { publishedModelCount?: number } | undefined)?.publishedModelCount,
            2
          );
          assert.equal((toolCalls[22]?.resultPreview as { versionCount?: number } | undefined)?.versionCount, 2);
          assert.equal(
            (toolCalls[22]?.resultPreview as { trainingJobCount?: number } | undefined)?.trainingJobCount,
            2
          );
          assert.equal((toolCalls[22]?.resultPreview as { runningJobCount?: number } | undefined)?.runningJobCount, 0);
          assert.equal((toolCalls[22]?.resultPreview as { failedJobCount?: number } | undefined)?.failedJobCount, 0);
          assert.deepEqual(
            (
              toolCalls[22]?.resultPreview as
                | {
                    models?: Array<{
                      modelId?: string;
                      projectId?: string;
                      latestVersionId?: string;
                    }>;
                  }
                | undefined
            )?.models?.map((model) => [model.modelId, model.projectId, model.latestVersionId]),
            [
              ["supplier-risk-route-model", "supply-chain-control", "supplier-risk-route-model-v1"],
              ["part-review-route-model", "project-one", "part-review-route-model-v1"]
            ]
          );
          assert.deepEqual(
            (
              toolCalls[22]?.resultPreview as
                | {
                    trainingJobs?: Array<{
                      jobId?: string;
                      projectId?: string;
                      outputModelId?: string;
                    }>;
                  }
                | undefined
            )?.trainingJobs?.map((job) => [job.jobId, job.projectId, job.outputModelId]),
            [
              ["supply-chain-control-training-route-model", "supply-chain-control", "supplier-risk-route-model"],
              ["project-one-training-route-model", "project-one", "part-review-route-model"]
            ]
          );
          assert.equal(toolCalls[23]?.name, "agent.list_workshop");
          assert.equal(toolCalls[23]?.ok, true, JSON.stringify(toolCalls[23]));
          assert.equal((toolCalls[23]?.resultPreview as { draftCount?: number } | undefined)?.draftCount, 2);
          assert.equal((toolCalls[23]?.resultPreview as { publishedCount?: number } | undefined)?.publishedCount, 2);
          assert.equal((toolCalls[23]?.resultPreview as { widgetCount?: number } | undefined)?.widgetCount, 8);
          assert.equal(
            (toolCalls[23]?.resultPreview as { objectVariableCount?: number } | undefined)?.objectVariableCount,
            4
          );
          assert.equal((toolCalls[23]?.resultPreview as { dataSourceCount?: number } | undefined)?.dataSourceCount, 4);
          assert.equal((toolCalls[23]?.resultPreview as { actionCount?: number } | undefined)?.actionCount, 2);
          assert.deepEqual(
            (
              toolCalls[23]?.resultPreview as
                | {
                    published?: Array<{
                      appId?: string;
                      projectId?: string;
                      version?: number;
                      sharePolicy?: { mode?: string };
                    }>;
                  }
                | undefined
            )?.published?.map((app) => [app.appId, app.projectId, app.version, app.sharePolicy?.mode]),
            [
              ["supply-chain-control-route-workshop", "supply-chain-control", 7, "project_members"],
              ["project-one-route-workshop", "project-one", 6, "project_members"]
            ]
          );
          assert.deepEqual(
            (
              toolCalls[23]?.resultPreview as
                | {
                    drafts?: Array<{
                      draftId?: string;
                      projectId?: string;
                      version?: number;
                    }>;
                  }
                | undefined
            )?.drafts?.map((draft) => [draft.draftId, draft.projectId, draft.version]),
            [
              ["supply-chain-control-workshop-draft", "supply-chain-control", 4],
              ["project-one-workshop-draft", "project-one", 3]
            ]
          );
          assert.equal(toolCalls[24]?.name, "agent.read_resource_file");
          assert.equal(toolCalls[24]?.ok, true, JSON.stringify(toolCalls[24]));
          assert.equal(
            (toolCalls[24]?.resultPreview as { file?: { fileName?: string } } | undefined)?.file?.fileName,
            "route-agent-doc.md"
          );
          assert.match(
            (toolCalls[24]?.resultPreview as { textPreview?: string } | undefined)?.textPreview ?? "",
            /supplier runbook/
          );
          assert.ok(
            observedSearchScopes.some(
              (scope) =>
                scope?.projectId === "project-one" &&
                scope.actor === "user_session" &&
                scope.organizationId === "org-route" &&
                scope.spaceId === "space-route"
            )
          );
          assert.ok(
            observedSearchScopes.some(
              (scope) =>
                !scope?.projectId &&
                scope?.actor === "user_session" &&
                scope.organizationId === "org-route" &&
                scope.spaceId === "space-route" &&
                Array.isArray(scope.actorGroups) &&
                scope.actorGroups.join(",") === "ops-team,planning-team"
            )
          );
          assert.deepEqual(
            observedMemoryListScopes.map((scope) => ({
              organizationId: scope.organizationId,
              spaceId: scope.spaceId,
              projectId: scope.projectId
            })),
            [
              {
                organizationId: "org-route",
                spaceId: "space-route",
                projectId: "project-one"
              },
              {
                organizationId: "org-route",
                spaceId: "space-route",
                projectId: "supply-chain-control"
              }
            ]
          );
          assert.deepEqual(
            observedMemorySearchScopes.map((scope) => ({
              organizationId: scope.organizationId,
              spaceId: scope.spaceId,
              projectId: scope.projectId,
              indexId: scope.indexId
            })),
            [
              {
                organizationId: "org-route",
                spaceId: "space-route",
                projectId: "project-one",
                indexId: "platform_long_turn_memory"
              },
              {
                organizationId: "org-route",
                spaceId: "space-route",
                projectId: "supply-chain-control",
                indexId: "platform_long_turn_memory"
              }
            ]
          );
          assert.deepEqual(observedApplicationOptions, [
            { limit: 8, projectId: "project-one" },
            { limit: 8, projectId: "supply-chain-control" },
            { limit: 10, projectId: "project-one" },
            { limit: 10, projectId: "supply-chain-control" }
          ]);
          assert.deepEqual(observedWorkshopDraftOptions, [
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "project-one"
            },
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "supply-chain-control"
            },
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "project-one"
            },
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "supply-chain-control"
            }
          ]);
          assert.deepEqual(observedWorkshopPublishedOptions, observedWorkshopDraftOptions);
          assert.deepEqual(observedAnalysisOptions, [
            {
              locale: "en-US",
              projectId: "project-one",
              objectSetLimit: 8,
              persistObjectSets: false
            },
            {
              locale: "en-US",
              projectId: "supply-chain-control",
              objectSetLimit: 8,
              persistObjectSets: false
            },
            {
              locale: "en-US",
              projectId: "project-one",
              objectSetLimit: 25,
              persistObjectSets: false
            },
            {
              locale: "en-US",
              projectId: "supply-chain-control",
              objectSetLimit: 25,
              persistObjectSets: false
            }
          ]);
          assert.deepEqual(observedSqlStudioOptions, [
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "project-one"
            },
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "supply-chain-control"
            },
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "project-one"
            },
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "supply-chain-control"
            }
          ]);
          assert.deepEqual(observedModelStudioOptions, [
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "project-one"
            },
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "supply-chain-control"
            },
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "project-one"
            },
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "supply-chain-control"
            }
          ]);
          assert.equal(observedModelResourceReads, 2);
          assert.deepEqual(observedActionRegistryScopes, [
            { projectId: "project-one" },
            { projectId: "supply-chain-control" },
            { projectId: "project-one" },
            { projectId: "supply-chain-control" }
          ]);
          assert.deepEqual(observedActionRegistryAccess[0], {
            mode: "read",
            principal: {
              id: "user_session",
              displayName: "Session User",
              roles: [],
              groups: ["ops-team", "planning-team"],
              permissions: [],
              source: "verified_session"
            },
            projectId: "project-one"
          });
          assert.deepEqual(observedMcpSurfaceOptions, [
            {
              scope: "project",
              projectId: "project-one",
              includeRuntimeTools: false
            },
            {
              scope: "project",
              projectId: "supply-chain-control",
              includeRuntimeTools: false
            },
            {
              scope: "project",
              projectId: "project-one",
              includeRuntimeTools: false
            },
            {
              scope: "project",
              projectId: "supply-chain-control",
              includeRuntimeTools: false
            }
          ]);
          assert.deepEqual(observedAssetGraphMaterializeRequests, [
            {
              locale: "en-US",
              limit: 10,
              projectScope: {
                organizationId: "org-route",
                spaceId: "space-route"
              },
              visibility: {
                mode: "internal",
                principal: {
                  id: "user_session",
                  displayName: "Session User",
                  roles: [],
                  groups: ["ops-team", "planning-team"],
                  permissions: [],
                  source: "verified_session"
                }
              }
            }
          ]);
          assert.deepEqual(observedAssetGraphQueryRequests, [
            {
              locale: "en-US",
              request: {
                scope: "live",
                q: "supply risk",
                nodeKinds: ["platform_application"],
                includeNeighbors: true,
                visibility: {
                  mode: "internal",
                  principal: {
                    id: "user_session",
                    displayName: "user_session",
                    groups: ["ops-team", "planning-team"],
                    source: "verified_session"
                  }
                },
                projectScope: {
                  actor: "user_session",
                  actorGroups: ["ops-team", "planning-team"],
                  organizationId: "org-route",
                  spaceId: "space-route"
                },
                limit: 10
              }
            }
          ]);
          assert.deepEqual(observedDataConnectionScopes, [
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "project-one"
            },
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "supply-chain-control"
            },
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "project-one"
            },
            {
              actor: "user_session",
              actorGroups: ["ops-team", "planning-team"],
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "supply-chain-control"
            }
          ]);
          assert.deepEqual(observedPipelineGraphRequests, [
            {
              request: { limit: 8 },
              scope: {
                actor: "user_session",
                actorGroups: ["ops-team", "planning-team"],
                organizationId: "org-route",
                spaceId: "space-route",
                projectId: "project-one"
              }
            },
            {
              request: { limit: 8 },
              scope: {
                actor: "user_session",
                actorGroups: ["ops-team", "planning-team"],
                organizationId: "org-route",
                spaceId: "space-route",
                projectId: "supply-chain-control"
              }
            },
            {
              request: { query: "supply risk", limit: 10 },
              scope: {
                actor: "user_session",
                actorGroups: ["ops-team", "planning-team"],
                organizationId: "org-route",
                spaceId: "space-route",
                projectId: "project-one"
              }
            },
            {
              request: { query: "supply risk", limit: 10 },
              scope: {
                actor: "user_session",
                actorGroups: ["ops-team", "planning-team"],
                organizationId: "org-route",
                spaceId: "space-route",
                projectId: "supply-chain-control"
              }
            }
          ]);
          assert.deepEqual(observedFoundryConfigWorkspaceOptions, [
            { projectId: "project-one" },
            { projectId: "supply-chain-control" },
            { projectId: "project-one" },
            { projectId: "supply-chain-control" }
          ]);
          assert.deepEqual(observedFoundryConfigDraftOptions, [
            { limit: 8, projectId: "project-one" },
            { limit: 8, projectId: "supply-chain-control" },
            { limit: 10, projectId: "project-one" },
            { limit: 10, projectId: "supply-chain-control" }
          ]);
          assert.deepEqual(observedFoundryConfigApprovalOptions, [{ limit: 8 }, { limit: 10 }]);
          assert.deepEqual(
            observedCodeRepositoryContexts.map((context) => context?.projectId),
            ["project-one", "supply-chain-control", "project-one", "supply-chain-control"]
          );
          assert.deepEqual(
            observedCodeBranchRequests.map((request) => [request.repoId, request.projectContext?.projectId]),
            [
              ["project-one-code", "project-one"],
              ["supply-chain-control-code", "supply-chain-control"],
              ["project-one-code", "project-one"],
              ["supply-chain-control-code", "supply-chain-control"]
            ]
          );
          assert.deepEqual(observedCodeCheckRepoIds, [
            "project-one-code",
            "supply-chain-control-code",
            "project-one-code",
            "supply-chain-control-code"
          ]);
          assert.deepEqual(observedCodeBuildOptions, [
            { repoId: "project-one-code", limit: 8 },
            { repoId: "supply-chain-control-code", limit: 8 },
            { repoId: "project-one-code", limit: 10 },
            { repoId: "supply-chain-control-code", limit: 10 }
          ]);
          assert.deepEqual(
            observedCodeChangeRequests.map((request) => [request.repoId, request.projectContext?.projectId]),
            [
              ["project-one-code", "project-one"],
              ["supply-chain-control-code", "supply-chain-control"],
              ["project-one-code", "project-one"],
              ["supply-chain-control-code", "supply-chain-control"]
            ]
          );
          assert.deepEqual(observedCodeLineageRepoIds, [
            "project-one-code",
            "supply-chain-control-code",
            "project-one-code",
            "supply-chain-control-code"
          ]);
          assert.equal(observedLogicPreviewRequests.length, 1);
          assert.equal((observedLogicPreviewRequests[0] as { functionId?: string }).functionId, "logic.supplier-risk");
          assert.equal((observedLogicPreviewRequests[0] as { actor?: string }).actor, "user_session");
          assert.equal(observedWorkflowLineageLocale, "en-US");
          assert.deepEqual(observedWorkflowLineageScope, {
            organizationId: "org-route",
            spaceId: "space-route",
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent"
          });
          assert.deepEqual(observedObjectProviderScopes, [
            { scope: "project", projectId: "project-one" },
            { scope: "project", projectId: "supply-chain-control" },
            { scope: "project", projectId: "project-one" },
            { scope: "project", projectId: "supply-chain-control" }
          ]);
          assert.deepEqual(observedObjectProviderAccess[0], {
            mode: "read",
            principal: {
              id: "user_session",
              displayName: "Session User",
              roles: [],
              groups: ["ops-team", "planning-team"],
              permissions: [],
              source: "verified_session"
            },
            projectId: "project-one"
          });
          assert.deepEqual(observedObjectQueries, [
            {
              objectTypeId: "Supplier",
              query: "risk",
              limit: 10,
              projectId: "project-one"
            },
            {
              objectTypeId: "Supplier",
              query: "risk",
              limit: 10,
              projectId: "supply-chain-control"
            }
          ]);
          assert.deepEqual(observedObjectQueryAccess[1], {
            mode: "read",
            principal: {
              id: "user_session",
              displayName: "Session User",
              roles: [],
              groups: [],
              permissions: [],
              source: "verified_session"
            },
            projectId: "supply-chain-control"
          });
          assert.deepEqual(observedResourceManagementUsageQueries, [
            {
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "project-one",
              limit: 100
            },
            {
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "supply-chain-control",
              limit: 100
            },
            {
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "project-one",
              limit: 100
            },
            {
              organizationId: "org-route",
              spaceId: "space-route",
              projectId: "supply-chain-control",
              limit: 100
            }
          ]);
          assert.deepEqual(observedResourceManagementQueueQueries, [
            {
              organizationId: "org-route",
              spaceId: "space-route"
            },
            {
              organizationId: "org-route",
              spaceId: "space-route"
            }
          ]);
          assert.equal(awarenessTrace?.actor, "user_session");
          assert.deepEqual(awarenessTrace?.actorGroups, ["ops-team", "planning-team"]);
          assert.equal(awarenessTrace?.organizationId, "org-route");
          assert.equal(awarenessTrace?.spaceId, "space-route");
          assert.equal(awarenessTrace?.accountProjectCount, 2);
          assert.equal(awarenessTrace?.globalIndexResultCount, 1);
          assert.equal(awarenessTrace?.objectProviderCount, 2);
          assert.equal(awarenessTrace?.objectProviderObjectTypeCount, 2);
          assert.equal(awarenessTrace?.objectProviderDataSourceCount, 2);
          assert.deepEqual(awarenessTrace?.objectProviderObjectTypeIds, ["Part", "Supplier"]);
          assert.equal(awarenessTrace?.applicationProjectCount, 2);
          assert.equal(awarenessTrace?.applicationCount, 4);
          assert.equal(awarenessTrace?.applicationWorkshopCount, 2);
          assert.equal(awarenessTrace?.applicationAgentCount, 2);
          assert.equal(awarenessTrace?.applicationWorkbenchCount, 0);
          assert.equal(awarenessTrace?.applicationObjectTypeCount, 2);
          assert.equal(awarenessTrace?.applicationToolCount, 1);
          assert.deepEqual(awarenessTrace?.applicationIds, [
            "workshop:supply-chain-control-route-app",
            "agent:supply-chain-control-agent-app",
            "agent:project-one-agent-app",
            "workshop:project-one-route-app"
          ]);
          assert.equal(awarenessTrace?.workshopProjectCount, 2);
          assert.equal(awarenessTrace?.workshopDraftCount, 2);
          assert.equal(awarenessTrace?.workshopPublishedCount, 2);
          assert.equal(awarenessTrace?.workshopWidgetCount, 8);
          assert.equal(awarenessTrace?.workshopObjectVariableCount, 4);
          assert.equal(awarenessTrace?.workshopDataSourceCount, 4);
          assert.equal(awarenessTrace?.workshopActionCount, 2);
          assert.equal(awarenessTrace?.workshopSavedObjectSetCount, 2);
          assert.equal(awarenessTrace?.workshopValidationErrorCount, 0);
          assert.equal(awarenessTrace?.workshopValidationWarningCount, 0);
          assert.deepEqual(awarenessTrace?.workshopDraftIds, [
            "supply-chain-control-workshop-draft",
            "project-one-workshop-draft"
          ]);
          assert.deepEqual(awarenessTrace?.workshopPublishedAppIds, [
            "supply-chain-control-route-workshop",
            "project-one-route-workshop"
          ]);
          assert.equal(awarenessTrace?.analysisProjectCount, 2);
          assert.equal(awarenessTrace?.analysisWorkspaceCount, 2);
          assert.equal(awarenessTrace?.analysisObjectMetricCount, 4);
          assert.equal(awarenessTrace?.analysisRelationshipMetricCount, 2);
          assert.equal(awarenessTrace?.analysisScenarioMetricCount, 2);
          assert.equal(awarenessTrace?.analysisSavedObjectSetCount, 2);
          assert.equal(awarenessTrace?.analysisTotalSamples, 240);
          assert.deepEqual(awarenessTrace?.analysisObjectTypeIds, ["Supplier", "Part", "Part", "ProductionRun"]);
          assert.deepEqual(awarenessTrace?.analysisScenarioIds, [
            "scenario.route.part-review",
            "scenario.route.supplier-risk"
          ]);
          assert.equal(awarenessTrace?.sqlStudioProjectCount, 2);
          assert.equal(awarenessTrace?.sqlStudioWorkspaceCount, 2);
          assert.equal(awarenessTrace?.sqlStudioTableCount, 4);
          assert.equal(awarenessTrace?.sqlStudioRawTableCount, 2);
          assert.equal(awarenessTrace?.sqlStudioAnalyticsTableCount, 2);
          assert.equal(awarenessTrace?.sqlStudioWorksheetCount, 2);
          assert.equal(awarenessTrace?.sqlStudioHistoryCount, 2);
          assert.equal(awarenessTrace?.sqlStudioBuildCount, 2);
          assert.equal(awarenessTrace?.sqlStudioLineageNodeCount, 4);
          assert.equal(awarenessTrace?.sqlStudioLineageEdgeCount, 2);
          assert.deepEqual(awarenessTrace?.sqlStudioTableIds, [
            "part_review_sql_summary",
            "supplier_risk_sql_summary",
            "part_events",
            "supplier_events"
          ]);
          assert.deepEqual(awarenessTrace?.sqlStudioWorksheetIds, [
            "supply-chain-control-worksheet-route-summary",
            "project-one-worksheet-route-summary"
          ]);
          assert.equal(awarenessTrace?.modelStudioProjectCount, 2);
          assert.equal(awarenessTrace?.modelStudioWorkspaceCount, 2);
          assert.equal(awarenessTrace?.modelStudioModelCount, 2);
          assert.equal(awarenessTrace?.modelStudioPublishedModelCount, 2);
          assert.equal(awarenessTrace?.modelStudioVersionCount, 2);
          assert.equal(awarenessTrace?.modelStudioTrainingJobCount, 2);
          assert.equal(awarenessTrace?.modelStudioRunningJobCount, 0);
          assert.equal(awarenessTrace?.modelStudioFailedJobCount, 0);
          assert.equal(awarenessTrace?.modelStudioRuntimeConfiguredCount, 2);
          assert.deepEqual(awarenessTrace?.modelStudioModelIds, [
            "supplier-risk-route-model",
            "part-review-route-model"
          ]);
          assert.deepEqual(awarenessTrace?.modelStudioTrainingJobIds, [
            "supply-chain-control-training-route-model",
            "project-one-training-route-model"
          ]);
          assert.equal(awarenessTrace?.modelResourceAssetCount, 2);
          assert.equal(awarenessTrace?.modelResourceEndpointCount, 2);
          assert.equal(awarenessTrace?.modelResourceBindingCount, 2);
          assert.equal(awarenessTrace?.modelResourceVectorIndexCount, 1);
          assert.equal(awarenessTrace?.modelResourceObjectProjectionRecordCount, 7);
          assert.equal(awarenessTrace?.modelResourceChatModelCount, 1);
          assert.equal(awarenessTrace?.modelResourceEmbeddingModelCount, 1);
          assert.equal(awarenessTrace?.modelResourceEnabledModelCount, 2);
          assert.equal(awarenessTrace?.modelResourceDefaultBindingCount, 2);
          assert.deepEqual(awarenessTrace?.modelResourceAssetIds, ["route-gpt", "route-embed"]);
          assert.deepEqual(awarenessTrace?.modelResourceVectorIndexIds, ["vector-index:route-embed:default"]);
          assert.equal(awarenessTrace?.actionTypeProjectCount, 2);
          assert.equal(awarenessTrace?.actionTypeCount, 2);
          assert.equal(awarenessTrace?.actionTypeApprovalRequiredCount, 2);
          assert.equal(awarenessTrace?.actionTypeRoleProtectedCount, 2);
          assert.deepEqual(awarenessTrace?.actionTypeIds, [
            "route.action.create-part-review",
            "route.action.update-supplier-risk"
          ]);
          assert.equal(awarenessTrace?.mcpToolProjectCount, 2);
          assert.equal(awarenessTrace?.mcpToolCount, 4);
          assert.equal(awarenessTrace?.mcpOntologyObjectQueryCount, 2);
          assert.equal(awarenessTrace?.mcpAgentFunctionCount, 2);
          assert.deepEqual(awarenessTrace?.mcpToolIds, [
            "mcp.agent.function.project-one.supply-risk-agent",
            "mcp.agent.function.supply-chain-control.supply-risk-agent",
            "mcp.ontology.object-query.project-one.Part",
            "mcp.ontology.object-query.supply-chain-control.Supplier"
          ]);
          assert.equal(awarenessTrace?.assetGraphProjectCount, 2);
          assert.equal(awarenessTrace?.assetGraphNodeCount, 3);
          assert.equal(awarenessTrace?.assetGraphEdgeCount, 2);
          assert.equal(awarenessTrace?.assetGraphValidationOk, true);
          assert.deepEqual(awarenessTrace?.assetGraphTopNodeKinds, [
            "data_connection_source",
            "platform_application",
            "tool"
          ]);
          assert.deepEqual(awarenessTrace?.assetGraphPreviewNodeIds, [
            "platform_application:workshop:supply-chain-control-route-app",
            "data_connection_source:supply-chain-control-source",
            "tool:agent.run_supply-chain-control_supply_risk_agent"
          ]);
          assert.equal(awarenessTrace?.dataConnectionProjectCount, 2);
          assert.equal(awarenessTrace?.dataConnectionSourceCount, 2);
          assert.equal(awarenessTrace?.dataConnectionSourceInstanceCount, 2);
          assert.equal(awarenessTrace?.dataConnectionSyncCount, 2);
          assert.equal(awarenessTrace?.dataConnectionWebhookCount, 2);
          assert.deepEqual(awarenessTrace?.dataConnectionSourceIds, [
            "project-one-source",
            "supply-chain-control-source"
          ]);
          assert.equal(awarenessTrace?.pipelineProjectCount, 2);
          assert.equal(awarenessTrace?.pipelineGraphCount, 2);
          assert.equal(awarenessTrace?.pipelineNodeCount, 6);
          assert.equal(awarenessTrace?.pipelineEdgeCount, 4);
          assert.equal(awarenessTrace?.pipelineSourceCount, 2);
          assert.equal(awarenessTrace?.pipelineSyncCount, 2);
          assert.equal(awarenessTrace?.pipelineOutputCount, 2);
          assert.equal(awarenessTrace?.pipelineJoinCount, 1);
          assert.equal(awarenessTrace?.pipelineTrainedModelCount, 1);
          assert.equal(awarenessTrace?.foundryConfigProjectCount, 2);
          assert.equal(awarenessTrace?.foundryConfigWorkspaceCount, 2);
          assert.equal(awarenessTrace?.foundryConfigDraftCount, 2);
          assert.deepEqual(awarenessTrace?.foundryConfigDraftStatusCounts, {
            draft: 0,
            validated: 0,
            in_review: 1,
            published: 1,
            rejected: 0
          });
          assert.deepEqual(awarenessTrace?.foundryConfigDraftKindCounts, {
            ontology_object_type: 1,
            ontology: 0,
            action_type: 0,
            governance: 1,
            workspace: 0
          });
          assert.equal(awarenessTrace?.foundryConfigValidationErrorCount, 1);
          assert.equal(awarenessTrace?.foundryConfigValidationWarningCount, 2);
          assert.equal(awarenessTrace?.foundryConfigReviewRequestedCount, 1);
          assert.equal(awarenessTrace?.foundryConfigApprovalCount, 1);
          assert.deepEqual(awarenessTrace?.foundryConfigDraftIds, [
            "project-one-config-draft",
            "supply-chain-control-config-draft"
          ]);
          assert.equal(awarenessTrace?.codeProjectCount, 2);
          assert.equal(awarenessTrace?.codeRepositoryCount, 2);
          assert.equal(awarenessTrace?.codeBranchCount, 4);
          assert.equal(awarenessTrace?.codeCheckCount, 2);
          assert.equal(awarenessTrace?.codeFailingCheckCount, 1);
          assert.equal(awarenessTrace?.codeBuildCount, 2);
          assert.equal(awarenessTrace?.codeFailedBuildCount, 1);
          assert.equal(awarenessTrace?.codeChangedFileCount, 3);
          assert.equal(awarenessTrace?.codeDirtyRepositoryCount, 1);
          assert.equal(awarenessTrace?.codeLineageNodeCount, 4);
          assert.equal(awarenessTrace?.codeLineageEdgeCount, 2);
          assert.equal(awarenessTrace?.codeTransformCount, 2);
          assert.equal(awarenessTrace?.codeDiagnosticCount, 3);
          assert.deepEqual(awarenessTrace?.codeRepositoryIds, ["project-one-code", "supply-chain-control-code"]);
          assert.equal(awarenessTrace?.resourceFileScannedResourceCount, 3);
          assert.equal(awarenessTrace?.resourceFileResourceCount, 3);
          assert.equal(awarenessTrace?.resourceFileTotalCount, 3);
          assert.equal(awarenessTrace?.resourceFilePreviewCount, 3);
          assert.equal(awarenessTrace?.longTurnMemoryProjectCount, 2);
          assert.deepEqual(awarenessTrace?.longTurnMemoryProjectIds, ["project-one", "supply-chain-control"]);
          assert.equal(awarenessTrace?.longTurnMemoryDatasetCount, 2);
          assert.equal(awarenessTrace?.longTurnMemoryChunkCount, 6);
          assert.deepEqual(awarenessTrace?.longTurnMemoryDatasetIds, [
            "supply-chain-control-route-memory",
            "project-one-route-memory"
          ]);
          assert.equal(awarenessTrace?.agentCatalogProjectCount, 2);
          assert.equal(awarenessTrace?.agentCatalogAgentCount, 1);
          assert.equal(awarenessTrace?.agentCatalogPublishedCount, 1);
          assert.equal(awarenessTrace?.agentCatalogDraftCount, 0);
          assert.deepEqual(awarenessTrace?.agentCatalogAgentIds, [created.draft.agentId]);
          assert.equal(awarenessTrace?.logicFunctionProjectCount, 2);
          assert.equal(awarenessTrace?.logicFunctionCount, 1);
          assert.deepEqual(awarenessTrace?.logicFunctionIds, ["logic.supplier-risk"]);
          assert.equal(awarenessTrace?.workflowLineageNodeCount, 2);
          assert.equal(awarenessTrace?.workflowLineageEdgeCount, 1);
          assert.equal(awarenessTrace?.workflowLineageRelationshipCount, 1);
          assert.equal(awarenessTrace?.workflowLineageChangedCount, 1);
          assert.equal(awarenessTrace?.runtimeStateStatus, "published");
          assert.equal(awarenessTrace?.runtimeStateRunCount, 0);
          assert.equal(awarenessTrace?.runtimeStateJobCount, 1);
          assert.equal(awarenessTrace?.runtimeStateRunningJobs, 0);
          assert.equal(awarenessTrace?.runtimeStateFailedJobs, 0);
          assert.equal(awarenessTrace?.runtimeStateHarnessSuiteCount, 1);
          assert.equal(awarenessTrace?.runtimeStateHarnessRunCount, 0);
          assert.equal(awarenessTrace?.resourceManagementProjectCount, 2);
          assert.equal(awarenessTrace?.resourceManagementAipUsageStatus, "connected");
          assert.equal(awarenessTrace?.resourceManagementAipRequests, 5);
          assert.equal(awarenessTrace?.resourceManagementAipTotalTokens, 1900);
          assert.equal(awarenessTrace?.resourceManagementAipRateLimitHits, 1);
          assert.equal(awarenessTrace?.resourceManagementQueueCount, 2);
          assert.equal(awarenessTrace?.resourceManagementTotalQueueCount, 3);
        }
      },
      authService("user_session", "session-user", {
        organizationId: "org-route",
        defaultSpaceId: "space-route",
        groups: ["ops-team", "ops-team", "planning-team", ""],
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projects,
      { tools }
    );
  });

  it("enforces project membership before scoped agent reads and writes", async () => {
    let called = false;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      run: async (_agentId, request): Promise<PlatformAgentRunResponse> => {
        called = true;
        return agentRun(agentDraft(), request.actor ?? "missing") as PlatformAgentRunResponse;
      }
    };

    await withAgentApi(
      service,
      async ({ request, rawRequest }) => {
        const read = await request(
          "/api/agents/agent-one/draft?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(read.status, 200);

        const blockedRun = await request(
          "/api/agents/agent-one/runs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              input: "Run"
            }
          }
        );
        assert.equal(blockedRun.status, 403);
        assert.equal(blockedRun.body.error, "agent project write access is forbidden");
        assert.equal(called, false);
      },
      authService("viewer_user", "viewer-user", {
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projectService("viewer", "viewer_user")
    );

    await withAgentApi(
      service,
      async ({ request, rawRequest }) => {
        const blockedRead = await request(
          "/api/agents/agent-one/draft?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(blockedRead.status, 403);
        assert.equal(blockedRead.body.error, "agent project access is forbidden");
      },
      authService("outsider_user"),
      projectService("viewer", "viewer_user")
    );
  });

  it("rejects agent creation without instructions", async () => {
    await withAgentApi(
      agentService(),
      async ({ request }) => {
        const response = await request(
          "/api/agents?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              name: "Created agent"
            }
          }
        );

        assert.equal(response.status, 400);
        assert.equal(response.body.error, "agent create requires instructions configured in Agent Studio");
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("allows member draft creation", async () => {
    let capturedCreateRequest: unknown;
    let capturedCreateContext: PlatformAgentOperationContext | undefined;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      create: async (request, operationContext): Promise<PlatformAgentDraftResponse> => {
        capturedCreateRequest = request;
        capturedCreateContext = operationContext;
        return {
          ok: true,
          kind: "agent_draft",
          generatedAt: "2026-05-31T00:00:00.000Z",
          draft: {
            ...agentDraft(),
            name: request.name ?? "Created agent",
            createdBy: request.actor ?? "missing",
            updatedBy: request.actor ?? "missing"
          }
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              name: "Created agent",
              instructions: "Use the configuration saved in Agent Studio.",
              projectId: "project-one"
            }
          }
        );

        assert.equal(response.status, 201);
        assert.equal((response.body.draft as PlatformAgentDraftRecord).name, "Created agent");
        assert.deepEqual(capturedCreateRequest, {
          name: "Created agent",
          instructions: "Use the configuration saved in Agent Studio.",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent"
          },
          actor: "member_user",
          credentialActor: {
            userId: "member_user",
            username: "member-user",
            displayName: "Session User",
            organizationId: "test-org",
            spaceId: "test-space"
          },
          organizationId: "test-org",
          spaceId: "test-space"
        });
        assert.deepEqual(capturedCreateContext?.projectAccess, {
          actor: "member_user",
          organizationId: "test-org",
          spaceId: "test-space"
        });
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("routes publish settings through the scoped project resource", async () => {
    let capturedPublishRequest: unknown;
    let capturedPublishContext: PlatformAgentOperationContext | undefined;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      publish: async (_agentId, request, operationContext): Promise<PlatformAgentDraftResponse> => {
        capturedPublishRequest = request;
        capturedPublishContext = operationContext;
        return {
          ok: true,
          kind: "agent_draft",
          generatedAt: "2026-05-31T00:00:00.000Z",
          draft: {
            ...agentDraft(),
            status: "published",
            updatedBy: request.actor ?? "missing",
            publishedBy: request.actor,
            publishSettings: request.publishSettings
          }
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/agent-one/publish?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              actor: "spoofed-user",
              publishSettings: {
                function: {
                  enabled: true,
                  ontologyId: "ontology-main",
                  functionName: "Agent answer function",
                  apiName: "agentAnswerFunction",
                  description: "Expose the published agent as a function."
                },
                knowledgeSources: [
                  {
                    sourceType: "notepad",
                    sourceId: "notepad:project-one:notepad-resource",
                    title: "Support Policy",
                    projectId: "project-one",
                    resourceId: "notepad-resource",
                    resourceType: "runtime-notepad",
                    content: "# Support Policy"
                  }
                ]
              }
            }
          }
        );

        assert.equal(response.status, 200);
        assert.deepEqual(capturedPublishRequest, {
          publishSettings: {
            function: {
              enabled: true,
              ontologyId: "ontology-main",
              functionName: "Agent answer function",
              apiName: "agentAnswerFunction",
              description: "Expose the published agent as a function."
            },
            knowledgeSources: [
              {
                sourceType: "notepad",
                sourceId: "notepad:project-one:notepad-resource",
                title: "Support Policy",
                projectId: "project-one",
                resourceId: "notepad-resource",
                resourceType: "runtime-notepad",
                content: "# Support Policy"
              }
            ]
          },
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent"
          },
          actor: "member_user",
          credentialActor: {
            userId: "member_user",
            username: "member-user",
            displayName: "Session User",
            organizationId: "test-org",
            spaceId: "test-space"
          },
          organizationId: "test-org",
          spaceId: "test-space"
        });
        assert.deepEqual((response.body.draft as PlatformAgentDraftRecord).publishSettings, {
          function: {
            enabled: true,
            ontologyId: "ontology-main",
            functionName: "Agent answer function",
            apiName: "agentAnswerFunction",
            description: "Expose the published agent as a function."
          },
          knowledgeSources: [
            {
              sourceType: "notepad",
              sourceId: "notepad:project-one:notepad-resource",
              title: "Support Policy",
              projectId: "project-one",
              resourceId: "notepad-resource",
              resourceType: "runtime-notepad",
              content: "# Support Policy"
            }
          ]
        });
        assert.deepEqual(capturedPublishContext?.projectAccess, {
          actor: "member_user",
          organizationId: "test-org",
          spaceId: "test-space"
        });
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("requires authentication before running agents when auth is configured", async () => {
    let called = false;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      run: async (): Promise<PlatformAgentRunResponse> => {
        called = true;
        return agentRun(agentDraft(), "run-auth") as PlatformAgentRunResponse;
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/agent-one/runs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              input: "Run"
            }
          }
        );

        assert.equal(response.status, 401);
        assert.equal(response.body.error, "authentication required");
        assert.equal(called, false);
      },
      unauthenticatedAuthService()
    );
  });

  it("allows project members to test scoped agent drafts without global agent management permission", async () => {
    let called = false;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      testRun: async (_agentId, request): Promise<PlatformAgentTestRunResponse> => {
        called = true;
        return agentTestRun(agentDraft(), request.actor ?? "missing");
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/agent-one/test-run?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              input: "Run"
            }
          }
        );

        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "agent_test_run");
        assert.equal(called, true);
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("passes the Logic service into scoped Agent test-run validation", async () => {
    const logic = {
      registry: async () => ({
        ok: true,
        kind: "logic_registry",
        generatedAt: "2026-06-19T00:00:00.000Z",
        total: 0,
        functions: []
      })
    } as unknown as PlatformLogicService;
    let capturedContext: Parameters<PlatformAgentStudioService["testRun"]>[2];
    const service: PlatformAgentStudioService = {
      ...agentService(),
      testRun: async (_agentId, _request, context): Promise<PlatformAgentTestRunResponse> => {
        capturedContext = context;
        return agentTestRun(agentDraft(), "member_user");
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/agent-one/test-run?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              input: "Run"
            }
          }
        );

        assert.equal(response.status, 200);
        assert.equal(capturedContext?.logic, logic);
      },
      authService("member_user", "member-user", {
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projectService("member", "member_user"),
      { logic }
    );
  });

  it("passes the Logic service into scoped published Agent run validation", async () => {
    const logic = {
      registry: async () => ({
        ok: true,
        kind: "logic_registry",
        generatedAt: "2026-06-19T00:00:00.000Z",
        total: 0,
        functions: []
      })
    } as unknown as PlatformLogicService;
    let capturedContext: Parameters<PlatformAgentStudioService["run"]>[2];
    const service: PlatformAgentStudioService = {
      ...agentService(),
      run: async (_agentId, _request, context): Promise<PlatformAgentRunResponse> => {
        capturedContext = context;
        return agentRun(agentDraft(), "run-logic") as PlatformAgentRunResponse;
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/agent-one/runs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              input: "Run"
            }
          }
        );

        assert.equal(response.status, 200);
        assert.equal(capturedContext?.logic, logic);
      },
      authService("member_user", "member-user", {
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projectService("member", "member_user"),
      { logic }
    );
  });

  it("routes scoped agent harness runs through the authenticated project member", async () => {
    let capturedRequest: unknown;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      runHarness: async (_agentId, request): Promise<PlatformAgentHarnessRunResponse> => {
        capturedRequest = request;
        return {
          ok: true,
          kind: "agent_harness_run",
          generatedAt: "2026-05-31T00:00:00.000Z",
          harnessRunId: "harness-one",
          agentId: "agent-one",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent"
          },
          status: "passed",
          total: 1,
          passed: 1,
          failed: 0,
          cases: []
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/agent-one/harness?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              actor: "spoofed-user",
              cases: [
                {
                  caseId: "smoke",
                  input: "Run harness"
                }
              ]
            }
          }
        );

        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "agent_harness_run");
        assert.deepEqual(capturedRequest, {
          actor: "member_user",
          cases: [
            {
              caseId: "smoke",
              input: "Run harness"
            }
          ],
          credentialActor: {
            userId: "member_user",
            username: "member-user",
            displayName: "Session User",
            organizationId: "test-org",
            spaceId: "test-space"
          },
          organizationId: "test-org",
          spaceId: "test-space",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent"
          }
        });
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("reads scoped agent harness history and details", async () => {
    await withAgentApi(agentService(), async ({ request }) => {
      const list = await request(
        "/api/agents/agent-one/harness?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
      );
      assert.equal(list.status, 200);
      assert.equal(list.body.kind, "agent_harness_runs");
      assert.equal(list.body.total, 1);
      assert.equal((list.body.runs as PlatformAgentHarnessRunRecord[])[0]?.harnessRunId, "harness-one");

      const detail = await request(
        "/api/agents/agent-one/harness/harness-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
      );
      assert.equal(detail.status, 200);
      assert.equal(detail.body.kind, "agent_harness_run");
      assert.equal(detail.body.harnessRunId, "harness-one");

      const missing = await request(
        "/api/agents/agent-one/harness/missing?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
      );
      assert.equal(missing.status, 404);
      assert.equal(missing.body.error, "agent harness run not found");
    });
  });

  it("routes scoped agent harness suites through the authenticated project member", async () => {
    let capturedRequest: unknown;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      upsertHarnessSuite: async (_agentId, request): Promise<PlatformAgentHarnessSuiteResponse> => {
        capturedRequest = request;
        return {
          ok: true,
          kind: "agent_harness_suite",
          generatedAt: "2026-05-31T00:00:00.000Z",
          suite: agentHarnessSuite(agentDraft(), "suite-one")
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/agent-one/harness-suites?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              name: "Regression suite",
              actor: "spoofed-user",
              cases: [
                {
                  caseId: "smoke",
                  input: "Run suite"
                }
              ]
            }
          }
        );

        assert.equal(response.status, 201);
        assert.equal(response.body.kind, "agent_harness_suite");
        assert.deepEqual(capturedRequest, {
          name: "Regression suite",
          actor: "member_user",
          cases: [
            {
              caseId: "smoke",
              input: "Run suite"
            }
          ],
          credentialActor: {
            userId: "member_user",
            username: "member-user",
            displayName: "Session User",
            organizationId: "test-org",
            spaceId: "test-space"
          },
          organizationId: "test-org",
          spaceId: "test-space",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent"
          }
        });
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("reads and runs scoped agent harness suites", async () => {
    let runSuiteId = "";
    const service: PlatformAgentStudioService = {
      ...agentService(),
      runHarnessSuite: async (_agentId, suiteId): Promise<PlatformAgentHarnessRunResponse> => {
        runSuiteId = suiteId;
        return agentHarnessRun(agentDraft(), "harness-from-suite");
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const list = await request(
          "/api/agents/agent-one/harness-suites?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(list.status, 200);
        assert.equal(list.body.kind, "agent_harness_suites");
        assert.equal(list.body.total, 1);
        assert.equal((list.body.suites as PlatformAgentHarnessSuiteRecord[])[0]?.suiteId, "suite-one");

        const detail = await request(
          "/api/agents/agent-one/harness-suites/suite-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(detail.status, 200);
        assert.equal(detail.body.kind, "agent_harness_suite");
        assert.equal((detail.body.suite as PlatformAgentHarnessSuiteRecord).suiteId, "suite-one");

        const run = await request(
          "/api/agents/agent-one/harness-suites/suite-one/run?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              actor: "spoofed-user"
            }
          }
        );
        assert.equal(run.status, 200);
        assert.equal(run.body.kind, "agent_harness_run");
        assert.equal(run.body.harnessRunId, "harness-from-suite");
        assert.equal(runSuiteId, "suite-one");

        const missing = await request(
          "/api/agents/agent-one/harness-suites/missing?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(missing.status, 404);
        assert.equal(missing.body.error, "agent harness suite not found");
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("routes scoped agent jobs for queued harness suite execution", async () => {
    let capturedEnqueue: unknown;
    let capturedRunJob: unknown;
    let capturedRunnerHandoff: unknown;
    let capturedCancel: unknown;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      enqueueHarnessSuiteJob: async (_agentId, _suiteId, request): Promise<PlatformAgentJobResponse> => {
        capturedEnqueue = request;
        return {
          ok: true,
          kind: "agent_job",
          generatedAt: "2026-05-31T00:00:00.000Z",
          job: agentJob(agentDraft(), "job-one")
        };
      },
      enqueueRunJob: async (_agentId, request): Promise<PlatformAgentJobResponse> => {
        capturedRunJob = request;
        return {
          ok: true,
          kind: "agent_job",
          generatedAt: "2026-05-31T00:00:00.000Z",
          job: {
            ...agentJob(agentDraft(), "run-job-one"),
            jobType: "agent_run",
            suiteId: undefined,
            request: {
              actor: "member_user",
              input: "Run async"
            }
          }
        };
      },
      recordJobRunnerHandoff: async (_agentId, _jobId, request): Promise<PlatformAgentJobResponse> => {
        if (request.runnerHandoff.resultPacket && !request.runnerHandoff.auditPacket) {
          const error = new Error("agent runner handoff evidence is invalid: missing_audit_packet") as Error & {
            status?: number;
          };
          error.status = 400;
          throw error;
        }
        capturedRunnerHandoff = request;
        return {
          ok: true,
          kind: "agent_job",
          generatedAt: "2026-05-31T00:00:00.000Z",
          job: {
            ...agentJob(agentDraft(), "job-one"),
            progress: {
              ...agentJob(agentDraft(), "job-one").progress!,
              runnerHandoff: {
                updatedAt: "2026-05-31T00:00:00.000Z",
                ...request.runnerHandoff
              }
            }
          }
        };
      },
      cancelJob: async (_agentId, _jobId, request): Promise<PlatformAgentJobResponse> => {
        capturedCancel = request;
        return {
          ok: true,
          kind: "agent_job",
          generatedAt: "2026-05-31T00:00:00.000Z",
          job: {
            ...agentJob(agentDraft(), "job-one"),
            status: "canceled",
            canceledAt: "2026-05-31T00:00:00.000Z",
            cancelReason: "no longer needed"
          }
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request, rawRequest }) => {
        const enqueue = await request(
          "/api/agents/agent-one/harness-suites/suite-one/jobs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              actor: "spoofed-user",
              priority: 80
            }
          }
        );
        assert.equal(enqueue.status, 202);
        assert.equal(enqueue.body.kind, "agent_job");
        assert.deepEqual(capturedEnqueue, {
          actor: "member_user",
          priority: 80,
          credentialActor: {
            userId: "member_user",
            username: "member-user",
            displayName: "Session User",
            organizationId: "org-agent-jobs",
            spaceId: "space-agent-jobs"
          },
          organizationId: "org-agent-jobs",
          spaceId: "space-agent-jobs",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent"
          },
          actorPermissions: ["agent.run"]
        });

        const runJob = await request(
          "/api/agents/agent-one/runs/jobs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              input: "Run async",
              priority: 60,
              dryRun: true
            }
          }
        );
        assert.equal(runJob.status, 202);
        assert.equal(runJob.body.kind, "agent_job");
        assert.equal((runJob.body.job as PlatformAgentJobRecord).jobType, "agent_run");
        assert.deepEqual(capturedRunJob, {
          input: "Run async",
          priority: 60,
          dryRun: true,
          actor: "member_user",
          credentialActor: {
            userId: "member_user",
            username: "member-user",
            displayName: "Session User",
            organizationId: "org-agent-jobs",
            spaceId: "space-agent-jobs"
          },
          organizationId: "org-agent-jobs",
          spaceId: "space-agent-jobs",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent"
          },
          actorPermissions: ["agent.run"]
        });

        const list = await request(
          "/api/agents/agent-one/jobs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(list.status, 200);
        assert.equal(list.body.kind, "agent_jobs");
        assert.equal((list.body.jobs as PlatformAgentJobRecord[])[0]?.jobId, "job-one");

        const dynamicQueue = await request(
          "/api/agents/runtime-dynamic-node-queue?projectId=project-one&resourceType=runtime-agent"
        );
        assert.equal(dynamicQueue.status, 200);
        assert.equal(dynamicQueue.body.kind, "agent_runtime_dynamic_node_queue");
        const dynamicQueueBody = dynamicQueue.body as unknown as PlatformAgentRuntimeDynamicNodeQueueResponse;
        assert.deepEqual(dynamicQueueBody.summary, {
          itemCount: 1,
          queuedItems: 1,
          runningItems: 0,
          terminalItems: 0,
          completedItems: 0,
          failedItems: 0,
          canceledItems: 0,
          expiredRunningItems: 0,
          executableItems: 1,
          claimedItems: 0,
          standaloneEligibleItems: 0,
          modelTurnItems: 1,
          toolBatchItems: 0,
          toolCallItems: 0,
          payloadMissingItems: 0,
          oldestQueuedAt: "2026-05-31T00:00:00.000Z",
          newestQueuedAt: "2026-05-31T00:00:00.000Z",
          highestPriority: 50,
          lowestPriority: 50
        });
        assert.deepEqual(dynamicQueueBody.health, {
          status: "ok",
          reasons: []
        });
        assert.deepEqual(dynamicQueueBody.lifecycleAuthority, {
          kind: "owning_agent_run_job_projection",
          itemLifecycleKind: "owning_agent_run_job",
          storageAuthority: "platform_agent_jobs_payload",
          queueRows: "rebuildable_projection",
          terminalRows: "terminal_evidence_row_storage",
          terminalAuthority: "owning_agent_run_job",
          independentLifecycle: false
        });
        assert.deepEqual(
          dynamicQueueBody.items.map((item) => ({
            jobId: item.jobId,
            nodeId: item.nodeId,
            executable: item.executable
          })),
          [
            {
              jobId: "job-one",
              nodeId: "agent-plan:model:turn:1",
              executable: true
            }
          ]
        );
        assert.deepEqual(
          dynamicQueueBody.terminalEvidence?.map((item) => ({
            ownerJobId: item.ownerJobId,
            nodeId: item.nodeId,
            status: item.status,
            storage: item.storage,
            terminalAuthority: item.terminalAuthority
          })),
          [
            {
              ownerJobId: "job-terminal",
              nodeId: "agent-plan:tools:turn:1",
              status: "completed",
              storage: "platform_agent_runtime_dynamic_nodes",
              terminalAuthority: "owning_agent_run_job"
            }
          ]
        );
        assert.deepEqual(dynamicQueueBody.terminalEvidenceSummary, {
          status: "info",
          reasons: ["completed_terminal_evidence"],
          terminalEvidenceItems: 1,
          ownerJobs: 1,
          completedItems: 1,
          failedItems: 0,
          canceledItems: 0,
          modelTurnItems: 0,
          toolBatchItems: 1,
          toolCallItems: 0,
          newestUpdatedAt: "2026-05-31T00:01:00.000Z"
        });

        const terminalArtifact = await request(
          "/api/agents/runtime-dynamic-node-queue/artifacts/agent-run-dynamic-node%3Ajob-terminal%3Aagent-plan%3Atools%3Aturn%3A1?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(terminalArtifact.status, 200);
        assert.equal(terminalArtifact.body.kind, "agent_runtime_dynamic_node_artifact_body");
        assert.equal(terminalArtifact.body.queueItemId, "agent-run-dynamic-node:job-terminal:agent-plan:tools:turn:1");
        assert.equal(terminalArtifact.body.source, "terminal_evidence");
        assert.equal(terminalArtifact.body.bodyKind, "inline_body");
        assert.deepEqual(terminalArtifact.body.artifactBody, dynamicQueueBody.terminalEvidence?.[0]);

        const artifactRef = await request(
          "/api/agents/runtime-dynamic-node-queue/artifacts/external-ref%3A1?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&artifactUri=artifact%3A%2F%2Fagent-runs%2Fjob-terminal%2Fexternal.json"
        );
        assert.equal(artifactRef.status, 200);
        assert.equal(artifactRef.body.kind, "agent_runtime_dynamic_node_artifact_body");
        assert.equal(artifactRef.body.queueItemId, "external-ref:1");
        assert.equal(artifactRef.body.source, "artifact_ref");
        assert.equal(artifactRef.body.bodyKind, "artifact_ref");
        assert.equal(artifactRef.body.artifactBody, undefined);
        assert.deepEqual(artifactRef.body.artifactRef, {
          artifactUri: "artifact://agent-runs/job-terminal/external.json",
          queueItemId: "external-ref:1",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        });

        const detail = await request(
          "/api/agents/agent-one/jobs/job-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(detail.status, 200);
        assert.equal(detail.body.kind, "agent_job");
        assert.equal((detail.body.job as PlatformAgentJobRecord).jobId, "job-one");
        assert.deepEqual(detail.body.resumeRecovery, {
          safety: {
            status: "warning",
            reasons: ["cursor_missing"]
          },
          recommendedAction: "refresh_progress"
        });

        const progress = await request(
          "/api/agents/agent-one/jobs/job-one/progress?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(progress.status, 200);
        assert.equal(progress.body.kind, "agent_job_progress");
        assert.equal(progress.body.jobId, "job-one");
        assert.equal(progress.body.status, "queued");
        const progressBody = progress.body as {
          progress?: PlatformAgentJobRecord["progress"];
          cursor?: {
            firstEventId?: string;
            lastEventId?: string;
            eventCount?: number;
            eventHistoryLimit?: number;
            eventHistoryCapped?: boolean;
            replayGap?: boolean;
          };
        };
        assert.equal(progressBody.progress?.events?.[0]?.stage, "queued");
        assert.equal(progressBody.cursor?.firstEventId, "event-one");
        assert.equal(progressBody.cursor?.lastEventId, "event-one");
        assert.equal(progressBody.cursor?.eventCount, 1);
        assert.equal(progressBody.cursor?.eventHistoryLimit, 100);
        assert.equal(progressBody.cursor?.eventHistoryCapped, false);
        assert.equal(progressBody.cursor?.replayGap, undefined);
        assert.deepEqual(progress.body.resumeRecovery, {
          safety: {
            status: "ok",
            reasons: []
          },
          recommendedAction: "continue_from_cursor"
        });

        const deltaProgress = await request(
          "/api/agents/agent-one/jobs/job-one/progress?eventsOnly=1&afterEventId=event-one&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(deltaProgress.status, 200);
        assert.equal(deltaProgress.body.kind, "agent_job_progress");
        assert.equal(
          (
            deltaProgress.body.cursor as {
              afterEventIdFound?: boolean;
              replayGap?: boolean;
            }
          ).afterEventIdFound,
          true
        );
        assert.equal(
          (
            deltaProgress.body.cursor as {
              afterEventIdFound?: boolean;
              replayGap?: boolean;
            }
          ).replayGap,
          false
        );
        assert.deepEqual(deltaProgress.body.events, []);
        assert.equal("progress" in deltaProgress.body, false);

        const stream = await rawRequest(
          "/api/agents/agent-one/jobs/job-one/progress/stream?once=1&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(stream.status, 200);
        assert.match(stream.headers.get("content-type") ?? "", /text\/event-stream/);
        assert.match(stream.body, /event: progress/);
        assert.match(stream.body, /"jobId":"job-one"/);
        assert.match(stream.body, /"stage":"queued"/);
        assert.match(stream.body, /"lastEventId":"event-one"/);
        assert.match(stream.body, /"eventHistoryLimit":100/);
        assert.match(stream.body, /"resumeRecovery":/);
        assert.match(stream.body, /"recommendedAction":"continue_from_cursor"/);

        const resumedStream = await rawRequest(
          "/api/agents/agent-one/jobs/job-one/progress/stream?once=1&afterEventId=event-one&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(resumedStream.status, 200);
        assert.match(resumedStream.body, /event: heartbeat/);
        assert.match(resumedStream.body, /"afterEventId":"event-one"/);
        assert.match(resumedStream.body, /"afterEventIdFound":true/);
        assert.match(resumedStream.body, /"replayGap":false/);
        assert.doesNotMatch(resumedStream.body, /"eventId":"event-one"/);

        const missingCursorStream = await rawRequest(
          "/api/agents/agent-one/jobs/job-one/progress/stream?once=1&afterEventId=missing-event&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(missingCursorStream.status, 200);
        assert.match(missingCursorStream.body, /event: progress/);
        assert.match(missingCursorStream.body, /"afterEventId":"missing-event"/);
        assert.match(missingCursorStream.body, /"afterEventIdFound":false/);
        assert.match(missingCursorStream.body, /"replayGap":false/);

        const runnerHandoff = await request(
          "/api/agents/agent-one/jobs/job-one/runner-handoff?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              actor: "spoofed-user",
              runnerHandoff: {
                source: "runner",
                executionPacket: {
                  schema: "agent-studio.progress-action-execution.v1",
                  intent: {
                    transport: "http_get",
                    targetPath: "/api/agents/agent-one/jobs/job-one/progress?projectId=project-one"
                  }
                },
                auditPacket: {
                  schema: "agent-studio.progress-action-runner-audit.v1",
                  plan: { kind: "http_request" },
                  runnable: true
                },
                resultPacket: {
                  schema: "agent-studio.progress-action-runner-result.v1",
                  outcome: {
                    status: "completed",
                    planKind: "http_request"
                  }
                },
                followUpPacket: {
                  schema: "agent-studio.progress-action-runner-follow-up.v1",
                  followUp: {
                    action: "refresh_snapshot",
                    transport: "http_get",
                    targetPath: "/api/agents/agent-one/jobs/job-one/progress?projectId=project-one"
                  }
                }
              }
            }
          }
        );
        assert.equal(runnerHandoff.status, 200);
        assert.equal(runnerHandoff.body.kind, "agent_job");
        assert.equal((runnerHandoff.body.job as PlatformAgentJobRecord).progress?.runnerHandoff?.source, "runner");
        assert.deepEqual(capturedRunnerHandoff, {
          actor: "member_user",
          credentialActor: {
            userId: "member_user",
            username: "member-user",
            displayName: "Session User",
            organizationId: "org-agent-jobs",
            spaceId: "space-agent-jobs"
          },
          runnerHandoff: {
            source: "runner",
            executionPacket: {
              schema: "agent-studio.progress-action-execution.v1",
              intent: {
                transport: "http_get",
                targetPath: "/api/agents/agent-one/jobs/job-one/progress?projectId=project-one"
              }
            },
            auditPacket: {
              schema: "agent-studio.progress-action-runner-audit.v1",
              plan: { kind: "http_request" },
              runnable: true
            },
            resultPacket: {
              schema: "agent-studio.progress-action-runner-result.v1",
              outcome: {
                status: "completed",
                planKind: "http_request"
              }
            },
            followUpPacket: {
              schema: "agent-studio.progress-action-runner-follow-up.v1",
              followUp: {
                action: "refresh_snapshot",
                transport: "http_get",
                targetPath: "/api/agents/agent-one/jobs/job-one/progress?projectId=project-one"
              }
            }
          },
          organizationId: "org-agent-jobs",
          spaceId: "space-agent-jobs",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent"
          },
          actorPermissions: ["agent.run"]
        });

        const tamperedRunnerHandoff = await request(
          "/api/agents/agent-one/jobs/job-one/runner-handoff?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              runnerHandoff: {
                source: "runner",
                executionPacket: {
                  schema: "agent-studio.progress-action-execution.v1",
                  intent: {
                    transport: "http_get",
                    targetPath: "/api/agents/agent-one/jobs/job-one/progress?projectId=project-one"
                  }
                },
                resultPacket: {
                  schema: "agent-studio.progress-action-runner-result.v1",
                  auditPacket: {
                    schema: "agent-studio.progress-action-runner-audit.v1",
                    executionPacket: {
                      schema: "agent-studio.progress-action-execution.v1",
                      intent: {
                        transport: "http_get",
                        targetPath: "/api/agents/agent-one/jobs/other-job/progress?projectId=project-one"
                      }
                    },
                    plan: { kind: "http_request" },
                    runnable: true
                  },
                  outcome: {
                    status: "completed",
                    planKind: "http_request"
                  }
                }
              }
            }
          }
        );
        assert.equal(tamperedRunnerHandoff.status, 400);
        assert.match(String(tamperedRunnerHandoff.body.error), /agent runner handoff evidence is invalid/);

        const cancel = await request(
          "/api/agents/agent-one/jobs/job-one/cancel?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              reason: "no longer needed"
            }
          }
        );
        assert.equal(cancel.status, 200);
        assert.equal((cancel.body.job as PlatformAgentJobRecord).status, "canceled");
        assert.deepEqual(capturedCancel, {
          reason: "no longer needed",
          actor: "member_user",
          credentialActor: {
            userId: "member_user",
            username: "member-user",
            displayName: "Session User",
            organizationId: "org-agent-jobs",
            spaceId: "space-agent-jobs"
          },
          organizationId: "org-agent-jobs",
          spaceId: "space-agent-jobs",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent"
          },
          actorPermissions: ["agent.run"]
        });
      },
      authService("member_user", "member-user", {
        organizationId: "org-agent-jobs",
        defaultSpaceId: "space-agent-jobs",
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projectService("member", "member_user")
    );
  });

  it("resolves reference-only runtime dynamic node artifacts through the route resolver", async () => {
    const resolvedCalls: Array<{
      artifactRef: PlatformAgentRuntimeDynamicNodeArtifactRef;
      filters: {
        projectId?: string;
        resourceId?: string;
        resourceType?: string;
      };
    }> = [];

    await withAgentApi(
      agentService(),
      async ({ request }) => {
        const artifact = await request(
          "/api/agents/runtime-dynamic-node-queue/artifacts/external-ref%3A2?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&artifactUri=artifact%3A%2F%2Fagent-runs%2Fjob-terminal%2Fresolved.json"
        );

        assert.equal(artifact.status, 200);
        assert.equal(artifact.body.kind, "agent_runtime_dynamic_node_artifact_body");
        assert.equal(artifact.body.queueItemId, "external-ref:2");
        assert.equal(artifact.body.source, "artifact_store");
        assert.equal(artifact.body.bodyKind, "resolved_artifact");
        assert.deepEqual(artifact.body.artifactBody, {
          artifactUri: "artifact://agent-runs/job-terminal/resolved.json",
          body: {
            ok: true,
            source: "test-artifact-store"
          }
        });
        assert.deepEqual(artifact.body.artifactRef, {
          artifactUri: "artifact://agent-runs/job-terminal/resolved.json",
          queueItemId: "external-ref:2",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        });

        const unresolved = await request(
          "/api/agents/runtime-dynamic-node-queue/artifacts/external-ref%3A3?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&artifactUri=artifact%3A%2F%2Fagent-runs%2Fjob-terminal%2Funresolved.json"
        );
        assert.equal(unresolved.status, 200);
        assert.equal(unresolved.body.source, "artifact_ref");
        assert.equal(unresolved.body.bodyKind, "artifact_ref");
        assert.equal(unresolved.body.artifactBody, undefined);
        assert.deepEqual(unresolved.body.artifactRef, {
          artifactUri: "artifact://agent-runs/job-terminal/unresolved.json",
          queueItemId: "external-ref:3",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        });
      },
      undefined,
      undefined,
      {
        agentArtifactBodyResolver: (artifactRef, filters) => {
          resolvedCalls.push({
            artifactRef,
            filters: {
              projectId: filters.projectId,
              resourceId: filters.resourceId,
              resourceType: filters.resourceType
            }
          });
          if (artifactRef.artifactUri.endsWith("/unresolved.json")) return undefined;
          return {
            artifactUri: artifactRef.artifactUri,
            body: {
              ok: true,
              source: "test-artifact-store"
            }
          };
        }
      }
    );

    assert.deepEqual(resolvedCalls, [
      {
        artifactRef: {
          artifactUri: "artifact://agent-runs/job-terminal/resolved.json",
          queueItemId: "external-ref:2",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        },
        filters: {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        }
      },
      {
        artifactRef: {
          artifactUri: "artifact://agent-runs/job-terminal/unresolved.json",
          queueItemId: "external-ref:3",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        },
        filters: {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        }
      }
    ]);
  });

  it("resolves project resource file artifact refs through the default artifact store adapter", async () => {
    const readCalls: Array<{
      projectId: string;
      resourceId: string;
      fileId: string;
      actor?: string;
    }> = [];
    const file = {
      projectId: "project-one",
      resourceId: "resource-one",
      fileId: "artifact-file",
      fileName: "resolved-artifact.json",
      mimeType: "application/json",
      sizeBytes: 11,
      sha256: "sha256-resolved",
      createdAt: "2026-06-05T00:00:00.000Z",
      createdBy: "route-viewer"
    };
    const projects: PlatformProjectService = {
      ...projectService("viewer", "route-viewer"),
      readResourceFile: async (projectId, resourceId, fileId, options = {}) => {
        readCalls.push({
          projectId,
          resourceId,
          fileId,
          actor: options.actor
        });
        return {
          file,
          content: Buffer.from('{"ok":true}', "utf8")
        };
      }
    };

    await withAgentApi(
      agentService(),
      async ({ request }) => {
        const artifactUri = encodeURIComponent("project-resource-file://project-one/resource-one/artifact-file");
        const artifact = await request(
          `/api/agents/runtime-dynamic-node-queue/artifacts/external-ref%3A4?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&artifactUri=${artifactUri}`
        );

        assert.equal(artifact.status, 200);
        assert.equal(artifact.body.source, "artifact_store");
        assert.equal(artifact.body.bodyKind, "resolved_artifact");
        assert.deepEqual(artifact.body.artifactBody, {
          storage: "project_resource_file",
          artifactUri: "project-resource-file://project-one/resource-one/artifact-file",
          file,
          contentEncoding: "base64",
          contentBase64: Buffer.from('{"ok":true}', "utf8").toString("base64")
        });

        const mismatchedArtifactUri = encodeURIComponent(
          "project-resource-file://project-one/resource-two/artifact-file"
        );
        const mismatch = await request(
          `/api/agents/runtime-dynamic-node-queue/artifacts/external-ref%3A5?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&artifactUri=${mismatchedArtifactUri}`
        );
        assert.equal(mismatch.status, 409);
        assert.equal(mismatch.body.error, "agent artifact project resource scope mismatch");
      },
      undefined,
      projects
    );

    assert.deepEqual(readCalls, [
      {
        projectId: "project-one",
        resourceId: "resource-one",
        fileId: "artifact-file",
        actor: "route-viewer"
      }
    ]);
  });

  it("marks job progress cursors with replay gaps after retained event history is capped", async () => {
    const draft = agentDraft();
    const cappedJob = agentJobWithEventHistory(draft, "capped-job", 100);
    const service: PlatformAgentStudioService = {
      ...agentService(),
      getJob: async (_agentId, jobId) => (jobId === cappedJob.jobId ? cappedJob : null)
    };

    await withAgentApi(
      service,
      async ({ request, rawRequest }) => {
        const progress = await request(
          "/api/agents/agent-one/jobs/capped-job/progress?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(progress.status, 200);
        const cursor = (
          progress.body as {
            cursor?: {
              firstEventId?: string;
              lastEventId?: string;
              eventCount?: number;
              eventHistoryCapped?: boolean;
            };
          }
        ).cursor;
        assert.equal(cursor?.firstEventId, "event-001");
        assert.equal(cursor?.lastEventId, "event-100");
        assert.equal(cursor?.eventCount, 100);
        assert.equal(cursor?.eventHistoryCapped, true);

        const continuousDelta = await request(
          "/api/agents/agent-one/jobs/capped-job/progress?eventsOnly=1&afterEventId=event-050&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(continuousDelta.status, 200);
        assert.equal(continuousDelta.body.kind, "agent_job_progress");
        assert.equal("progress" in continuousDelta.body, false);
        assert.equal(continuousDelta.body.snapshotRequired, undefined);
        assert.equal((continuousDelta.body.events as Array<{ eventId: string }>)[0]?.eventId, "event-051");
        assert.equal((continuousDelta.body.events as Array<{ eventId: string }>).at(-1)?.eventId, "event-100");
        assert.equal((continuousDelta.body.events as unknown[]).length, 50);

        const replayGapProgress = await request(
          "/api/agents/agent-one/jobs/capped-job/progress?eventsOnly=1&afterEventId=event-000&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(replayGapProgress.status, 200);
        assert.equal(replayGapProgress.body.kind, "agent_job_progress");
        assert.equal(replayGapProgress.body.snapshotRequired, true);
        assert.notEqual(replayGapProgress.body.progress, undefined);
        assert.equal((replayGapProgress.body.cursor as { replayGap?: boolean }).replayGap, true);
        assert.equal((replayGapProgress.body.events as Array<{ eventId: string }>)[0]?.eventId, "event-001");

        const stream = await rawRequest(
          "/api/agents/agent-one/jobs/capped-job/progress/stream?once=1&afterEventId=event-000&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(stream.status, 200);
        assert.match(stream.body, /"firstEventId":"event-001"/);
        assert.match(stream.body, /"lastEventId":"event-100"/);
        assert.match(stream.body, /"eventHistoryCapped":true/);
        assert.match(stream.body, /"afterEventId":"event-000"/);
        assert.match(stream.body, /"afterEventIdFound":false/);
        assert.match(stream.body, /"replayGap":true/);
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("exposes runner handoff integrity on scoped job detail, progress, and lists", async () => {
    const draft = agentDraft();
    const validJob = agentJobWithRunnerHandoff(draft, "runner-valid-job", false);
    const invalidJob = agentJobWithRunnerHandoff(draft, "runner-invalid-job", true);
    const recoveryMismatchJob = {
      ...agentJobWithRunnerHandoff(draft, "runner-recovery-mismatch-job", false),
      progress: {
        ...agentJobWithRunnerHandoff(draft, "runner-recovery-mismatch-job", false).progress!,
        contextCompaction: {
          version: 1,
          status: "compacted" as const,
          updatedAt: "2026-05-31T00:00:00.000Z",
          sourceEventCount: 12,
          retainedEventCount: 4,
          budget: {
            maxEvents: 10,
            maxEvidenceRefs: 5
          }
        }
      }
    };
    const service: PlatformAgentStudioService = {
      ...agentService(),
      getJob: async (_agentId, jobId) => {
        if (jobId === validJob.jobId) return validJob;
        if (jobId === invalidJob.jobId) return invalidJob;
        if (jobId === recoveryMismatchJob.jobId) return recoveryMismatchJob;
        return null;
      },
      listJobs: async (): Promise<PlatformAgentJobsResponse> => ({
        ok: true,
        kind: "agent_jobs",
        generatedAt: "2026-05-31T00:00:00.000Z",
        agentId: draft.agentId,
        total: 3,
        jobs: [validJob, invalidJob, recoveryMismatchJob]
      })
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const detail = await request(
          "/api/agents/agent-one/jobs/runner-valid-job?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(detail.status, 200);
        assert.deepEqual(detail.body.runnerHandoffIntegrity, {
          present: true,
          status: "valid",
          source: "runner",
          packetSchemas: [
            "agent-studio.progress-action-execution.v1",
            "agent-studio.progress-action-runner-audit.v1",
            "agent-studio.progress-action-runner-result.v1",
            "agent-studio.progress-action-runner-follow-up.v1"
          ],
          errors: []
        });

        const progress = await request(
          "/api/agents/agent-one/jobs/runner-invalid-job/progress?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(progress.status, 200);
        assert.deepEqual(progress.body.runnerHandoffIntegrity, {
          present: true,
          status: "invalid",
          source: "runner",
          packetSchemas: [
            "agent-studio.progress-action-execution.v1",
            "agent-studio.progress-action-runner-audit.v1",
            "agent-studio.progress-action-runner-result.v1",
            "agent-studio.progress-action-runner-follow-up.v1"
          ],
          errors: [
            "invalid_result_packet",
            "result_audit_mismatch",
            "invalid_follow_up_packet",
            "follow_up_result_mismatch"
          ]
        });

        const recoveryMismatch = await request(
          "/api/agents/agent-one/jobs/runner-recovery-mismatch-job/progress?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(recoveryMismatch.status, 200);
        assert.equal(
          recoveryMismatch.body.resumeRecovery && typeof recoveryMismatch.body.resumeRecovery === "object"
            ? (
                recoveryMismatch.body.resumeRecovery as {
                  recommendedAction?: string;
                }
              ).recommendedAction
            : undefined,
          "inspect_payload"
        );
        assert.deepEqual(recoveryMismatch.body.runnerHandoffIntegrity, {
          present: true,
          status: "invalid",
          source: "runner",
          packetSchemas: [
            "agent-studio.progress-action-execution.v1",
            "agent-studio.progress-action-runner-audit.v1",
            "agent-studio.progress-action-runner-result.v1",
            "agent-studio.progress-action-runner-follow-up.v1"
          ],
          errors: ["follow_up_resume_recovery_mismatch"]
        });

        const list = await request(
          "/api/agents/agent-one/jobs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(list.status, 200);
        const integrity = list.body.runnerHandoffIntegrity as Record<string, { status?: string; errors?: string[] }>;
        assert.equal(integrity["runner-valid-job"]?.status, "valid");
        assert.equal(integrity["runner-invalid-job"]?.status, "invalid");
        assert.deepEqual(integrity["runner-invalid-job"]?.errors, [
          "invalid_result_packet",
          "result_audit_mismatch",
          "invalid_follow_up_packet",
          "follow_up_result_mismatch"
        ]);
        assert.equal(integrity["runner-recovery-mismatch-job"]?.status, "invalid");
        assert.deepEqual(integrity["runner-recovery-mismatch-job"]?.errors, ["follow_up_resume_recovery_mismatch"]);
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("exposes runtime continuation dispatch snapshots on scoped job progress", async () => {
    const draft = agentDraft();
    const continuationJob = agentJobWithRuntimeContinuation(draft, "continuation-job");
    const service: PlatformAgentStudioService = {
      ...agentService(),
      getJob: async (_agentId, jobId) => (jobId === continuationJob.jobId ? continuationJob : null),
      listJobs: async (): Promise<PlatformAgentJobsResponse> => ({
        ok: true,
        kind: "agent_jobs",
        generatedAt: "2026-05-31T00:00:00.000Z",
        agentId: draft.agentId,
        total: 1,
        jobs: [continuationJob]
      })
    };

    await withAgentApi(
      service,
      async ({ request, rawRequest }) => {
        const detail = await request(
          "/api/agents/agent-one/jobs/continuation-job?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(detail.status, 200);
        assert.deepEqual(detail.body.contextCompactionReadiness, {
          present: true,
          usable: false,
          modelRenderable: false,
          storeBacked: false,
          referenceOnly: false,
          reason: "not_compacted"
        });
        assert.equal(
          (detail.body.runtimeContinuation as { resumeNodeId?: string }).resumeNodeId,
          "agent-plan:tools:turn:1"
        );
        assert.deepEqual(detail.body.runtimeContinuationExecution, {
          consumed: true,
          dispatchKind: "tool_batch"
        });
        assert.deepEqual((detail.body.runtimeDynamicSubplan as { latestMerge?: unknown }).latestMerge, {
          eventId: "event-runtime-subplan",
          createdAt: "2026-05-31T00:00:00.000Z",
          runtimeSubplanDynamicNodeIds: ["agent-plan:model:turn:1", "agent-plan:tools:turn:1"],
          currentNodeId: "agent-plan:tools:turn:1",
          runnableDynamicNodeIds: ["agent-plan:tools:turn:1"],
          readyDynamicNodeIds: ["agent-plan:tools:turn:1"],
          waitingDynamicNodeIds: [],
          blockedDynamicNodeIds: [],
          runningDynamicNodeIds: []
        });
        assert.deepEqual(detail.body.runtimeDynamicNodeQueueItems, [
          {
            queueItemId: "agent-run-dynamic-node:continuation-job:agent-plan:tools:turn:1",
            lifecycle: {
              kind: "owning_agent_run_job",
              ownerJobId: "continuation-job",
              storage: "platform_agent_jobs_payload"
            },
            jobId: "continuation-job",
            agentId: "agent-one",
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent",
            priority: 50,
            queuedAt: "2026-05-31T00:00:00.000Z",
            nodeId: "agent-plan:tools:turn:1",
            kind: "tool_batch",
            reason: "worker_consumable",
            executable: true,
            claimed: false,
            standaloneExecution: {
              eligible: true,
              reason: "tool_batch_checkpoint_ready"
            },
            workItem: {
              kind: "tool_batch",
              nodeId: "agent-plan:tools:turn:1",
              source: "durable_dynamic_subplan"
            }
          }
        ]);

        const list = await request(
          "/api/agents/agent-one/jobs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(list.status, 200);
        assert.deepEqual(list.body.diagnostics, {
          status: "active",
          reasons: ["active_jobs", "runtime_continuations", "runtime_dynamic_subplans"],
          totalJobs: 1,
          queuedJobs: 1,
          runningJobs: 0,
          terminalJobs: 0,
          compactionPackets: 1,
          usableCompactionPackets: 0,
          referenceOnlyCompactionPackets: 0,
          nonRenderableCompactionPackets: 1,
          runtimeContinuationJobs: 1,
          consumedRuntimeContinuationJobs: 1,
          dynamicSubplanJobs: 1,
          dynamicQueueItems: 1,
          executableDynamicQueueItems: 1,
          claimedDynamicQueueItems: 0,
          payloadMissingDynamicQueueItems: 0
        });
        assert.deepEqual((list.body.contextCompactionReadiness as Record<string, unknown>)["continuation-job"], {
          present: true,
          usable: false,
          modelRenderable: false,
          storeBacked: false,
          referenceOnly: false,
          reason: "not_compacted"
        });
        assert.equal(
          (
            (list.body.runtimeContinuations as Record<string, unknown>)["continuation-job"] as {
              resumeNodeStatus?: string;
            }
          ).resumeNodeStatus,
          "runnable"
        );
        assert.deepEqual((list.body.runtimeContinuationExecutions as Record<string, unknown>)["continuation-job"], {
          consumed: true,
          dispatchKind: "tool_batch"
        });
        assert.deepEqual(
          (list.body.runtimeDynamicSubplans as Record<string, { runnableNodeIds?: string[] }>)["continuation-job"]
            ?.runnableNodeIds,
          ["agent-plan:tools:turn:1"]
        );
        assert.deepEqual(
          (
            list.body.runtimeDynamicNodeQueueItems as Array<{
              jobId: string;
              nodeId: string;
              executable: boolean;
            }>
          ).map((item) => ({
            jobId: item.jobId,
            nodeId: item.nodeId,
            executable: item.executable
          })),
          [
            {
              jobId: "continuation-job",
              nodeId: "agent-plan:tools:turn:1",
              executable: true
            }
          ]
        );

        const response = await request(
          "/api/agents/agent-one/jobs/continuation-job/progress?eventsOnly=1&afterEventId=event-one&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );

        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "agent_job_progress");
        assert.equal("progress" in response.body, false);
        assert.deepEqual(response.body.contextCompactionReadiness, {
          present: true,
          usable: false,
          modelRenderable: false,
          storeBacked: false,
          referenceOnly: false,
          reason: "not_compacted"
        });
        assert.deepEqual(response.body.runtimeContinuationExecution, {
          consumed: true,
          dispatchKind: "tool_batch"
        });
        assert.deepEqual((response.body.runtimeDynamicSubplan as { dynamicNodeIds?: string[] }).dynamicNodeIds, [
          "agent-plan:model:turn:1",
          "agent-plan:tools:turn:1"
        ]);
        assert.deepEqual(
          (
            response.body.runtimeDynamicSubplan as {
              completedNodeIds?: string[];
            }
          ).completedNodeIds,
          ["agent-plan:model:turn:1"]
        );
        assert.deepEqual(
          (
            response.body.runtimeDynamicSubplan as {
              schedulerCandidate?: unknown;
            }
          ).schedulerCandidate,
          {
            executable: true,
            reason: "worker_consumable",
            runnableNodeIds: ["agent-plan:tools:turn:1"],
            workItems: [
              {
                kind: "tool_batch",
                nodeId: "agent-plan:tools:turn:1",
                source: "durable_dynamic_subplan"
              }
            ],
            executableWorkItems: [
              {
                kind: "tool_batch",
                nodeId: "agent-plan:tools:turn:1",
                source: "durable_dynamic_subplan"
              }
            ]
          }
        );
        assert.deepEqual(
          (
            response.body.runtimeDynamicNodeQueueItems as Array<{
              nodeId: string;
              kind: string;
              executable: boolean;
              claimed: boolean;
            }>
          ).map((item) => ({
            nodeId: item.nodeId,
            kind: item.kind,
            executable: item.executable,
            claimed: item.claimed
          })),
          [
            {
              nodeId: "agent-plan:tools:turn:1",
              kind: "tool_batch",
              executable: true,
              claimed: false
            }
          ]
        );
        assert.deepEqual(response.body.runtimeContinuation, {
          resumeNodeId: "agent-plan:tools:turn:1",
          resumeNodeStatus: "runnable",
          runnableNodeIds: ["agent-plan:tools:turn:1"],
          runningNodeIds: [],
          waitingNodeIds: [],
          blockedNodeIds: [],
          dispatch: {
            kind: "tool_batch",
            nodeId: "agent-plan:tools:turn:1",
            turn: 1,
            status: "ready",
            toolCallCount: 1
          },
          runnableDispatches: [
            {
              kind: "tool_batch",
              nodeId: "agent-plan:tools:turn:1",
              turn: 1,
              status: "ready",
              toolCallCount: 1
            }
          ],
          schedulerCandidate: {
            executable: true,
            reason: "dispatch_executable",
            dispatch: {
              kind: "tool_batch",
              nodeId: "agent-plan:tools:turn:1",
              turn: 1,
              status: "ready",
              toolCallCount: 1
            },
            executableDispatches: [
              {
                kind: "tool_batch",
                nodeId: "agent-plan:tools:turn:1",
                turn: 1,
                status: "ready",
                toolCallCount: 1
              }
            ],
            workItems: [
              {
                kind: "tool_batch",
                nodeId: "agent-plan:tools:turn:1",
                turn: 1,
                toolCallCount: 1,
                source: "dispatch"
              }
            ]
          }
        });

        const stream = await rawRequest(
          "/api/agents/agent-one/jobs/continuation-job/progress/stream?once=1&afterEventId=event-one&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(stream.status, 200);
        assert.match(stream.body, /event: heartbeat/);
        assert.match(stream.body, /"contextCompactionReadiness":/);
        assert.match(stream.body, /"reason":"not_compacted"/);
        assert.match(stream.body, /"runtimeContinuation":/);
        assert.match(stream.body, /"runtimeContinuationExecution":/);
        assert.match(stream.body, /"runtimeDynamicSubplan":/);
        assert.match(stream.body, /"runtimeDynamicNodeQueueItems":/);
        assert.match(stream.body, /"runtimeSubplanDynamicNodeIds":/);
        assert.match(stream.body, /"worker_consumable"/);
        assert.match(stream.body, /"resumeNodeId":"agent-plan:tools:turn:1"/);
        assert.match(stream.body, /"kind":"tool_batch"/);
        assert.match(stream.body, /"status":"ready"/);
        assert.match(stream.body, /"schedulerCandidate":/);
        assert.match(stream.body, /"executable":true/);
        assert.match(stream.body, /"workItems":/);
        assert.match(stream.body, /"dispatchKind":"tool_batch"/);
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("summarizes jobs list diagnostics for reference-only compaction packets", async () => {
    const draft = agentDraft();
    const baseJob = agentJob(draft, "reference-only-job");
    assert.ok(baseJob.progress);
    const compactedJob = {
      ...baseJob,
      progress: {
        ...baseJob.progress,
        contextCompaction: {
          version: 1,
          status: "compacted" as const,
          updatedAt: "2026-05-31T00:02:00.000Z",
          storeRef: {
            kind: "persistence_value" as const,
            key: "context-compaction:reference-only-job",
            updatedAt: "2026-05-31T00:02:00.000Z"
          },
          sourceEventCount: 80,
          retainedEventCount: 5,
          budget: {
            maxEvents: 20,
            maxEvidenceRefs: 40
          }
        }
      }
    };
    const service: PlatformAgentStudioService = {
      ...agentService(),
      listJobs: async (): Promise<PlatformAgentJobsResponse> => ({
        ok: true,
        kind: "agent_jobs",
        generatedAt: "2026-05-31T00:00:00.000Z",
        agentId: draft.agentId,
        total: 1,
        jobs: [compactedJob]
      })
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const list = await request(
          "/api/agents/agent-one/jobs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );

        assert.equal(list.status, 200);
        assert.deepEqual(list.body.diagnostics, {
          status: "warning",
          reasons: ["active_jobs", "reference_only_compaction_packets"],
          totalJobs: 1,
          queuedJobs: 1,
          runningJobs: 0,
          terminalJobs: 0,
          compactionPackets: 1,
          usableCompactionPackets: 0,
          referenceOnlyCompactionPackets: 1,
          nonRenderableCompactionPackets: 1,
          runtimeContinuationJobs: 0,
          consumedRuntimeContinuationJobs: 0,
          dynamicSubplanJobs: 0,
          dynamicQueueItems: 0,
          executableDynamicQueueItems: 0,
          claimedDynamicQueueItems: 0,
          payloadMissingDynamicQueueItems: 0
        });
        assert.equal(
          (list.body.contextCompactionReadiness as Record<string, { reason?: string }>)["reference-only-job"]?.reason,
          "reference_only_store"
        );
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("summarizes jobs list diagnostics for invalid compaction packets", async () => {
    const draft = agentDraft();
    const baseJob = agentJob(draft, "invalid-compaction-job");
    assert.ok(baseJob.progress);
    const invalidJob = {
      ...baseJob,
      progress: {
        ...baseJob.progress,
        contextCompaction: {
          version: 1,
          status: "compacted" as const,
          updatedAt: "2026-05-31T00:02:00.000Z",
          sourceEventCount: 80,
          retainedEventCount: 5,
          budget: {
            maxEvents: 20,
            maxEvidenceRefs: 40
          }
        }
      }
    };
    const service: PlatformAgentStudioService = {
      ...agentService(),
      listJobs: async (): Promise<PlatformAgentJobsResponse> => ({
        ok: true,
        kind: "agent_jobs",
        generatedAt: "2026-05-31T00:00:00.000Z",
        agentId: draft.agentId,
        total: 1,
        jobs: [invalidJob]
      })
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const list = await request(
          "/api/agents/agent-one/jobs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );

        assert.equal(list.status, 200);
        assert.deepEqual(list.body.diagnostics, {
          status: "critical",
          reasons: ["active_jobs", "invalid_compaction_packets"],
          totalJobs: 1,
          queuedJobs: 1,
          runningJobs: 0,
          terminalJobs: 0,
          compactionPackets: 1,
          usableCompactionPackets: 0,
          referenceOnlyCompactionPackets: 0,
          nonRenderableCompactionPackets: 1,
          runtimeContinuationJobs: 0,
          consumedRuntimeContinuationJobs: 0,
          dynamicSubplanJobs: 0,
          dynamicQueueItems: 0,
          executableDynamicQueueItems: 0,
          claimedDynamicQueueItems: 0,
          payloadMissingDynamicQueueItems: 0
        });
        assert.equal(
          (list.body.contextCompactionReadiness as Record<string, { reason?: string }>)["invalid-compaction-job"]
            ?.reason,
          "missing_summary"
        );
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("requires agent run permission before queuing published agent run jobs", async () => {
    let called = false;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      enqueueRunJob: async (_agentId, request): Promise<PlatformAgentJobResponse> => {
        called = true;
        return {
          ok: true,
          kind: "agent_job",
          generatedAt: "2026-05-31T00:00:00.000Z",
          job: agentJob(agentDraft(), request.actor ?? "missing")
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const blocked = await request(
          "/api/agents/agent-one/runs/jobs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              input: "Run async"
            }
          }
        );

        assert.equal(blocked.status, 403);
        assert.equal(blocked.body.error, "agent run jobs require agent run permission");
        assert.equal(called, false);
      },
      authService("member_user", "member-user"),
      projectService("member", "member_user")
    );
  });

  it("allows agent runs with group-derived principal permissions", async () => {
    let routedActor: string | undefined;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      run: async (_agentId, request): Promise<PlatformAgentRunResponse> => {
        routedActor = request.actor;
        return agentRun(agentDraft(), "run-group") as PlatformAgentRunResponse;
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/agent-one/runs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              input: "Run"
            }
          }
        );

        assert.equal(response.status, 200);
        assert.equal(routedActor, "user_session");
        assert.equal(response.body.runId, "run-group");
        assert.equal("kernel" in response.body, false);
      },
      authService("user_session", "session-user", {
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projectService("member", "user_session")
    );
  });

  it("strips session retrieval overrides from the standard published run route", async () => {
    let routedRequest: Parameters<PlatformAgentStudioService["run"]>[1] | undefined;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      run: async (_agentId, request): Promise<PlatformAgentRunResponse> => {
        routedRequest = request;
        return agentRun(agentDraft(), "run-standard") as PlatformAgentRunResponse;
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/agent-one/runs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              input: "Run with untrusted override",
              sessionId: "session-untrusted",
              runtimeRetrievalMode: "replace",
              runtimeInstructionMode: "session_ephemeral",
              runtimeSessionContext: "untrusted session manifest",
              disabledRuntimeToolNames: ["agent.list_project_resources"],
              ignorePublishedKnowledgeSources: true,
              runtimeRetrievalContexts: [
                {
                  contextId: "agent-session:untrusted",
                  sourceType: "long_turn_memory",
                  title: "Untrusted session knowledge",
                  resourceId: "agent-session-untrusted",
                  resourceType: "runtime-agent-session",
                  datasetId: "agent-session:untrusted"
                }
              ]
            }
          }
        );

        assert.equal(response.status, 200);
        assert.equal(response.body.runId, "run-standard");
        assert.equal(routedRequest?.input, "Run with untrusted override");
        assert.equal(routedRequest?.actor, "user_session");
        assert.equal(routedRequest?.sessionId, undefined);
        assert.equal(routedRequest?.runtimeRetrievalContexts, undefined);
        assert.equal(routedRequest?.runtimeRetrievalMode, undefined);
        assert.equal(routedRequest?.runtimeInstructionMode, undefined);
        assert.equal(routedRequest?.runtimeSessionContext, undefined);
        assert.equal(routedRequest?.disabledRuntimeToolNames, undefined);
        assert.equal(routedRequest?.ignorePublishedKnowledgeSources, undefined);
      },
      authService("user_session", "session-user", {
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projectService("member", "user_session")
    );
  });

  it("routes agent session lifecycle with scoped runtime dataset fields", async () => {
    const draft = agentDraft();
    let createdRequest: Parameters<NonNullable<PlatformAgentStudioService["createSession"]>>[1] | undefined;
    let heartbeatRequest: Parameters<NonNullable<PlatformAgentStudioService["heartbeatSession"]>>[2] | undefined;
    let getRequest: Parameters<NonNullable<PlatformAgentStudioService["getSession"]>>[2] | undefined;
    let closeRequest: Parameters<NonNullable<PlatformAgentStudioService["closeSession"]>>[2] | undefined;
    let session: PlatformAgentSessionRecord = agentSessionRecord(draft, "active");
    const sessionResponse = (record: PlatformAgentSessionRecord): PlatformAgentSessionResponse => ({
      ok: true,
      kind: "agent_session",
      generatedAt: record.updatedAt,
      agentId: draft.agentId,
      projectId: draft.projectId,
      resourceId: draft.resourceId,
      resourceType: draft.resourceType,
      projectBinding: draft.projectBinding,
      session: record
    });
    const service: PlatformAgentStudioService = {
      ...agentService(),
      createSession: async (_agentId, request): Promise<PlatformAgentSessionResponse> => {
        createdRequest = request;
        session = {
          ...session,
          ttlSeconds: request.ttlSeconds ?? session.ttlSeconds,
          createdBy: request.actor ?? "missing",
          updatedBy: request.actor ?? "missing"
        };
        return sessionResponse(session);
      },
      heartbeatSession: async (_agentId, _sessionId, request): Promise<PlatformAgentSessionResponse> => {
        heartbeatRequest = request;
        session = {
          ...session,
          lastHeartbeatAt: "2026-05-31T00:05:00.000Z",
          updatedAt: "2026-05-31T00:05:00.000Z",
          updatedBy: request.actor ?? "missing"
        };
        return sessionResponse(session);
      },
      getSession: async (_agentId, _sessionId, request): Promise<PlatformAgentSessionResponse> => {
        getRequest = request;
        return sessionResponse(session);
      },
      closeSession: async (_agentId, _sessionId, request): Promise<PlatformAgentSessionResponse> => {
        closeRequest = request;
        session = {
          ...session,
          status: "closing",
          deletedAt: "2026-05-31T00:06:00.000Z",
          updatedAt: "2026-05-31T00:06:00.000Z",
          updatedBy: request.actor ?? "missing"
        };
        return sessionResponse(session);
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const basePath =
          "/api/agents/agent-one/sessions?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent";
        const created = await request(basePath, {
          method: "POST",
          body: {
            ttlSeconds: 900,
            metadata: { country: "PH" }
          }
        });

        assert.equal(created.status, 201);
        assert.equal(created.body.kind, "agent_session");
        assert.equal((created.body.session as JsonObject).sessionId, "session-one");
        assert.equal((created.body.session as JsonObject).datasetId, "agent-session:session-one");
        assert.equal((created.body.session as JsonObject).knowledgeResourceType, "runtime-agent-session");
        assert.equal(createdRequest?.actor, "user_session");
        assert.equal(createdRequest?.projectId, "project-one");
        assert.equal(createdRequest?.resourceId, "resource-one");
        assert.equal(createdRequest?.resourceType, "runtime-agent");

        const detailPath =
          "/api/agents/agent-one/sessions/session-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent";
        const heartbeat = await request(
          "/api/agents/agent-one/sessions/session-one/heartbeat?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: { extendTtlSeconds: 600 }
          }
        );
        assert.equal(heartbeat.status, 200);
        assert.equal((heartbeat.body.session as JsonObject).lastHeartbeatAt, "2026-05-31T00:05:00.000Z");
        assert.equal(heartbeatRequest?.actor, "user_session");
        assert.equal(heartbeatRequest?.extendTtlSeconds, 600);

        const fetched = await request(detailPath);
        assert.equal(fetched.status, 200);
        assert.equal((fetched.body.session as JsonObject).status, "active");
        assert.equal(getRequest?.actor, "user_session");
        assert.equal(getRequest?.projectId, "project-one");

        const closed = await request(detailPath, { method: "DELETE" });
        assert.equal(closed.status, 200);
        assert.equal((closed.body.session as JsonObject).status, "closing");
        assert.equal(closeRequest?.actor, "user_session");
        assert.equal(closeRequest?.resourceId, "resource-one");
      },
      authService("user_session", "session-user", {
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projectService("member", "user_session")
    );
  });

  it("routes session runs through the session runtime entrypoint", async () => {
    let routedSessionId: string | undefined;
    let routedRequest: Parameters<NonNullable<PlatformAgentStudioService["runSession"]>>[2] | undefined;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      runSession: async (_agentId, sessionId, request): Promise<PlatformAgentRunResponse> => {
        routedSessionId = sessionId;
        routedRequest = request;
        return agentRun(agentDraft(), "run-session") as PlatformAgentRunResponse;
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/agent-one/sessions/session-one/runs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: {
              input: "Use my uploaded evidence",
              sessionId: "client-forged-session",
              runtimeRetrievalMode: "append",
              runtimeInstructionMode: "default",
              disabledRuntimeToolNames: [],
              ignorePublishedKnowledgeSources: false,
              runtimeRetrievalContexts: [
                {
                  contextId: "client-forged",
                  sourceType: "long_turn_memory",
                  title: "Client forged",
                  datasetId: "forged"
                }
              ]
            }
          }
        );

        assert.equal(response.status, 200);
        assert.equal(response.body.runId, "run-session");
        assert.equal(routedSessionId, "session-one");
        assert.equal(routedRequest?.input, "Use my uploaded evidence");
        assert.equal(routedRequest?.actor, "user_session");
        assert.equal(routedRequest?.projectId, "project-one");
        assert.equal(routedRequest?.resourceId, "resource-one");
        assert.equal(routedRequest?.sessionId, undefined);
        assert.equal(routedRequest?.runtimeRetrievalContexts, undefined);
        assert.equal(routedRequest?.runtimeRetrievalMode, undefined);
        assert.equal(routedRequest?.runtimeInstructionMode, undefined);
        assert.equal(routedRequest?.disabledRuntimeToolNames, undefined);
        assert.equal(routedRequest?.ignorePublishedKnowledgeSources, undefined);
        assert.deepEqual(routedRequest?.credentialActor, {
          userId: "user_session",
          username: "session-user",
          displayName: "Session User",
          organizationId: "test-org",
          spaceId: "test-space",
          teamId: "ops-team",
          teamIds: ["ops-team", "planning-team"]
        });
      },
      authService("user_session", "session-user", {
        groups: ["ops-team", "ops-team", "planning-team", ""],
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projectService("member", "user_session")
    );
  });

  it("streams published agent run progress over server-sent events", async () => {
    let progressHookSeen = false;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      run: async (_agentId, request, _context, hooks): Promise<PlatformAgentRunResponse> => {
        const progress = hooks?.runtime?.progress;
        if (progress) {
          await progress({
            phase: "model_turn",
            status: "running",
            message: `streaming ${request.input}`,
            turn: 1
          });
        }
        progressHookSeen = true;
        return agentRun(agentDraft(), "run-stream") as PlatformAgentRunResponse;
      }
    };

    await withAgentApi(
      service,
      async ({ rawRequest }) => {
        const response = await rawRequest(
          "/api/agents/agent-one/runs/stream?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: { input: "hello stream" }
          }
        );

        assert.equal(response.status, 200);
        assert.match(response.headers.get("content-type") ?? "", /text\/event-stream/);
        assert.match(response.body, /event: progress/);
        assert.match(response.body, /streaming hello stream/);
        assert.match(response.body, /event: result/);
        assert.match(response.body, /"runId":"run-stream"/);
        assert.equal(progressHookSeen, true);
      },
      authService("user_session", "session-user", {
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projectService("member", "user_session")
    );
  });

  it("streams Lite session run progress over server-sent events", async () => {
    let routedSessionId: string | undefined;
    let progressHookSeen = false;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      runSession: async (_agentId, sessionId, request, _context, hooks): Promise<PlatformAgentRunResponse> => {
        routedSessionId = sessionId;
        const progress = hooks?.runtime?.progress;
        if (progress) {
          await progress({
            phase: "tool_call",
            status: "running",
            message: `session streaming ${request.input}`,
            toolName: "agent.inspect_session_excel",
            turn: 1
          });
        }
        progressHookSeen = true;
        return agentRun(agentDraft(), "run-session-stream") as PlatformAgentRunResponse;
      }
    };

    await withAgentApi(
      service,
      async ({ rawRequest }) => {
        const response = await rawRequest(
          "/api/agents/agent-one/sessions/session-one/runs/stream?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
          {
            method: "POST",
            body: { input: "uploaded files" }
          }
        );

        assert.equal(response.status, 200);
        assert.match(response.headers.get("content-type") ?? "", /text\/event-stream/);
        assert.match(response.body, /event: progress/);
        assert.match(response.body, /session streaming uploaded files/);
        assert.match(response.body, /agent\.inspect_session_excel/);
        assert.match(response.body, /event: result/);
        assert.match(response.body, /"runId":"run-session-stream"/);
        assert.equal(routedSessionId, "session-one");
        assert.equal(progressHookSeen, true);
      },
      authService("user_session", "session-user", {
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projectService("member", "user_session")
    );
  });

  it("routes agent session file uploads and lists through the session file entrypoint", async () => {
    const draft = agentDraft();
    let uploadSessionId: string | undefined;
    let uploadRequest: Parameters<NonNullable<PlatformAgentStudioService["uploadSessionFiles"]>>[2] | undefined;
    let listSessionId: string | undefined;
    let listRequest: Parameters<NonNullable<PlatformAgentStudioService["listSessionFiles"]>>[2] | undefined;
    let ingestJobSessionId: string | undefined;
    let ingestJobId: string | undefined;
    let ingestJobRequest: Parameters<NonNullable<PlatformAgentStudioService["getSessionIngestJob"]>>[3] | undefined;
    const session = agentSessionRecord(draft, "active");
    const files = [agentSessionFileRecord(draft, session)];
    const filesResponse = (records: PlatformAgentSessionFileRecord[]): PlatformAgentSessionFilesResponse => ({
      ok: true,
      kind: "agent_session_files",
      generatedAt: "2026-05-31T00:07:00.000Z",
      agentId: draft.agentId,
      sessionId: session.sessionId,
      projectId: draft.projectId,
      resourceId: draft.resourceId,
      resourceType: draft.resourceType,
      projectBinding: draft.projectBinding,
      session,
      files: records,
      total: records.length,
      queued: records.filter((record) => record.status === "queued").length,
      skipped: records.filter((record) => record.status === "skipped").length,
      job: {
        jobId: "session-ingest-job",
        datasetId: session.datasetId,
        status: "queued",
        requestedDocuments: 1,
        createdAt: "2026-05-31T00:07:00.000Z",
        updatedAt: "2026-05-31T00:07:00.000Z"
      }
    });
    const service: PlatformAgentStudioService = {
      ...agentService(),
      uploadSessionFiles: async (_agentId, sessionId, request): Promise<PlatformAgentSessionFilesResponse> => {
        uploadSessionId = sessionId;
        uploadRequest = request;
        return filesResponse(files);
      },
      listSessionFiles: async (_agentId, sessionId, request): Promise<PlatformAgentSessionFilesResponse> => {
        listSessionId = sessionId;
        listRequest = request;
        const { job: _job, ...body } = filesResponse(files);
        return body;
      },
      getSessionIngestJob: async (
        _agentId,
        sessionId,
        jobId,
        request
      ): Promise<PlatformAgentSessionIngestJobResponse> => {
        ingestJobSessionId = sessionId;
        ingestJobId = jobId;
        ingestJobRequest = request;
        return {
          ok: true,
          kind: "agent_session_ingest_job",
          generatedAt: "2026-05-31T00:08:00.000Z",
          agentId: draft.agentId,
          sessionId: session.sessionId,
          projectId: draft.projectId,
          resourceId: draft.resourceId,
          resourceType: draft.resourceType,
          projectBinding: draft.projectBinding,
          session,
          job: {
            jobId,
            datasetId: session.datasetId,
            status: "completed",
            requestedDocuments: 1,
            completedDocuments: 1,
            chunks: 2,
            embedded: 2,
            failedEmbeddings: 0,
            createdAt: "2026-05-31T00:07:00.000Z",
            updatedAt: "2026-05-31T00:08:00.000Z"
          }
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const path =
          "/api/agents/agent-one/sessions/session-one/files?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent";
        const upload = await request(path, {
          method: "POST",
          body: {
            files: [
              {
                fileName: "invoice.txt",
                mimeType: "text/plain",
                contentBase64: Buffer.from("Invoice total 100 USD").toString("base64")
              }
            ]
          }
        });

        assert.equal(upload.status, 202);
        assert.equal(upload.body.kind, "agent_session_files");
        assert.equal((upload.body.job as JsonObject).jobId, "session-ingest-job");
        assert.equal(uploadSessionId, "session-one");
        assert.equal(uploadRequest?.actor, "user_session");
        assert.equal(uploadRequest?.projectId, "project-one");
        assert.equal(uploadRequest?.files[0]?.fileName, "invoice.txt");

        const listed = await request(path);
        assert.equal(listed.status, 200);
        assert.equal(listed.body.total, 1);
        assert.equal(listSessionId, "session-one");
        assert.equal(listRequest?.actor, "user_session");
        assert.equal(listRequest?.resourceId, "resource-one");

        const ingestJob = await request(
          "/api/agents/agent-one/sessions/session-one/ingest-jobs/session-ingest-job?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        );
        assert.equal(ingestJob.status, 200);
        assert.equal(ingestJob.body.kind, "agent_session_ingest_job");
        assert.equal((ingestJob.body.job as JsonObject).status, "completed");
        assert.equal((ingestJob.body.job as JsonObject).chunks, 2);
        assert.equal(ingestJobSessionId, "session-one");
        assert.equal(ingestJobId, "session-ingest-job");
        assert.equal(ingestJobRequest?.actor, "user_session");
        assert.equal(ingestJobRequest?.resourceId, "resource-one");
      },
      authService("user_session", "session-user", {
        principalPermissions: [PLATFORM_PERMISSION_AGENT_RUN]
      }),
      projectService("member", "user_session")
    );
  });

  it("routes agent session cleanup through the admin maintenance entrypoint", async () => {
    let cleanupRequest: Parameters<NonNullable<PlatformAgentStudioService["cleanupSessions"]>>[0] | undefined;
    const service: PlatformAgentStudioService = {
      ...agentService(),
      cleanupSessions: async (request): Promise<PlatformAgentSessionCleanupResponse> => {
        cleanupRequest = request;
        return {
          ok: true,
          kind: "agent_session_cleanup",
          generatedAt: "2026-05-31T00:10:00.000Z",
          total: 1,
          cleaned: 1,
          failed: 0,
          sessions: [
            {
              agentId: "agent-one",
              sessionId: "session-one",
              projectId: request.projectId ?? "missing",
              resourceId: request.resourceId ?? "missing",
              resourceType: "runtime-agent",
              datasetId: "agent-session:session-one",
              previousStatus: "expired",
              status: "deleted"
            }
          ]
        };
      }
    };

    await withAgentApi(
      service,
      async ({ request }) => {
        const response = await request(
          "/api/agents/sessions/cleanup?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&limit=7",
          {
            method: "POST",
            body: {
              organizationId: "org-one",
              spaceId: "space-one",
              limit: 1
            }
          }
        );

        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "agent_session_cleanup");
        assert.equal(cleanupRequest?.actor, "admin_user");
        assert.equal(cleanupRequest?.organizationId, "org-one");
        assert.equal(cleanupRequest?.spaceId, "space-one");
        assert.equal(cleanupRequest?.projectId, "project-one");
        assert.equal(cleanupRequest?.resourceId, "resource-one");
        assert.equal(cleanupRequest?.resourceType, "runtime-agent");
        assert.equal(cleanupRequest?.limit, 7);
      },
      authService("admin_user", "admin-user", {
        principalPermissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN],
        organizationId: "org-one",
        defaultSpaceId: "space-one"
      })
    );
  });
});

function agentService(): PlatformAgentStudioService {
  const draft = agentDraft();
  const app = publishedApp(draft);
  const runs = [
    agentRun(draft, "run-one"),
    agentRun(
      {
        ...draft,
        resourceId: "resource-two",
        projectBinding: {
          projectId: "project-one",
          resourceId: "resource-two",
          resourceType: "runtime-agent"
        }
      },
      "run-two"
    )
  ];
  const harnessRuns = [agentHarnessRun(draft, "harness-one")];
  const harnessSuites = [agentHarnessSuite(draft, "suite-one")];
  const jobs = [agentJob(draft, "job-one")];
  return {
    list: async (): Promise<PlatformAgentListResponse> => ({
      ok: true,
      kind: "agent_registry",
      generatedAt: "2026-05-31T00:00:00.000Z",
      total: 1,
      items: [draft],
      page: { limit: 25, nextCursor: null }
    }),
    listPublishedApps: async (): Promise<PlatformAgentPublishedAppsResponse> => ({
      ok: true,
      kind: "agent_published_apps",
      generatedAt: "2026-05-31T00:00:00.000Z",
      total: 1,
      apps: [app]
    }),
    getPublishedApp: async (): Promise<PlatformAgentPublishedAppResponse> => ({
      ok: true,
      kind: "agent_published_app",
      generatedAt: "2026-05-31T00:00:00.000Z",
      app
    }),
    listRuns: async (): Promise<PlatformAgentRunsResponse> => ({
      ok: true,
      kind: "agent_runs",
      generatedAt: "2026-05-31T00:00:00.000Z",
      agentId: draft.agentId,
      total: runs.length,
      runs
    }),
    listHarnessRuns: async (): Promise<PlatformAgentHarnessRunsResponse> => ({
      ok: true,
      kind: "agent_harness_runs",
      generatedAt: "2026-05-31T00:00:00.000Z",
      agentId: draft.agentId,
      total: harnessRuns.length,
      runs: harnessRuns
    }),
    getHarnessRun: async (_agentId, harnessRunId): Promise<PlatformAgentHarnessRunRecord | null> =>
      harnessRuns.find((run) => run.harnessRunId === harnessRunId) ?? null,
    listHarnessSuites: async (): Promise<PlatformAgentHarnessSuitesResponse> => ({
      ok: true,
      kind: "agent_harness_suites",
      generatedAt: "2026-05-31T00:00:00.000Z",
      agentId: draft.agentId,
      total: harnessSuites.length,
      suites: harnessSuites
    }),
    getHarnessSuite: async (_agentId, suiteId): Promise<PlatformAgentHarnessSuiteRecord | null> =>
      harnessSuites.find((suite) => suite.suiteId === suiteId) ?? null,
    upsertHarnessSuite: async (): Promise<PlatformAgentHarnessSuiteResponse> => {
      throw new Error("not used");
    },
    runHarnessSuite: async (): Promise<PlatformAgentHarnessRunResponse> => {
      throw new Error("not used");
    },
    enqueueHarnessSuiteJob: async (): Promise<PlatformAgentJobResponse> => {
      throw new Error("not used");
    },
    enqueueRunJob: async (): Promise<PlatformAgentJobResponse> => {
      throw new Error("not used");
    },
    listJobs: async (): Promise<PlatformAgentJobsResponse> => ({
      ok: true,
      kind: "agent_jobs",
      generatedAt: "2026-05-31T00:00:00.000Z",
      agentId: draft.agentId,
      total: jobs.length,
      jobs
    }),
    listRuntimeDynamicNodeQueueItems: async (): Promise<PlatformAgentRuntimeDynamicNodeQueueResponse> => ({
      ok: true,
      kind: "agent_runtime_dynamic_node_queue",
      generatedAt: "2026-05-31T00:00:00.000Z",
      total: 1,
      projectId: draft.projectId,
      resourceType: draft.resourceType,
      summary: {
        itemCount: 1,
        queuedItems: 1,
        runningItems: 0,
        terminalItems: 0,
        completedItems: 0,
        failedItems: 0,
        canceledItems: 0,
        expiredRunningItems: 0,
        executableItems: 1,
        claimedItems: 0,
        standaloneEligibleItems: 0,
        modelTurnItems: 1,
        toolBatchItems: 0,
        toolCallItems: 0,
        payloadMissingItems: 0,
        oldestQueuedAt: "2026-05-31T00:00:00.000Z",
        newestQueuedAt: "2026-05-31T00:00:00.000Z",
        highestPriority: 50,
        lowestPriority: 50
      },
      health: {
        status: "ok",
        reasons: []
      },
      lifecycleAuthority: {
        kind: "owning_agent_run_job_projection",
        itemLifecycleKind: "owning_agent_run_job",
        storageAuthority: "platform_agent_jobs_payload",
        queueRows: "rebuildable_projection",
        terminalRows: "terminal_evidence_row_storage",
        terminalAuthority: "owning_agent_run_job",
        independentLifecycle: false
      },
      items: [
        {
          queueItemId: "agent-run-dynamic-node:job-one:agent-plan:model:turn:1",
          lifecycle: {
            kind: "owning_agent_run_job",
            ownerJobId: "job-one",
            storage: "platform_agent_jobs_payload"
          },
          jobId: "job-one",
          agentId: draft.agentId,
          projectId: draft.projectId,
          resourceId: draft.resourceId,
          resourceType: draft.resourceType,
          priority: 50,
          queuedAt: "2026-05-31T00:00:00.000Z",
          nodeId: "agent-plan:model:turn:1",
          kind: "model_turn",
          reason: "worker_consumable",
          executable: true,
          claimed: false,
          standaloneExecution: {
            eligible: false,
            reason: "requires_model_loop_context"
          },
          workItem: {
            kind: "model_turn",
            nodeId: "agent-plan:model:turn:1",
            source: "durable_dynamic_subplan"
          }
        }
      ],
      terminalEvidence: [
        {
          queueItemId: "agent-run-dynamic-node:job-terminal:agent-plan:tools:turn:1",
          ownerJobId: "job-terminal",
          agentId: draft.agentId,
          projectId: draft.projectId,
          resourceId: draft.resourceId,
          resourceType: draft.resourceType,
          nodeId: "agent-plan:tools:turn:1",
          kind: "tool_batch",
          status: "completed",
          reason: "no_runnable_dynamic_nodes",
          priority: 50,
          queuedAt: "2026-05-31T00:00:00.000Z",
          updatedAt: "2026-05-31T00:01:00.000Z",
          storage: "platform_agent_runtime_dynamic_nodes",
          terminalAuthority: "owning_agent_run_job"
        }
      ]
    }),
    getJob: async (_agentId, jobId): Promise<PlatformAgentJobRecord | null> =>
      jobs.find((job) => job.jobId === jobId) ?? null,
    cancelJob: async (): Promise<PlatformAgentJobResponse> => {
      throw new Error("not used");
    },
    executeNextJob: async (): Promise<PlatformAgentJobExecutionResponse> => {
      throw new Error("not used");
    },
    create: async (): Promise<PlatformAgentDraftResponse> => {
      throw new Error("not used");
    },
    get: async (agentId) => (agentId === draft.agentId ? draft : null),
    update: async (): Promise<PlatformAgentDraftResponse> => {
      throw new Error("not used");
    },
    publish: async (): Promise<PlatformAgentDraftResponse> => {
      throw new Error("not used");
    },
    testRun: async (): Promise<PlatformAgentTestRunResponse> => {
      throw new Error("not used");
    },
    runHarness: async (): Promise<PlatformAgentHarnessRunResponse> => {
      throw new Error("not used");
    },
    run: async (): Promise<PlatformAgentRunResponse> => {
      throw new Error("not used");
    },
    submitRunFeedback: async (): Promise<PlatformAgentRunFeedbackResponse> => {
      throw new Error("not used");
    }
  };
}

function agentDraft(): PlatformAgentDraftRecord {
  return {
    agentId: "agent-one",
    name: "Agent One",
    description: "Scoped test agent",
    agentType: "standard",
    status: "published",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    locationPath: "/Projects/Project One/Agents/resource-one",
    createdAt: "2026-05-31T00:00:00.000Z",
    updatedAt: "2026-05-31T00:00:00.000Z",
    createdBy: "test",
    updatedBy: "test",
    version: 1,
    model: "deepseek-v4-pro",
    temperature: 0,
    instructions: "Answer questions.",
    variables: [],
    toolNames: [],
    toolBindings: [],
    objectSetIds: [],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true
    },
    publishedAt: "2026-05-31T00:00:00.000Z",
    publishedBy: "test"
  };
}

function publishedApp(draft: PlatformAgentDraftRecord): PlatformAgentPublishedAppSummary {
  return {
    appId: `agent:${draft.agentId}`,
    agentId: draft.agentId,
    name: draft.name,
    title: draft.name,
    description: draft.description,
    agentType: draft.agentType,
    status: "published",
    projectId: draft.projectId,
    resourceId: draft.resourceId,
    resourceType: draft.resourceType,
    projectBinding: draft.projectBinding,
    locationPath: draft.locationPath,
    model: draft.model,
    version: draft.version,
    updatedAt: draft.updatedAt,
    updatedBy: draft.updatedBy,
    publishedAt: draft.publishedAt ?? draft.updatedAt,
    publishedBy: draft.publishedBy ?? draft.updatedBy,
    objectTypeIds: [],
    savedObjectSetIds: [],
    toolNames: draft.toolNames,
    toolBindings: draft.toolBindings,
    references: {
      ontologyObjectTypes: [],
      savedObjectSets: [],
      tools: []
    },
    assetReferences: [],
    counts: {
      variables: 0,
      objectSetVariables: 0,
      savedObjectSets: 0,
      tools: 0
    },
    links: {
      draft: `/api/agents/${draft.agentId}/draft`,
      lite: `/foundry/?section=agentStudio&agentView=run&agentId=${draft.agentId}&projectId=${draft.projectId}&resourceId=${draft.resourceId}&resourceType=${draft.resourceType}`,
      publish: `/api/agents/${draft.agentId}/publish`,
      testRun: `/api/agents/${draft.agentId}/test-run`
    }
  };
}

function agentRun(draft: PlatformAgentDraftRecord, runId: string): PlatformAgentRunRecord {
  return {
    ok: true,
    kind: "agent_run",
    createdAt: "2026-05-31T00:00:00.000Z",
    generatedAt: "2026-05-31T00:00:00.000Z",
    runId,
    agentId: draft.agentId,
    projectId: draft.projectId,
    resourceId: draft.resourceId,
    resourceType: draft.resourceType,
    projectBinding: draft.projectBinding,
    status: "completed",
    input: "test",
    answer: "answer",
    toolCalls: [],
    trace: [],
    validation: validationResult(),
    llm: {
      used: false,
      dryRun: true,
      model: draft.model
    },
    audit: {
      actor: "test",
      persisted: false,
      variables: 0,
      objectSets: 0,
      toolCalls: 0,
      resultRefs: []
    }
  };
}

function agentSessionRecord(
  draft: PlatformAgentDraftRecord,
  status: PlatformAgentSessionRecord["status"] = "active"
): PlatformAgentSessionRecord {
  return {
    sessionId: "session-one",
    agentId: draft.agentId,
    status,
    projectId: draft.projectId,
    resourceId: draft.resourceId,
    resourceType: draft.resourceType,
    projectBinding: draft.projectBinding,
    createdAt: "2026-05-31T00:00:00.000Z",
    updatedAt: "2026-05-31T00:00:00.000Z",
    createdBy: "test",
    updatedBy: "test",
    lastHeartbeatAt: "2026-05-31T00:00:00.000Z",
    expiresAt: "2026-05-31T02:00:00.000Z",
    ttlSeconds: 7200,
    datasetId: "agent-session:session-one",
    knowledgeResourceId: "agent-session:agent-one:session-one",
    knowledgeResourceType: "runtime-agent-session",
    indexId: "platform_long_turn_memory",
    vectorIsolation: "dataset",
    vectorCollectionName: "agent_ephemeral_kb"
  };
}

function agentSessionFileRecord(
  draft: PlatformAgentDraftRecord,
  session: PlatformAgentSessionRecord
): PlatformAgentSessionFileRecord {
  return {
    sessionId: session.sessionId,
    agentId: draft.agentId,
    fileId: "session-file-invoice",
    fileName: "invoice.txt",
    mimeType: "text/plain",
    sizeBytes: 21,
    sha256: "sha256-invoice",
    status: "queued",
    createdAt: "2026-05-31T00:07:00.000Z",
    updatedAt: "2026-05-31T00:07:00.000Z",
    createdBy: "test",
    updatedBy: "test",
    projectId: draft.projectId,
    resourceId: draft.resourceId,
    resourceType: draft.resourceType,
    projectBinding: draft.projectBinding,
    datasetId: session.datasetId,
    documentId: "agent-session-file:session-one:session-file-invoice",
    ingestJobId: "session-ingest-job",
    textChars: 21
  };
}

function agentHarnessRun(draft: PlatformAgentDraftRecord, harnessRunId: string): PlatformAgentHarnessRunRecord {
  return {
    ok: true,
    kind: "agent_harness_run",
    createdAt: "2026-05-31T00:00:00.000Z",
    generatedAt: "2026-05-31T00:00:00.000Z",
    harnessRunId,
    agentId: draft.agentId,
    actor: "test",
    projectId: draft.projectId,
    resourceId: draft.resourceId,
    resourceType: draft.resourceType,
    projectBinding: draft.projectBinding,
    status: "passed",
    total: 1,
    passed: 1,
    failed: 0,
    cases: []
  };
}

function agentHarnessSuite(draft: PlatformAgentDraftRecord, suiteId: string): PlatformAgentHarnessSuiteRecord {
  return {
    suiteId,
    agentId: draft.agentId,
    name: "Regression suite",
    description: "Scoped harness suite",
    projectId: draft.projectId,
    resourceId: draft.resourceId,
    resourceType: draft.resourceType,
    projectBinding: draft.projectBinding,
    status: "active",
    createdAt: "2026-05-31T00:00:00.000Z",
    updatedAt: "2026-05-31T00:00:00.000Z",
    createdBy: "test",
    updatedBy: "test",
    version: 1,
    cases: [
      {
        caseId: "smoke",
        input: "Run suite",
        expect: {
          answerIncludes: ["answer"]
        }
      }
    ]
  };
}

function agentJob(draft: PlatformAgentDraftRecord, jobId: string): PlatformAgentJobRecord {
  return {
    jobId,
    agentId: draft.agentId,
    jobType: "harness_suite_run",
    status: "queued",
    projectId: draft.projectId,
    resourceId: draft.resourceId,
    resourceType: draft.resourceType,
    projectBinding: draft.projectBinding,
    suiteId: "suite-one",
    createdAt: "2026-05-31T00:00:00.000Z",
    updatedAt: "2026-05-31T00:00:00.000Z",
    queuedAt: "2026-05-31T00:00:00.000Z",
    createdBy: "test",
    updatedBy: "test",
    priority: 50,
    attempts: 0,
    maxAttempts: 1,
    progress: {
      stage: "queued",
      message: "Queued harness suite job.",
      updatedAt: "2026-05-31T00:00:00.000Z",
      totalSteps: 1,
      completedSteps: 0,
      failedSteps: 0,
      steps: [
        {
          stepId: "harness-case:smoke",
          kind: "harness_case",
          status: "pending",
          label: "smoke",
          caseId: "smoke",
          index: 0,
          total: 1
        }
      ],
      events: [
        {
          eventId: "event-one",
          createdAt: "2026-05-31T00:00:00.000Z",
          stage: "queued",
          message: "Queued harness suite job."
        }
      ]
    },
    request: {
      actor: "test"
    }
  };
}

function agentJobWithEventHistory(
  draft: PlatformAgentDraftRecord,
  jobId: string,
  eventCount: number
): PlatformAgentJobRecord {
  const job = agentJob(draft, jobId);
  const events = Array.from({ length: eventCount }, (_value, index) => {
    const eventNumber = String(index + 1).padStart(3, "0");
    return {
      eventId: `event-${eventNumber}`,
      createdAt: `2026-05-31T00:00:${String(index % 60).padStart(2, "0")}.000Z`,
      stage: "running" as const,
      message: `Progress event ${eventNumber}.`
    };
  });
  return {
    ...job,
    status: "running",
    progress: job.progress
      ? {
          ...job.progress,
          stage: "running",
          message: "Running harness suite job.",
          updatedAt: "2026-05-31T00:01:40.000Z",
          events
        }
      : undefined
  };
}

function agentJobWithRunnerHandoff(
  draft: PlatformAgentDraftRecord,
  jobId: string,
  tampered: boolean
): PlatformAgentJobRecord {
  const job = agentJob(draft, jobId);
  const targetPath = `/api/agents/${draft.agentId}/jobs/${jobId}/progress?projectId=${draft.projectId}`;
  const executionPacket = {
    schema: "agent-studio.progress-action-execution.v1",
    focus: {
      id: jobId,
      mode: "progress",
      source: "operator",
      title: `Progress ${jobId}`
    },
    jobId,
    eventWindow: {},
    intent: {
      actionId: "refresh_snapshot",
      focusId: jobId,
      jobId,
      reasons: ["refresh_available"],
      runnable: true,
      transport: "http_get",
      targetPath
    },
    preflight: {
      ok: true,
      reasons: []
    }
  };
  const auditPacket = {
    schema: "agent-studio.progress-action-runner-audit.v1",
    executionPacket,
    plan: {
      kind: "http_request",
      method: "GET",
      targetPath
    },
    runnable: true
  };
  const resultPacket = {
    schema: "agent-studio.progress-action-runner-result.v1",
    auditPacket: tampered
      ? {
          ...auditPacket,
          runnable: false
        }
      : auditPacket,
    outcome: {
      status: "completed",
      planKind: "http_request",
      statusCode: 200
    }
  };
  const followUpPacket = {
    schema: "agent-studio.progress-action-runner-follow-up.v1",
    resultPacket: tampered
      ? {
          ...resultPacket,
          outcome: {
            status: "failed",
            planKind: "http_request",
            error: "tampered"
          }
        }
      : resultPacket,
    followUp: {
      action: "refresh_snapshot",
      reason: "completed_http_request",
      targetPath,
      transport: "http_get"
    }
  };
  return {
    ...job,
    progress: job.progress
      ? {
          ...job.progress,
          runnerHandoff: {
            source: "runner",
            updatedAt: "2026-05-31T00:00:00.000Z",
            executionPacket,
            auditPacket,
            resultPacket,
            followUpPacket
          }
        }
      : undefined
  };
}

function agentJobWithRuntimeContinuation(draft: PlatformAgentDraftRecord, jobId: string): PlatformAgentJobRecord {
  const job = agentJob(draft, jobId);
  const updatedAt = "2026-05-31T00:02:00.000Z";
  return {
    ...job,
    progress: job.progress
      ? {
          ...job.progress,
          updatedAt,
          events: [
            {
              eventId: "event-runtime-subplan",
              createdAt: "2026-05-31T00:00:00.000Z",
              stage: "running",
              message: "Merged runtime dynamic DAG subplan into durable job plan.",
              metadata: {
                kind: "runtime_dynamic_subplan",
                currentNodeId: "agent-plan:tools:turn:1",
                runtimeSubplanDynamicNodeIds: ["agent-plan:model:turn:1", "agent-plan:tools:turn:1"],
                runnableDynamicNodeIds: ["agent-plan:tools:turn:1"],
                readyDynamicNodeIds: ["agent-plan:tools:turn:1"],
                waitingDynamicNodeIds: [],
                blockedDynamicNodeIds: [],
                runningDynamicNodeIds: []
              }
            },
            {
              eventId: "event-one",
              createdAt: "2026-05-31T00:00:00.000Z",
              stage: "queued",
              message: "Queued harness suite job."
            }
          ],
          plan: {
            planId: "agent-run-plan:continuation-route",
            version: 1,
            updatedAt,
            resumeHint: {
              nodeId: "agent-plan:tools:turn:1",
              retryable: true,
              reason: "worker lease expired during tool batch",
              attempt: 1,
              maxAttempts: 2,
              updatedAt
            },
            nodes: [
              {
                nodeId: "agent-plan:model",
                kind: "model_turn",
                status: "completed",
                label: "Model"
              },
              {
                nodeId: "agent-plan:tools",
                kind: "tool_execution",
                status: "completed",
                label: "Tools"
              },
              {
                nodeId: "agent-plan:model:turn:1",
                kind: "model_turn",
                status: "completed",
                label: "Model turn 1"
              },
              {
                nodeId: "agent-plan:tools:turn:1",
                kind: "tool_execution",
                status: "pending",
                label: "Tool batch 1"
              }
            ],
            edges: [
              {
                fromNodeId: "agent-plan:model",
                toNodeId: "agent-plan:tools"
              },
              {
                fromNodeId: "agent-plan:model",
                toNodeId: "agent-plan:model:turn:1"
              },
              {
                fromNodeId: "agent-plan:tools",
                toNodeId: "agent-plan:tools:turn:1"
              },
              {
                fromNodeId: "agent-plan:model:turn:1",
                toNodeId: "agent-plan:tools:turn:1"
              }
            ],
            readiness: {
              readyNodeIds: ["agent-plan:tools:turn:1"],
              waitingNodeIds: [],
              blockedNodeIds: [],
              runningNodeIds: [],
              completedNodeIds: ["agent-plan:model", "agent-plan:tools", "agent-plan:model:turn:1"],
              failedNodeIds: [],
              canceledNodeIds: []
            },
            scheduling: {
              runnableNodeIds: ["agent-plan:tools:turn:1"],
              deferredReadyNodeIds: [],
              runningNodeIds: [],
              availableSlots: 1,
              maxParallelNodes: 1,
              concurrencySaturated: false
            }
          },
          contextCompaction: {
            version: 1,
            status: "consumed",
            updatedAt,
            consumedAt: updatedAt,
            consumedByAttempt: 2,
            consumedDispatch: {
              kind: "tool_batch",
              nodeId: "agent-plan:tools:turn:1",
              turn: 1,
              status: "ready",
              toolCallCount: 1
            },
            reason: "worker lease expired during tool batch",
            sourceEventCount: 1,
            retainedEventCount: 1,
            budget: {
              maxEvents: 100,
              maxEvidenceRefs: 20
            },
            summary: {
              completedNodeIds: ["agent-plan:model:turn:1"],
              pendingNodeIds: ["agent-plan:tools:turn:1"],
              failedNodeIds: [],
              runningNodeIds: [],
              resumeNodeId: "agent-plan:tools:turn:1",
              retryable: true,
              modelToolCallCheckpoints: [
                {
                  turn: 1,
                  finishReason: "tool_calls",
                  toolCalls: [
                    {
                      id: "query-work-orders",
                      name: "agent_query_objects",
                      arguments: {
                        query: "open work orders"
                      }
                    }
                  ]
                }
              ]
            }
          }
        }
      : undefined
  };
}

function validationResult(): PlatformAgentValidationResult {
  return {
    ok: true,
    generatedAt: "2026-05-31T00:00:00.000Z",
    summary: {
      variables: 0,
      objectSetVariables: 0,
      savedObjectSets: 0,
      errors: 0,
      warnings: 0
    },
    issues: []
  };
}

function agentTestRun(draft: PlatformAgentDraftRecord, actor: string): PlatformAgentTestRunResponse {
  return {
    ok: true,
    kind: "agent_test_run",
    generatedAt: "2026-05-31T00:00:00.000Z",
    runId: "test-run-one",
    agentId: draft.agentId,
    projectId: draft.projectId,
    resourceId: draft.resourceId,
    resourceType: draft.resourceType,
    projectBinding: draft.projectBinding,
    status: "completed",
    input: "Run",
    answer: "answer",
    toolCalls: [],
    trace: [],
    validation: validationResult(),
    audit: {
      actor,
      persisted: false,
      variables: 0,
      objectSets: 0
    }
  };
}

function routeResourceManagementAwarenessStub(): {
  resourceManagement: Pick<PlatformResourceManagementService, "listAipUsage" | "listResourceQueues">;
  observedUsageQueries: Array<Record<string, unknown>>;
  observedQueueQueries: Array<Record<string, unknown>>;
} {
  const observedUsageQueries: Array<Record<string, unknown>> = [];
  const observedQueueQueries: Array<Record<string, unknown>> = [];
  const usageByProject: Record<string, ResourceManagementAipUsageRecord[]> = {
    "project-one": [
      {
        usageId: "route-usage-project-one",
        recordedAt: "2026-06-19T00:00:00.000Z",
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent",
        userId: "user_session",
        modelId: "gpt-route-ops",
        model: "GPT Route Ops",
        provider: "openai",
        requestCount: 3,
        promptTokens: 700,
        completionTokens: 500,
        totalTokens: 1200,
        rateLimitHits: 1
      }
    ],
    "supply-chain-control": [
      {
        usageId: "route-usage-supply-chain",
        recordedAt: "2026-06-19T00:01:00.000Z",
        projectId: "supply-chain-control",
        resourceId: "supply-risk-dashboard",
        resourceType: "runtime-workshop",
        userId: "user_session",
        modelId: "gpt-route-planning",
        model: "GPT Route Planning",
        provider: "openai",
        requestCount: 2,
        promptTokens: 500,
        completionTokens: 200,
        totalTokens: 700,
        rateLimitHits: 0
      }
    ]
  };
  const summarizeUsageRecords = (records: ResourceManagementAipUsageRecord[]) => ({
    status: "connected" as const,
    generatedAt: "2026-06-19T00:00:00.000Z",
    totals: {
      requests: records.reduce((total, record) => total + record.requestCount, 0),
      promptTokens: records.reduce((total, record) => total + record.promptTokens, 0),
      completionTokens: records.reduce((total, record) => total + record.completionTokens, 0),
      totalTokens: records.reduce((total, record) => total + record.totalTokens, 0),
      rateLimitHits: records.reduce((total, record) => total + record.rateLimitHits, 0),
      projectCount: records.reduce((ids, record) => ids.add(record.projectId), new Set<string>()).size,
      resourceCount: records.reduce(
        (ids, record) => (record.resourceId ? ids.add(record.resourceId) : ids),
        new Set<string>()
      ).size,
      userCount: records.reduce((ids, record) => (record.userId ? ids.add(record.userId) : ids), new Set<string>())
        .size,
      modelCount: records.reduce((ids, record) => ids.add(record.modelId), new Set<string>()).size
    },
    byModel: records.map((record) => ({
      id: record.modelId,
      label: record.model ?? record.modelId,
      requests: record.requestCount,
      totalTokens: record.totalTokens,
      rateLimitHits: record.rateLimitHits
    })),
    byProject: records.map((record) => ({
      id: record.projectId,
      label: record.projectId,
      requests: record.requestCount,
      totalTokens: record.totalTokens,
      rateLimitHits: record.rateLimitHits
    })),
    records
  });
  const resourceManagement = {
    listAipUsage: async (query) => {
      const usageQuery = query ?? {};
      observedUsageQueries.push({
        organizationId: usageQuery.organizationId,
        spaceId: usageQuery.spaceId,
        projectId: usageQuery.projectId,
        limit: usageQuery.limit
      });
      return summarizeUsageRecords(usageByProject[usageQuery.projectId ?? ""] ?? []);
    },
    listResourceQueues: async (query) => {
      const queueQuery = query ?? {};
      observedQueueQueries.push({
        organizationId: queueQuery.organizationId,
        spaceId: queueQuery.spaceId
      });
      return {
        status: "connected",
        queues: [
          {
            queueId: "route-default-vcpu",
            name: "Route Default vCPU",
            type: "vcpu",
            computeGroup: "spark-general",
            limit: 100,
            used: 25,
            queued: 4,
            utilization: 0.25,
            projectIds: [],
            defaultQueue: true,
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "admin"
          },
          {
            queueId: "route-supply-gpu",
            name: "Route Supply GPU",
            type: "vgpu",
            computeGroup: "gpu-general",
            limit: 12,
            used: 8,
            queued: 1,
            utilization: 0.6666666667,
            projectIds: ["supply-chain-control"],
            defaultQueue: false,
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "admin"
          },
          {
            queueId: "route-hidden",
            name: "Route Hidden",
            type: "vcpu",
            limit: 10,
            used: 1,
            queued: 0,
            utilization: 0.1,
            projectIds: ["hidden-project"],
            defaultQueue: false,
            updatedAt: "2026-06-19T00:00:00.000Z"
          }
        ]
      };
    }
  } satisfies Pick<PlatformResourceManagementService, "listAipUsage" | "listResourceQueues">;

  return {
    resourceManagement,
    observedUsageQueries,
    observedQueueQueries
  };
}

function routeApplicationRegistryResponse(projectId: string): PlatformApplicationsResponse {
  const isSupplyProject = projectId === "supply-chain-control";
  const publishedAt = isSupplyProject ? "2026-06-19T06:00:00.000Z" : "2026-06-18T06:00:00.000Z";
  const objectTypeId = isSupplyProject ? "Supplier" : "Part";
  return {
    ok: true,
    kind: "platform_applications",
    generatedAt: "2026-06-19T00:00:00.000Z",
    total: 2,
    apps: [
      {
        applicationId: `workshop:${projectId}-route-app`,
        producer: "workshop",
        producerAppId: `${projectId}-route-app`,
        selectionType: "platformApplication",
        title: isSupplyProject ? "Supplier Risk Route App" : "Project One Route App",
        description: "Published route application visible to Agent Studio.",
        projectId,
        resourceId: isSupplyProject ? "supply-risk-dashboard" : "resource-one",
        resourceType: isSupplyProject ? "runtime-workshop" : "runtime-agent",
        projectBinding: {
          projectId,
          resourceId: isSupplyProject ? "supply-risk-dashboard" : "resource-one",
          resourceType: isSupplyProject ? "runtime-workshop" : "runtime-agent"
        },
        status: "published",
        publishedAt,
        publishedBy: "user_session",
        version: 4,
        access: {
          mode: "project_members",
          inheritedProjectAccess: true,
          members: [],
          updatedAt: publishedAt,
          updatedBy: "user_session"
        },
        audit: {
          events: 3,
          lastEventType: "published",
          lastEventAt: publishedAt,
          lastActor: "user_session"
        },
        references: {
          ontologyObjectTypes: [objectTypeId],
          savedObjectSets: [`${projectId}-route-set`],
          actionTypes: [`${projectId}-route-action`],
          tools: []
        },
        assetReferences: [
          {
            kind: "ontology_object_type",
            id: objectTypeId,
            label: objectTypeId,
            source: "workshop.published",
            sourceId: `${projectId}-route-app`
          }
        ],
        counts: {
          objectTypes: 1,
          savedObjectSets: 1,
          actionTypes: 1,
          tools: 0,
          variables: 2,
          widgets: 3
        },
        source: {
          kind: "workshop_published_app",
          route: `/api/workshop/apps/${projectId}-route-app`,
          capabilityId: "core.workshop"
        }
      },
      {
        applicationId: `agent:${projectId}-agent-app`,
        producer: "agent",
        producerAppId: `${projectId}-agent-app`,
        selectionType: "platformApplication",
        title: isSupplyProject ? "Supplier Route Agent App" : "Project One Agent App",
        description: "Published Agent Studio application surface.",
        projectId,
        resourceId: isSupplyProject ? "supply-route-agent" : "resource-one",
        resourceType: "runtime-agent",
        projectBinding: {
          projectId,
          resourceId: isSupplyProject ? "supply-route-agent" : "resource-one",
          resourceType: "runtime-agent"
        },
        status: "published",
        publishedAt,
        publishedBy: "user_session",
        version: 2,
        updatedAt: publishedAt,
        updatedBy: "user_session",
        references: {
          ontologyObjectTypes: [objectTypeId],
          savedObjectSets: [],
          actionTypes: [],
          tools: ["agent.query_objects"]
        },
        assetReferences: [
          {
            kind: "tool",
            id: "agent.query_objects",
            label: "Query objects",
            source: "agent.published",
            sourceId: `${projectId}-agent-app`
          }
        ],
        counts: {
          objectTypes: 1,
          savedObjectSets: 0,
          actionTypes: 0,
          tools: 1,
          variables: 1,
          widgets: 0
        },
        source: {
          kind: "agent_published_app",
          route: `/api/agents/apps/${projectId}-agent-app`,
          capabilityId: "core.agents"
        }
      }
    ],
    summary: {
      apps: 2,
      workshop: 1,
      agents: 1,
      workbench: 0,
      objectTypes: 1,
      savedObjectSets: 1,
      actionTypes: 1,
      tools: 1
    },
    provenance: {
      source: "platform.application-registry",
      producers: ["workshop", "agent"],
      diagnostics: [`${projectId} application diagnostic`]
    }
  };
}

function routeWorkshopPayload(projectId: string): WorkshopDraftPayload {
  const isSupplyProject = projectId === "supply-chain-control";
  const objectTypeId = isSupplyProject ? "Supplier" : "Part";
  return normalizeWorkshopDraftPayload({
    schemaVersion: WORKSHOP_DRAFT_SCHEMA_VERSION,
    title: isSupplyProject ? "Supplier Risk Workshop" : "Route Part Workshop",
    projectId,
    purpose: "Coordinate route operational review.",
    canvasSections: [
      { id: "overview", title: "Overview" },
      { id: "actions", title: "Actions" }
    ],
    objectVariables: [
      {
        id: `${projectId}-route-object-set`,
        objectTypeId,
        name: `${objectTypeId} route set`,
        source: "saved_object_set",
        savedObjectSetId: `${projectId}-route-set`,
        objectSetTotal: isSupplyProject ? 100 : 60
      }
    ],
    dataSources: [
      {
        id: `${projectId}-route-source`,
        name: `${projectId} route source`,
        sourceType: "dataset",
        projectId,
        resourceId: `${projectId}-route-dataset`,
        status: "available",
        rowCount: isSupplyProject ? 1000 : 600
      }
    ],
    placedWidgets: [
      {
        id: `${projectId}-route-table`,
        kind: "objectTable",
        sectionId: "overview",
        variableId: `${projectId}-route-object-set`
      },
      {
        id: `${projectId}-route-action-form`,
        kind: "actionForm",
        sectionId: "actions",
        variableId: `${projectId}-route-object-set`,
        actionId: `${projectId}-route-action`
      }
    ],
    layoutDirection: "columns",
    hideDividers: false
  });
}

function routeWorkshopValidation() {
  return {
    ok: true,
    generatedAt: "2026-06-19T00:00:00.000Z",
    summary: {
      variables: 1,
      savedObjectSets: 1,
      widgets: 2,
      objectTypes: 1,
      actions: 1,
      toolboxes: 0,
      tools: 0,
      errors: 0,
      warnings: 0
    },
    issues: []
  };
}

function routeWorkshopDraftRecord(projectId: string): WorkshopDraftRecord {
  const isSupplyProject = projectId === "supply-chain-control";
  return {
    draftId: `${projectId}-workshop-draft`,
    appId: `${projectId}-route-workshop`,
    projectId,
    resourceId: `${projectId}-route-workshop`,
    resourceType: "runtime-workshop",
    projectBinding: {
      projectId,
      resourceId: `${projectId}-route-workshop`,
      resourceType: "runtime-workshop"
    },
    title: isSupplyProject ? "Supplier Risk Workshop" : "Route Part Workshop",
    purpose: "Coordinate route operational review.",
    payload: routeWorkshopPayload(projectId),
    createdAt: "2026-06-18T00:00:00.000Z",
    updatedAt: isSupplyProject ? "2026-06-19T04:00:00.000Z" : "2026-06-19T03:00:00.000Z",
    savedBy: "user_session",
    version: isSupplyProject ? 4 : 3
  };
}

function routeWorkshopPublishedRecord(projectId: string): WorkshopPublishedAppRecord {
  const draft = routeWorkshopDraftRecord(projectId);
  const isSupplyProject = projectId === "supply-chain-control";
  const publishedAt = isSupplyProject ? "2026-06-19T05:00:00.000Z" : "2026-06-19T04:00:00.000Z";
  return {
    ...draft,
    publishedAt,
    publishedBy: "user_session",
    draftVersion: draft.version,
    version: isSupplyProject ? 7 : 6,
    notes: "Published route operational surface.",
    approvalId: `${projectId}-route-workshop-approval`,
    sharePolicy: {
      mode: "project_members",
      inheritedProjectAccess: true,
      members: [],
      updatedAt: publishedAt,
      updatedBy: "user_session"
    },
    auditTrail: [
      {
        eventId: `${projectId}-route-workshop-published`,
        eventType: "published",
        at: publishedAt,
        actor: "user_session",
        version: isSupplyProject ? 7 : 6,
        draftVersion: draft.version,
        message: "Published route operational surface."
      }
    ],
    versionHistory: [
      {
        version: isSupplyProject ? 7 : 6,
        draftVersion: draft.version,
        title: draft.title,
        purpose: draft.purpose,
        payload: draft.payload,
        publishedAt,
        publishedBy: "user_session",
        notes: "Published route operational surface.",
        validation: routeWorkshopValidation()
      }
    ],
    validation: routeWorkshopValidation()
  };
}

function routeAnalysisWorkspaceResponse(projectId: string): AnalysisWorkspaceResponse {
  const isSupplyProject = projectId === "supply-chain-control";
  const objectTypeId = isSupplyProject ? "Supplier" : "Part";
  const relatedObjectTypeId = isSupplyProject ? "Part" : "ProductionRun";
  const linkTypeId = isSupplyProject ? "supplier_supplies_part" : "part_feeds_production";
  const scenarioId = isSupplyProject ? "scenario.route.supplier-risk" : "scenario.route.part-review";
  return {
    ok: true,
    kind: "analysis_workspace",
    generatedAt: "2026-06-19T00:00:00.000Z",
    ontologyVersion: `${projectId}-route-analysis-v1`,
    summary: {
      objectTypes: 2,
      links: 1,
      dataSources: 2,
      queryPatterns: 2,
      scenarios: 1,
      savedObjectSets: 1,
      totalSamples: isSupplyProject ? 150 : 90
    },
    objectMetrics: [
      {
        objectTypeId,
        label: { default: isSupplyProject ? "Supplier" : "Part" },
        category: isSupplyProject ? "Supply Chain" : "Manufacturing",
        propertyCount: isSupplyProject ? 10 : 6,
        linkCount: 1,
        implementedLinkCount: 1,
        sourceCount: 1,
        sampleCount: isSupplyProject ? 100 : 60,
        dataSourceIds: [`${projectId}-source`],
        queryPatternIds: [isSupplyProject ? "supplier-risk-query" : "part-review-query"],
        scenarioIds: [scenarioId],
        linkTypeIds: [linkTypeId],
        objectSet: {
          savedObjectSetId: `analysis-object-set:${projectId}:${objectTypeId}`,
          sourceObjectSetId: `analysis-source-set:${projectId}:${objectTypeId}`,
          objectTypeId,
          total: isSupplyProject ? 100 : 60,
          membershipVersion: `${projectId}:${objectTypeId}:v1`,
          securityPolicyId: "analysis-default"
        }
      },
      {
        objectTypeId: relatedObjectTypeId,
        label: { default: relatedObjectTypeId },
        category: isSupplyProject ? "Supply Chain" : "Manufacturing",
        propertyCount: 5,
        linkCount: 1,
        implementedLinkCount: 1,
        sourceCount: 1,
        sampleCount: isSupplyProject ? 50 : 30,
        dataSourceIds: [`${projectId}-related-source`],
        queryPatternIds: [`${relatedObjectTypeId.toLowerCase()}-query`],
        scenarioIds: [],
        linkTypeIds: [linkTypeId]
      }
    ],
    relationshipMetrics: [
      {
        linkTypeId,
        label: {
          default: isSupplyProject ? "Supplier supplies part" : "Part feeds production"
        },
        fromObjectTypeId: objectTypeId,
        toObjectTypeId: relatedObjectTypeId,
        cardinality: "one_to_many",
        implemented: true,
        sampleCount: isSupplyProject ? 120 : 70,
        dataSourceIds: [`${projectId}-relationships`],
        queryPatternIds: [isSupplyProject ? "supplier-risk-query" : "part-review-query"],
        scenarioIds: [scenarioId]
      }
    ],
    scenarioMetrics: [
      {
        scenarioId,
        title: isSupplyProject ? "Route Supplier Risk Analysis" : "Route Part Review Analysis",
        status: "active",
        riskLevel: isSupplyProject ? "high" : "medium",
        writeCapable: true,
        primaryObjectTypeId: objectTypeId,
        objectTypeIds: [objectTypeId, relatedObjectTypeId],
        linkTypeIds: [linkTypeId],
        actionTypeIds: [isSupplyProject ? "route.action.update-supplier-risk" : "route.action.create-part-review"]
      }
    ],
    objects: [],
    relationships: [],
    scenarios: [],
    warnings: isSupplyProject ? ["Supplier risk analysis requires daily refresh"] : []
  };
}

function routeSqlStudioWorkspaceResponse(projectId: string): SqlStudioWorkspaceResponse {
  const isSupplyProject = projectId === "supply-chain-control";
  const rawTableId = isSupplyProject ? "supplier_events" : "part_events";
  const analyticsTableId = isSupplyProject ? "supplier_risk_sql_summary" : "part_review_sql_summary";
  return {
    ok: true,
    kind: "sql_studio_workspace",
    generatedAt: "2026-06-19T00:00:00.000Z",
    project: {
      id: projectId,
      name: isSupplyProject ? "Supply Chain Control" : "Project One",
      path: `/Route/${projectId}`,
      owner: "user_session"
    },
    folders: [
      {
        id: "raw_data",
        name: "raw_data",
        path: `/Route/${projectId}/raw_data`,
        tables: [
          {
            id: rawTableId,
            name: rawTableId,
            path: `/Route/${projectId}/raw_data/${rawTableId}`,
            folder: "raw_data",
            rid: `ri.foundry.main.dataset.route.${projectId}.${rawTableId}`,
            columns: [
              { id: "id", label: "id", type: "string" },
              { id: "status", label: "status", type: "string" }
            ],
            rows: [{ id: `${projectId}-row-1`, status: "active" }],
            createdAt: "2026-06-18T00:00:00.000Z",
            updatedAt: "2026-06-19T00:00:00.000Z",
            rowCount: isSupplyProject ? 700 : 400,
            sizeLabel: isSupplyProject ? "48 KB" : "24 KB"
          }
        ]
      },
      {
        id: "analytics_tables",
        name: "analytics_tables",
        path: `/Route/${projectId}/analytics_tables`,
        tables: [
          {
            id: analyticsTableId,
            name: isSupplyProject ? "Supplier Risk SQL Summary" : "Part Review SQL Summary",
            path: `/Route/${projectId}/analytics_tables/${analyticsTableId}`,
            folder: "analytics_tables",
            rid: `ri.foundry.main.dataset.route.${projectId}.${analyticsTableId}`,
            columns: [
              { id: "risk_bucket", label: "risk_bucket", type: "string" },
              { id: "count", label: "count", type: "long" }
            ],
            rows: [{ risk_bucket: "high", count: isSupplyProject ? 11 : 4 }],
            createdAt: "2026-06-19T01:30:00.000Z",
            updatedAt: "2026-06-19T02:00:00.000Z",
            rowCount: isSupplyProject ? 28 : 14,
            sizeLabel: "6 KB",
            inputs: [rawTableId],
            updatedVia: "SQL query"
          }
        ]
      }
    ],
    worksheets: [
      {
        id: `${projectId}-worksheet-route-summary`,
        name: isSupplyProject ? "Supplier Risk SQL" : "Part Review SQL",
        scope: "project",
        location: "analytics_tables",
        sql: `CREATE OR REPLACE TABLE ${analyticsTableId} AS SELECT status, count(*) FROM ${rawTableId} GROUP BY status`,
        version: 3,
        savedAt: isSupplyProject ? "2026-06-19T02:10:00.000Z" : "2026-06-19T01:40:00.000Z",
        versions: [
          {
            version: 3,
            sql: `CREATE OR REPLACE TABLE ${analyticsTableId} AS SELECT status, count(*) FROM ${rawTableId} GROUP BY status`,
            savedAt: isSupplyProject ? "2026-06-19T02:10:00.000Z" : "2026-06-19T01:40:00.000Z"
          }
        ]
      }
    ],
    history: [
      {
        id: `${projectId}-history-route-summary`,
        label: "Snapshot created",
        status: "succeeded",
        durationMs: isSupplyProject ? 9300 : 6800,
        startedAt: isSupplyProject ? "2026-06-19T02:10:00.000Z" : "2026-06-19T01:40:00.000Z",
        completedAt: isSupplyProject ? "2026-06-19T02:10:09.300Z" : "2026-06-19T01:40:06.800Z",
        worksheetId: `${projectId}-worksheet-route-summary`,
        resultTableId: analyticsTableId
      }
    ],
    builds: [
      {
        id: `${projectId}-build-route-summary`,
        datasetId: analyticsTableId,
        datasetName: isSupplyProject ? "Supplier Risk SQL Summary" : "Part Review SQL Summary",
        status: "succeeded",
        startedAt: isSupplyProject ? "2026-06-19T02:10:00.000Z" : "2026-06-19T01:40:00.000Z",
        completedAt: isSupplyProject ? "2026-06-19T02:10:09.300Z" : "2026-06-19T01:40:06.800Z",
        durationMs: isSupplyProject ? 9300 : 6800,
        stages: [
          {
            id: "run",
            label: "Ran SQL transform",
            status: "succeeded",
            durationMs: isSupplyProject ? 9300 : 6800
          }
        ]
      }
    ],
    lineage: {
      nodes: [
        {
          id: rawTableId,
          label: rawTableId,
          kind: "uploaded-dataset"
        },
        {
          id: analyticsTableId,
          label: isSupplyProject ? "Supplier Risk SQL Summary" : "Part Review SQL Summary",
          kind: "transform"
        }
      ],
      edges: [
        {
          id: `${projectId}-sql-lineage`,
          from: rawTableId,
          to: analyticsTableId
        }
      ]
    }
  };
}

function routeModelStudioWorkspaceResponse(projectId: string): ModelStudioWorkspaceResponse {
  const isSupplyProject = projectId === "supply-chain-control";
  const modelId = isSupplyProject ? "supplier-risk-route-model" : "part-review-route-model";
  const versionId = `${modelId}-v1`;
  const jobId = `${projectId}-training-route-model`;
  const datasetId = isSupplyProject ? "supplier-risk-route-training" : "part-review-route-training";
  const updatedAt = isSupplyProject ? "2026-06-19T02:30:00.000Z" : "2026-06-19T02:00:00.000Z";
  return {
    ok: true,
    kind: "model_studio_workspace",
    generatedAt: "2026-06-19T00:00:00.000Z",
    runtime: {
      status: "configured",
      endpoint: isSupplyProject ? "http://127.0.0.1:8402" : "http://127.0.0.1:8401",
      isolation: "external_worker",
      executionMode: "training_worker",
      trainingExecutionSupported: true,
      defaultFrameworks: ["sklearn", "xgboost"],
      artifactRoot: `/route-model-artifacts/${projectId}`,
      diagnostics: isSupplyProject ? ["Route supplier model requires drift review"] : []
    },
    summary: {
      models: 1,
      publishedModels: 1,
      trainingJobs: 1,
      runningJobs: 0,
      failedJobs: 0
    },
    models: [
      {
        modelId,
        name: isSupplyProject ? "Supplier Risk Route Model" : "Part Review Route Model",
        description: "Route test Model Studio model.",
        status: "published",
        taskType: isSupplyProject ? "classification" : "forecasting",
        createdAt: "2026-06-18T00:00:00.000Z",
        updatedAt,
        createdBy: "user_session",
        projectBinding: {
          projectId,
          resourceId: modelId,
          resourceType: "model",
          resourceName: isSupplyProject ? "Supplier Risk Route Model" : "Part Review Route Model"
        },
        latestVersionId: versionId,
        versions: [
          {
            versionId,
            modelId,
            status: "published",
            framework: "xgboost",
            createdAt: updatedAt,
            createdBy: "user_session",
            artifactUri: `s3://route-model-artifacts/${projectId}/${versionId}`,
            adapter: {
              kind: "python",
              entrypoint: "predict.py"
            },
            inputSchema: [
              {
                id: "entity_id",
                label: "entity_id",
                type: "string",
                required: true
              },
              {
                id: "risk_signal_count",
                label: "risk_signal_count",
                type: "integer",
                required: true
              }
            ],
            outputSchema: [{ id: "score", label: "score", type: "double", required: true }],
            metrics: [
              {
                id: "auc",
                label: "AUC",
                value: isSupplyProject ? 0.93 : 0.86,
                direction: "higher_is_better"
              }
            ],
            trainingJobId: jobId
          }
        ],
        consumers: [
          {
            kind: "pipeline-builder",
            name: isSupplyProject ? "Supplier risk route scoring" : "Part review route scoring",
            resourceId: `${projectId}-pipeline`
          }
        ]
      }
    ],
    trainingJobs: [
      {
        jobId,
        name: isSupplyProject ? "Supplier risk route training" : "Part review route training",
        status: "succeeded",
        taskType: isSupplyProject ? "classification" : "forecasting",
        framework: "xgboost",
        createdAt: "2026-06-18T00:00:00.000Z",
        updatedAt,
        createdBy: "user_session",
        projectBinding: {
          projectId,
          resourceId: jobId,
          resourceType: "model-training-job",
          resourceName: isSupplyProject ? "Supplier risk route training" : "Part review route training"
        },
        inputDataset: {
          datasetId,
          projectId,
          resourceId: `${projectId}-route-training-dataset`,
          resourceType: "upload-files",
          name: isSupplyProject ? "Supplier risk route training" : "Part review route training",
          path: `/Route/${projectId}/training/${datasetId}`,
          rowCount: isSupplyProject ? 6400 : 3200,
          schema: [
            {
              id: "entity_id",
              label: "entity_id",
              type: "string",
              required: true
            },
            {
              id: "risk_signal_count",
              label: "risk_signal_count",
              type: "integer",
              required: true
            },
            { id: "score", label: "score", type: "double", required: true }
          ]
        },
        targetColumn: "score",
        featureColumns: ["entity_id", "risk_signal_count"],
        trainSplit: 0.8,
        validationSplit: 0.2,
        metrics: [
          {
            id: "auc",
            label: "AUC",
            value: isSupplyProject ? 0.93 : 0.86,
            direction: "higher_is_better"
          }
        ],
        outputModelId: modelId,
        outputVersionId: versionId,
        runtimeJobRef: `runtime-${jobId}`,
        runtimeArtifactUri: `s3://route-model-artifacts/${projectId}/${versionId}`,
        diagnostics: isSupplyProject ? ["Route supplier model requires drift review"] : []
      }
    ],
    nextActions: [isSupplyProject ? "Review supplier route model drift" : "Schedule part route model drift check"]
  };
}

function routeModelResourceRegistry(): PlatformModelResourceRegistryResponse {
  return {
    ok: true,
    kind: "model_resource_registry",
    generatedAt: "2026-06-19T00:00:00.000Z",
    assets: [
      {
        assetId: "route-gpt",
        displayName: "Route GPT",
        kind: "chat",
        provider: "openai",
        providerModel: "registered-chat-model",
        capabilities: ["chat", "tools"],
        status: "enabled",
        scope: { type: "platform" },
        source: { kind: "aip_control", id: "route-gpt" },
        updatedAt: "2026-06-19T00:00:00.000Z"
      },
      {
        assetId: "route-embed",
        displayName: "Route Embeddings",
        kind: "embedding",
        provider: "local",
        providerModel: "google/siglip2-base-patch16-224",
        capabilities: ["embeddings"],
        status: "enabled",
        scope: { type: "platform" },
        source: { kind: "aip_control", id: "route-embed" },
        updatedAt: "2026-06-19T00:00:00.000Z"
      }
    ],
    endpoints: [
      {
        endpointId: "route-gpt:primary",
        assetId: "route-gpt",
        displayName: "Route GPT endpoint",
        protocol: "openai_chat",
        provider: "openai",
        apiBase: "https://api.openai.com/v1",
        authMode: "bearer_secret_ref",
        credentialRefs: [
          {
            kind: "platform_secret_ref",
            purpose: "aip_model_api_key",
            ref: "secret:route-gpt",
            scope: "platform",
            status: "configured"
          }
        ],
        status: "enabled",
        source: { kind: "aip_control", id: "route-gpt" },
        updatedAt: "2026-06-19T00:00:00.000Z"
      },
      {
        endpointId: "route-embed:primary",
        assetId: "route-embed",
        displayName: "Route Embeddings endpoint",
        protocol: "input_only_embeddings",
        provider: "local",
        apiBase: "http://127.0.0.1:8200",
        apiPath: "/v1/embeddings/text",
        requestFormat: "input_only",
        authMode: "none",
        status: "enabled",
        source: { kind: "aip_control", id: "route-embed" },
        updatedAt: "2026-06-19T00:00:00.000Z"
      }
    ],
    bindings: [
      {
        bindingId: "aip_logic_chat:platform-default",
        capability: "aip_logic_chat",
        scope: { type: "platform" },
        assetId: "route-gpt",
        endpointId: "route-gpt:primary",
        default: true,
        source: { kind: "aip_control", id: "route-gpt" },
        updatedAt: "2026-06-19T00:00:00.000Z"
      },
      {
        bindingId: "semantic_embedding:platform-default",
        capability: "semantic_embedding",
        scope: { type: "platform" },
        assetId: "route-embed",
        endpointId: "route-embed:primary",
        default: true,
        source: { kind: "aip_control", id: "route-embed" },
        updatedAt: "2026-06-19T00:00:00.000Z"
      }
    ],
    vectorIndexes: [
      {
        indexId: "vector-index:route-embed:default",
        displayName: "Route Embeddings default vector index",
        embeddingAssetId: "route-embed",
        embeddingEndpointId: "route-embed:primary",
        vectorStore: "milvus",
        collectionName: "platform_embeddings_route_embed",
        dimension: 768,
        distanceMetric: "COSINE",
        scope: { type: "platform" },
        source: { kind: "aip_control", id: "route-embed" },
        updatedAt: "2026-06-19T00:00:00.000Z"
      }
    ],
    objectProjection: {
      generatedAt: "2026-06-19T00:00:00.000Z",
      records: Array.from({ length: 7 }, (_, index) => ({
        objectTypeId:
          index < 2
            ? "platform.AIModel"
            : index < 4
              ? "platform.ModelEndpoint"
              : index < 6
                ? "platform.ModelBinding"
                : "platform.VectorIndex",
        objectId: `route-model-resource-${index}`,
        displayName: `Route model resource ${index}`,
        properties: {},
        links: {},
        source: {
          sourceSystem: "model-resources",
          dataSourceId: "platform-model-registry",
          recordId: `route-model-resource-${index}`,
          providerId: "platform-model-registry"
        },
        updatedAt: "2026-06-19T00:00:00.000Z"
      }))
    }
  };
}

function routeActionType(id: string, projectId: string, objectTypeId: string): ActionTypeDefinition {
  return {
    id,
    version: "1",
    title: id === "route.action.update-supplier-risk" ? "Route Update Supplier Risk" : "Route Create Part Review",
    description: "Route-visible governed action type.",
    projectId,
    resourceId: `${projectId}-action-resource`,
    resourceType: "runtime-action",
    projectBinding: {
      projectId,
      resourceId: `${projectId}-action-resource`,
      resourceType: "runtime-action"
    },
    operation: id,
    objectTypes: [objectTypeId],
    ontology: {
      primaryObjectType: objectTypeId,
      affectedObjectTypes: [objectTypeId],
      effectObjectTypes: [objectTypeId]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
    parameters: [
      {
        id: "status",
        label: "Status",
        type: "string",
        required: true
      }
    ],
    validationRules: [],
    effects: [
      {
        id: `${id}.effect`,
        kind: "update",
        target: objectTypeId,
        description: "Updates a governed route object."
      }
    ],
    requiredToolboxes: ["platform.agent-studio"],
    authorization: {
      allowedRoles: ["operator"]
    },
    guardrails: ["proposal_required"]
  };
}

function routeActionRegistry(actionTypes: ActionTypeDefinition[]): ActionTypeRegistryResponse {
  return {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-06-19T00:00:00.000Z",
    version: "route-actions",
    summary: {
      actionTypes: actionTypes.length,
      executorV0Supported: 0,
      blocked: 0,
      approvalRequired: actionTypes.length,
      roleProtected: actionTypes.length,
      markingProtected: 0
    },
    actionTypes,
    configuration: {
      configured: true,
      root: "route-actions",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      roleBasedAuthorization: true,
      markingBasedAuthorization: false,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function routeMcpToolSurface(projectId: string, includeRuntimeTools = false): McpToolSurfaceResponse {
  const isSupplyProject = projectId === "supply-chain-control";
  const objectTypeId = isSupplyProject ? "Supplier" : "Part";
  const tools: McpToolSurfaceResponse["tools"] = [
    {
      id: `mcp.ontology.object-query.${projectId}.${objectTypeId}`,
      name: `ontology.query_${projectId}_${objectTypeId.toLowerCase()}`,
      title: { default: `Route Query ${objectTypeId}` },
      description: { default: `Query ${objectTypeId} objects through MCP.` },
      kind: "ontology_object_query",
      source: { kind: "ontology_registry", id: objectTypeId, objectTypeId },
      schema: { inputs: [], outputs: [] },
      governance: {
        permission: "read",
        executionMode: "read_only",
        approvalRequired: false,
        destructive: false
      },
      ontology: { objectTypeIds: [objectTypeId] },
      projectBinding: {
        projectId,
        resourceId: `${projectId}-ontology`,
        resourceType: "ontology"
      },
      endpoints: [{ method: "POST", path: "/api/objects/query" }],
      tags: ["ontology", "mcp"]
    },
    {
      id: `mcp.agent.function.${projectId}.supply-risk-agent`,
      name: `agent.run_${projectId}_supply_risk_agent`,
      title: {
        default: isSupplyProject ? "Supply Risk MCP Agent" : "Part Review MCP Agent"
      },
      description: {
        default: "Run a route-visible published agent function through MCP."
      },
      kind: "agent_function",
      source: {
        kind: "agent_studio",
        id: `${projectId}.supply-risk-agent`,
        functionId: `${projectId}.supply-risk-agent`
      },
      schema: {
        inputs: [
          {
            id: "query",
            label: { default: "Query" },
            type: "string",
            required: true
          }
        ],
        outputs: []
      },
      governance: {
        permission: "read",
        executionMode: "read_only",
        approvalRequired: false,
        destructive: false
      },
      ontology: { objectTypeIds: [objectTypeId] },
      publicationSurfaces: ["mcp_server"],
      projectBinding: {
        projectId,
        resourceId: isSupplyProject ? "supply-risk-dashboard" : "resource-one",
        resourceType: isSupplyProject ? "runtime-workshop" : "runtime-agent"
      },
      endpoints: [{ method: "POST", path: "/api/logic/runs" }],
      tags: ["agent-studio", "mcp"],
      updatedAt: "2026-06-19T00:00:00.000Z"
    }
  ];
  if (includeRuntimeTools) {
    tools.push({
      id: `mcp.runtime-tool.${projectId}.agent-list`,
      name: `agent.list_agents_${projectId}`,
      title: { default: `${projectId} internal agent list` },
      description: { default: "Internal runtime tool diagnostic." },
      kind: "runtime_tool",
      source: {
        kind: "runtime_toolbox",
        id: "agent.list_agents",
        toolboxId: "platform.agent-studio"
      },
      schema: { inputs: [], outputs: [] },
      governance: {
        permission: "read",
        executionMode: "read_only",
        approvalRequired: false,
        destructive: false
      },
      endpoints: [{ method: "POST", path: "/api/tools/run" }],
      tags: ["runtime-tool"]
    });
  }
  return {
    ok: true,
    kind: "mcp_tool_surface",
    generatedAt: "2026-06-19T00:00:00.000Z",
    version: "route-mcp-v1",
    projectId,
    summary: {
      total: tools.length,
      ontologyObjectQueries: 1,
      ontologyActions: 0,
      logicFunctions: 0,
      agentFunctions: 1,
      runtimeTools: includeRuntimeTools ? 1 : 0,
      readOnly: tools.length,
      writeCapable: 0
    },
    tools,
    gaps: [],
    nextActions: ["Use route MCP surface for tool discovery."]
  };
}

function routeDataConnectionRegistry(projectId: string): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-19T00:00:00.000Z",
    version: `route-${projectId}`,
    summary: {
      sources: 1,
      syncs: 1,
      agents: 1,
      webhooks: 1,
      ready: 4,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [
      {
        id: `${projectId}-source`,
        name: `${projectId} source`,
        kind: "database",
        status: "ready",
        runtime: "postgres_client",
        system: "PostgreSQL",
        description: "Route-scoped source.",
        owner: "user_session",
        authMode: "platform_persistence",
        ontologyDataSources: [`ontology:${projectId}:Supplier`],
        capabilities: ["discover_schema", "preview_records"],
        syncIds: [`${projectId}-sync`],
        agentIds: [`${projectId}-connector-agent`],
        webhookIds: [`${projectId}-webhook`],
        health: {
          configured: true,
          lastCheckedAt: "2026-06-19T00:00:00.000Z",
          summary: "Ready",
          diagnostics: []
        }
      }
    ],
    sourceInstances: [
      {
        instanceId: `${projectId}-source-instance`,
        sourceId: `${projectId}-source`,
        sourceName: `${projectId} source`,
        kind: "database",
        status: "ready",
        runtime: "postgres_client",
        system: "PostgreSQL",
        owner: "user_session",
        authMode: "platform_persistence",
        ontologyDataSources: [`ontology:${projectId}:Supplier`],
        capabilityIds: ["discover_schema", "preview_records"],
        syncIds: [`${projectId}-sync`],
        agentIds: [`${projectId}-connector-agent`],
        webhookIds: [`${projectId}-webhook`],
        health: {
          configured: true,
          lastCheckedAt: "2026-06-19T00:00:00.000Z",
          summary: "Ready",
          diagnostics: []
        },
        createdAt: "2026-06-18T00:00:00.000Z",
        updatedAt: "2026-06-19T00:00:00.000Z",
        credentialBoundary: {
          mode: "platform_persistence",
          configured: true,
          reference: `data-connection:${projectId}:credential`,
          status: "configured"
        },
        provenance: {
          provider: "registry_projection",
          registryVersion: `route-${projectId}`,
          configurationMode: "configured_overlay"
        }
      }
    ],
    sourceTypes: [],
    syncs: [
      {
        id: `${projectId}-sync`,
        sourceId: `${projectId}-source`,
        name: `${projectId} sync`,
        mode: "incremental",
        status: "ready",
        target: "Supplier",
        description: "Sync supplier route data.",
        schedule: "0 * * * *",
        rows: 128,
        tools: ["schema", "preview"],
        blockers: [],
        objectRefs: ["Supplier"]
      }
    ],
    agents: [
      {
        id: `${projectId}-connector-agent`,
        sourceId: `${projectId}-source`,
        name: `${projectId} connector`,
        runtime: "node_api",
        status: "ready",
        host: "connector.local",
        capabilities: ["sync"],
        diagnostics: []
      }
    ],
    webhooks: [
      {
        id: `${projectId}-webhook`,
        sourceId: `${projectId}-source`,
        name: `${projectId} webhook`,
        direction: "outbound",
        status: "ready",
        endpointPolicy: "dry_run",
        actionTypes: ["notify"],
        guardrails: ["dry_run_only"],
        description: "Webhook."
      }
    ],
    configuration: {
      configured: true,
      root: "route-test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "platform secret store",
      writebackPolicy: "proposal_required",
      audit: ["no secret values exposed"]
    },
    gaps: [],
    nextActions: [`Monitor ${projectId} sync freshness.`]
  };
}

interface AuthServiceOptions {
  groups?: string[];
  principalPermissions?: string[];
  organizationId?: string;
  defaultSpaceId?: string;
}

function authService(userId: string, username = userId, options: AuthServiceOptions = {}): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username,
        displayName: "Session User",
        organizationId: options.organizationId ?? "test-org",
        defaultSpaceId: options.defaultSpaceId ?? "test-space",
        status: "active",
        roles: [],
        groups: options.groups ?? [],
        permissions: [],
        createdAt: "2026-05-31T00:00:00.000Z",
        updatedAt: "2026-05-31T00:00:00.000Z"
      },
      session: {
        organizationId: options.organizationId ?? "test-org",
        spaceId: options.defaultSpaceId ?? "test-space",
        assurance: "multi_factor"
      },
      auth: {
        ok: true,
        kind: "platform_auth_status",
        mode: "required",
        configured: true,
        bootstrapRequired: false,
        loginRequired: true,
        devAdminBypass: false,
        passwordPolicy: {
          minLength: 6
        },
        sessions: {
          ttlSeconds: 28800,
          cookieName: "platform_identity_session"
        }
      },
      principal: {
        id: userId,
        displayName: "Session User",
        roles: [],
        groups: options.groups ?? [],
        permissions: options.principalPermissions ?? [],
        source: "verified_session"
      }
    })
  } as unknown as PlatformAuthService;
}

function unauthenticatedAuthService(): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: false,
      auth: {
        ok: true,
        kind: "platform_auth_status",
        mode: "required",
        configured: true,
        bootstrapRequired: false,
        loginRequired: true,
        devAdminBypass: false,
        passwordPolicy: {
          minLength: 6
        },
        sessions: {
          ttlSeconds: 28800,
          cookieName: "platform_identity_session"
        }
      }
    })
  } as unknown as PlatformAuthService;
}

function awarenessRouteProjectService(memberUserId: string): PlatformProjectService {
  const projects = [
    {
      ...projectRecord("project-one", memberUserId, "member"),
      name: "Project One"
    },
    {
      ...projectRecord("supply-chain-control", memberUserId, "member"),
      name: "Supply Chain Control"
    }
  ];
  const routeResource = (
    projectId: string,
    resourceId: string,
    name: string,
    resourceType: string,
    section: string
  ): PlatformProjectResourceRecord => ({
    projectId,
    resourceId,
    name,
    kind: "workspace",
    resourceType,
    section,
    status: "active",
    icon: "bot",
    createdAt: "2026-06-19T00:00:00.000Z",
    createdBy: memberUserId,
    updatedAt: "2026-06-19T00:00:00.000Z",
    updatedBy: memberUserId,
    tags: [resourceType]
  });
  const resources = new Map<string, PlatformProjectResourceRecord[]>([
    [
      "project-one",
      [
        routeResource("project-one", "resource-one", "Route aware agent", "runtime-agent", "agentStudio"),
        routeResource("project-one", "production-dataset", "Production dataset", "upload-files", "analysis")
      ]
    ],
    [
      "supply-chain-control",
      [
        routeResource(
          "supply-chain-control",
          "supply-risk-dashboard",
          "Supply risk dashboard",
          "runtime-workshop",
          "workshop"
        )
      ]
    ]
  ]);
  const files = new Map<
    string,
    Array<{
      projectId: string;
      resourceId: string;
      fileId: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      sha256: string;
      createdAt: string;
      createdBy: string;
    }>
  >([
    [
      "project-one:resource-one",
      [
        {
          projectId: "project-one",
          resourceId: "resource-one",
          fileId: "route-agent-doc",
          fileName: "route-agent-doc.md",
          mimeType: "text/markdown",
          sizeBytes: 1536,
          sha256: "sha-route-agent-doc",
          createdAt: "2026-06-19T00:00:00.000Z",
          createdBy: memberUserId
        }
      ]
    ],
    [
      "project-one:production-dataset",
      [
        {
          projectId: "project-one",
          resourceId: "production-dataset",
          fileId: "production-dataset-csv",
          fileName: "production-dataset.csv",
          mimeType: "text/csv",
          sizeBytes: 4096,
          sha256: "sha-production-dataset",
          createdAt: "2026-06-19T00:00:00.000Z",
          createdBy: memberUserId
        }
      ]
    ],
    [
      "supply-chain-control:supply-risk-dashboard",
      [
        {
          projectId: "supply-chain-control",
          resourceId: "supply-risk-dashboard",
          fileId: "supplier-risk-brief",
          fileName: "supplier-risk-brief.pdf",
          mimeType: "application/pdf",
          sizeBytes: 8192,
          sha256: "sha-supplier-risk-brief",
          createdAt: "2026-06-19T00:00:00.000Z",
          createdBy: memberUserId
        }
      ]
    ]
  ]);
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  const canAccess = (options: PlatformProjectAccessOptions = {}) =>
    options.actor === memberUserId || options.unrestricted === true;
  return {
    listProjects: async (
      options: {
        limit?: number;
        status?: string | null;
      } & PlatformProjectAccessOptions = {}
    ) => ({
      ok: true,
      kind: "platform_projects",
      generatedAt: "2026-06-19T00:00:00.000Z",
      total: canAccess(options) ? projects.length : 0,
      items: canAccess(options) ? projects : [],
      page: { limit: 100, nextCursor: null }
    }),
    getProject: async (projectId: string, options: PlatformProjectAccessOptions = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-19T00:00:00.000Z",
      project: canAccess(options) ? (projects.find((project) => project.projectId === projectId) ?? null) : null
    }),
    listResourceTypes: async () => ({
      ok: true,
      kind: "platform_project_resource_types",
      generatedAt: "2026-06-19T00:00:00.000Z",
      resourceTypes: [
        {
          id: "runtime-agent",
          category: "application",
          icon: "robot",
          titleKey: "agent",
          descriptionKey: "agent description",
          createMode: "navigate",
          resourceKind: "workspace",
          section: "agentStudio",
          keywords: ["agent", "studio"],
          actions: { create: true, rename: true, archive: true, delete: false }
        },
        {
          id: "runtime-workshop",
          category: "application",
          icon: "layout",
          titleKey: "workshop",
          descriptionKey: "workshop description",
          createMode: "navigate",
          resourceKind: "workspace",
          section: "workshop",
          keywords: ["workshop", "dashboard"],
          actions: { create: true, rename: true, archive: true, delete: false }
        }
      ]
    }),
    listResources: async (
      projectId: string,
      options: {
        limit?: number;
        status?: string | null;
      } & PlatformProjectAccessOptions = {}
    ) => {
      const projectResources = canAccess(options) ? (resources.get(projectId) ?? []) : [];
      return {
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-06-19T00:00:00.000Z",
        total: projectResources.length,
        items: projectResources,
        page: { limit: 100, nextCursor: null }
      };
    },
    getResource: async (projectId: string, resourceId: string, options: PlatformProjectAccessOptions = {}) => {
      if (!canAccess(options)) {
        const error = new Error("project resource access is forbidden") as Error & { status: number };
        error.status = 403;
        throw error;
      }
      const resource = (resources.get(projectId) ?? []).find((candidate) => candidate.resourceId === resourceId);
      if (!resource) {
        const error = new Error("project resource not found") as Error & {
          status: number;
        };
        error.status = 404;
        throw error;
      }
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-19T00:00:00.000Z",
        resource
      };
    },
    createProject: unused,
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listProjectMembers: async () => ({ members: [] }),
    listResourceFiles: async (
      projectId: string,
      resourceId: string,
      options: { limit?: number } & PlatformProjectAccessOptions = {}
    ) => {
      if (!canAccess(options)) {
        const error = new Error("project resource file access is forbidden") as Error & { status: number };
        error.status = 403;
        throw error;
      }
      const resourceFiles = files.get(`${projectId}:${resourceId}`) ?? [];
      return {
        ok: true,
        kind: "platform_project_resource_files",
        generatedAt: "",
        total: resourceFiles.length,
        items: resourceFiles.slice(0, options.limit ?? resourceFiles.length),
        page: { limit: 500, nextCursor: null }
      };
    },
    readResourceFile: async (
      projectId: string,
      resourceId: string,
      fileId: string,
      options: PlatformProjectAccessOptions = {}
    ) => {
      if (!canAccess(options)) {
        const error = new Error("project resource file access is forbidden") as Error & { status: number };
        error.status = 403;
        throw error;
      }
      const file = (files.get(`${projectId}:${resourceId}`) ?? []).find((candidate) => candidate.fileId === fileId);
      if (!file) {
        const error = new Error("project resource file not found") as Error & {
          status: number;
        };
        error.status = 404;
        throw error;
      }
      const contentByFileId = new Map([
        ["route-agent-doc", "Route agent docs: inspect supplier runbook before answering route requests."],
        ["production-dataset-csv", "plant,shift,units\nSFO,A,120"],
        ["supplier-risk-brief", "Supplier risk brief PDF preview"]
      ]);
      return {
        file,
        content: Buffer.from(contentByFileId.get(file.fileId) ?? file.fileName, "utf8")
      };
    }
  } as unknown as PlatformProjectService;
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
      project:
        options.unrestricted || options.actor === memberUserId ? projectRecord(projectId, memberUserId, role) : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async (projectId) => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-05T00:00:00.000Z",
      total: projectId === "project-one" ? 2 : 0,
      items:
        projectId === "project-one"
          ? [projectResource(memberUserId, "resource-one"), projectResource(memberUserId, "resource-two")]
          : [],
      page: { limit: 100, nextCursor: null }
    }),
    getResource: async (projectId, resourceId, options = {}) => {
      if (options.actor !== memberUserId && options.unrestricted !== true) {
        const error = new Error("project resource access is forbidden") as Error & { status: number };
        error.status = 403;
        throw error;
      }
      const resource =
        projectId === "project-one" && (resourceId === "resource-one" || resourceId === "resource-two")
          ? projectResource(memberUserId, resourceId)
          : null;
      if (!resource) {
        const error = new Error("project resource not found") as Error & {
          status: number;
        };
        error.status = 404;
        throw error;
      }
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-05T00:00:00.000Z",
        resource
      };
    },
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function projectResource(actor: string, resourceId = "resource-one"): PlatformProjectResourceRecord {
  return {
    projectId: "project-one",
    resourceId,
    name: "Agent One",
    kind: "workspace",
    resourceType: "runtime-agent",
    status: "active",
    icon: "bot",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: actor,
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: actor,
    tags: []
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
    members: [
      {
        principalId: memberUserId,
        role,
        addedAt: "2026-06-05T00:00:00.000Z",
        addedBy: "owner_user"
      }
    ]
  };
}

async function withAgentApi(
  service: PlatformAgentStudioService,
  run: (context: {
    request: (path: string, init?: { method?: string; body?: JsonObject }) => Promise<ApiResponse>;
    rawRequest: (path: string, init?: { method?: string; body?: JsonObject }) => Promise<RawApiResponse>;
  }) => Promise<void>,
  auth?: PlatformAuthService,
  projects?: PlatformProjectService,
  routeContext: Partial<Parameters<typeof handleAgentRoutes>[3]> = {}
): Promise<void> {
  const routeAuth = auth ?? authService("route-viewer");
  const routeProjects = projects ?? projectService("viewer", "route-viewer");
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleAgentRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"), {
        agents: service,
        auth: routeAuth,
        projects: routeProjects,
        ...routeContext
      });
      if (!handled) {
        response.writeHead(404, {
          "Content-Type": "application/json; charset=utf-8"
        });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(routeErrorStatus(error), {
        "Content-Type": "application/json; charset=utf-8"
      });
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    const rawRequest = async (path: string, init?: { method?: string; body?: JsonObject }): Promise<RawApiResponse> => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method: init?.method ?? "GET",
        ...(init?.body
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(init.body)
            }
          : {})
      });
      return {
        status: response.status,
        headers: response.headers,
        body: await response.text()
      };
    };
    await run({
      request: async (path, init) => {
        const response = await rawRequest(path, init);
        return {
          status: response.status,
          body: JSON.parse(response.body) as JsonObject
        };
      },
      rawRequest
    });
  } finally {
    await close(server);
  }
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}
