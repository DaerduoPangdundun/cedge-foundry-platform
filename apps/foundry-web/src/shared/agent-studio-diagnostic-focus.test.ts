import { describe, expect, it } from "vitest";
import {
  agentDiagnosticFocusEvents,
  agentDiagnosticFocusRecommendedAction,
  agentDiagnosticFocusRecommendedActionPath,
  agentDiagnosticFocusProgressView,
  agentDiagnosticFocusRecoveryCommand,
  agentDiagnosticFocusRecoveryPacket,
  agentDiagnosticFocusResumeSafety,
  agentDiagnosticFocusStreamHandoffPacket,
  agentDiagnosticFocusTimeline,
  agentDiagnosticProgressActionExecutionPacket,
  agentDiagnosticProgressActionExecutionPreflight,
  agentDiagnosticProgressActionExecutionRouteAnchor,
  agentDiagnosticProgressActionExecutionIntent,
  agentDiagnosticProgressActionRunnerAuditPacket,
  agentDiagnosticProgressActionRunnerFollowUpPacket,
  agentDiagnosticProgressActionRunnerFollowUpRouteAnchor,
  agentDiagnosticProgressActionRunnerResultFollowUp,
  agentDiagnosticProgressActionRunnerResultPacket,
  agentDiagnosticProgressActionRunnerResultSummary,
  agentDiagnosticProgressActionRunnerPlan,
  agentDiagnosticProgressActionPlan,
  agentDiagnosticProgressActionsPacket,
  agentDiagnosticProgressViewActions,
  agentDiagnosticStreamHandoffRouteAnchor,
  buildAgentStudioDiagnosticFocus,
  parseAgentDiagnosticProgressActionsPacket,
  parseAgentDiagnosticProgressActionExecutionPacket,
  parseAgentDiagnosticProgressActionRunnerAuditPacket,
  parseAgentDiagnosticProgressActionRunnerFollowUpPacket,
  parseAgentDiagnosticProgressActionRunnerResultPacket,
  parseAgentDiagnosticStreamHandoffPacket,
  serializeAgentDiagnosticProgressActionRunnerAuditPacket,
  serializeAgentDiagnosticProgressActionRunnerFollowUpPacket,
  serializeAgentDiagnosticProgressActionRunnerResultPacket,
  serializeAgentDiagnosticProgressActionExecutionPacket,
  serializeAgentDiagnosticProgressActionsPacket,
  serializeAgentDiagnosticRecoveryPacket,
  serializeAgentDiagnosticStreamHandoffPacket,
  type AgentStudioDiagnosticProgressActionsPacket,
  type AgentStudioDiagnosticFocusTimelineLabels
} from "./agent-studio-diagnostic-focus";

const labels: AgentStudioDiagnosticFocusTimelineLabels = {
  continuation: "Continuation",
  dynamicQueue: "Dynamic queue",
  eventCount: "Events",
  historyCapped: "History capped",
  latestEvent: "Latest event",
  replayGap: "Replay gap",
  blockedNodes: "Blocked nodes",
  compactionPresent: "Compaction present",
  compactionReason: "Compaction reason",
  compactionReferenceOnly: "Compaction reference-only",
  compactionRenderable: "Compaction renderable",
  compactionStoreBacked: "Compaction store-backed",
  compactionUsable: "Compaction usable",
  resumeNode: "Resume node",
  resumeHint: "Resume hint",
  resumeRetryable: "Resume retryable",
  runnableNodes: "Runnable nodes",
  runningNodes: "Running nodes",
  snapshotRequired: "Snapshot required",
  stage: "Stage",
  updated: "Updated"
};

describe("agentStudioDiagnosticFocus", () => {
  it("builds a complete focused diagnostic from a payload", () => {
    const focus = buildAgentStudioDiagnosticFocus({
      id: "job-1",
      labels,
      meta: "agent-1 / runtime-agent:agent-1",
      mode: "progress",
      payload: {
        agentId: "agent-1",
        diagnosticProgressCursor: {
          firstEventId: "event-1",
          latestEventId: "event-42",
          eventCount: 42,
          replayGap: false,
          eventHistoryCapped: false
        },
        diagnosticProgressPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
        diagnosticProgressRouteAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
        diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo",
        diagnosticProgressExecutionPacket: {
          schema: "agent-studio.progress-action-execution.v1",
          focus: {
            id: "job-1",
            mode: "progress",
            source: "route",
            title: "Progress job-1"
          },
          jobId: "job-1",
          eventWindow: {
            latestEventId: "event-42"
          },
          intent: {
            actionId: "continue_stream",
            cursor: "event-42",
            focusId: "job-1",
            jobId: "job-1",
            reasons: ["stream_available", "route_available"],
            runnable: true,
            targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-42&handoff=route-source",
            transport: "sse_subscribe"
          },
          preflight: {
            ok: true,
            reasons: []
          },
          routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress&handoff=route-source"
        },
        diagnosticProgressRunnerResultPacket: {
          schema: "agent-studio.progress-action-runner-result.v1",
          auditPacket: {
            schema: "agent-studio.progress-action-runner-audit.v1",
            executionPacket: {
              schema: "agent-studio.progress-action-execution.v1",
              focus: {
                id: "job-1",
                mode: "progress",
                source: "route",
                title: "Progress job-1"
              },
              jobId: "job-1",
              eventWindow: {
                latestEventId: "event-42"
              },
              intent: {
                actionId: "continue_stream",
                cursor: "event-42",
                focusId: "job-1",
                jobId: "job-1",
                reasons: ["stream_available", "route_available"],
                runnable: true,
                targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-42&handoff=route-source",
                transport: "sse_subscribe"
              },
              preflight: {
                ok: true,
                reasons: []
              },
              routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress&handoff=route-source"
            },
            plan: {
              kind: "sse_subscribe",
              cursor: "event-42",
              targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-42&handoff=route-source"
            },
            runnable: true
          },
          outcome: {
            status: "completed",
            planKind: "sse_subscribe",
            eventId: "event-43"
          }
        },
        progress: {
          events: [
            { eventId: "event-42", stage: "final_answer", message: "Answer started", createdAt: "t42" }
          ],
          stage: "final_answer"
        },
        status: "running"
      },
      source: "route",
      title: "Progress job-1"
    });

    expect(focus).toMatchObject({
      id: "job-1",
      mode: "progress",
      recommendedAction: "continue_from_cursor",
      recommendedActionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-42",
      recoveryCommand: {
        action: "continue_from_cursor",
        cursor: "event-42",
        reasons: [],
        routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
        safetyStatus: "ok",
        targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-42",
        transport: "sse_subscribe"
      },
      recoveryPacket: {
        schema: "agent-studio.diagnostic-recovery.v1",
        focus: {
          id: "job-1",
          meta: "agent-1 / runtime-agent:agent-1",
          mode: "progress",
          source: "route",
          status: "running",
          title: "Progress job-1"
        },
        command: {
          action: "continue_from_cursor",
          cursor: "event-42",
          reasons: [],
          routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
          safetyStatus: "ok",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-42",
          transport: "sse_subscribe"
        }
      },
      progressActionsPacket: {
        schema: "agent-studio.progress-actions.v1",
        focus: {
          id: "job-1",
          mode: "progress",
          source: "route",
          title: "Progress job-1"
        },
        actions: [
          {
            id: "refresh_snapshot",
            targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
            transport: "http_get"
          },
          {
            cursor: "event-42",
            id: "continue_stream",
            targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-42",
            transport: "sse_subscribe"
          },
          {
            id: "open_route",
            targetPath: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
            transport: "route"
          }
        ]
      },
      progressExecutionPacket: {
        schema: "agent-studio.progress-action-execution.v1",
        focus: {
          id: "job-1",
          mode: "progress",
          source: "route",
          title: "Progress job-1"
        },
        intent: {
          actionId: "continue_stream",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-42&handoff=route-source",
          transport: "sse_subscribe"
        },
        preflight: {
          ok: true,
          reasons: []
        },
        routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress&handoff=route-source"
      },
      progressRunnerResultPacket: {
        schema: "agent-studio.progress-action-runner-result.v1",
        outcome: {
          status: "completed",
          planKind: "sse_subscribe",
          eventId: "event-43"
        }
      },
      streamHandoffPacket: {
        schema: "agent-studio.progress-stream-handoff.v1",
        focus: {
          id: "job-1",
          mode: "progress",
          source: "route",
          title: "Progress job-1"
        },
        jobId: undefined,
        streamPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo",
        continueCursorPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-42",
        routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
        cursor: "event-42",
        eventWindow: {
          capped: false,
          count: "42",
          firstEventId: "event-1",
          latestEventId: "event-42",
          replayGap: false,
          snapshotRequired: undefined
        }
      },
      resumeSafety: { status: "ok", reasons: [] },
      source: "route",
      status: "running",
      title: "Progress job-1"
    });
    expect(focus.timeline).toContainEqual({ label: "Latest event", value: "event-42" });
    expect(focus.events).toEqual([{ id: "event-42", stage: "final_answer", message: "Answer started", createdAt: "t42" }]);
    expect(focus.progressView).toMatchObject({
      controls: {
        continueCursorPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-42",
        refreshPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
        routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
        streamPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
      },
      eventWindow: {
        capped: false,
        count: "42",
        firstEventId: "event-1",
        latestEventId: "event-42",
        replayGap: false
      },
      stage: "final_answer",
      status: "running"
    });
  });

  it("extracts resume-critical timeline fields from progress payloads", () => {
    expect(agentDiagnosticFocusTimeline({
      diagnosticProgressCursor: {
        eventCount: 42,
        eventHistoryCapped: true,
        lastEventId: "event-42",
        replayGap: true
      },
      diagnosticProgressSnapshotRequired: true,
      progress: {
        plan: {
          readiness: {
            blockedNodeIds: ["agent-plan:persist"],
            runningNodeIds: ["agent-plan:model:turn:2"]
          },
          resumeHint: {
            nodeId: "agent-plan:model:turn:2",
            retryable: true
          },
          scheduling: {
            runnableNodeIds: ["agent-plan:tools:turn:2", "agent-plan:memory"]
          }
        },
        stage: "runtime_continuation",
        updatedAt: "2026-06-16T00:12:00.000Z"
      },
      runtimeContinuation: { resumeNodeId: "agent-plan:model:turn:2" },
      runtimeContinuationExecution: { consumed: true },
      contextCompactionReadiness: {
        present: true,
        usable: true,
        modelRenderable: true,
        storeBacked: false,
        referenceOnly: false,
        reason: "ready"
      },
      runtimeDynamicNodeQueueItems: [{ nodeId: "node-a" }, { nodeId: "node-b" }]
    }, labels)).toEqual([
      { label: "Stage", value: "runtime_continuation" },
      { label: "Updated", value: "2026-06-16T00:12:00.000Z" },
      { label: "Latest event", value: "event-42" },
      { label: "Events", value: "42" },
      { label: "Replay gap", value: "true" },
      { label: "History capped", value: "true" },
      { label: "Snapshot required", value: "true" },
      { label: "Runnable nodes", value: "2" },
      { label: "Running nodes", value: "1" },
      { label: "Blocked nodes", value: "1" },
      { label: "Resume hint", value: "agent-plan:model:turn:2" },
      { label: "Resume retryable", value: "true" },
      { label: "Resume node", value: "agent-plan:model:turn:2" },
      { label: "Compaction present", value: "true" },
      { label: "Compaction usable", value: "true" },
      { label: "Compaction renderable", value: "true" },
      { label: "Compaction store-backed", value: "false" },
      { label: "Compaction reference-only", value: "false" },
      { label: "Compaction reason", value: "ready" },
      { label: "Dynamic queue", value: "2" }
    ]);
  });

  it("extracts the last four bounded progress events", () => {
    expect(agentDiagnosticFocusEvents({
      progress: {
        events: [
          { eventId: "event-1", stage: "queued", message: "Queued", createdAt: "t1" },
          { eventId: "event-2", stage: "dispatching", message: "Dispatching", createdAt: "t2" },
          { eventId: "event-3", stage: "tool_loop", message: "Tool started", createdAt: "t3" },
          { eventId: "event-4", stage: "tool_loop", message: "Tool finished", createdAt: "t4" },
          { eventId: "event-5", stage: "final_answer", message: "Answering", createdAt: "t5" }
        ]
      }
    }).map((event) => event.id)).toEqual(["event-2", "event-3", "event-4", "event-5"]);
  });

  it("builds an owning job progress view with history controls", () => {
    expect(agentDiagnosticFocusProgressView({
      jobId: "job-1",
      status: "running",
      diagnosticProgressCursor: {
        firstEventId: "event-1",
        latestEventId: "event-5",
        eventCount: 5,
        eventHistoryCapped: true,
        replayGap: true
      },
      diagnosticProgressPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
      diagnosticProgressRouteAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      diagnosticProgressSnapshotRequired: true,
      diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo",
      progress: {
        stage: "runtime_continuation",
        updatedAt: "2026-06-16T00:12:00.000Z",
        events: [
          { eventId: "event-5", stage: "runtime_continuation", message: "Resume selected", createdAt: "t5" }
        ]
      }
    })).toEqual({
      controls: {
        continueCursorPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-5",
        refreshPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
        routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
        streamPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
      },
      actions: [
        {
          id: "refresh_snapshot",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
          transport: "http_get"
        },
        {
          cursor: "event-5",
          id: "continue_stream",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-5",
          transport: "sse_subscribe"
        },
        {
          id: "open_route",
          targetPath: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
          transport: "route"
        }
      ],
      eventWindow: {
        capped: true,
        count: "5",
        firstEventId: "event-1",
        latestEventId: "event-5",
        replayGap: true,
        snapshotRequired: true
      },
      events: [{ id: "event-5", stage: "runtime_continuation", message: "Resume selected", createdAt: "t5" }],
      jobId: "job-1",
      stage: "runtime_continuation",
      status: "running",
      updatedAt: "2026-06-16T00:12:00.000Z"
    });
  });

  it("builds progress view actions from available recovery controls", () => {
    expect(agentDiagnosticProgressViewActions({
      continueCursorPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
      cursor: "event-9",
      refreshPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
      routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress"
    })).toEqual([
      {
        id: "refresh_snapshot",
        targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
        transport: "http_get"
      },
      {
        cursor: "event-9",
        id: "continue_stream",
        targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
        transport: "sse_subscribe"
      },
      {
        id: "open_route",
        targetPath: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
        transport: "route"
      }
    ]);
    expect(agentDiagnosticProgressViewActions({ routeAnchor: "?section=agentStudio" })).toEqual([
      {
        id: "open_route",
        targetPath: "?section=agentStudio",
        transport: "route"
      }
    ]);
  });

  it("serializes and validates progress action packets for recovery runners", () => {
    const progressView = agentDiagnosticFocusProgressView({
      jobId: "job-1",
      diagnosticProgressCursor: { latestEventId: "event-9", eventCount: 9 },
      diagnosticProgressPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
      diagnosticProgressRouteAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
    });
    const packet = agentDiagnosticProgressActionsPacket({
      id: "job-1",
      mode: "progress",
      progressView,
      source: "operator",
      title: "Progress job-1"
    })!;

    expect(packet).toMatchObject({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      jobId: "job-1",
      eventWindow: {
        count: "9",
        latestEventId: "event-9"
      },
      actions: [
        {
          id: "refresh_snapshot",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
          transport: "http_get"
        },
        {
          cursor: "event-9",
          id: "continue_stream",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
          transport: "sse_subscribe"
        },
        {
          id: "open_route",
          targetPath: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
          transport: "route"
        }
      ]
    });
    expect(parseAgentDiagnosticProgressActionsPacket(serializeAgentDiagnosticProgressActionsPacket(packet))).toEqual({
      ok: true,
      packet,
      reasons: []
    });
    expect(parseAgentDiagnosticProgressActionsPacket({
      ...packet,
      actions: [{ ...packet.actions[1], transport: "http_get" }]
    })).toEqual({
      ok: false,
      reasons: ["invalid_actions"]
    });
    expect(agentDiagnosticProgressActionsPacket({
      id: "job-1",
      mode: "progress",
      source: "operator",
      title: "Progress job-1"
    })).toBeUndefined();
  });

  it("selects conservative default progress actions for recovery runners", () => {
    const refreshFirst = agentDiagnosticProgressActionPlan({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: {
        latestEventId: "event-9",
        replayGap: true,
        snapshotRequired: true
      },
      actions: [
        {
          id: "refresh_snapshot",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
          transport: "http_get"
        },
        {
          cursor: "event-9",
          id: "continue_stream",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
          transport: "sse_subscribe"
        }
      ]
    });
    expect(refreshFirst).toEqual({
      recommendedAction: {
        id: "refresh_snapshot",
        targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
        transport: "http_get"
      },
      reasons: ["snapshot_required", "replay_gap", "refresh_available", "stream_available"],
      runnable: true
    });

    const streamFirst = agentDiagnosticProgressActionPlan({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: { latestEventId: "event-9" },
      actions: [
        {
          cursor: "event-9",
          id: "continue_stream",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
          transport: "sse_subscribe"
        },
        {
          id: "open_route",
          targetPath: "?section=agentStudio",
          transport: "route"
        }
      ]
    });
    expect(streamFirst).toEqual({
      recommendedAction: {
        cursor: "event-9",
        id: "continue_stream",
        targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
        transport: "sse_subscribe"
      },
      reasons: ["stream_available", "route_available"],
      runnable: true
    });

    expect(agentDiagnosticProgressActionPlan({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: {},
      actions: []
    })).toEqual({
      runnable: false,
      reasons: ["missing_actions"]
    });
  });

  it("builds runner-safe execution intents from progress action packets", () => {
    expect(agentDiagnosticProgressActionExecutionIntent({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      jobId: "job-1",
      eventWindow: {
        replayGap: true,
        snapshotRequired: true
      },
      actions: [
        {
          id: "refresh_snapshot",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
          transport: "http_get"
        },
        {
          cursor: "event-9",
          id: "continue_stream",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
          transport: "sse_subscribe"
        }
      ]
    })).toEqual({
      actionId: "refresh_snapshot",
      focusId: "job-1",
      jobId: "job-1",
      reasons: ["snapshot_required", "replay_gap", "refresh_available", "stream_available"],
      runnable: true,
      targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
      transport: "http_get"
    });

    expect(agentDiagnosticProgressActionExecutionIntent({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      jobId: "job-1",
      eventWindow: { latestEventId: "event-9" },
      actions: [
        {
          cursor: "event-9",
          id: "continue_stream",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
          transport: "sse_subscribe"
        }
      ]
    })).toEqual({
      actionId: "continue_stream",
      cursor: "event-9",
      focusId: "job-1",
      jobId: "job-1",
      reasons: ["stream_available"],
      runnable: true,
      targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
      transport: "sse_subscribe"
    });

    expect(agentDiagnosticProgressActionExecutionIntent({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: {},
      actions: []
    })).toBeUndefined();
  });

  it("preflights progress action execution targets before a runner can use them", () => {
    const refreshPacket: AgentStudioDiagnosticProgressActionsPacket = {
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      jobId: "job-1",
      eventWindow: { snapshotRequired: true },
      actions: [
        {
          id: "refresh_snapshot",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
          transport: "http_get"
        }
      ]
    };

    expect(agentDiagnosticProgressActionExecutionPreflight(refreshPacket)).toMatchObject({
      ok: true,
      reasons: []
    });

    expect(agentDiagnosticProgressActionExecutionPreflight({
      ...refreshPacket,
      actions: [
        {
          id: "refresh_snapshot",
          targetPath: "https://example.invalid/api/agents/agent-1/jobs/job-1/progress",
          transport: "http_get"
        }
      ]
    })).toMatchObject({
      ok: false,
      reasons: ["invalid_http_target"]
    });

    expect(agentDiagnosticProgressActionExecutionPreflight({
      ...refreshPacket,
      eventWindow: {},
      actions: [
        {
          cursor: "event-9",
          id: "continue_stream",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo&afterEventId=event-9",
          transport: "sse_subscribe"
        }
      ]
    })).toMatchObject({
      ok: false,
      reasons: ["invalid_sse_target"]
    });

    expect(agentDiagnosticProgressActionExecutionPreflight({
      ...refreshPacket,
      eventWindow: {},
      actions: [
        {
          id: "open_route",
          targetPath: "?section=other&jobId=job-1",
          transport: "route"
        }
      ]
    })).toMatchObject({
      ok: false,
      reasons: ["invalid_route_target"]
    });
  });

  it("serializes and validates progress action execution packets for runner handoff", () => {
    const progressActionsPacket: AgentStudioDiagnosticProgressActionsPacket = {
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      jobId: "job-1",
      eventWindow: {
        latestEventId: "event-9",
        snapshotRequired: true
      },
      actions: [
        {
          id: "refresh_snapshot",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
          transport: "http_get"
        },
        {
          cursor: "event-9",
          id: "continue_stream",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
          transport: "sse_subscribe"
        },
        {
          id: "open_route",
          targetPath: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
          transport: "route"
        }
      ]
    };
    const packet = agentDiagnosticProgressActionExecutionPacket(progressActionsPacket)!;

    expect(packet).toEqual({
      schema: "agent-studio.progress-action-execution.v1",
      focus: progressActionsPacket.focus,
      jobId: "job-1",
      eventWindow: progressActionsPacket.eventWindow,
      intent: {
        actionId: "refresh_snapshot",
        cursor: undefined,
        focusId: "job-1",
        jobId: "job-1",
        reasons: ["snapshot_required", "refresh_available", "stream_available", "route_available"],
        runnable: true,
        targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
        transport: "http_get"
      },
      preflight: {
        ok: true,
        reasons: []
      },
      routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress"
    });
    expect(agentDiagnosticProgressActionExecutionRouteAnchor(packet)).toContain("diagnosticProgressExecution=");
    expect(parseAgentDiagnosticProgressActionExecutionPacket(
      serializeAgentDiagnosticProgressActionExecutionPacket(packet)
    )).toEqual({
      ok: true,
      packet,
      reasons: []
    });
    expect(parseAgentDiagnosticProgressActionExecutionPacket({
      ...packet,
      intent: { ...packet.intent, transport: "route" }
    })).toEqual({
      ok: false,
      reasons: ["invalid_intent"]
    });
    expect(parseAgentDiagnosticProgressActionExecutionPacket({
      ...packet,
      preflight: { ok: false, reasons: ["unexpected_reason"] }
    })).toEqual({
      ok: false,
      reasons: ["invalid_preflight"]
    });
    expect(parseAgentDiagnosticProgressActionExecutionPacket({
      ...packet,
      routeAnchor: "https://example.invalid/agentStudio"
    })).toEqual({
      ok: false,
      reasons: ["invalid_route_anchor"]
    });
    expect(agentDiagnosticProgressActionExecutionPacket({
      ...progressActionsPacket,
      actions: []
    })).toBeUndefined();
  });

  it("plans runner execution packets without performing side effects", () => {
    const packet = agentDiagnosticProgressActionExecutionPacket({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      jobId: "job-1",
      eventWindow: {},
      actions: [
        {
          id: "refresh_snapshot",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
          transport: "http_get"
        }
      ]
    })!;

    expect(agentDiagnosticProgressActionRunnerPlan(packet)).toMatchObject({
      kind: "http_request",
      method: "GET",
      targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo"
    });
    expect(agentDiagnosticProgressActionRunnerPlan({
      ...packet,
      intent: {
        ...packet.intent,
        actionId: "continue_stream",
        cursor: "event-9",
        targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
        transport: "sse_subscribe"
      }
    })).toMatchObject({
      kind: "sse_subscribe",
      cursor: "event-9",
      targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9"
    });
    expect(agentDiagnosticProgressActionRunnerPlan({
      ...packet,
      intent: {
        ...packet.intent,
        actionId: "open_route",
        targetPath: "?section=agentStudio&jobId=job-1",
        transport: "route"
      },
      routeAnchor: "?section=agentStudio&jobId=job-1"
    })).toMatchObject({
      kind: "route_navigation",
      routeAnchor: expect.stringContaining("diagnosticProgressExecution=")
    });
    expect(agentDiagnosticProgressActionRunnerPlan({
      ...packet,
      preflight: {
        ok: false,
        reasons: ["invalid_http_target"]
      }
    })).toMatchObject({
      kind: "blocked",
      reasons: ["invalid_http_target"]
    });
  });

  it("serializes runner audit packets for execution decisions", () => {
    const executionPacket = agentDiagnosticProgressActionExecutionPacket({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: {},
      actions: [
        {
          cursor: "event-9",
          id: "continue_stream",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
          transport: "sse_subscribe"
        }
      ]
    })!;
    const auditPacket = agentDiagnosticProgressActionRunnerAuditPacket(executionPacket);

    expect(auditPacket).toMatchObject({
      schema: "agent-studio.progress-action-runner-audit.v1",
      runnable: true,
      plan: {
        kind: "sse_subscribe",
        cursor: "event-9",
        targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9"
      }
    });
    expect(parseAgentDiagnosticProgressActionRunnerAuditPacket(
      serializeAgentDiagnosticProgressActionRunnerAuditPacket(auditPacket)
    )).toEqual({
      ok: true,
      packet: auditPacket,
      reasons: []
    });
    expect(parseAgentDiagnosticProgressActionRunnerAuditPacket({
      ...auditPacket,
      executionPacket: { ...auditPacket.executionPacket, schema: "wrong" }
    })).toEqual({
      ok: false,
      reasons: ["invalid_execution_packet"]
    });
    expect(parseAgentDiagnosticProgressActionRunnerAuditPacket({
      ...auditPacket,
      plan: {
        kind: "http_request",
        method: "GET",
        targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo"
      }
    })).toEqual({
      ok: false,
      reasons: ["plan_mismatch"]
    });
    expect(parseAgentDiagnosticProgressActionRunnerAuditPacket({
      ...auditPacket,
      runnable: false
    })).toEqual({
      ok: false,
      reasons: ["runnable_mismatch"]
    });
  });

  it("serializes runner result packets for execution result handoff", () => {
    const executionPacket = agentDiagnosticProgressActionExecutionPacket({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: {},
      actions: [
        {
          id: "refresh_snapshot",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
          transport: "http_get"
        }
      ]
    })!;
    const auditPacket = agentDiagnosticProgressActionRunnerAuditPacket(executionPacket);
    const pendingPacket = agentDiagnosticProgressActionRunnerResultPacket(auditPacket);

    expect(pendingPacket).toMatchObject({
      schema: "agent-studio.progress-action-runner-result.v1",
      outcome: {
        status: "pending",
        planKind: "http_request"
      }
    });
    expect(parseAgentDiagnosticProgressActionRunnerResultPacket(
      serializeAgentDiagnosticProgressActionRunnerResultPacket(pendingPacket)
    )).toEqual({
      ok: true,
      packet: pendingPacket,
      reasons: []
    });
    expect(parseAgentDiagnosticProgressActionRunnerResultPacket({
      ...pendingPacket,
      outcome: { status: "completed", planKind: "blocked" }
    })).toEqual({
      ok: false,
      reasons: ["invalid_outcome"]
    });
    expect(parseAgentDiagnosticProgressActionRunnerResultPacket({
      ...pendingPacket,
      auditPacket: { ...pendingPacket.auditPacket, executionPacket: { ...pendingPacket.auditPacket.executionPacket, schema: "wrong" } }
    })).toEqual({
      ok: false,
      reasons: ["invalid_audit_packet"]
    });
    expect(parseAgentDiagnosticProgressActionRunnerResultPacket({
      ...pendingPacket,
      auditPacket: {
        ...pendingPacket.auditPacket,
        plan: {
          kind: "blocked",
          reasons: ["invalid_http_target"]
        },
        runnable: false
      }
    })).toEqual({
      ok: false,
      reasons: ["invalid_audit_packet"]
    });
  });

  it("summarizes runner result outcome evidence", () => {
    const executionPacket = agentDiagnosticProgressActionExecutionPacket({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: {},
      actions: [
        {
          id: "refresh_snapshot",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
          transport: "http_get"
        }
      ]
    })!;
    const auditPacket = agentDiagnosticProgressActionRunnerAuditPacket(executionPacket);

    expect(agentDiagnosticProgressActionRunnerResultSummary(agentDiagnosticProgressActionRunnerResultPacket(auditPacket))).toBe("pending: http_request");
    expect(agentDiagnosticProgressActionRunnerResultSummary(agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
      status: "completed",
      planKind: "http_request",
      eventId: "event-10",
      routeAnchor: "?section=agentStudio&jobId=job-1",
      statusCode: 200
    }))).toBe("completed: http_request; eventId=event-10; routeAnchor=?section=agentStudio&jobId=job-1; statusCode=200");
    expect(agentDiagnosticProgressActionRunnerResultSummary(agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
      status: "failed",
      planKind: "http_request",
      error: "request_failed",
      statusCode: 503
    }))).toBe("failed: http_request; error=request_failed; statusCode=503");

    const blockedExecutionPacket = {
      ...executionPacket,
      preflight: {
        ok: false,
        reasons: ["invalid_http_target" as const]
      }
    };
    const blockedAuditPacket = agentDiagnosticProgressActionRunnerAuditPacket(blockedExecutionPacket);
    expect(agentDiagnosticProgressActionRunnerResultSummary(agentDiagnosticProgressActionRunnerResultPacket(blockedAuditPacket))).toBe("blocked: blocked; reasons=invalid_http_target");
  });

  it("derives runner result follow-up intent without side effects", () => {
    const executionPacket = agentDiagnosticProgressActionExecutionPacket({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: { latestEventId: "event-4" },
      actions: [
        {
          cursor: "event-4",
          id: "continue_stream",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-4",
          transport: "sse_subscribe"
        }
      ]
    })!;
    const streamAuditPacket = agentDiagnosticProgressActionRunnerAuditPacket(executionPacket);

    expect(agentDiagnosticProgressActionRunnerResultFollowUp(agentDiagnosticProgressActionRunnerResultPacket(streamAuditPacket, {
      status: "completed",
      planKind: "sse_subscribe",
      eventId: "event-9"
    }))).toEqual({
      action: "continue_stream",
      cursor: "event-9",
      reason: "completed_stream",
      targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
      transport: "sse_subscribe"
    });

    expect(agentDiagnosticProgressActionRunnerResultFollowUp(agentDiagnosticProgressActionRunnerResultPacket(streamAuditPacket, {
      status: "failed",
      planKind: "sse_subscribe",
      error: "stream_closed"
    }))).toMatchObject({
      action: "retry_execution",
      reason: "failed_outcome",
      targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-4",
      transport: "sse_subscribe"
    });

    const routeExecutionPacket = agentDiagnosticProgressActionExecutionPacket({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: {},
      actions: [
        {
          id: "open_route",
          targetPath: "?section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
          transport: "route"
        }
      ]
    })!;
    const routeAuditPacket = agentDiagnosticProgressActionRunnerAuditPacket(routeExecutionPacket);
    expect(agentDiagnosticProgressActionRunnerResultFollowUp(agentDiagnosticProgressActionRunnerResultPacket(routeAuditPacket, {
      status: "completed",
      planKind: "route_navigation",
      routeAnchor: "?section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress"
    }))).toEqual({
      action: "open_route",
      reason: "completed_route",
      routeAnchor: "?section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      targetPath: "?section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      transport: "route"
    });
  });

  it("serializes runner follow-up packets for route recovery", () => {
    const executionPacket = agentDiagnosticProgressActionExecutionPacket({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: { latestEventId: "event-4" },
      actions: [
        {
          cursor: "event-4",
          id: "continue_stream",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-4",
          transport: "sse_subscribe"
        }
      ]
    })!;
    const resultPacket = agentDiagnosticProgressActionRunnerResultPacket(
      agentDiagnosticProgressActionRunnerAuditPacket(executionPacket),
      {
        status: "completed",
        planKind: "sse_subscribe",
        eventId: "event-9"
      }
    );
    const followUpPacket = agentDiagnosticProgressActionRunnerFollowUpPacket(resultPacket);

    expect(followUpPacket).toMatchObject({
      schema: "agent-studio.progress-action-runner-follow-up.v1",
      followUp: {
        action: "continue_stream",
        cursor: "event-9",
        targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-9",
        transport: "sse_subscribe"
      }
    });
    expect(parseAgentDiagnosticProgressActionRunnerFollowUpPacket(
      serializeAgentDiagnosticProgressActionRunnerFollowUpPacket(followUpPacket)
    )).toEqual({
      ok: true,
      packet: followUpPacket,
      reasons: []
    });
    expect(parseAgentDiagnosticProgressActionRunnerFollowUpPacket({
      ...followUpPacket,
      followUp: {
        ...followUpPacket.followUp,
        targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-8"
      }
    })).toEqual({
      ok: false,
      reasons: ["follow_up_mismatch"]
    });
    expect(agentDiagnosticProgressActionRunnerFollowUpRouteAnchor(followUpPacket)).toBeUndefined();

    const routeExecutionPacket = agentDiagnosticProgressActionExecutionPacket({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: {},
      actions: [
        {
          id: "open_route",
          targetPath: "?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
          transport: "route"
        }
      ]
    })!;
    const routeResultPacket = agentDiagnosticProgressActionRunnerResultPacket(
      agentDiagnosticProgressActionRunnerAuditPacket(routeExecutionPacket),
      {
        status: "completed",
        planKind: "route_navigation",
        routeAnchor: "?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress"
      }
    );
    expect(agentDiagnosticProgressActionRunnerFollowUpRouteAnchor(
      agentDiagnosticProgressActionRunnerFollowUpPacket(routeResultPacket)
    )).toContain("diagnosticProgressRunnerFollowUp=");
  });

  it("restores runner handoff packets from backend job progress evidence", () => {
    const executionPacket = agentDiagnosticProgressActionExecutionPacket({
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: { latestEventId: "event-7" },
      actions: [{
        id: "refresh_snapshot",
        targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
        transport: "http_get"
      }]
    })!;
    const auditPacket = agentDiagnosticProgressActionRunnerAuditPacket(executionPacket);
    const resultPacket = agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
      status: "completed",
      planKind: "http_request",
      statusCode: 200
    });
    const followUpPacket = agentDiagnosticProgressActionRunnerFollowUpPacket(resultPacket);

    const focus = buildAgentStudioDiagnosticFocus({
      id: "job-1",
      labels,
      mode: "progress",
      payload: {
        progress: {
          runnerHandoff: {
            source: "runner",
            updatedAt: "2026-06-16T00:00:00.000Z",
            executionPacket,
            auditPacket,
            resultPacket,
            followUpPacket
          }
        }
      },
      source: "route",
      title: "Progress job-1"
    });

    expect(focus.progressExecutionPacket).toEqual(executionPacket);
    expect(focus.progressRunnerResultPacket).toEqual(resultPacket);
    expect(focus.progressRunnerFollowUpPacket).toEqual(followUpPacket);
  });

  it("serializes a deterministic stream handoff packet from a progress view", () => {
    const progressView = agentDiagnosticFocusProgressView({
      jobId: "job-1",
      diagnosticProgressCursor: { latestEventId: "event-5", eventCount: 5 },
      diagnosticProgressRouteAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
    });
    const packet = agentDiagnosticFocusStreamHandoffPacket({
      id: "job-1",
      mode: "progress",
      progressView,
      source: "operator",
      title: "Progress job-1"
    });

    expect(packet).toMatchObject({
      schema: "agent-studio.progress-stream-handoff.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      jobId: "job-1",
      streamPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo",
      continueCursorPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-5",
      routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      cursor: "event-5",
      eventWindow: {
        count: "5",
        latestEventId: "event-5"
      }
    });
    expect(serializeAgentDiagnosticStreamHandoffPacket(packet!)).toContain("\"schema\": \"agent-studio.progress-stream-handoff.v1\"");
    expect(agentDiagnosticStreamHandoffRouteAnchor(packet!)).toContain("diagnosticStreamHandoff=");
    expect(agentDiagnosticStreamHandoffRouteAnchor(packet!)).toContain("diagnosticView=progress");
    expect(agentDiagnosticFocusStreamHandoffPacket({
      id: "job-1",
      mode: "progress",
      source: "operator",
      title: "Progress job-1"
    })).toBeUndefined();
  });

  it("validates stream handoff packets before route-level resume", () => {
    const packet = agentDiagnosticFocusStreamHandoffPacket({
      id: "job-1",
      mode: "progress",
      progressView: agentDiagnosticFocusProgressView({
        jobId: "job-1",
        diagnosticProgressCursor: { latestEventId: "event-5", eventCount: 5 },
        diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
      }),
      source: "operator",
      title: "Progress job-1"
    })!;

    expect(parseAgentDiagnosticStreamHandoffPacket(serializeAgentDiagnosticStreamHandoffPacket(packet))).toEqual({
      ok: true,
      packet,
      reasons: []
    });
    expect(parseAgentDiagnosticStreamHandoffPacket({
      ...packet,
      schema: "agent-studio.progress-stream-handoff.v0"
    })).toEqual({
      ok: false,
      reasons: ["invalid_schema"]
    });
    expect(parseAgentDiagnosticStreamHandoffPacket({
      ...packet,
      continueCursorPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-4"
    })).toEqual({
      ok: false,
      reasons: ["cursor_mismatch"]
    });
    expect(parseAgentDiagnosticStreamHandoffPacket({
      ...packet,
      continueCursorPath: ""
    })).toEqual({
      ok: false,
      reasons: ["missing_continue_cursor_path"]
    });
  });

  it("classifies resume safety from cursor continuity flags", () => {
    const unsafe = agentDiagnosticFocusResumeSafety({
      diagnosticProgressCursor: {
        afterEventIdFound: false,
        eventHistoryCapped: true,
        replayGap: true
      },
      diagnosticProgressSnapshotRequired: true
    });
    expect(unsafe).toEqual({
      status: "warning",
      reasons: ["snapshot_required", "replay_gap", "event_history_capped", "after_event_missing"]
    });
    expect(agentDiagnosticFocusRecommendedAction(unsafe)).toBe("refresh_snapshot");

    const safe = agentDiagnosticFocusResumeSafety({
      diagnosticProgressCursor: {
        eventHistoryCapped: false,
        replayGap: false
      }
    });
    expect(safe).toEqual({ status: "ok", reasons: [] });
    expect(agentDiagnosticFocusRecommendedAction(safe)).toBe("continue_from_cursor");
  });

  it("classifies non-retryable or failed DAG state as critical", () => {
    const critical = agentDiagnosticFocusResumeSafety({
      diagnosticProgressCursor: { replayGap: false },
      progress: {
        plan: {
          readiness: {
            blockedNodeIds: ["agent-plan:persist"],
            failedNodeIds: ["agent-plan:model:turn:2"]
          },
          resumeHint: {
            nodeId: "agent-plan:model:turn:2",
            retryable: false
          }
        }
      }
    });

    expect(critical).toEqual({
      status: "critical",
      reasons: ["resume_retry_not_allowed", "failed_plan_nodes", "blocked_plan_nodes"]
    });
    expect(agentDiagnosticFocusRecommendedAction(critical)).toBe("inspect_payload");
  });

  it("classifies blocked DAG state as refreshable warning", () => {
    const blocked = agentDiagnosticFocusResumeSafety({
      diagnosticProgressCursor: { replayGap: false },
      progress: {
        plan: {
          readiness: {
            blockedNodeIds: ["agent-plan:tools:turn:2"],
            failedNodeIds: []
          }
        }
      }
    });

    expect(blocked).toEqual({
      status: "warning",
      reasons: ["blocked_plan_nodes"]
    });
    expect(agentDiagnosticFocusRecommendedAction(blocked)).toBe("refresh_progress");
  });

  it("uses backend resume recovery policy when present", () => {
    const focus = buildAgentStudioDiagnosticFocus({
      id: "job-1",
      labels,
      mode: "progress",
      payload: {
        diagnosticProgressPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
        progress: {
          stage: "running"
        },
        resumeRecovery: {
          safety: {
            status: "ok",
            reasons: []
          },
          recommendedAction: "continue_from_cursor"
        }
      },
      source: "route",
      title: "Progress job-1"
    });

    expect(focus.resumeSafety).toEqual({ status: "ok", reasons: [] });
    expect(focus.recommendedAction).toBe("continue_from_cursor");
    expect(focus.recoveryCommand?.action).toBe("continue_from_cursor");
  });

  it("classifies reference-only compaction packets as refreshable warnings", () => {
    const referenceOnly = agentDiagnosticFocusResumeSafety({
      diagnosticProgressCursor: { replayGap: false },
      contextCompactionReadiness: {
        present: true,
        usable: false,
        modelRenderable: false,
        storeBacked: true,
        referenceOnly: true,
        reason: "reference_only_store"
      }
    });

    expect(referenceOnly).toEqual({
      status: "warning",
      reasons: [
        "compaction_unusable",
        "compaction_not_model_renderable",
        "compaction_reference_only",
        "compaction_reference_only_store"
      ]
    });
    expect(agentDiagnosticFocusRecommendedAction(referenceOnly)).toBe("refresh_snapshot");
  });

  it("classifies invalid compaction packets as critical payload issues", () => {
    const invalid = agentDiagnosticFocusResumeSafety({
      diagnosticProgressCursor: { replayGap: false },
      contextCompactionReadiness: {
        present: true,
        usable: false,
        modelRenderable: false,
        storeBacked: false,
        referenceOnly: false,
        reason: "missing_summary"
      }
    });

    expect(invalid).toEqual({
      status: "critical",
      reasons: ["compaction_unusable", "compaction_not_model_renderable", "compaction_missing_summary"]
    });
    expect(agentDiagnosticFocusRecommendedAction(invalid)).toBe("inspect_payload");
  });

  it("selects scoped paths for recommended recovery actions", () => {
    const payload = {
      diagnosticProgressPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
      diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
    };

    expect(agentDiagnosticFocusRecommendedActionPath(payload, "refresh_snapshot")).toBe(
      "/api/agents/agent-1/jobs/job-1/progress?projectId=demo"
    );
    expect(agentDiagnosticFocusRecommendedActionPath(payload, "refresh_progress")).toBe(
      "/api/agents/agent-1/jobs/job-1/progress?projectId=demo"
    );
    expect(agentDiagnosticFocusRecommendedActionPath(payload, "continue_from_cursor")).toBe(
      "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
    );
    expect(agentDiagnosticFocusRecommendedActionPath(payload, "inspect_payload")).toBeUndefined();
  });

  it("builds typed recovery commands for refresh, stream, and manual inspection paths", () => {
    expect(agentDiagnosticFocusRecoveryCommand({
      diagnosticProgressPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
      diagnosticProgressRouteAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      diagnosticProgressSnapshotRequired: true
    })).toEqual({
      action: "refresh_snapshot",
      cursor: undefined,
      reasons: ["snapshot_required"],
      routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      safetyStatus: "warning",
      targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
      transport: "http_get"
    });

    expect(agentDiagnosticFocusRecoveryCommand({
      diagnosticProgressCursor: { latestEventId: "event-42" },
      diagnosticProgressRouteAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
    })).toEqual({
      action: "continue_from_cursor",
      cursor: "event-42",
      reasons: [],
      routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      safetyStatus: "ok",
      targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-42",
      transport: "sse_subscribe"
    });

    expect(agentDiagnosticFocusRecoveryCommand({
      diagnosticJobRouteAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1",
      progress: {
        plan: {
          resumeHint: { retryable: false }
        }
      }
    })).toEqual({
      action: "inspect_payload",
      cursor: undefined,
      reasons: ["resume_retry_not_allowed", "cursor_missing"],
      routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1",
      safetyStatus: "critical",
      targetPath: undefined,
      transport: "manual_inspection"
    });
  });

  it("serializes a deterministic recovery packet for handoff", () => {
    const command = agentDiagnosticFocusRecoveryCommand({
      diagnosticProgressCursor: { latestEventId: "event-42" },
      diagnosticProgressRouteAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
    });
    const packet = agentDiagnosticFocusRecoveryPacket({
      id: "job-1",
      meta: "agent-1 / runtime-agent:agent-1",
      mode: "progress",
      recoveryCommand: command,
      source: "operator",
      status: "running",
      title: "Progress job-1"
    });

    expect(packet).toEqual({
      schema: "agent-studio.diagnostic-recovery.v1",
      focus: {
        id: "job-1",
        meta: "agent-1 / runtime-agent:agent-1",
        mode: "progress",
        source: "operator",
        status: "running",
        title: "Progress job-1"
      },
      command
    });
    expect(serializeAgentDiagnosticRecoveryPacket(packet!)).toContain("\"schema\": \"agent-studio.diagnostic-recovery.v1\"");
    expect(agentDiagnosticFocusRecoveryPacket({
      id: "job-1",
      mode: "progress",
      source: "operator",
      title: "Progress job-1"
    })).toBeUndefined();
  });

  it("adds the latest event cursor to continue-from-cursor target paths", () => {
    expect(agentDiagnosticFocusRecommendedActionPath({
      diagnosticProgressCursor: { latestEventId: "event-42" },
      diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
    }, "continue_from_cursor")).toBe(
      "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-42"
    );

    expect(agentDiagnosticFocusRecommendedActionPath({
      diagnosticProgressCursor: { lastEventId: "event-42" },
      diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-41"
    }, "continue_from_cursor")).toBe(
      "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-41"
    );

    expect(agentDiagnosticFocusRecommendedActionPath({
      diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
    }, "continue_from_cursor")).toBe(
      "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
    );
  });
});
