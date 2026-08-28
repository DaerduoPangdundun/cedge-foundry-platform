import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentJobPlan } from "#shared/agents";
import {
  createPlatformAgentModelToolLoopTurnSubplan,
  evaluatePlatformAgentPlanDagReadiness,
  executePlatformAgentPlanDag,
  isPlatformAgentDynamicRuntimeNodeId,
  mergePlatformAgentRuntimeSubplanIntoJobPlan,
  PLATFORM_AGENT_PLAN_MAX_PARALLEL_NODES,
  platformAgentRuntimeContinuationDispatch,
  platformAgentRuntimeContinuationRunnableDispatches,
  platformAgentRuntimeContinuationStartTurn,
  selectPlatformAgentRuntimeContinuation,
  selectRunnablePlatformAgentPlanNodes,
  withPlatformAgentPlanDagReadiness
} from "./platform_agent_plan_dag.js";

function plan(patch: Partial<PlatformAgentJobPlan> = {}): PlatformAgentJobPlan {
  return {
    planId: "agent-run-plan:test",
    version: 1,
    updatedAt: "2026-06-15T00:00:00.000Z",
    nodes: [{
      nodeId: "validate",
      kind: "validation",
      status: "completed",
      label: "Validate"
    }, {
      nodeId: "schema",
      kind: "schema_context",
      status: "pending",
      label: "Schema"
    }, {
      nodeId: "memory",
      kind: "memory_retrieval",
      status: "pending",
      label: "Memory"
    }, {
      nodeId: "model",
      kind: "model_turn",
      status: "pending",
      label: "Model"
    }],
    edges: [{
      fromNodeId: "validate",
      toNodeId: "schema"
    }, {
      fromNodeId: "validate",
      toNodeId: "memory"
    }, {
      fromNodeId: "schema",
      toNodeId: "model"
    }, {
      fromNodeId: "memory",
      toNodeId: "model"
    }],
    ...patch
  };
}

describe("platform agent plan DAG readiness", () => {
  it("creates a scheduler-shaped model/tool turn subplan", () => {
    const subplan = createPlatformAgentModelToolLoopTurnSubplan(3, "2026-06-15T00:00:03.000Z");

    assert.equal(subplan.planId, "agent-run-model-turn:3:v1");
    assert.deepEqual(subplan.nodes.map((node) => `${node.nodeId}:${node.kind}:${node.status}`), [
      "agent-plan:model:turn:3:model_turn:pending",
      "agent-plan:tools:turn:3:tool_execution:pending"
    ]);
    assert.deepEqual(subplan.edges, [{
      fromNodeId: "agent-plan:model:turn:3",
      toNodeId: "agent-plan:tools:turn:3"
    }]);
    assert.deepEqual(evaluatePlatformAgentPlanDagReadiness(subplan).readyNodeIds, [
      "agent-plan:model:turn:3"
    ]);
  });

  it("merges runtime-created model/tool subplans into the durable job DAG", () => {
    const currentPlan: PlatformAgentJobPlan = {
      planId: "agent-run-plan:merge-runtime-subplan",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      nodes: [{
        nodeId: "agent-plan:model",
        kind: "model_turn",
        status: "completed",
        label: "Model",
        stepId: "agent-run:runtime"
      }, {
        nodeId: "agent-plan:tools",
        kind: "tool_execution",
        status: "completed",
        label: "Tools",
        stepId: "agent-run:runtime"
      }, {
        nodeId: "agent-plan:model:turn:1",
        kind: "model_turn",
        status: "completed",
        label: "Model turn 1",
        stepId: "agent-run:runtime",
        message: "Already completed"
      }],
      edges: [{
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:tools"
      }]
    };
    const runtimeSubplan: PlatformAgentJobPlan = {
      planId: "agent-run-plan:runtime-turn-1",
      version: 1,
      updatedAt: "2026-06-15T00:00:05.000Z",
      currentNodeId: "agent-plan:tools:turn:1",
      nodes: [{
        nodeId: "agent-plan:model:turn:1",
        kind: "model_turn",
        status: "pending",
        label: "Model turn 1",
        message: "Stale pending event"
      }, {
        nodeId: "agent-plan:tools:turn:1",
        kind: "tool_execution",
        status: "completed",
        label: "Tool batch 1",
        message: "Executed tools"
      }],
      edges: [{
        fromNodeId: "agent-plan:model:turn:1",
        toNodeId: "agent-plan:tools:turn:1"
      }]
    };

    const merged = mergePlatformAgentRuntimeSubplanIntoJobPlan(currentPlan, runtimeSubplan, {
      maxParallelNodes: 2,
      runtimeStepId: "agent-run:runtime"
    });
    const nodes = new Map(merged.nodes.map((node) => [node.nodeId, node]));
    const edges = merged.edges.map((edge) => `${edge.fromNodeId}->${edge.toNodeId}`);

    assert.equal(nodes.get("agent-plan:model:turn:1")?.status, "completed");
    assert.equal(nodes.get("agent-plan:model:turn:1")?.message, "Already completed");
    assert.equal(nodes.get("agent-plan:tools:turn:1")?.status, "completed");
    assert.equal(nodes.get("agent-plan:tools:turn:1")?.stepId, "agent-run:runtime");
    assert.equal(merged.currentNodeId, "agent-plan:tools:turn:1");
    assert.ok(edges.includes("agent-plan:model->agent-plan:model:turn:1"));
    assert.ok(edges.includes("agent-plan:tools->agent-plan:tools:turn:1"));
    assert.ok(edges.includes("agent-plan:model:turn:1->agent-plan:tools:turn:1"));
    assert.deepEqual(merged.readiness?.completedNodeIds, [
      "agent-plan:model",
      "agent-plan:tools",
      "agent-plan:model:turn:1",
      "agent-plan:tools:turn:1"
    ]);
    assert.equal(merged.scheduling?.maxParallelNodes, 2);
  });

  it("adds cross-turn dependencies when merging later runtime turn subplans", () => {
    const currentPlan: PlatformAgentJobPlan = {
      planId: "agent-run-plan:merge-sequential-runtime-subplan",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      nodes: [{
        nodeId: "agent-plan:model",
        kind: "model_turn",
        status: "completed",
        label: "Model",
        stepId: "agent-run:runtime"
      }, {
        nodeId: "agent-plan:tools",
        kind: "tool_execution",
        status: "completed",
        label: "Tools",
        stepId: "agent-run:runtime"
      }, {
        nodeId: "agent-plan:model:turn:1",
        kind: "model_turn",
        status: "completed",
        label: "Model turn 1",
        stepId: "agent-run:runtime"
      }, {
        nodeId: "agent-plan:tools:turn:1",
        kind: "tool_execution",
        status: "pending",
        label: "Tool batch 1",
        stepId: "agent-run:runtime"
      }],
      edges: [{
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:tools"
      }, {
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:model:turn:1"
      }, {
        fromNodeId: "agent-plan:tools",
        toNodeId: "agent-plan:tools:turn:1"
      }, {
        fromNodeId: "agent-plan:model:turn:1",
        toNodeId: "agent-plan:tools:turn:1"
      }]
    };
    const runtimeSubplan = createPlatformAgentModelToolLoopTurnSubplan(2, "2026-06-15T00:00:02.000Z");

    const merged = mergePlatformAgentRuntimeSubplanIntoJobPlan(currentPlan, runtimeSubplan, {
      maxParallelNodes: 2,
      runtimeStepId: "agent-run:runtime"
    });
    const edges = merged.edges.map((edge) => `${edge.fromNodeId}->${edge.toNodeId}`);

    assert.ok(edges.includes("agent-plan:tools:turn:1->agent-plan:model:turn:2"));
    assert.deepEqual(merged.readiness?.readyNodeIds, ["agent-plan:tools:turn:1"]);
    assert.deepEqual(merged.readiness?.waitingNodeIds, [
      "agent-plan:model:turn:2",
      "agent-plan:tools:turn:2"
    ]);
    assert.deepEqual(merged.scheduling?.runnableNodeIds, ["agent-plan:tools:turn:1"]);
  });

  it("classifies dynamic runtime plan nodes through a shared scheduler helper", () => {
    assert.equal(isPlatformAgentDynamicRuntimeNodeId("agent-plan:model:turn:2"), true);
    assert.equal(isPlatformAgentDynamicRuntimeNodeId("agent-plan:tools:turn:2"), true);
    assert.equal(isPlatformAgentDynamicRuntimeNodeId("agent-plan:tool:agent.query_objects:abc"), true);
    assert.equal(isPlatformAgentDynamicRuntimeNodeId("agent-plan:model"), false);
  });

  it("marks independent pending children ready after their dependency completes", () => {
    const readiness = evaluatePlatformAgentPlanDagReadiness(plan());

    assert.deepEqual(readiness.completedNodeIds, ["validate"]);
    assert.deepEqual(readiness.readyNodeIds, ["schema", "memory"]);
    assert.deepEqual(readiness.waitingNodeIds, ["model"]);
    assert.deepEqual(readiness.blockedNodeIds, []);
  });

  it("waits for all branch dependencies before marking a join node ready", () => {
    const readiness = evaluatePlatformAgentPlanDagReadiness(plan({
      nodes: plan().nodes.map((node) => node.nodeId === "schema"
        ? { ...node, status: "completed" }
        : node)
    }));

    assert.deepEqual(readiness.readyNodeIds, ["memory"]);
    assert.deepEqual(readiness.waitingNodeIds, ["model"]);
  });

  it("blocks pending nodes when an upstream dependency failed or is missing", () => {
    const base = plan();
    const readiness = evaluatePlatformAgentPlanDagReadiness({
      ...base,
      nodes: base.nodes.map((node) => node.nodeId === "schema"
        ? { ...node, status: "failed" }
        : node),
      edges: [
        ...base.edges,
        {
          fromNodeId: "missing",
          toNodeId: "memory"
        }
      ]
    });

    assert.deepEqual(readiness.failedNodeIds, ["schema"]);
    assert.deepEqual(readiness.blockedNodeIds, ["memory", "model"]);
    assert.deepEqual(readiness.readyNodeIds, []);
  });

  it("treats dynamic model-turn to tool-batch edges as scheduler-ready dependencies", () => {
    const dynamicPlan: PlatformAgentJobPlan = {
      planId: "agent-run-plan:dynamic-turn",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      nodes: [{
        nodeId: "agent-plan:model",
        kind: "model_turn",
        status: "completed",
        label: "Model"
      }, {
        nodeId: "agent-plan:tools",
        kind: "tool_execution",
        status: "pending",
        label: "Tools"
      }, {
        nodeId: "agent-plan:model:turn:1",
        kind: "model_turn",
        status: "completed",
        label: "Model turn 1"
      }, {
        nodeId: "agent-plan:tools:turn:1",
        kind: "tool_execution",
        status: "pending",
        label: "Tool batch 1"
      }],
      edges: [{
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:tools"
      }, {
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:model:turn:1"
      }, {
        fromNodeId: "agent-plan:tools",
        toNodeId: "agent-plan:tools:turn:1"
      }, {
        fromNodeId: "agent-plan:model:turn:1",
        toNodeId: "agent-plan:tools:turn:1"
      }]
    };
    const readiness = evaluatePlatformAgentPlanDagReadiness(dynamicPlan);

    assert.deepEqual(readiness.readyNodeIds, ["agent-plan:tools"]);
    assert.deepEqual(readiness.waitingNodeIds, ["agent-plan:tools:turn:1"]);
    assert.deepEqual(readiness.blockedNodeIds, []);

    const afterAggregateTools = evaluatePlatformAgentPlanDagReadiness({
      ...dynamicPlan,
      nodes: dynamicPlan.nodes.map((node) => node.nodeId === "agent-plan:tools"
        ? { ...node, status: "completed" }
        : node)
    });
    assert.deepEqual(afterAggregateTools.readyNodeIds, ["agent-plan:tools:turn:1"]);
    assert.deepEqual(afterAggregateTools.waitingNodeIds, []);
  });

  it("selects runnable dynamic runtime continuation nodes from a persisted plan", () => {
    const selection = selectPlatformAgentRuntimeContinuation({
      planId: "agent-run-plan:dynamic-continuation",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      resumeHint: {
        nodeId: "agent-plan:tools:turn:2",
        retryable: true,
        reason: "worker lease expired",
        attempt: 1,
        maxAttempts: 2,
        updatedAt: "2026-06-15T00:00:00.000Z"
      },
      nodes: [{
        nodeId: "agent-plan:model",
        kind: "model_turn",
        status: "completed",
        label: "Model"
      }, {
        nodeId: "agent-plan:tools",
        kind: "tool_execution",
        status: "completed",
        label: "Tools"
      }, {
        nodeId: "agent-plan:model:turn:2",
        kind: "model_turn",
        status: "completed",
        label: "Model turn 2"
      }, {
        nodeId: "agent-plan:tools:turn:2",
        kind: "tool_execution",
        status: "pending",
        label: "Tool batch 2"
      }],
      edges: [{
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:tools"
      }, {
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:model:turn:2"
      }, {
        fromNodeId: "agent-plan:tools",
        toNodeId: "agent-plan:tools:turn:2"
      }, {
        fromNodeId: "agent-plan:model:turn:2",
        toNodeId: "agent-plan:tools:turn:2"
      }]
    }, {
      maxParallelNodes: 1
    });

    assert.equal(selection.resumeNodeId, "agent-plan:tools:turn:2");
    assert.equal(selection.resumeNodeStatus, "runnable");
    assert.deepEqual(selection.runnableNodeIds, ["agent-plan:tools:turn:2"]);
    assert.deepEqual(selection.waitingNodeIds, []);
    assert.deepEqual(selection.blockedNodeIds, []);
  });

  it("reopens retryable aggregate parents when selecting dynamic continuations", () => {
    const failedAt = "2026-06-15T00:00:00.000Z";
    const selection = selectPlatformAgentRuntimeContinuation({
      planId: "agent-run-plan:dynamic-continuation-reopened",
      version: 1,
      updatedAt: failedAt,
      resumeHint: {
        nodeId: "agent-plan:model:turn:2",
        retryable: true,
        reason: "worker lease expired",
        attempt: 1,
        maxAttempts: 2,
        updatedAt: failedAt
      },
      nodes: [{
        nodeId: "agent-plan:model",
        kind: "model_turn",
        status: "pending",
        label: "Model",
        failure: {
          message: "worker lease expired",
          retryable: true,
          attempt: 1,
          maxAttempts: 2,
          failedAt
        }
      }, {
        nodeId: "agent-plan:model:turn:1",
        kind: "model_turn",
        status: "completed",
        label: "Model turn 1"
      }, {
        nodeId: "agent-plan:model:turn:2",
        kind: "model_turn",
        status: "pending",
        label: "Model turn 2"
      }],
      edges: [{
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:model:turn:1"
      }, {
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:model:turn:2"
      }]
    }, {
      maxParallelNodes: 1
    });

    assert.equal(selection.resumeNodeId, "agent-plan:model:turn:2");
    assert.equal(selection.resumeNodeStatus, "runnable");
    assert.deepEqual(selection.runnableNodeIds, ["agent-plan:model:turn:2"]);
    assert.equal(selection.plan.nodes.find((node) => node.nodeId === "agent-plan:model")?.status, "completed");
    assert.equal(platformAgentRuntimeContinuationStartTurn(selection), 2);
    assert.deepEqual(platformAgentRuntimeContinuationDispatch(selection), {
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      turn: 2
    });
  });

  it("reopens retryable running aggregate parents when selecting dynamic continuations", () => {
    const failedAt = "2026-06-15T00:00:00.000Z";
    const selection = selectPlatformAgentRuntimeContinuation({
      planId: "agent-run-plan:dynamic-continuation-running-aggregate",
      version: 1,
      updatedAt: failedAt,
      resumeHint: {
        nodeId: "agent-plan:model:turn:2",
        retryable: true,
        reason: "worker lease expired",
        attempt: 1,
        maxAttempts: 2,
        updatedAt: failedAt
      },
      nodes: [{
        nodeId: "agent-plan:runtime",
        kind: "runtime_aggregation",
        status: "running",
        label: "Runtime",
        failure: {
          message: "worker lease expired",
          retryable: true,
          attempt: 1,
          maxAttempts: 2,
          failedAt
        }
      }, {
        nodeId: "agent-plan:model",
        kind: "model_turn",
        status: "running",
        label: "Model",
        failure: {
          message: "worker lease expired",
          retryable: true,
          attempt: 1,
          maxAttempts: 2,
          failedAt
        }
      }, {
        nodeId: "agent-plan:tools:turn:1",
        kind: "tool_execution",
        status: "completed",
        label: "Tool batch 1"
      }, {
        nodeId: "agent-plan:model:turn:2",
        kind: "model_turn",
        status: "pending",
        label: "Model turn 2"
      }],
      edges: [{
        fromNodeId: "agent-plan:runtime",
        toNodeId: "agent-plan:model"
      }, {
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:model:turn:2"
      }, {
        fromNodeId: "agent-plan:tools:turn:1",
        toNodeId: "agent-plan:model:turn:2"
      }]
    }, {
      maxParallelNodes: 1
    });

    assert.equal(selection.resumeNodeStatus, "runnable");
    assert.equal(selection.plan.nodes.find((node) => node.nodeId === "agent-plan:runtime")?.status, "completed");
    assert.equal(selection.plan.nodes.find((node) => node.nodeId === "agent-plan:model")?.status, "completed");
    assert.deepEqual(platformAgentRuntimeContinuationDispatch(selection), {
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      turn: 2
    });
  });

  it("does not start the model loop from a runnable tool-batch continuation", () => {
    const selection = selectPlatformAgentRuntimeContinuation({
      planId: "agent-run-plan:tool-continuation-start",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      resumeHint: {
        nodeId: "agent-plan:tools:turn:2",
        retryable: true,
        reason: "tool batch interrupted",
        attempt: 1,
        maxAttempts: 2,
        updatedAt: "2026-06-15T00:00:00.000Z"
      },
      nodes: [{
        nodeId: "agent-plan:model",
        kind: "model_turn",
        status: "completed",
        label: "Model"
      }, {
        nodeId: "agent-plan:tools",
        kind: "tool_execution",
        status: "completed",
        label: "Tools"
      }, {
        nodeId: "agent-plan:model:turn:2",
        kind: "model_turn",
        status: "completed",
        label: "Model turn 2"
      }, {
        nodeId: "agent-plan:tools:turn:2",
        kind: "tool_execution",
        status: "pending",
        label: "Tool batch 2"
      }],
      edges: [{
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:tools"
      }, {
        fromNodeId: "agent-plan:tools",
        toNodeId: "agent-plan:tools:turn:2"
      }, {
        fromNodeId: "agent-plan:model:turn:2",
        toNodeId: "agent-plan:tools:turn:2"
      }]
    });

    assert.equal(selection.resumeNodeStatus, "runnable");
    assert.equal(platformAgentRuntimeContinuationStartTurn(selection), undefined);
    assert.deepEqual(platformAgentRuntimeContinuationDispatch(selection), {
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:2",
      turn: 2,
      status: "requires_model_tool_call_payload"
    });
    assert.deepEqual(platformAgentRuntimeContinuationDispatch(selection, {
      modelToolCallCheckpoints: [{
        turn: 2,
        finishReason: "tool_calls",
        toolCalls: [{
          id: "tool-call-two",
          name: "agent_query_objects",
          arguments: { query: "open orders" }
        }]
      }]
    }), {
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:2",
      turn: 2,
      status: "ready",
      toolCallCount: 1
    });
  });

  it("projects all runnable dynamic continuations into scheduler dispatch candidates", () => {
    const selection = selectPlatformAgentRuntimeContinuation({
      planId: "agent-run-plan:runnable-dispatch-candidates",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      resumeHint: {
        nodeId: "agent-plan:model:turn:2",
        retryable: true,
        reason: "worker lease expired",
        attempt: 1,
        maxAttempts: 2,
        updatedAt: "2026-06-15T00:00:00.000Z"
      },
      nodes: [{
        nodeId: "agent-plan:model",
        kind: "model_turn",
        status: "completed",
        label: "Model"
      }, {
        nodeId: "agent-plan:tools",
        kind: "tool_execution",
        status: "completed",
        label: "Tools"
      }, {
        nodeId: "agent-plan:model:turn:2",
        kind: "model_turn",
        status: "pending",
        label: "Model turn 2"
      }, {
        nodeId: "agent-plan:model:turn:3",
        kind: "model_turn",
        status: "completed",
        label: "Model turn 3"
      }, {
        nodeId: "agent-plan:tools:turn:3",
        kind: "tool_execution",
        status: "pending",
        label: "Tool batch 3"
      }],
      edges: [{
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:model:turn:2"
      }, {
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:model:turn:3"
      }, {
        fromNodeId: "agent-plan:tools",
        toNodeId: "agent-plan:tools:turn:3"
      }, {
        fromNodeId: "agent-plan:model:turn:3",
        toNodeId: "agent-plan:tools:turn:3"
      }]
    }, {
      maxParallelNodes: 2
    });

    assert.deepEqual(selection.runnableNodeIds, [
      "agent-plan:model:turn:2",
      "agent-plan:tools:turn:3"
    ]);
    assert.deepEqual(platformAgentRuntimeContinuationRunnableDispatches(selection, {
      modelToolCallCheckpoints: [{
        turn: 3,
        finishReason: "tool_calls",
        toolCalls: [{
          id: "tool-call-three",
          name: "agent_query_objects",
          arguments: { query: "late orders" }
        }, {
          id: "tool-call-four",
          name: "agent_query_objects",
          arguments: { query: "open risks" }
        }]
      }]
    }), [{
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      turn: 2
    }, {
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:3",
      turn: 3,
      status: "ready",
      toolCallCount: 2
    }]);
  });

  it("classifies single tool-call continuation dispatches from compacted checkpoint payloads", () => {
    const selection = selectPlatformAgentRuntimeContinuation({
      planId: "agent-run-plan:tool-call-continuation",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      resumeHint: {
        nodeId: "agent-plan:tool:agent.query_objects:tool-call-one",
        retryable: true,
        reason: "worker lease expired during tool call",
        attempt: 1,
        maxAttempts: 2,
        updatedAt: "2026-06-15T00:00:00.000Z"
      },
      nodes: [{
        nodeId: "agent-plan:tool:agent.query_objects:tool-call-one",
        kind: "tool_execution",
        status: "pending",
        label: "Tool call"
      }],
      edges: []
    }, {
      maxParallelNodes: 1
    });

    assert.deepEqual(platformAgentRuntimeContinuationDispatch(selection, {
      modelToolCallCheckpoints: [{
        turn: 2,
        finishReason: "tool_calls",
        toolCalls: [{
          id: "tool-call-one",
          name: "agent_query_objects",
          arguments: { query: "open orders" }
        }]
      }]
    }), {
      kind: "tool_call",
      nodeId: "agent-plan:tool:agent.query_objects:tool-call-one",
      turn: 2,
      toolCallId: "tool-call-one",
      status: "ready"
    });
  });

  it("projects read-checkpointed tool batches as completed for dynamic continuation selection", () => {
    const selection = selectPlatformAgentRuntimeContinuation({
      planId: "agent-run-plan:checkpointed-turn-continuation",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      resumeHint: {
        nodeId: "agent-plan:model:turn:2",
        retryable: true,
        reason: "worker lease expired after checkpointed tools",
        attempt: 1,
        maxAttempts: 2,
        updatedAt: "2026-06-15T00:00:00.000Z"
      },
      nodes: [{
        nodeId: "agent-plan:model",
        kind: "model_turn",
        status: "completed",
        label: "Model"
      }, {
        nodeId: "agent-plan:tools",
        kind: "tool_execution",
        status: "completed",
        label: "Tools"
      }, {
        nodeId: "agent-plan:model:turn:1",
        kind: "model_turn",
        status: "completed",
        label: "Model turn 1"
      }, {
        nodeId: "agent-plan:tools:turn:1",
        kind: "tool_execution",
        status: "pending",
        label: "Tool batch 1"
      }, {
        nodeId: "agent-plan:model:turn:2",
        kind: "model_turn",
        status: "pending",
        label: "Model turn 2"
      }],
      edges: [{
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:tools"
      }, {
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:model:turn:1"
      }, {
        fromNodeId: "agent-plan:tools",
        toNodeId: "agent-plan:tools:turn:1"
      }, {
        fromNodeId: "agent-plan:model:turn:1",
        toNodeId: "agent-plan:tools:turn:1"
      }, {
        fromNodeId: "agent-plan:tools:turn:1",
        toNodeId: "agent-plan:model:turn:2"
      }]
    }, {
      maxParallelNodes: 1,
      modelToolCallCheckpoints: [{
        turn: 1,
        finishReason: "tool_calls",
        toolCalls: [{
          id: "tool-call-one",
          name: "agent_query_objects",
          arguments: { query: "open orders" }
        }]
      }],
      readToolCheckpoints: [{
        toolName: "agent.query_objects",
        inputHash: "hash-one",
        scope: {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        },
        call: {
          name: "agent.query_objects",
          permission: "read",
          ok: true,
          resultSummary: "Queried ontology objects.",
          resultPreview: { rows: [] }
        }
      }]
    });

    assert.equal(selection.resumeNodeStatus, "runnable");
    assert.deepEqual(selection.runnableNodeIds, ["agent-plan:model:turn:2"]);
    assert.equal(
      selection.plan.nodes.find((node) => node.nodeId === "agent-plan:tools:turn:1")?.status,
      "completed"
    );
    assert.deepEqual(platformAgentRuntimeContinuationDispatch(selection), {
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      turn: 2
    });
  });

  it("projects prior pending tool batches as sequential prerequisites for later model-turn resume", () => {
    const selection = selectPlatformAgentRuntimeContinuation({
      planId: "agent-run-plan:sequential-turn-continuation",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      resumeHint: {
        nodeId: "agent-plan:model:turn:2",
        retryable: true,
        reason: "worker lease expired after first tool batch",
        attempt: 1,
        maxAttempts: 2,
        updatedAt: "2026-06-15T00:00:00.000Z"
      },
      nodes: [{
        nodeId: "agent-plan:model",
        kind: "model_turn",
        status: "completed",
        label: "Model"
      }, {
        nodeId: "agent-plan:tools",
        kind: "tool_execution",
        status: "completed",
        label: "Tools"
      }, {
        nodeId: "agent-plan:model:turn:1",
        kind: "model_turn",
        status: "completed",
        label: "Model turn 1"
      }, {
        nodeId: "agent-plan:tools:turn:1",
        kind: "tool_execution",
        status: "pending",
        label: "Tool batch 1"
      }, {
        nodeId: "agent-plan:model:turn:2",
        kind: "model_turn",
        status: "pending",
        label: "Model turn 2"
      }],
      edges: [{
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:model:turn:1"
      }, {
        fromNodeId: "agent-plan:tools",
        toNodeId: "agent-plan:tools:turn:1"
      }, {
        fromNodeId: "agent-plan:model:turn:1",
        toNodeId: "agent-plan:tools:turn:1"
      }, {
        fromNodeId: "agent-plan:tools:turn:1",
        toNodeId: "agent-plan:model:turn:2"
      }]
    }, {
      maxParallelNodes: 1
    });

    assert.equal(selection.resumeNodeStatus, "runnable");
    assert.deepEqual(selection.runnableNodeIds, ["agent-plan:model:turn:2"]);
    assert.equal(
      selection.plan.nodes.find((node) => node.nodeId === "agent-plan:tools:turn:1")?.status,
      "completed"
    );
  });

  it("blocks dynamic tool batches when their model turn fails", () => {
    const readiness = evaluatePlatformAgentPlanDagReadiness({
      planId: "agent-run-plan:dynamic-turn-failed",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      nodes: [{
        nodeId: "agent-plan:model",
        kind: "model_turn",
        status: "failed",
        label: "Model"
      }, {
        nodeId: "agent-plan:tools",
        kind: "tool_execution",
        status: "pending",
        label: "Tools"
      }, {
        nodeId: "agent-plan:model:turn:1",
        kind: "model_turn",
        status: "failed",
        label: "Model turn 1"
      }, {
        nodeId: "agent-plan:tools:turn:1",
        kind: "tool_execution",
        status: "pending",
        label: "Tool batch 1"
      }],
      edges: [{
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:tools"
      }, {
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:model:turn:1"
      }, {
        fromNodeId: "agent-plan:tools",
        toNodeId: "agent-plan:tools:turn:1"
      }, {
        fromNodeId: "agent-plan:model:turn:1",
        toNodeId: "agent-plan:tools:turn:1"
      }]
    });

    assert.deepEqual(readiness.failedNodeIds, ["agent-plan:model", "agent-plan:model:turn:1"]);
    assert.deepEqual(readiness.blockedNodeIds, ["agent-plan:tools", "agent-plan:tools:turn:1"]);
    assert.deepEqual(readiness.readyNodeIds, []);
  });

  it("does not select blocked dynamic runtime resume nodes as continuations", () => {
    const selection = selectPlatformAgentRuntimeContinuation({
      planId: "agent-run-plan:dynamic-continuation-blocked",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      resumeHint: {
        nodeId: "agent-plan:tools:turn:1",
        retryable: true,
        reason: "previous model turn failed",
        attempt: 1,
        maxAttempts: 2,
        updatedAt: "2026-06-15T00:00:00.000Z"
      },
      nodes: [{
        nodeId: "agent-plan:model",
        kind: "model_turn",
        status: "failed",
        label: "Model"
      }, {
        nodeId: "agent-plan:tools",
        kind: "tool_execution",
        status: "pending",
        label: "Tools"
      }, {
        nodeId: "agent-plan:model:turn:1",
        kind: "model_turn",
        status: "failed",
        label: "Model turn 1"
      }, {
        nodeId: "agent-plan:tools:turn:1",
        kind: "tool_execution",
        status: "pending",
        label: "Tool batch 1"
      }],
      edges: [{
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:tools"
      }, {
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:model:turn:1"
      }, {
        fromNodeId: "agent-plan:tools",
        toNodeId: "agent-plan:tools:turn:1"
      }, {
        fromNodeId: "agent-plan:model:turn:1",
        toNodeId: "agent-plan:tools:turn:1"
      }]
    });

    assert.equal(selection.resumeNodeId, "agent-plan:tools:turn:1");
    assert.equal(selection.resumeNodeStatus, "blocked");
    assert.deepEqual(selection.runnableNodeIds, []);
    assert.deepEqual(selection.blockedNodeIds, ["agent-plan:tools:turn:1"]);
  });

  it("propagates upstream failure through completed diagnostic nodes", () => {
    const readiness = evaluatePlatformAgentPlanDagReadiness({
      planId: "agent-run-plan:test",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      nodes: [{
        nodeId: "model",
        kind: "model_turn",
        status: "failed",
        label: "Model"
      }, {
        nodeId: "final",
        kind: "final_answer",
        status: "pending",
        label: "Final"
      }, {
        nodeId: "context",
        kind: "context_compaction",
        status: "completed",
        label: "Context"
      }, {
        nodeId: "persist",
        kind: "persistence",
        status: "pending",
        label: "Persist"
      }],
      edges: [{
        fromNodeId: "model",
        toNodeId: "final"
      }, {
        fromNodeId: "final",
        toNodeId: "context"
      }, {
        fromNodeId: "context",
        toNodeId: "persist"
      }]
    });

    assert.deepEqual(readiness.completedNodeIds, ["context"]);
    assert.deepEqual(readiness.failedNodeIds, ["model"]);
    assert.deepEqual(readiness.blockedNodeIds, ["final", "persist"]);
    assert.deepEqual(readiness.readyNodeIds, []);
  });

  it("keeps running nodes separate from pending readiness", () => {
    const readiness = evaluatePlatformAgentPlanDagReadiness(plan({
      nodes: plan().nodes.map((node) => node.nodeId === "schema"
        ? { ...node, status: "running" }
        : node)
    }));

    assert.deepEqual(readiness.runningNodeIds, ["schema"]);
    assert.deepEqual(readiness.readyNodeIds, ["memory"]);
    assert.deepEqual(readiness.waitingNodeIds, ["model"]);
  });

  it("attaches a readiness snapshot to a plan", () => {
    const evaluated = withPlatformAgentPlanDagReadiness(plan());

    assert.deepEqual(evaluated.readiness?.readyNodeIds, ["schema", "memory"]);
    assert.deepEqual(evaluated.readiness?.waitingNodeIds, ["model"]);
  });

  it("attaches a default single-node scheduling snapshot to a plan", () => {
    const evaluated = withPlatformAgentPlanDagReadiness(plan());

    assert.deepEqual(evaluated.scheduling?.runnableNodeIds, ["schema"]);
    assert.deepEqual(evaluated.scheduling?.deferredReadyNodeIds, ["memory"]);
    assert.equal(evaluated.scheduling?.maxParallelNodes, 1);
    assert.equal(evaluated.scheduling?.concurrencySaturated, true);
  });

  it("attaches a bounded parallel scheduling snapshot when configured", () => {
    const evaluated = withPlatformAgentPlanDagReadiness(plan(), {
      maxParallelNodes: 2
    });

    assert.deepEqual(evaluated.scheduling?.runnableNodeIds, ["schema", "memory"]);
    assert.deepEqual(evaluated.scheduling?.deferredReadyNodeIds, []);
    assert.equal(evaluated.scheduling?.maxParallelNodes, 2);
    assert.equal(evaluated.scheduling?.concurrencySaturated, false);
  });

  it("defaults missing concurrency configuration to one runnable node", () => {
    const batch = selectRunnablePlatformAgentPlanNodes(plan());

    assert.deepEqual(batch.runnableNodeIds, ["schema"]);
    assert.deepEqual(batch.deferredReadyNodeIds, ["memory"]);
    assert.equal(batch.availableSlots, 1);
    assert.equal(batch.maxParallelNodes, 1);
    assert.equal(batch.concurrencySaturated, true);
  });

  it("fails non-finite concurrency configuration back to the safe default", () => {
    for (const maxParallelNodes of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const batch = selectRunnablePlatformAgentPlanNodes(plan(), { maxParallelNodes });

      assert.deepEqual(batch.runnableNodeIds, ["schema"]);
      assert.deepEqual(batch.deferredReadyNodeIds, ["memory"]);
      assert.equal(batch.maxParallelNodes, 1);
    }
  });

  it("caps configured plan concurrency at the runtime safety limit", () => {
    const nodes = Array.from({ length: PLATFORM_AGENT_PLAN_MAX_PARALLEL_NODES + 4 }, (_, index) => ({
      nodeId: `parallel-${index}`,
      kind: "tool_execution" as const,
      status: "pending" as const,
      label: `Parallel ${index}`
    }));

    const batch = selectRunnablePlatformAgentPlanNodes(plan({ nodes, edges: [] }), {
      maxParallelNodes: 10_000
    });

    assert.equal(batch.maxParallelNodes, PLATFORM_AGENT_PLAN_MAX_PARALLEL_NODES);
    assert.equal(batch.runnableNodeIds.length, PLATFORM_AGENT_PLAN_MAX_PARALLEL_NODES);
    assert.equal(batch.deferredReadyNodeIds.length, 4);
    assert.equal(batch.concurrencySaturated, true);
  });

  it("reserves capacity for already running plan nodes", () => {
    const batch = selectRunnablePlatformAgentPlanNodes(plan({
      nodes: plan().nodes.map((node) => node.nodeId === "schema"
        ? { ...node, status: "running" }
        : node)
    }), {
      maxParallelNodes: 1
    });

    assert.deepEqual(batch.runningNodeIds, ["schema"]);
    assert.deepEqual(batch.runnableNodeIds, []);
    assert.deepEqual(batch.deferredReadyNodeIds, ["memory"]);
    assert.equal(batch.availableSlots, 0);
    assert.equal(batch.concurrencySaturated, true);
  });

  it("defers ready nodes when the runnable batch has no available slots", () => {
    const batch = selectRunnablePlatformAgentPlanNodes(plan(), {
      maxParallelNodes: 0
    });

    assert.deepEqual(batch.runnableNodeIds, []);
    assert.deepEqual(batch.deferredReadyNodeIds, ["schema", "memory"]);
    assert.equal(batch.availableSlots, 0);
    assert.equal(batch.concurrencySaturated, true);
  });

  it("executes runnable branch batches concurrently and joins before downstream nodes", async () => {
    const events: string[] = [];
    let tick = 0;
    const result = await executePlatformAgentPlanDag(plan(), {
      schema: async () => {
        events.push("schema:start");
        await new Promise((resolve) => setTimeout(resolve, 20));
        events.push("schema:end");
        return { message: "schema completed" };
      },
      memory: async () => {
        events.push("memory:start");
        events.push("memory:end");
        return { message: "memory completed" };
      },
      model: () => {
        events.push("model:start");
        return { message: "model completed" };
      }
    }, {
      maxParallelNodes: 2,
      now: () => `2026-06-15T00:00:0${tick++}.000Z`
    });

    assert.deepEqual(result.waves.map((wave) => wave.nodeIds), [
      ["schema", "memory"],
      ["model"]
    ]);
    assert.deepEqual(events, ["schema:start", "memory:start", "memory:end", "schema:end", "model:start"]);
    assert.deepEqual(result.executedNodeIds, ["schema", "memory", "model"]);
    assert.deepEqual(result.plan.readiness?.completedNodeIds, ["validate", "schema", "memory", "model"]);
  });

  it("blocks joins when a runnable branch fails in the execution harness", async () => {
    const result = await executePlatformAgentPlanDag(plan(), {
      schema: () => ({ status: "failed", message: "schema failed" }),
      memory: () => ({ message: "memory completed" }),
      model: () => ({ message: "model should not run" })
    }, {
      maxParallelNodes: 2
    });

    const nodes = new Map(result.plan.nodes.map((node) => [node.nodeId, node]));
    assert.deepEqual(result.waves.map((wave) => wave.nodeIds), [["schema", "memory"]]);
    assert.deepEqual(result.failedNodeIds, ["schema"]);
    assert.equal(nodes.get("schema")?.status, "failed");
    assert.equal(nodes.get("memory")?.status, "completed");
    assert.equal(nodes.get("model")?.status, "pending");
    assert.deepEqual(result.plan.readiness?.blockedNodeIds, ["model"]);
  });

  it("records wave scheduling and outcome evidence for resume diagnostics", async () => {
    const result = await executePlatformAgentPlanDag(plan(), {
      schema: () => ({ status: "failed", message: "schema failed" }),
      memory: () => ({ message: "memory completed" }),
      model: () => ({ message: "model should wait for a later executor pass" })
    }, {
      maxParallelNodes: 1,
      maxWaves: 2,
      now: (() => {
        const timestamps = [
          "2026-06-15T00:00:00.000Z",
          "2026-06-15T00:00:01.000Z",
          "2026-06-15T00:00:02.000Z",
          "2026-06-15T00:00:03.000Z"
        ];
        return () => timestamps.shift() ?? "2026-06-15T00:00:04.000Z";
      })()
    });

    assert.deepEqual(result.waves, [{
      nodeIds: ["schema"],
      runnableNodeIds: ["schema"],
      deferredReadyNodeIds: ["memory"],
      runningNodeIds: [],
      availableSlots: 1,
      concurrencySaturated: true,
      maxParallelNodes: 1,
      completedNodeIds: [],
      failedNodeIds: ["schema"],
      canceledNodeIds: [],
      startedAt: "2026-06-15T00:00:00.000Z",
      completedAt: "2026-06-15T00:00:01.000Z"
    }, {
      nodeIds: ["memory"],
      runnableNodeIds: ["memory"],
      deferredReadyNodeIds: [],
      runningNodeIds: [],
      availableSlots: 1,
      concurrencySaturated: false,
      maxParallelNodes: 1,
      completedNodeIds: ["memory"],
      failedNodeIds: [],
      canceledNodeIds: [],
      startedAt: "2026-06-15T00:00:02.000Z",
      completedAt: "2026-06-15T00:00:03.000Z"
    }]);
    assert.deepEqual(result.failedNodeIds, ["schema"]);
    assert.deepEqual(result.plan.readiness?.blockedNodeIds, ["model"]);
  });

  it("can stop execution after a bounded number of runnable waves", async () => {
    const result = await executePlatformAgentPlanDag(plan(), {
      schema: () => ({ message: "schema completed" }),
      memory: () => ({ message: "memory completed" }),
      model: () => ({ message: "model should wait for a later executor pass" })
    }, {
      maxParallelNodes: 2,
      maxWaves: 1
    });

    const nodes = new Map(result.plan.nodes.map((node) => [node.nodeId, node]));
    assert.deepEqual(result.waves.map((wave) => wave.nodeIds), [["schema", "memory"]]);
    assert.equal(nodes.get("schema")?.status, "completed");
    assert.equal(nodes.get("memory")?.status, "completed");
    assert.equal(nodes.get("model")?.status, "pending");
    assert.deepEqual(result.plan.readiness?.readyNodeIds, ["model"]);
  });

  it("emits plan updates when runnable waves start and complete", async () => {
    const statuses: string[][] = [];
    await executePlatformAgentPlanDag(plan(), {
      schema: () => ({ message: "schema completed" })
    }, {
      maxParallelNodes: 1,
      maxWaves: 1,
      onPlanUpdate: (updatedPlan) => {
        statuses.push(updatedPlan.nodes.map((node) => `${node.nodeId}:${node.status}`));
      }
    });

    assert.equal(statuses.length, 2);
    assert.ok(statuses[0]?.includes("schema:running"));
    assert.ok(statuses[1]?.includes("schema:completed"));
  });

  it("allows callers to prepare runnable plans before a wave starts", async () => {
    const preparedNodeIds: string[] = [];
    const result = await executePlatformAgentPlanDag(plan(), {
      schema: () => ({ message: "schema completed" })
    }, {
      maxParallelNodes: 1,
      maxWaves: 1,
      prepareRunnablePlan: (currentPlan, runnableNodeIds, startedAt) => {
        preparedNodeIds.push(...runnableNodeIds);
        return {
          ...currentPlan,
          updatedAt: startedAt,
          nodes: currentPlan.nodes.map((node) => runnableNodeIds.includes(node.nodeId)
            ? { ...node, message: "prepared before execution" }
            : node)
        };
      }
    });

    assert.deepEqual(preparedNodeIds, ["schema"]);
    assert.equal(result.plan.nodes.find((node) => node.nodeId === "schema")?.message, "schema completed");
    assert.equal(result.plan.nodes.find((node) => node.nodeId === "schema")?.status, "completed");
  });
});
