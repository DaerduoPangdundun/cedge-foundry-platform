import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RegisteredToolDescriptor, ToolboxDescriptor, ToolRunResponse } from "#shared";
import type {
  PlatformAgentJobRecord,
  PlatformAgentJobProgress,
  PlatformAgentProjectBinding,
  PlatformAgentRuntimeDynamicNodeQueueResponse,
  PlatformAgentRuntimeDynamicNodeQueueSummary,
  PlatformAgentRunResponse,
  PlatformAgentTestRunResponse
} from "#shared/agents";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformMemoryService,
  PlatformObjectService,
  PlatformSystemService,
  PlatformToolRun,
  PlatformToolService,
  PlatformToolboxTools,
  PlatformWorkflowLineageService
} from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import {
  createPlatformAgentStudioService,
  evaluateAgentHarnessCase
} from "./platform_agents.js";
import { DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS } from "../../presets/core/platform_core_runtime_model.js";
import { createPlatformCoreToolService } from "../../presets/core/platform_core_runtime_tools.js";
import { createPlatformAgentAwarenessProvider } from "./platform_agent_awareness_context.js";
import {
  PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME
} from "./platform_agent_awareness_tool_names.js";
import {
  platformAgentJobProgressChanged
} from "./platform_agent_job_store.js";
import type {
  PlatformAgentJobProgressPublication,
  PlatformAgentStudioServiceOptions
} from "./platform_agent_contract.js";
import {
  AGENT_RESOURCE_TYPE,
  normalizeAgentProjectBinding,
  PlatformAgentError
} from "./platform_agent_model.js";
import { createInMemoryPlatformAgentProviderUsageLedger } from "./platform_agent_provider_usage_ledger.js";
import {
  PROJECT_ID,
  RESOURCE_ID,
  dynamicModelTurnProgress,
  expiredDynamicModelTurnProgress,
  agentJobRecord,
  agentJobProgress,
  agentTestRunResponse,
  dynamicToolBatchProgress,
  queryObjectsToolService,
  agentCheckpointToolService,
  longTurnMemoryToolService,
  delayWithSignal,
  awarenessProjectService,
  projectRecord,
  projectResource,
  emptyRuntimeDynamicNodeQueueSummary,
  runnerHandoffPackets,
  scope,
  verifiedOperationContext
} from "./platform_agent_resource_binding.test_support.js";

describe("platform agent scope and handoff", () => {
it("requires a normalized runtime-agent resource anchor", () => {
    assert.throws(
      () => normalizeAgentProjectBinding({ projectId: PROJECT_ID, resourceType: AGENT_RESOURCE_TYPE }, {}),
      /requires projectId and resourceId/
    );
    assert.throws(
      () => normalizeAgentProjectBinding({ projectId: PROJECT_ID, resourceId: RESOURCE_ID, resourceType: "runtime-logic" }, {}),
      /resourceType must be runtime-agent/
    );

    assert.deepEqual(normalizeAgentProjectBinding(scope(), {}), scope().projectBinding);
  });

it("asserts runner handoff evidence from job progress", () => {
    const run = {
      ...agentTestRunResponse(),
      answer: "Runner handoff answer.",
      toolCalls: []
    };
    const { auditPacket, executionPacket, followUpPacket, resultPacket } = runnerHandoffPackets(
      "agent-1",
      "job-1",
      "/api/agents/agent-1/jobs/job-1/progress?projectId=demo"
    );
    const progress: PlatformAgentJobProgress = {
      stage: "running",
      message: "Runner handoff captured.",
      updatedAt: "2026-06-16T00:00:00.000Z",
      totalSteps: 1,
      completedSteps: 0,
      failedSteps: 0,
      steps: [],
      plan: {
        planId: "agent-run-plan:v1",
        version: 1,
        updatedAt: "2026-06-16T00:00:00.000Z",
        resumeHint: {
          nodeId: "agent-plan:model:turn:1",
          retryable: true,
          reason: "Resume model turn from compacted context.",
          attempt: 1,
          maxAttempts: 2,
          updatedAt: "2026-06-16T00:00:00.000Z"
        },
        nodes: [],
        edges: []
      },
      contextCompaction: {
        version: 1,
        status: "compacted",
        updatedAt: "2026-06-16T00:00:00.000Z",
        reason: "event_budget",
        sourceEventCount: 12,
        retainedEventCount: 3,
        budget: {
          maxEvents: 3,
          maxEvidenceRefs: 2
        },
        summary: {
          completedNodeIds: ["agent-plan:validate"],
          pendingNodeIds: ["agent-plan:model:turn:1"],
          failedNodeIds: [],
          runningNodeIds: [],
          resumeNodeId: "agent-plan:model:turn:1",
          retryable: true,
          draftVersion: 2
        }
      },
      runnerHandoff: {
        source: "runner",
        updatedAt: "2026-06-16T00:00:00.000Z",
        executionPacket,
        auditPacket,
        resultPacket,
        followUpPacket
      }
    };

    const assertions = evaluateAgentHarnessCase({
      caseId: "runner-handoff-case",
      input: "Assert runner handoff.",
      expect: {
        answerIncludes: ["Runner handoff"],
        runnerHandoff: {
          source: "runner",
          packetSchemas: [
            "agent-studio.progress-action-execution.v1",
            "agent-studio.progress-action-runner-audit.v1",
            "agent-studio.progress-action-runner-result.v1",
            "agent-studio.progress-action-runner-follow-up.v1"
          ],
          executionTransport: "http_get",
          executionTargetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
          auditPlanKind: "http_request",
          auditRunnable: true,
          resultStatus: "completed",
          resultPlanKind: "http_request",
          followUpAction: "refresh_snapshot",
          followUpTransport: "http_get",
          followUpTargetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
          packetChainValid: true,
          progressStage: "running",
          planResumeNodeId: "agent-plan:model:turn:1",
          planResumeRetryable: true,
          contextCompactionStatus: "compacted",
          contextCompactionUsable: true,
          contextCompactionReadinessReason: "ready",
          contextCompactionResumeNodeId: "agent-plan:model:turn:1"
        }
      }
    }, run, progress);

    assert.equal(assertions.every((assertion) => assertion.passed), true);
    assert.equal(assertions.some((assertion) => assertion.id === "runner_handoff.exists"), true);
    assert.equal(assertions.some((assertion) => assertion.id === "runner_handoff.packet_schemas"), true);

    const failedAssertions = evaluateAgentHarnessCase({
      caseId: "runner-handoff-failure-case",
      input: "Assert runner handoff failure.",
      expect: {
        runnerHandoff: {
          resultStatus: "failed",
          followUpAction: "retry_execution",
          contextCompactionResumeNodeId: "agent-plan:tools:turn:1"
        }
      }
    }, run, progress);

    assert.equal(failedAssertions.some((assertion) =>
      assertion.id === "runner_handoff.result_status" && !assertion.passed
    ), true);
    assert.equal(failedAssertions.some((assertion) =>
      assertion.id === "runner_handoff.follow_up_action" && !assertion.passed
    ), true);
    assert.equal(failedAssertions.some((assertion) =>
      assertion.id === "runner_handoff.context_compaction_resume_node_id" && !assertion.passed
    ), true);

    const tamperedProgress: PlatformAgentJobProgress = {
      ...progress,
      runnerHandoff: {
        ...progress.runnerHandoff!,
        resultPacket: {
          schema: "agent-studio.progress-action-runner-result.v1",
          auditPacket: {
            schema: "agent-studio.progress-action-runner-audit.v1",
            executionPacket: progress.runnerHandoff!.executionPacket,
            plan: { kind: "http_request", method: "GET", targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo" },
            runnable: false
          },
          outcome: {
            status: "completed",
            planKind: "http_request"
          }
        },
        followUpPacket: {
          schema: "agent-studio.progress-action-runner-follow-up.v1",
          resultPacket: {
            schema: "agent-studio.progress-action-runner-result.v1",
            auditPacket: progress.runnerHandoff!.auditPacket,
            outcome: {
              status: "failed",
              planKind: "http_request",
              error: "tampered"
            }
          },
          followUp: {
            action: "refresh_snapshot",
            targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
            transport: "http_get"
          }
        }
      }
    };
    const tamperedAssertions = evaluateAgentHarnessCase({
      caseId: "runner-handoff-chain-errors",
      input: "Assert runner handoff chain errors.",
      expect: {
        runnerHandoff: {
          packetChainValid: false,
          packetChainErrors: ["result_audit_mismatch", "follow_up_result_mismatch"]
        }
      }
    }, run, tamperedProgress);
    assert.equal(tamperedAssertions.every((assertion) => assertion.passed), true);

    const sseTargetPath = "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-10";
    const ssePackets = runnerHandoffPackets(
      "agent-1",
      "job-1",
      sseTargetPath,
      { eventId: "event-11", statusCode: 200 },
      "sse_subscribe"
    );
    const sseProgress: PlatformAgentJobProgress = {
      ...progress,
      runnerHandoff: {
        source: "runner",
        updatedAt: "2026-06-16T00:01:00.000Z",
        executionPacket: ssePackets.executionPacket,
        auditPacket: ssePackets.auditPacket,
        resultPacket: ssePackets.resultPacket,
        followUpPacket: ssePackets.followUpPacket
      }
    };
    const sseAssertions = evaluateAgentHarnessCase({
      caseId: "runner-handoff-sse-case",
      input: "Assert SSE runner handoff.",
      expect: {
        runnerHandoff: {
          executionTransport: "sse_subscribe",
          executionTargetPath: sseTargetPath,
          auditPlanKind: "sse_subscribe",
          resultStatus: "completed",
          resultPlanKind: "sse_subscribe",
          followUpAction: "continue_stream",
          followUpTransport: "sse_subscribe",
          followUpTargetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-11",
          packetChainValid: true
        }
      }
    }, run, sseProgress);
    assert.equal(sseAssertions.every((assertion) => assertion.passed), true);

    const routeAnchor = "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress";
    const routePackets = runnerHandoffPackets(
      "agent-1",
      "job-1",
      routeAnchor,
      { routeAnchor },
      "route"
    );
    const routeProgress: PlatformAgentJobProgress = {
      ...progress,
      runnerHandoff: {
        source: "runner",
        updatedAt: "2026-06-16T00:02:00.000Z",
        executionPacket: routePackets.executionPacket,
        auditPacket: routePackets.auditPacket,
        resultPacket: routePackets.resultPacket,
        followUpPacket: routePackets.followUpPacket
      }
    };
    const routeAssertions = evaluateAgentHarnessCase({
      caseId: "runner-handoff-route-case",
      input: "Assert route runner handoff.",
      expect: {
        runnerHandoff: {
          executionTransport: "route",
          executionTargetPath: routeAnchor,
          auditPlanKind: "route_navigation",
          resultStatus: "completed",
          resultPlanKind: "route_navigation",
          followUpAction: "open_route",
          followUpTransport: "route",
          followUpTargetPath: routeAnchor,
          packetChainValid: true
        }
      }
    }, run, routeProgress);
    assert.equal(routeAssertions.every((assertion) => assertion.passed), true);

    const unsafeRouteProgress: PlatformAgentJobProgress = {
      ...routeProgress,
      plan: {
        ...routeProgress.plan!,
        resumeHint: {
          ...routeProgress.plan!.resumeHint!,
          retryable: false
        }
      }
    };
    const unsafeRouteAssertions = evaluateAgentHarnessCase({
      caseId: "runner-handoff-route-recovery-mismatch",
      input: "Reject unsafe route runner follow-up.",
      expect: {
        resumeRecovery: {
          status: "critical",
          recommendedAction: "inspect_payload",
          reasons: ["resume_retry_not_allowed", "cursor_missing"]
        },
        runnerHandoff: {
          followUpAction: "open_route",
          packetChainValid: false,
          packetChainErrors: ["follow_up_resume_recovery_mismatch"]
        }
      }
    }, run, unsafeRouteProgress);
    assert.equal(unsafeRouteAssertions.every((assertion) => assertion.passed), true);
  });

it("records runner handoff evidence on the owning job progress", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runner-handoff-record-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Scheduled harness answer.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Runner handoff recorder",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Record runner handoff evidence."
    });
    const { auditPacket, executionPacket, followUpPacket, resultPacket } = runnerHandoffPackets(
      created.draft.agentId,
      enqueued.job.jobId,
      `/api/agents/${created.draft.agentId}/jobs/${enqueued.job.jobId}/progress?projectId=${PROJECT_ID}`,
      { statusCode: 200 }
    );

    const audited = await service.recordJobRunnerHandoff?.(created.draft.agentId, enqueued.job.jobId, {
      ...scope(),
      actor: "runner-worker",
      runnerHandoff: {
        source: "runner",
        executionPacket,
        auditPacket
      }
    });
    assert.equal(audited?.job.progress?.runnerHandoff?.auditPacket, auditPacket);
    assert.equal(audited?.job.progress?.runnerHandoff?.resultPacket, undefined);

    const recorded = await service.recordJobRunnerHandoff?.(created.draft.agentId, enqueued.job.jobId, {
      ...scope(),
      actor: "runner-worker",
      runnerHandoff: {
        source: "runner",
        executionPacket,
        auditPacket,
        resultPacket,
        followUpPacket
      }
    });
    const saved = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());

    assert.equal(recorded?.job.progress?.runnerHandoff?.source, "runner");
    assert.deepEqual(saved?.progress?.runnerHandoff?.executionPacket, executionPacket);
    assert.equal(saved?.progress?.message, "Recorded runner handoff evidence.");
    assert.deepEqual(saved?.progress?.events?.at(-1)?.metadata, {
      source: "runner",
      packetSchemas: [
        "agent-studio.progress-action-execution.v1",
        "agent-studio.progress-action-runner-audit.v1",
        "agent-studio.progress-action-runner-result.v1",
        "agent-studio.progress-action-runner-follow-up.v1"
      ]
    });

    const assertions = evaluateAgentHarnessCase({
      caseId: "recorded-runner-handoff",
      input: "Assert recorded runner handoff.",
      expect: {
        runnerHandoff: {
          source: "runner",
          executionTransport: "http_get",
          auditPlanKind: "http_request",
          auditRunnable: true,
          resultStatus: "completed",
          resultPlanKind: "http_request",
          followUpAction: "refresh_snapshot",
          followUpTransport: "http_get",
          progressStage: "queued"
        }
      }
    }, agentTestRunResponse(created.draft.agentId), saved?.progress);
    assert.equal(assertions.every((assertion) => assertion.passed), true);
  });

it("rejects tampered runner handoff packet chains before recording progress evidence", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runner-handoff-validation-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Runner handoff validation",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Reject tampered runner handoff evidence."
    });
    const { auditPacket, executionPacket } = runnerHandoffPackets(
      created.draft.agentId,
      enqueued.job.jobId,
      `/api/agents/${created.draft.agentId}/jobs/${enqueued.job.jobId}/progress?projectId=${PROJECT_ID}`
    );
    const resultPacket = {
      schema: "agent-studio.progress-action-runner-result.v1",
      auditPacket: {
        ...auditPacket,
        runnable: false
      },
      outcome: {
        status: "completed",
        planKind: "http_request"
      }
    };
    const followUpPacket = {
      schema: "agent-studio.progress-action-runner-follow-up.v1",
      resultPacket: {
        ...resultPacket,
        outcome: {
          status: "failed",
          planKind: "http_request",
          error: "tampered"
        }
      },
      followUp: {
        action: "refresh_snapshot",
        targetPath: `/api/agents/${created.draft.agentId}/jobs/${enqueued.job.jobId}/progress?projectId=${PROJECT_ID}`,
        transport: "http_get"
      }
    };

    await assert.rejects(
      () => service.recordJobRunnerHandoff!(created.draft.agentId, enqueued.job.jobId, {
        ...scope(),
        actor: "runner-worker",
        runnerHandoff: {
          source: "runner",
          executionPacket,
          auditPacket,
          resultPacket,
          followUpPacket
        }
      }),
      /invalid_result_packet, result_audit_mismatch, invalid_follow_up_packet, follow_up_result_mismatch/
    );
    const saved = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    assert.equal(saved?.progress?.runnerHandoff, undefined);
    assert.equal(saved?.progress?.events?.some((event) => event.message === "Recorded runner handoff evidence."), false);
  });

it("does not allow an established agent to move to another project resource", () => {
    const existing = scope().projectBinding;

    assert.throws(
      () => normalizeAgentProjectBinding(scope({ resourceId: "other-resource" }), { existing }),
      /resourceId cannot change/
    );
    assert.throws(
      () => normalizeAgentProjectBinding(scope({ projectId: "other-project" }), { existing }),
      /projectId cannot change/
    );
  });

it("requires resource scope for create, update, publish, and runs", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-resource-binding-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );

    await assert.rejects(
      () => service.create({ projectId: PROJECT_ID, name: "Unanchored agent", actor: "route-test" }),
      PlatformAgentError
    );

    const created = await service.create({
      ...scope(),
      name: "Anchored agent",
      actor: "route-test"
    });
    assert.equal(created.draft.projectId, PROJECT_ID);
    assert.equal(created.draft.resourceId, RESOURCE_ID);
    assert.equal(created.draft.resourceType, AGENT_RESOURCE_TYPE);

    await assert.rejects(
      () => service.update(created.draft.agentId, {
        organizationId: scope().organizationId,
        spaceId: scope().spaceId,
        name: "Missing scope",
        actor: "route-test"
      } as never),
      /requires projectId and resourceId/
    );
    await assert.rejects(
      () => service.publish(created.draft.agentId, { ...scope({ resourceId: "other-resource" }), actor: "route-test" }),
      /resourceId cannot change/
    );
    await assert.rejects(
      () => service.testRun(created.draft.agentId, {
        organizationId: scope().organizationId,
        spaceId: scope().spaceId,
        input: "Preview",
        actor: "route-test"
      } as never),
      /requires projectId and resourceId/
    );
  });

it("normalizes official parameterInputs before persisting queued runs", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-parameter-input-job-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Parameter input queue agent",
      actor: "route-test"
    });
    await service.update(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      variables: [{
        variableId: "region",
        kind: "string",
        name: "Region"
      }]
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });

    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Summarize the selected region.",
      parameterInputs: {
        region: { type: "string", value: "Singapore" }
      }
    });

    assert.deepEqual(enqueued.job.request.variables, { region: "Singapore" });
  });

it("runs the current Agent Studio service path with platform awareness and context search", async () => {
    const projects = awarenessProjectService();
    const persistence = createMemoryPlatformPersistence();
    let observedSearchScope: Record<string, unknown> | undefined;
    const system: PlatformSystemService = {
      health: () => ({ ok: true, runtime: "test", llmConfigured: true }),
      summary: () => ({ ok: true, kind: "platform_system_summary" }),
      search: async (query, limit, _kind, searchScope) => {
        observedSearchScope = searchScope as Record<string, unknown> | undefined;
        return {
          ok: true,
          query,
          limit,
          results: [{
            score: 2,
            kind: "project_resource",
            id: "supply-risk-dashboard",
            title: "Supply risk dashboard",
            context: "Supply Chain Control",
            text: "cross-project dashboard visible to the operator",
            raw: { projectId: "supply-chain-control" }
          }]
        };
      },
      searchDiagnostics: async () => ({ ok: true, query: "", diagnostics: [] }),
      listSessions: async () => []
    };
    let observedMemoryDatasetId: string | undefined = "not-called";
    let observedMemoryScope: Parameters<PlatformMemoryService["searchLongTurn"]>[3] | undefined;
    const memory = {
      listLongTurn: async (scope: Parameters<PlatformMemoryService["listLongTurn"]>[0]) => ({
        ok: true,
        generatedAt: "2026-06-19T00:00:00.000Z",
        datasets: [{
          datasetId: "ops-runbook-memory",
          title: "Operations Runbook Memory",
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          projectId: scope.projectId,
          resourceId: "memory-1",
          resourceType: "long-turn-memory",
          indexId: "platform_long_turn_memory",
          documents: 2,
          chunks: 9,
          embedded: 9,
          updatedAt: "2026-06-18T12:00:00.000Z"
        }]
      }),
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        _limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3]
      ) => {
        observedMemoryDatasetId = datasetId;
        observedMemoryScope = scope;
        return {
          ok: true,
          query,
          datasetId,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          projectId: scope.projectId,
          indexId: scope.indexId,
          retrieval: "keyword",
          results: [{
            chunkId: "ops-runbook-memory:handoff:1",
            datasetId: "ops-runbook-memory",
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            indexId: scope.indexId,
            documentId: "ops-handoff",
            documentTitle: "Operations handoff memory",
            chunkIndex: 0,
            title: "Operations handoff memory #1",
            text: "Operations runbook memory says supply risk reviews happen before Friday shift handoff.",
            tags: ["ops", "handoff"],
            memoryId: "memory-hit-1",
            updatedAt: "2026-06-18T12:00:00.000Z",
            score: 0.81
          }]
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    let observedLineageScope: Parameters<PlatformWorkflowLineageService["lineage"]>[1] | undefined;
    const workflowLineage = {
      lineage: async (_locale: string, lineageScope: Parameters<PlatformWorkflowLineageService["lineage"]>[1]) => {
        observedLineageScope = lineageScope;
        return {
          ok: true,
          kind: "workflow_lineage",
          generatedAt: "2026-06-19T00:00:00.000Z",
          runtimeId: "foundry-platform",
          workflowName: "Operations workflow",
          settings: {
            workflowName: "Operations workflow",
            updatedAt: "2026-06-18T00:00:00.000Z"
          },
          workspaceLabel: "Operations",
          workspaceDescription: "Operations workflow lineage",
          branchName: "main",
          nodes: [{
            id: "supply-risk-dashboard",
            kind: "workshop",
            label: "Supply risk dashboard",
            subtitle: "Dashboard",
            status: "ready",
            x: 0,
            y: 0,
            icon: "dashboard",
            branchState: "live",
            resourceId: "supply-risk-dashboard",
            provenance: {
              sourceContract: "test",
              confidence: "declared",
              diagnostics: []
            }
          }, {
            id: "agent-1",
            kind: "aip",
            label: "Operations Agent",
            subtitle: "Agent",
            status: "partial",
            x: 1,
            y: 0,
            icon: "robot",
            branchState: "changed",
            resourceId: "agent-1",
            provenance: {
              sourceContract: "test",
              confidence: "declared",
              diagnostics: []
            }
          }],
          edges: [{
            id: "dashboard-to-agent",
            from: "supply-risk-dashboard",
            to: "agent-1",
            label: "informs",
            relationType: "informs",
            branchState: "changed",
            provenance: {
              sourceContract: "test",
              confidence: "declared"
            }
          }],
          branchResources: [{
            id: "agent-1",
            name: "Operations Agent",
            kind: "aip",
            status: "partial",
            change: "changed",
            owner: "operator",
            updatedAt: "2026-06-18T00:00:00.000Z",
            summary: "Agent is informed by the supply risk dashboard."
          }],
          history: [],
          relationships: {
            relationships: [{
              id: "rel-dashboard-agent",
              from: "supply-risk-dashboard",
              to: "agent-1",
              label: "informs",
              relationType: "informs",
              branchState: "changed",
              updatedAt: "2026-06-18T00:00:00.000Z"
            }],
            removedEdgeIds: [],
            updatedAt: "2026-06-18T00:00:00.000Z"
          },
          stats: {
            resources: 2,
            changed: 1,
            blocked: 0,
            partial: 1
          },
          provenance: {
            providers: ["test"],
            diagnostics: []
          }
        };
      }
    } satisfies Pick<PlatformWorkflowLineageService, "lineage">;
    const tools = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "agent-service-awareness-tool-test" },
      persistence,
      { system: () => system, memory: () => memory }
    );
    let modelCalls = 0;
    let firstModelPayload = "";
    let secondModelPayload = "";
    const service = createPlatformAgentStudioService(
      { namespace: "agent-service-awareness-integration-test" },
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
          system,
          memory,
          workflowLineage,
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
                toolCalls: [{
                  id: "search-account-platform-context",
                  name: "agent_search_platform_context",
                  arguments: {
                    query: "supply risk dashboard",
                    scope: "account",
                    limit: 5
                  }
                }]
              };
            }
            secondModelPayload = serialized;
            return {
              content: "I found the account-level Supply risk dashboard.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Globally aware agent",
      toolBindings: [
        { toolName: PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME },
        { toolName: PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME }
      ],
      actor: "operator-1"
    });

    const run = await service.testRun(created.draft.agentId, {
      ...scope(),
      actor: "operator-1",
      credentialActor: {
        userId: "operator-1",
        username: "operator@example.com",
        displayName: "Operator One",
        organizationId: "org-ops",
        spaceId: "space-ops",
        teamIds: ["ops-team"]
      },
      conversationId: "conversation-debug-persisted",
      input: "Across my account, what related supply risk context can you see?"
    }, verifiedOperationContext());
    const persistedDebugRuns = await service.listRuns(created.draft.agentId, 10, scope());
    const awarenessTrace = run.trace.find((event) => event.type === "read_instructions")?.metadata?.platformAwareness as Record<string, unknown> | undefined;

    assert.equal(run.status, "completed");
    assert.equal(run.answer, "I found the account-level Supply risk dashboard.");
    assert.equal(run.conversationId, "conversation-debug-persisted");
    assert.equal(run.runMode, "test");
    assert.ok(persistence.listEvents);
    const testedEvents = await persistence.listEvents({
      organizationId: "org-agent-resource-binding-test",
      spaceId: "space-agent-resource-binding-test",
      namespace: "agent-service-awareness-integration-test",
      area: "agents",
      eventTypes: ["agents.agent.tested"]
    });
    assert.equal(testedEvents.length, 1);
    assert.equal(testedEvents[0]?.recordId, created.draft.agentId);
    assert.equal(persistedDebugRuns.total, 1);
    assert.equal(persistedDebugRuns.runs[0]?.conversationId, "conversation-debug-persisted");
    assert.equal(persistedDebugRuns.runs[0]?.runMode, "test");
    assert.equal(modelCalls, 2);
    assert.match(firstModelPayload, /Scope is limited to the current project by default/);
    assert.match(firstModelPayload, /Lightweight platform catalog signals/);
    assert.match(firstModelPayload, /long_turn_memory: 1 dataset\(s\)/);
    assert.match(firstModelPayload, /Tool selection is staged/);
    assert.doesNotMatch(firstModelPayload, /agent\.list_workflow_lineage/);
    assert.doesNotMatch(firstModelPayload, /Current project workflow lineage:/);
    assert.doesNotMatch(firstModelPayload, /supply-risk-dashboard -> agent-1/);
    assert.match(secondModelPayload, /Supply risk dashboard/);
    assert.doesNotMatch(secondModelPayload, /Operations runbook memory/);
    assert.equal(run.toolCalls.length, 1);
    const contextSearchCall = run.toolCalls.find((call) => call.name === "agent.search_platform_context");
    assert.equal(contextSearchCall?.ok, true, JSON.stringify(contextSearchCall));
    assert.deepEqual(observedSearchScope, {
      actor: "operator-1",
      organizationId: "org-agent-resource-binding-test",
      spaceId: "space-agent-resource-binding-test",
      actorGroups: ["ops-team"],
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: AGENT_RESOURCE_TYPE
    });
    assert.equal((contextSearchCall?.resultPreview as { scope?: string } | undefined)?.scope, "current_project");
    assert.equal(observedMemoryDatasetId, "not-called");
    assert.equal(observedMemoryScope, undefined);
    assert.deepEqual(observedLineageScope, {
      organizationId: "org-ops",
      spaceId: "space-ops",
      projectId: PROJECT_ID
    });
    assert.equal(awarenessTrace?.organizationId, "org-ops");
    assert.equal(awarenessTrace?.spaceId, "space-ops");
    assert.equal(awarenessTrace?.accountProjectCount, 1);
    assert.equal(awarenessTrace?.globalIndexResultCount, 1);
    assert.equal(awarenessTrace?.longTurnMemoryDatasetCount, 1);
    assert.equal(awarenessTrace?.longTurnMemoryChunkCount, 9);
    assert.deepEqual(awarenessTrace?.longTurnMemoryDatasetIds, ["ops-runbook-memory"]);
    assert.equal(awarenessTrace?.workflowLineageNodeCount, 2);
    assert.equal(awarenessTrace?.workflowLineageEdgeCount, 1);
    assert.equal(awarenessTrace?.workflowLineageRelationshipCount, 1);
    assert.equal(awarenessTrace?.workflowLineageChangedCount, 1);
  });
});
