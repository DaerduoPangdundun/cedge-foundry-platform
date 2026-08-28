import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentJobProgress, PlatformAgentJobRecord } from "#shared/agents";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  claimPlatformAgentRuntimeDynamicSubplanLease,
  platformAgentRuntimeDynamicNodeQueueHealth,
  platformAgentRuntimeDynamicNodeQueueLifecycleAuthority,
  platformAgentRuntimeDynamicNodeQueueLifecycleAuthorityForStorage,
  platformAgentRuntimeDynamicNodeQueueItemWithActiveRowLifecycle,
  platformAgentJobHasRuntimeDynamicSubplanClaimAffinity,
  platformAgentJobRuntimeDynamicNodeQueueItems,
  platformAgentJobRuntimeDynamicSubplanClaimableWorkItems,
  platformAgentJobsRuntimeDynamicNodeQueueItems,
  platformAgentJobRuntimeDynamicSubplanSnapshot,
  sortPlatformAgentRuntimeDynamicNodeQueueItems,
  summarizePlatformAgentRuntimeDynamicNodeQueueItems,
  summarizePlatformAgentRuntimeDynamicNodeTerminalEvidence
} from "./platform_agent_runtime_dynamic_subplan.js";

describe("platform agent runtime dynamic subplan helpers", () => {
  it("declares the current queue lifecycle authority as owner-job projection", () => {
    assert.deepEqual(platformAgentRuntimeDynamicNodeQueueLifecycleAuthority(), {
      kind: "owning_agent_run_job_projection",
      itemLifecycleKind: "owning_agent_run_job",
      storageAuthority: "platform_agent_jobs_payload",
      queueRows: "rebuildable_projection",
      terminalRows: "not_available",
      terminalAuthority: "owning_agent_run_job",
      independentLifecycle: false
    });
  });

  it("declares active row storage without claiming terminal lifecycle independence", () => {
    assert.deepEqual(platformAgentRuntimeDynamicNodeQueueLifecycleAuthorityForStorage(true), {
      kind: "active_runtime_dynamic_node_rows",
      itemLifecycleKind: "active_runtime_dynamic_node_row",
      storageAuthority: "platform_agent_runtime_dynamic_nodes",
      queueRows: "active_row_storage",
      terminalRows: "not_available",
      terminalAuthority: "owning_agent_run_job",
      independentLifecycle: false
    });
    assert.deepEqual(platformAgentRuntimeDynamicNodeQueueLifecycleAuthorityForStorage(true, true), {
      kind: "active_runtime_dynamic_node_rows",
      itemLifecycleKind: "active_runtime_dynamic_node_row",
      storageAuthority: "platform_agent_runtime_dynamic_nodes",
      queueRows: "active_row_storage",
      terminalRows: "terminal_evidence_row_storage",
      terminalAuthority: "owning_agent_run_job",
      independentLifecycle: false
    });
    const item = platformAgentRuntimeDynamicNodeQueueItemWithActiveRowLifecycle({
      queueItemId: "agent-run-dynamic-node:job-row-lifecycle:agent-plan:model:turn:2",
      lifecycle: {
        kind: "owning_agent_run_job",
        ownerJobId: "job-row-lifecycle",
        storage: "platform_agent_jobs_payload"
      },
      jobId: "job-row-lifecycle",
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      priority: 50,
      queuedAt: "2026-06-16T00:00:00.000Z",
      nodeId: "agent-plan:model:turn:2",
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
        nodeId: "agent-plan:model:turn:2",
        source: "durable_dynamic_subplan"
      }
    });
    assert.deepEqual(item.lifecycle, {
      kind: "active_runtime_dynamic_node_row",
      ownerJobId: "job-row-lifecycle",
      storage: "platform_agent_runtime_dynamic_nodes",
      terminalAuthority: "owning_agent_run_job"
    });
  });

  it("summarizes terminal dynamic-node evidence for operator diagnostics", () => {
    assert.deepEqual(summarizePlatformAgentRuntimeDynamicNodeTerminalEvidence([{
      queueItemId: "runtime-dynamic-node:job-one:agent-plan:model:turn:2",
      ownerJobId: "job-one",
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      nodeId: "agent-plan:model:turn:2",
      kind: "model_turn",
      status: "failed",
      reason: "worker_consumable",
      priority: 50,
      queuedAt: "2026-06-16T00:00:00.000Z",
      updatedAt: "2026-06-16T00:00:10.000Z",
      storage: "platform_agent_runtime_dynamic_nodes",
      terminalAuthority: "owning_agent_run_job"
    }, {
      queueItemId: "runtime-dynamic-node:job-two:agent-plan:tools:turn:2",
      ownerJobId: "job-two",
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      nodeId: "agent-plan:tools:turn:2",
      kind: "tool_batch",
      status: "canceled",
      reason: "worker_consumable",
      priority: 40,
      queuedAt: "2026-06-16T00:00:01.000Z",
      updatedAt: "2026-06-16T00:00:08.000Z",
      storage: "platform_agent_runtime_dynamic_nodes",
      terminalAuthority: "owning_agent_run_job"
    }]), {
      status: "critical",
      reasons: ["failed_terminal_evidence", "canceled_terminal_evidence"],
      terminalEvidenceItems: 2,
      ownerJobs: 2,
      completedItems: 0,
      failedItems: 1,
      canceledItems: 1,
      modelTurnItems: 1,
      toolBatchItems: 1,
      toolCallItems: 0,
      newestUpdatedAt: "2026-06-16T00:00:10.000Z"
    });
  });

  it("projects durable runnable dynamic nodes into scheduler-facing work items", () => {
    const snapshot = platformAgentJobRuntimeDynamicSubplanSnapshot(progress({
      runnableNodeIds: [
        "agent-plan:model:turn:2",
        "agent-plan:tools:turn:2",
        "agent-plan:tool:agent.query_objects:tool-call-one"
      ],
      readyNodeIds: [
        "agent-plan:model:turn:2",
        "agent-plan:tools:turn:2",
        "agent-plan:tool:agent.query_objects:tool-call-one"
      ]
    }));

    assert.deepEqual(snapshot?.schedulerCandidate, {
      executable: true,
      reason: "worker_consumable",
      runnableNodeIds: [
        "agent-plan:model:turn:2",
        "agent-plan:tools:turn:2",
        "agent-plan:tool:agent.query_objects:tool-call-one"
      ],
      workItems: [{
        kind: "model_turn",
        nodeId: "agent-plan:model:turn:2",
        source: "durable_dynamic_subplan"
      }, {
        kind: "tool_batch",
        nodeId: "agent-plan:tools:turn:2",
        source: "durable_dynamic_subplan"
      }, {
        kind: "tool_call",
        nodeId: "agent-plan:tool:agent.query_objects:tool-call-one",
        source: "durable_dynamic_subplan"
      }],
      executableWorkItems: [{
        kind: "model_turn",
        nodeId: "agent-plan:model:turn:2",
        source: "durable_dynamic_subplan"
      }]
    });
  });

  it("marks payload-backed durable dynamic tool nodes worker-consumable", () => {
    const snapshot = platformAgentJobRuntimeDynamicSubplanSnapshot(progress({
      runnableNodeIds: [
        "agent-plan:tools:turn:2",
        "agent-plan:tool:agent.query_objects:tool-call-one"
      ],
      readyNodeIds: [
        "agent-plan:tools:turn:2",
        "agent-plan:tool:agent.query_objects:tool-call-one"
      ],
      modelToolCallCheckpoints: [{
        turn: 2,
        finishReason: "tool_calls",
        toolCalls: [{
          id: "tool-call-one",
          name: "agent_query_objects",
          arguments: { query: "sales" }
        }]
      }]
    }));

    assert.equal(snapshot?.schedulerCandidate?.executable, true);
    assert.equal(snapshot?.schedulerCandidate?.reason, "worker_consumable");
    assert.deepEqual(snapshot?.schedulerCandidate?.executableWorkItems, [{
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:2",
      source: "durable_dynamic_subplan"
    }, {
      kind: "tool_call",
      nodeId: "agent-plan:tool:agent.query_objects:tool-call-one",
      source: "durable_dynamic_subplan"
    }]);
  });

  it("reports claim affinity only for executable agent-run dynamic subplans", () => {
    assert.equal(platformAgentJobHasRuntimeDynamicSubplanClaimAffinity({
      jobType: "agent_run",
      progress: progress({
        runnableNodeIds: ["agent-plan:model:turn:2"],
        readyNodeIds: ["agent-plan:model:turn:2"]
      })
    }), true);

    assert.equal(platformAgentJobHasRuntimeDynamicSubplanClaimAffinity({
      jobType: "agent_run",
      progress: progress({
        runnableNodeIds: ["agent-plan:tools:turn:2"],
        readyNodeIds: ["agent-plan:tools:turn:2"]
      })
    }), false);

    assert.equal(platformAgentJobHasRuntimeDynamicSubplanClaimAffinity({
      jobType: "harness_suite_run",
      progress: progress({
        runnableNodeIds: ["agent-plan:model:turn:2"],
        readyNodeIds: ["agent-plan:model:turn:2"]
      })
    }), false);
  });

  it("projects executable runtime dynamic nodes as queue items with job metadata", () => {
    const items = platformAgentJobRuntimeDynamicNodeQueueItems(jobRecord("job-one", {
      priority: 7,
      queuedAt: "2026-06-15T00:00:02.000Z",
      progress: progress({
        runnableNodeIds: ["agent-plan:model:turn:2"],
        readyNodeIds: ["agent-plan:model:turn:2"]
      })
    }));

    assert.deepEqual(items, [{
      queueItemId: "agent-run-dynamic-node:job-one:agent-plan:model:turn:2",
      lifecycle: {
        kind: "owning_agent_run_job",
        ownerJobId: "job-one",
        storage: "platform_agent_jobs_payload"
      },
      jobId: "job-one",
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      priority: 7,
      queuedAt: "2026-06-15T00:00:02.000Z",
      nodeId: "agent-plan:model:turn:2",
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
        nodeId: "agent-plan:model:turn:2",
        source: "durable_dynamic_subplan"
      }
    }]);
  });

  it("keeps latest claimed runtime dynamic nodes visible as queue items", () => {
    const claimed = claimPlatformAgentRuntimeDynamicSubplanLease(progress({
      runnableNodeIds: ["agent-plan:model:turn:2"],
      readyNodeIds: ["agent-plan:model:turn:2"]
    }), {
      workerId: "worker-a",
      leaseMs: 30_000,
      leaseToken: "lease-token-one",
      now: () => "2026-06-15T00:00:00.000Z"
    });

    const item = platformAgentJobRuntimeDynamicNodeQueueItems(jobRecord("job-claimed", {
      progress: claimed.progress
    })).find((item) => item.claimed);

    assert.equal(item?.jobId, "job-claimed");
    assert.equal(item?.queueItemId, "agent-run-dynamic-node:job-claimed:agent-plan:model:turn:2");
    assert.deepEqual(item?.lifecycle, {
      kind: "owning_agent_run_job",
      ownerJobId: "job-claimed",
      storage: "platform_agent_jobs_payload"
    });
    assert.equal(item?.nodeId, "agent-plan:model:turn:2");
    assert.equal(item?.kind, "model_turn");
    assert.equal(item?.reason, "running_dynamic_nodes");
    assert.equal(item?.executable, false);
    assert.equal(item?.claimed, true);
    assert.deepEqual(item?.standaloneExecution, {
      eligible: false,
      reason: "already_claimed"
    });
    assert.deepEqual(item?.claim, {
      eventId: claimed.progress.events?.at(-1)?.eventId,
      workerId: "worker-a",
      leaseToken: "lease-token-one",
      leaseUntil: "2026-06-15T00:00:30.000Z",
      claimedAt: "2026-06-15T00:00:00.000Z"
    });
  });

  it("marks payload-backed tool batches as standalone node handler candidates", () => {
    const items = platformAgentJobRuntimeDynamicNodeQueueItems(jobRecord("job-tool-batch", {
      progress: progress({
        runnableNodeIds: ["agent-plan:tools:turn:2"],
        readyNodeIds: ["agent-plan:tools:turn:2"],
        modelToolCallCheckpoints: [{
          turn: 2,
          finishReason: "tool_calls",
          toolCalls: [{
            id: "tool-call-one",
            name: "agent_query_objects",
            arguments: { query: "sales" }
          }]
        }]
      })
    }));

    assert.deepEqual(items.map((item) => ({
      nodeId: item.nodeId,
      executable: item.executable,
      standaloneExecution: item.standaloneExecution
    })), [{
      nodeId: "agent-plan:tools:turn:2",
      executable: true,
      standaloneExecution: {
        eligible: true,
        reason: "tool_batch_checkpoint_ready"
      }
    }]);
  });

  it("sorts projected runtime dynamic node queue items by scheduler order", () => {
    const items = platformAgentJobsRuntimeDynamicNodeQueueItems([
      jobRecord("job-low", {
        priority: 1,
        queuedAt: "2026-06-15T00:00:00.000Z",
        progress: progress({
          runnableNodeIds: ["agent-plan:model:turn:2"],
          readyNodeIds: ["agent-plan:model:turn:2"]
        })
      }),
      jobRecord("job-high-late", {
        priority: 10,
        queuedAt: "2026-06-15T00:00:03.000Z",
        progress: progress({
          runnableNodeIds: ["agent-plan:model:turn:2"],
          readyNodeIds: ["agent-plan:model:turn:2"]
        })
      }),
      jobRecord("job-high-early", {
        priority: 10,
        queuedAt: "2026-06-15T00:00:01.000Z",
        progress: progress({
          runnableNodeIds: ["agent-plan:model:turn:2"],
          readyNodeIds: ["agent-plan:model:turn:2"]
        })
      })
    ]);

    assert.deepEqual(items.map((item) => item.jobId), [
      "job-high-early",
      "job-high-late",
      "job-low"
    ]);
  });

  it("sorts runtime dynamic node queue items without mutating the input order", () => {
    const sourceItems = [...platformAgentJobsRuntimeDynamicNodeQueueItems([
      jobRecord("job-low", {
        priority: 1,
        queuedAt: "2026-06-15T00:00:00.000Z",
        progress: progress({
          runnableNodeIds: ["agent-plan:model:turn:2"],
          readyNodeIds: ["agent-plan:model:turn:2"]
        })
      }),
      jobRecord("job-high", {
        priority: 10,
        queuedAt: "2026-06-15T00:00:01.000Z",
        progress: progress({
          runnableNodeIds: ["agent-plan:model:turn:2"],
          readyNodeIds: ["agent-plan:model:turn:2"]
        })
      })
    ])].reverse();

    const sorted = sortPlatformAgentRuntimeDynamicNodeQueueItems(sourceItems);

    assert.deepEqual(sourceItems.map((item) => item.jobId), ["job-low", "job-high"]);
    assert.deepEqual(sorted.map((item) => item.jobId), ["job-high", "job-low"]);
  });

  it("summarizes runtime dynamic node queue items for backlog diagnostics", () => {
    const claimed = claimPlatformAgentRuntimeDynamicSubplanLease(progress({
      runnableNodeIds: ["agent-plan:model:turn:2"],
      readyNodeIds: ["agent-plan:model:turn:2"]
    }), {
      workerId: "worker-a",
      leaseMs: 30_000,
      leaseToken: "lease-token-one",
      now: () => "2026-06-15T00:00:00.000Z"
    });
    const items = [
      ...platformAgentJobRuntimeDynamicNodeQueueItems(jobRecord("job-claimed", {
        progress: claimed.progress
      })),
      ...platformAgentJobRuntimeDynamicNodeQueueItems(jobRecord("job-tool", {
        progress: progress({
          runnableNodeIds: ["agent-plan:tools:turn:2"],
          readyNodeIds: ["agent-plan:tools:turn:2"],
          modelToolCallCheckpoints: [{
            turn: 2,
            finishReason: "tool_calls",
            toolCalls: [{
              id: "tool-call-one",
              name: "agent_query_objects",
              arguments: { query: "sales" }
            }]
          }]
        })
      })),
      ...platformAgentJobRuntimeDynamicNodeQueueItems(jobRecord("job-missing-payload", {
        progress: progress({
          runnableNodeIds: ["agent-plan:tools:turn:3"],
          readyNodeIds: ["agent-plan:tools:turn:3"]
        })
      }))
    ];

    const summary = summarizePlatformAgentRuntimeDynamicNodeQueueItems(items);

    assert.deepEqual(summary, {
      itemCount: 4,
      queuedItems: 3,
      runningItems: 1,
      terminalItems: 0,
      completedItems: 0,
      failedItems: 0,
      canceledItems: 0,
      expiredRunningItems: 1,
      executableItems: 1,
      claimedItems: 1,
      standaloneEligibleItems: 1,
      modelTurnItems: 1,
      toolBatchItems: 2,
      toolCallItems: 1,
      payloadMissingItems: 2,
      oldestQueuedAt: "2026-06-15T00:00:00.000Z",
      newestQueuedAt: "2026-06-15T00:00:00.000Z",
      oldestLeaseUntil: "2026-06-15T00:00:30.000Z",
      newestLeaseUntil: "2026-06-15T00:00:30.000Z",
      highestPriority: 0,
      lowestPriority: 0
    });
    assert.deepEqual(platformAgentRuntimeDynamicNodeQueueHealth(summary), {
      status: "critical",
      reasons: [
        "running_work",
        "payload_missing_work",
        "expired_running_leases"
      ]
    });
  });

  it("keeps payload-missing durable dynamic tool nodes non-executable", () => {
    const snapshot = platformAgentJobRuntimeDynamicSubplanSnapshot(progress({
      runnableNodeIds: [
        "agent-plan:tools:turn:2",
        "agent-plan:tool:agent.query_objects:tool-call-one"
      ],
      readyNodeIds: [
        "agent-plan:tools:turn:2",
        "agent-plan:tool:agent.query_objects:tool-call-one"
      ]
    }));

    assert.equal(snapshot?.schedulerCandidate?.executable, false);
    assert.equal(snapshot?.schedulerCandidate?.reason, "requires_model_tool_call_payload");
    assert.deepEqual(snapshot?.schedulerCandidate?.executableWorkItems, []);
  });

  it("keeps blocked dynamic subplans observable without claiming executability", () => {
    const snapshot = platformAgentJobRuntimeDynamicSubplanSnapshot(progress({
      blockedNodeIds: ["agent-plan:tools:turn:2"]
    }));

    assert.deepEqual(snapshot?.schedulerCandidate, {
      executable: false,
      reason: "blocked_dynamic_nodes",
      runnableNodeIds: [],
      workItems: [],
      executableWorkItems: []
    });
  });

  it("leases only executable durable dynamic subplan work items", () => {
    const result = claimPlatformAgentRuntimeDynamicSubplanLease(progress({
      runnableNodeIds: [
        "agent-plan:tools:turn:2",
        "agent-plan:tool:agent.query_objects:tool-call-one"
      ],
      readyNodeIds: [
        "agent-plan:tools:turn:2",
        "agent-plan:tool:agent.query_objects:tool-call-one"
      ],
      modelToolCallCheckpoints: [{
        turn: 2,
        finishReason: "tool_calls",
        toolCalls: [{
          id: "tool-call-one",
          name: "agent_query_objects",
          arguments: { query: "sales" }
        }]
      }]
    }), {
      workerId: "worker-a",
      leaseMs: 30_000,
      leaseToken: "lease-token-one",
      now: () => "2026-06-15T00:00:00.000Z",
      maxWorkItems: 1
    });

    assert.deepEqual(result.claimedWorkItems, [{
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:2",
      source: "durable_dynamic_subplan"
    }]);
    assert.deepEqual(result.lease, {
      workerId: "worker-a",
      leaseToken: "lease-token-one",
      leaseUntil: "2026-06-15T00:00:30.000Z",
      claimedAt: "2026-06-15T00:00:00.000Z"
    });
    const leasedNode = result.progress.plan?.nodes.find((node) => node.nodeId === "agent-plan:tools:turn:2");
    const unleasedNode = result.progress.plan?.nodes.find((node) => node.nodeId === "agent-plan:tool:agent.query_objects:tool-call-one");
    assert.equal(leasedNode?.status, "running");
    assert.deepEqual(leasedNode?.lease, result.lease);
    assert.equal(unleasedNode?.status, "pending");
    assert.equal(result.progress.plan?.readiness?.runningNodeIds.includes("agent-plan:tools:turn:2"), true);
    const claimEvent = result.progress.events?.find((event) => event.metadata?.kind === "runtime_dynamic_subplan_claim");
    assert.equal(claimEvent?.metadata?.workerId, "worker-a");
    assert.deepEqual(claimEvent?.metadata?.nodeIds, ["agent-plan:tools:turn:2"]);
    assert.deepEqual(platformAgentJobRuntimeDynamicSubplanSnapshot(result.progress)?.latestClaim, {
      eventId: claimEvent?.eventId,
      createdAt: "2026-06-15T00:00:00.000Z",
      workerId: "worker-a",
      leaseToken: "lease-token-one",
      leaseUntil: "2026-06-15T00:00:30.000Z",
      claimedAt: "2026-06-15T00:00:00.000Z",
      nodeIds: ["agent-plan:tools:turn:2"],
      workItems: [{
        kind: "tool_batch",
        nodeId: "agent-plan:tools:turn:2",
        source: "durable_dynamic_subplan"
      }]
    });
  });

  it("reclaims executable running dynamic nodes after their lease expires", () => {
    const firstClaim = claimPlatformAgentRuntimeDynamicSubplanLease(progress({
      runnableNodeIds: ["agent-plan:model:turn:2"],
      readyNodeIds: ["agent-plan:model:turn:2"]
    }), {
      workerId: "worker-a",
      leaseMs: 1000,
      leaseToken: "lease-token-one",
      now: () => "2026-06-15T00:00:00.000Z"
    });

    const reclaimed = claimPlatformAgentRuntimeDynamicSubplanLease(firstClaim.progress, {
      workerId: "worker-b",
      leaseMs: 30_000,
      leaseToken: "lease-token-two",
      now: () => "2026-06-15T00:00:02.000Z"
    });

    assert.deepEqual(reclaimed.claimedWorkItems, [{
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      source: "durable_dynamic_subplan"
    }]);
    assert.deepEqual(reclaimed.lease, {
      workerId: "worker-b",
      leaseToken: "lease-token-two",
      leaseUntil: "2026-06-15T00:00:32.000Z",
      claimedAt: "2026-06-15T00:00:02.000Z"
    });
    const reclaimedNode = reclaimed.progress.plan?.nodes.find((node) => node.nodeId === "agent-plan:model:turn:2");
    assert.equal(reclaimedNode?.status, "running");
    assert.equal(reclaimedNode?.startedAt, "2026-06-15T00:00:00.000Z");
    assert.deepEqual(reclaimedNode?.lease, reclaimed.lease);
    assert.equal(reclaimed.progress.events?.filter((event) =>
      event.metadata?.kind === "runtime_dynamic_subplan_claim"
    ).length, 2);
  });

  it("treats expired running dynamic nodes as claimable work items", () => {
    const firstClaim = claimPlatformAgentRuntimeDynamicSubplanLease(progress({
      runnableNodeIds: ["agent-plan:model:turn:2"],
      readyNodeIds: ["agent-plan:model:turn:2"]
    }), {
      workerId: "worker-a",
      leaseMs: 1000,
      leaseToken: "lease-token-one",
      now: () => "2026-06-15T00:00:00.000Z"
    });

    assert.deepEqual(platformAgentJobRuntimeDynamicSubplanClaimableWorkItems(
      firstClaim.progress,
      "2026-06-15T00:00:02.000Z"
    ), [{
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      source: "durable_dynamic_subplan"
    }]);
    assert.deepEqual(platformAgentJobRuntimeDynamicSubplanClaimableWorkItems(
      firstClaim.progress,
      "2026-06-15T00:00:00.500Z"
    ), []);
  });

  it("does not reclaim running dynamic nodes before their lease expires", () => {
    const firstClaim = claimPlatformAgentRuntimeDynamicSubplanLease(progress({
      runnableNodeIds: ["agent-plan:model:turn:2"],
      readyNodeIds: ["agent-plan:model:turn:2"]
    }), {
      workerId: "worker-a",
      leaseMs: 30_000,
      leaseToken: "lease-token-one",
      now: () => "2026-06-15T00:00:00.000Z"
    });

    const duplicate = claimPlatformAgentRuntimeDynamicSubplanLease(firstClaim.progress, {
      workerId: "worker-b",
      leaseMs: 30_000,
      leaseToken: "lease-token-two",
      now: () => "2026-06-15T00:00:02.000Z"
    });

    assert.deepEqual(duplicate.claimedWorkItems, []);
    assert.equal(duplicate.lease, undefined);
    assert.equal(
      duplicate.progress.plan?.nodes.find((node) => node.nodeId === "agent-plan:model:turn:2")?.lease?.leaseToken,
      "lease-token-one"
    );
  });

  it("caps multi-worker dynamic node claims without duplicate active leases", () => {
    const nodeIds = Array.from({ length: 40 }, (_, index) => `agent-plan:model:turn:${index + 1}`);
    const firstClaim = claimPlatformAgentRuntimeDynamicSubplanLease(progressWithDynamicModelTurns(nodeIds), {
      workerId: "worker-a",
      leaseMs: 30_000,
      leaseToken: "lease-a",
      now: () => "2026-06-15T00:00:00.000Z",
      maxWorkItems: 15
    });
    const secondClaim = claimPlatformAgentRuntimeDynamicSubplanLease(firstClaim.progress, {
      workerId: "worker-b",
      leaseMs: 30_000,
      leaseToken: "lease-b",
      now: () => "2026-06-15T00:00:01.000Z",
      maxWorkItems: 15
    });
    const earlyReclaim = claimPlatformAgentRuntimeDynamicSubplanLease(secondClaim.progress, {
      workerId: "worker-c",
      leaseMs: 30_000,
      leaseToken: "lease-c-early",
      now: () => "2026-06-15T00:00:02.000Z",
      maxWorkItems: 40
    });
    const expiredReclaim = claimPlatformAgentRuntimeDynamicSubplanLease(earlyReclaim.progress, {
      workerId: "worker-c",
      leaseMs: 30_000,
      leaseToken: "lease-c-expired",
      now: () => "2026-06-15T00:00:31.000Z",
      maxWorkItems: 40
    });

    const firstClaimedNodeIds = firstClaim.claimedWorkItems.map((item) => item.nodeId);
    const secondClaimedNodeIds = secondClaim.claimedWorkItems.map((item) => item.nodeId);
    assert.equal(firstClaimedNodeIds.length, 15);
    assert.equal(secondClaimedNodeIds.length, 1);
    assert.equal(new Set([...firstClaimedNodeIds, ...secondClaimedNodeIds]).size, 16);
    assert.deepEqual(firstClaimedNodeIds, nodeIds.slice(0, 15));
    assert.deepEqual(secondClaimedNodeIds, nodeIds.slice(15, 16));
    assert.deepEqual(earlyReclaim.claimedWorkItems, []);
    assert.deepEqual(expiredReclaim.claimedWorkItems.map((item) => item.nodeId), nodeIds.slice(0, 16));

    const projectedClaims = platformAgentJobRuntimeDynamicNodeQueueItems(jobRecord("job-contention-projection", {
      progress: earlyReclaim.progress
    }));
    assert.equal(projectedClaims.length, 16);
    assert.equal(projectedClaims.filter((item) => item.claimed).length, 16);
    assert.equal(projectedClaims.filter((item) => item.claim?.workerId === "worker-a").length, 15);
    assert.equal(projectedClaims.filter((item) => item.claim?.workerId === "worker-b").length, 1);
    assert.equal(projectedClaims.filter((item) => item.claim?.workerId === "worker-c").length, 0);

    const activeLeases = expiredReclaim.progress.plan?.nodes
      .filter((node) => node.status === "running")
      .map((node) => ({
        nodeId: node.nodeId,
        workerId: node.lease?.workerId,
        leaseToken: node.lease?.leaseToken
      })) ?? [];
    assert.equal(activeLeases.length, 16);
    assert.equal(new Set(activeLeases.map((lease) => lease.nodeId)).size, 16);
    assert.equal(activeLeases.filter((lease) => lease.workerId === "worker-c").length, 16);
    assert.equal(activeLeases.filter((lease) => lease.workerId === "worker-c" && lease.leaseToken === "lease-c-expired").length, 16);
    assert.equal(activeLeases.filter((lease) => lease.workerId === "worker-c" && lease.leaseToken === "lease-c-early").length, 0);
    assert.equal(activeLeases.filter((lease) => lease.workerId === "worker-a").length, 0);
    assert.equal(activeLeases.filter((lease) => lease.workerId === "worker-b").length, 0);
  });

  it("does not lease payload-missing dynamic tool work items", () => {
    const result = claimPlatformAgentRuntimeDynamicSubplanLease(progress({
      runnableNodeIds: ["agent-plan:tools:turn:2"],
      readyNodeIds: ["agent-plan:tools:turn:2"]
    }), {
      workerId: "worker-a",
      leaseMs: 30_000,
      leaseToken: "lease-token-one",
      now: () => "2026-06-15T00:00:00.000Z"
    });

    assert.deepEqual(result.claimedWorkItems, []);
    assert.equal(result.lease, undefined);
    assert.equal(result.progress.plan?.nodes.find((node) => node.nodeId === "agent-plan:tools:turn:2")?.status, "pending");
  });

  it("claims the next worker-owned dynamic subplan from memory persistence", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.writeBatch([{
      kind: "agent-job.upsert",
      namespace: "agent-runtime-dynamic-next-claim-test",
      job: jobRecord("job-other-worker", {
        workerId: "worker-b",
        progress: progress({
          runnableNodeIds: ["agent-plan:model:turn:2"],
          readyNodeIds: ["agent-plan:model:turn:2"]
        })
      })
    }, {
      kind: "agent-job.upsert",
      namespace: "agent-runtime-dynamic-next-claim-test",
      job: jobRecord("job-owned", {
        priority: 10,
        workerId: "worker-a",
        progress: progress({
          runnableNodeIds: ["agent-plan:model:turn:2"],
          readyNodeIds: ["agent-plan:model:turn:2"]
        })
      })
    }]);

    const claim = await persistence.agents?.claimNextAgentJobRuntimeDynamicNodes?.(
      "agent-runtime-dynamic-next-claim-test",
      {
        workerId: "worker-a",
        leaseMs: 30_000
      }
    );

    assert.equal(claim?.job.jobId, "job-owned");
    assert.deepEqual(claim?.claimedWorkItems, [{
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      source: "durable_dynamic_subplan"
    }]);
    assert.equal(claim?.job.progress?.plan?.nodes.find((node) => node.nodeId === "agent-plan:model:turn:2")?.status, "running");
    assert.equal(claim?.job.progress?.events?.some((event) => event.metadata?.kind === "runtime_dynamic_subplan_claim"), true);
  });

  it("reclaims the next worker-owned expired dynamic node from memory persistence", async () => {
    const persistence = createMemoryPlatformPersistence();
    const expiredClaim = claimPlatformAgentRuntimeDynamicSubplanLease(progress({
      runnableNodeIds: ["agent-plan:model:turn:2"],
      readyNodeIds: ["agent-plan:model:turn:2"]
    }), {
      workerId: "worker-a",
      leaseMs: 1000,
      leaseToken: "expired-dynamic-lease",
      now: () => "2026-06-15T00:00:00.000Z"
    });
    await persistence.writeBatch([{
      kind: "agent-job.upsert",
      namespace: "agent-runtime-dynamic-expired-next-claim-test",
      job: jobRecord("job-expired-dynamic-node", {
        workerId: "worker-a",
        progress: expiredClaim.progress
      })
    }]);

    const claim = await persistence.agents?.claimNextAgentJobRuntimeDynamicNodes?.(
      "agent-runtime-dynamic-expired-next-claim-test",
      {
        workerId: "worker-a",
        leaseMs: 30_000
      }
    );

    assert.equal(claim?.job.jobId, "job-expired-dynamic-node");
    assert.deepEqual(claim?.claimedWorkItems, [{
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      source: "durable_dynamic_subplan"
    }]);
    assert.notEqual(
      claim?.job.progress?.plan?.nodes.find((node) => node.nodeId === "agent-plan:model:turn:2")?.lease?.leaseToken,
      "expired-dynamic-lease"
    );
  });

  it("persists capped multi-worker dynamic node claims without duplicate active leases", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "agent-runtime-dynamic-persistence-contention-test";
    const nodeIds = Array.from({ length: 40 }, (_, index) => `agent-plan:model:turn:${index + 1}`);
    await persistence.writeBatch([{
      kind: "agent-job.upsert",
      namespace,
      job: jobRecord("job-contention", {
        workerId: "worker-a",
        progress: progressWithDynamicModelTurns(nodeIds)
      })
    }]);

    const firstClaim = await persistence.agents?.claimAgentJobRuntimeDynamicNodes?.(namespace, {
      jobId: "job-contention",
      workerId: "worker-a",
      leaseMs: 30_000,
      maxWorkItems: 15
    });
    const secondClaim = await persistence.agents?.claimAgentJobRuntimeDynamicNodes?.(namespace, {
      jobId: "job-contention",
      workerId: "worker-b",
      leaseMs: 30_000,
      maxWorkItems: 15
    });
    const thirdClaim = await persistence.agents?.claimAgentJobRuntimeDynamicNodes?.(namespace, {
      jobId: "job-contention",
      workerId: "worker-c",
      leaseMs: 30_000,
      maxWorkItems: 40
    });
    const duplicateClaim = await persistence.agents?.claimAgentJobRuntimeDynamicNodes?.(namespace, {
      jobId: "job-contention",
      workerId: "worker-d",
      leaseMs: 30_000,
      maxWorkItems: 40
    });

    assert.deepEqual(firstClaim?.claimedWorkItems.map((item) => item.nodeId), nodeIds.slice(0, 15));
    assert.deepEqual(secondClaim?.claimedWorkItems.map((item) => item.nodeId), nodeIds.slice(15, 16));
    assert.deepEqual(thirdClaim?.claimedWorkItems, []);
    assert.deepEqual(duplicateClaim?.claimedWorkItems, []);

    const stored = await persistence.agents?.getAgentJob(namespace, "job-contention", {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    });
    const activeLeases = stored?.progress?.plan?.nodes
      .filter((node) => node.status === "running")
      .map((node) => ({
        nodeId: node.nodeId,
        workerId: node.lease?.workerId
      })) ?? [];

    assert.equal(activeLeases.length, 16);
    assert.equal(new Set(activeLeases.map((lease) => lease.nodeId)).size, 16);
    assert.equal(activeLeases.filter((lease) => lease.workerId === "worker-a").length, 15);
    assert.equal(activeLeases.filter((lease) => lease.workerId === "worker-b").length, 1);
    assert.equal(activeLeases.filter((lease) => lease.workerId === "worker-c").length, 0);
    assert.equal(activeLeases.filter((lease) => lease.workerId === "worker-d").length, 0);
    assert.equal(stored?.progress?.events?.filter((event) =>
      event.metadata?.kind === "runtime_dynamic_subplan_claim"
    ).length, 2);
  });
});

function jobRecord(
  jobId: string,
  patch: Partial<PlatformAgentJobRecord> = {}
): PlatformAgentJobRecord {
  return {
    jobId,
    agentId: "agent-one",
    jobType: "agent_run",
    status: "running",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    createdAt: "2026-06-15T00:00:00.000Z",
    updatedAt: "2026-06-15T00:00:00.000Z",
    queuedAt: "2026-06-15T00:00:00.000Z",
    startedAt: "2026-06-15T00:00:00.000Z",
    createdBy: "tester",
    updatedBy: "tester",
    priority: 0,
    attempts: 1,
    maxAttempts: 3,
    workerId: "worker-a",
    leaseUntil: "2999-01-01T00:00:00.000Z",
    request: {
      actor: "tester",
      input: "continue"
    },
    ...patch
  };
}

function progressWithDynamicModelTurns(nodeIds: string[]): PlatformAgentJobProgress {
  return {
    stage: "running",
    message: "Runtime dynamic subplan stress.",
    updatedAt: "2026-06-15T00:00:00.000Z",
    totalSteps: nodeIds.length,
    completedSteps: 0,
    failedSteps: 0,
    steps: [],
    events: [{
      eventId: "event-runtime-dynamic-subplan-stress",
      createdAt: "2026-06-15T00:00:00.000Z",
      stage: "running",
      message: "Merged runtime dynamic DAG subplan into durable job plan.",
      metadata: {
        kind: "runtime_dynamic_subplan",
        runtimeSubplanDynamicNodeIds: nodeIds,
        runnableDynamicNodeIds: nodeIds,
        readyDynamicNodeIds: nodeIds,
        waitingDynamicNodeIds: [],
        blockedDynamicNodeIds: [],
        runningDynamicNodeIds: []
      }
    }],
    plan: {
      planId: "agent-run-plan:runtime-dynamic-subplan-stress",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      currentNodeId: nodeIds[0],
      nodes: nodeIds.map((nodeId) => ({
        nodeId,
        kind: "model_turn" as const,
        status: "pending" as const,
        label: nodeId
      })),
      edges: [],
      readiness: {
        readyNodeIds: nodeIds,
        waitingNodeIds: [],
        blockedNodeIds: [],
        runningNodeIds: [],
        completedNodeIds: [],
        failedNodeIds: [],
        canceledNodeIds: []
      },
      scheduling: {
        runnableNodeIds: nodeIds,
        deferredReadyNodeIds: [],
        runningNodeIds: [],
        availableSlots: nodeIds.length,
        maxParallelNodes: nodeIds.length,
        concurrencySaturated: false
      }
    }
  };
}

function progress(patch: {
  runnableNodeIds?: string[];
  readyNodeIds?: string[];
  blockedNodeIds?: string[];
  modelToolCallCheckpoints?: NonNullable<NonNullable<PlatformAgentJobProgress["contextCompaction"]>["summary"]>["modelToolCallCheckpoints"];
} = {}): PlatformAgentJobProgress {
  return {
    stage: "running",
    message: "Runtime dynamic subplan.",
    updatedAt: "2026-06-15T00:00:00.000Z",
    totalSteps: 1,
    completedSteps: 0,
    failedSteps: 0,
    steps: [],
    ...(patch.modelToolCallCheckpoints
      ? {
          contextCompaction: {
            version: 1,
            status: "compacted",
            updatedAt: "2026-06-15T00:00:00.000Z",
            sourceEventCount: 1,
            retainedEventCount: 1,
            budget: {
              maxEvents: 20,
              maxEvidenceRefs: 40
            },
            summary: {
              completedNodeIds: [],
              pendingNodeIds: patch.runnableNodeIds ?? [],
              failedNodeIds: [],
              runningNodeIds: [],
              retryable: true,
              modelToolCallCheckpoints: patch.modelToolCallCheckpoints
            }
          }
        }
      : {}),
    events: [{
      eventId: "event-runtime-dynamic-subplan",
      createdAt: "2026-06-15T00:00:00.000Z",
      stage: "running",
      message: "Merged runtime dynamic DAG subplan into durable job plan.",
      metadata: {
        kind: "runtime_dynamic_subplan",
        runtimeSubplanDynamicNodeIds: [
          "agent-plan:model:turn:2",
          "agent-plan:tools:turn:2"
        ],
        runnableDynamicNodeIds: patch.runnableNodeIds ?? [],
        readyDynamicNodeIds: patch.readyNodeIds ?? [],
        waitingDynamicNodeIds: [],
        blockedDynamicNodeIds: patch.blockedNodeIds ?? [],
        runningDynamicNodeIds: []
      }
    }],
    plan: {
      planId: "agent-run-plan:runtime-dynamic-subplan-helper",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      nodes: [{
        nodeId: "agent-plan:model:turn:2",
        kind: "model_turn",
        status: "pending",
        label: "Model turn 2"
      }, {
        nodeId: "agent-plan:tools:turn:2",
        kind: "tool_execution",
        status: "pending",
        label: "Tool batch 2"
      }, {
        nodeId: "agent-plan:tool:agent.query_objects:tool-call-one",
        kind: "tool_execution",
        status: "pending",
        label: "Tool call"
      }],
      edges: [],
      readiness: {
        readyNodeIds: patch.readyNodeIds ?? [],
        waitingNodeIds: [],
        blockedNodeIds: patch.blockedNodeIds ?? [],
        runningNodeIds: [],
        completedNodeIds: [],
        failedNodeIds: [],
        canceledNodeIds: []
      },
      scheduling: {
        runnableNodeIds: patch.runnableNodeIds ?? [],
        deferredReadyNodeIds: [],
        runningNodeIds: [],
        availableSlots: patch.runnableNodeIds?.length ?? 0,
        maxParallelNodes: 3,
        concurrencySaturated: false
      }
    }
  };
}
