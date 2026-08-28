import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentJobProgress } from "#shared/agents";
import {
  platformAgentJobHasRuntimeContinuationClaimAffinity,
  platformAgentJobRuntimeContinuationExecution,
  platformAgentJobRuntimeContinuationSnapshot
} from "./platform_agent_runtime_continuation.js";

describe("platform agent runtime continuation helpers", () => {
  it("classifies consumed runtime continuation dispatch metadata", () => {
    const execution = platformAgentJobRuntimeContinuationExecution({
      progress: progress({
        message: "Selected dynamic runtime continuation dispatch: tool_batch turn 1 with 2 tool call(s).",
        metadata: {
          kind: "tool_batch",
          nodeId: "agent-plan:tools:turn:1",
          turn: 1,
          status: "ready",
          toolCallCount: 2
        }
      })
    });

    assert.deepEqual(execution, {
      consumed: true,
      dispatchKind: "tool_batch"
    });
  });

  it("keeps consumed compaction observable when dispatch metadata is absent", () => {
    const execution = platformAgentJobRuntimeContinuationExecution({
      progress: {
        ...progress(),
        events: []
      }
    });

    assert.deepEqual(execution, {
      consumed: true
    });
  });

  it("classifies consumed dispatch from context compaction when events are trimmed", () => {
    const execution = platformAgentJobRuntimeContinuationExecution({
      progress: {
        ...progress(),
        events: [],
        contextCompaction: {
          ...progress().contextCompaction!,
          consumedDispatch: {
            kind: "tool_batch",
            nodeId: "agent-plan:tools:turn:1",
            turn: 1,
            status: "ready",
            toolCallCount: 2
          }
        }
      }
    });

    assert.deepEqual(execution, {
      consumed: true,
      dispatchKind: "tool_batch"
    });
  });

  it("classifies malformed dispatch events as unknown", () => {
    const execution = platformAgentJobRuntimeContinuationExecution({
      progress: progress({
        message: "Selected dynamic runtime continuation dispatch: model_turn turn 2.",
        metadata: {
          kind: "surprise"
        }
      })
    });

    assert.deepEqual(execution, {
      consumed: true,
      dispatchKind: "unknown"
    });
  });

  it("does not mark ordinary progress as a runtime continuation execution", () => {
    assert.deepEqual(platformAgentJobRuntimeContinuationExecution({
      progress: {
        ...progress(),
        contextCompaction: undefined,
        events: []
      }
    }), {
      consumed: false
    });
  });

  it("does not give executable claim affinity to tool-batch continuations without payload", () => {
    const job = {
      jobType: "agent_run" as const,
      progress: continuationProgress({
        resumeNodeId: "agent-plan:tools:turn:1"
      })
    };

    const snapshot = platformAgentJobRuntimeContinuationSnapshot(job.progress);

    assert.equal(snapshot?.resumeNodeStatus, "runnable");
    assert.deepEqual(snapshot?.dispatch, {
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:1",
      turn: 1,
      status: "requires_model_tool_call_payload"
    });
    assert.deepEqual(snapshot?.schedulerCandidate, {
      executable: false,
      reason: "tool_batch_missing_payload",
      dispatch: {
        kind: "tool_batch",
        nodeId: "agent-plan:tools:turn:1",
        turn: 1,
        status: "requires_model_tool_call_payload"
      },
      executableDispatches: [],
      workItems: []
    });
    assert.equal(platformAgentJobHasRuntimeContinuationClaimAffinity(job), false);
  });

  it("projects ready tool-batch continuations into worker-facing work items", () => {
    const job = {
      jobType: "agent_run" as const,
      progress: continuationProgress({
        resumeNodeId: "agent-plan:tools:turn:1",
        modelToolCallCheckpoints: [{
          turn: 1,
          finishReason: "tool_calls",
          toolCalls: [{
            id: "tool-call-one",
            name: "agent_query_objects",
            arguments: {
              query: "open work orders"
            }
          }]
        }]
      })
    };

    const snapshot = platformAgentJobRuntimeContinuationSnapshot(job.progress);

    assert.equal(snapshot?.schedulerCandidate?.executable, true);
    assert.equal(snapshot?.schedulerCandidate?.reason, "dispatch_executable");
    assert.deepEqual(snapshot?.schedulerCandidate?.workItems, [{
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:1",
      turn: 1,
      toolCallCount: 1,
      source: "dispatch"
    }]);
    assert.equal(platformAgentJobHasRuntimeContinuationClaimAffinity(job), true);
  });

  it("projects ready single tool-call continuations into worker-facing work items", () => {
    const job = {
      jobType: "agent_run" as const,
      progress: continuationProgress({
        resumeNodeId: "agent-plan:tool:agent.query_objects:tool-call-one",
        modelToolCallCheckpoints: [{
          turn: 1,
          finishReason: "tool_calls",
          toolCalls: [{
            id: "tool-call-one",
            name: "agent_query_objects",
            arguments: {
              query: "open work orders"
            }
          }]
        }]
      })
    };

    const snapshot = platformAgentJobRuntimeContinuationSnapshot(job.progress);

    assert.deepEqual(snapshot?.dispatch, {
      kind: "tool_call",
      nodeId: "agent-plan:tool:agent.query_objects:tool-call-one",
      turn: 1,
      toolCallId: "tool-call-one",
      status: "ready"
    });
    assert.equal(snapshot?.schedulerCandidate?.executable, true);
    assert.equal(snapshot?.schedulerCandidate?.reason, "dispatch_executable");
    assert.deepEqual(snapshot?.schedulerCandidate?.workItems, [{
      kind: "tool_call",
      nodeId: "agent-plan:tool:agent.query_objects:tool-call-one",
      turn: 1,
      toolCallId: "tool-call-one",
      source: "dispatch"
    }]);
    assert.equal(platformAgentJobHasRuntimeContinuationClaimAffinity(job), true);
  });

  it("keeps reference-only compacted continuations claimable until the stored packet is loaded", () => {
    const job = {
      jobType: "agent_run" as const,
      progress: {
        ...continuationProgress({
          resumeNodeId: "agent-plan:tools:turn:1"
        }),
        contextCompaction: {
          version: 1,
          status: "compacted" as const,
          updatedAt: "2026-06-15T00:00:01.000Z",
          storeRef: {
            kind: "persistence_value" as const,
            key: "context-compaction:job-one",
            updatedAt: "2026-06-15T00:00:01.000Z"
          },
          sourceEventCount: 12,
          retainedEventCount: 2,
          budget: {
            maxEvents: 10,
            maxEvidenceRefs: 5
          }
        }
      }
    };

    const snapshot = platformAgentJobRuntimeContinuationSnapshot(job.progress);

    assert.equal(snapshot?.schedulerCandidate?.executable, false);
    assert.equal(snapshot?.schedulerCandidate?.reason, "reference_only_store");
    assert.equal(platformAgentJobHasRuntimeContinuationClaimAffinity(job), true);
  });
});

function progress(event?: {
  message: string;
  metadata?: Record<string, unknown>;
}): PlatformAgentJobProgress {
  return {
    stage: "completed",
    message: "Completed.",
    updatedAt: "2026-06-15T00:00:01.000Z",
    totalSteps: 1,
    completedSteps: 1,
    failedSteps: 0,
    steps: [],
    contextCompaction: {
      version: 1,
      status: "consumed",
      updatedAt: "2026-06-15T00:00:01.000Z",
      consumedAt: "2026-06-15T00:00:01.000Z",
      consumedByAttempt: 2,
      sourceEventCount: 8,
      retainedEventCount: 2,
      budget: {
        maxEvents: 10,
        maxEvidenceRefs: 5
      }
    },
    ...(event ? {
      events: [{
        eventId: "evt-runtime-continuation",
        createdAt: "2026-06-15T00:00:01.000Z",
        stage: "running",
        message: event.message,
        ...(event.metadata ? { metadata: event.metadata } : {})
      }]
    } : {})
  };
}

function continuationProgress(options: {
  resumeNodeId: string;
  modelToolCallCheckpoints?: NonNullable<NonNullable<PlatformAgentJobProgress["contextCompaction"]>["summary"]>["modelToolCallCheckpoints"];
}): PlatformAgentJobProgress {
  return {
    stage: "queued",
    message: "Queued retryable continuation.",
    updatedAt: "2026-06-15T00:00:01.000Z",
    totalSteps: 1,
    completedSteps: 0,
    failedSteps: 0,
    steps: [],
    plan: {
      planId: "agent-run-plan:continuation-helper-test",
      version: 1,
      updatedAt: "2026-06-15T00:00:01.000Z",
      resumeHint: {
        nodeId: options.resumeNodeId,
        retryable: true,
        reason: "retry continuation",
        attempt: 1,
        maxAttempts: 2,
        updatedAt: "2026-06-15T00:00:01.000Z"
      },
      nodes: [{
        nodeId: options.resumeNodeId,
        kind: options.resumeNodeId.startsWith("agent-plan:model:turn:") ? "model_turn" : "tool_execution",
        status: "pending",
        label: options.resumeNodeId.startsWith("agent-plan:model:turn:") ? "Model turn 1" : "Tool continuation"
      }],
      edges: []
    },
    contextCompaction: {
      version: 1,
      status: "compacted",
      updatedAt: "2026-06-15T00:00:01.000Z",
      sourceEventCount: 12,
      retainedEventCount: 2,
      budget: {
        maxEvents: 10,
        maxEvidenceRefs: 5
      },
      summary: {
        completedNodeIds: [],
        pendingNodeIds: [options.resumeNodeId],
        failedNodeIds: [],
        runningNodeIds: [],
        resumeNodeId: options.resumeNodeId,
        retryable: true,
        draftVersion: 1,
        ...(options.modelToolCallCheckpoints ? { modelToolCallCheckpoints: options.modelToolCallCheckpoints } : {})
      }
    }
  };
}
