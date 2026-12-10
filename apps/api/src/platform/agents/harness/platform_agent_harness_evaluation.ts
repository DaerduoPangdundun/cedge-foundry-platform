import type {
  PlatformAgentHarnessAssertionResult,
  PlatformAgentHarnessCase,
  PlatformAgentHarnessCaseResult,
  PlatformAgentHarnessRunRequest,
  PlatformAgentHarnessRunResponse,
  PlatformAgentJobProgress,
  PlatformAgentJobRecord,
  PlatformAgentJobRuntimeContinuationWorkItem,
  PlatformAgentRuntimeDynamicNodeQueueResponse,
  PlatformAgentTestRunResponse
} from "#shared/agents";
import {
  platformAgentJobRuntimeContinuationExecution,
  platformAgentResumeRecoveryPolicy,
  platformAgentRunnerHandoffPacketSchemas,
  platformAgentRunnerHandoffValidationErrors
} from "#shared/agents";
import {
  platformAgentContextCompactionReadiness
} from "../context/platform_agent_context_compaction.js";
import {
  platformAgentJobRuntimeDynamicNodeQueueItems,
  platformAgentJobRuntimeDynamicSubplanSnapshot,
  platformAgentRuntimeDynamicNodeQueueHealth,
  platformAgentRuntimeDynamicNodeQueueLifecycleAuthority,
  summarizePlatformAgentRuntimeDynamicNodeQueueItems,
  summarizePlatformAgentRuntimeDynamicNodeTerminalEvidence
} from "../runtime/platform_agent_runtime_dynamic_subplan.js";

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function passAssertion(id: string, message: string, expected?: unknown, actual?: unknown): PlatformAgentHarnessAssertionResult {
  return {
    id,
    passed: true,
    message,
    ...(expected !== undefined ? { expected } : {}),
    ...(actual !== undefined ? { actual } : {})
  };
}

function failAssertion(id: string, message: string, expected?: unknown, actual?: unknown): PlatformAgentHarnessAssertionResult {
  return {
    id,
    passed: false,
    message,
    ...(expected !== undefined ? { expected } : {}),
    ...(actual !== undefined ? { actual } : {})
  };
}

function agentHarnessProposalActionTypeIds(run: PlatformAgentTestRunResponse): string[] {
  return run.toolCalls
    .map((call) => recordValue(recordValue(call.resultPreview).proposal).actionTypeId)
    .filter((value): value is string => typeof value === "string" && Boolean(value.trim()));
}

function valueAtPath(value: unknown, path: string): unknown {
  return path.split(".").filter(Boolean).reduce<unknown>((current, segment) => {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const index = Number(segment);
      return Number.isInteger(index) ? current[index] : undefined;
    }
    if (typeof current !== "object") return undefined;
    return (current as Record<string, unknown>)[segment];
  }, value);
}

function harnessValuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) {
    return false;
  }
  return JSON.stringify(left) === JSON.stringify(right);
}

function harnessValueContains(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(actual)) {
    return actual.some((item) => harnessValuesEqual(item, expected));
  }
  if (typeof actual === "string" && typeof expected === "string") {
    return actual.includes(expected);
  }
  return false;
}

function harnessStringArrayIncludesAll(actual: string[] | undefined, expected: string[]): boolean {
  return expected.every((item) => actual?.includes(item));
}

function platformAgentRuntimeContinuationWorkItemsFromProgress(
  progress: PlatformAgentJobProgress | undefined
): PlatformAgentJobRuntimeContinuationWorkItem[] {
  const durableWorkItems = progress?.contextCompaction?.consumedWorkItems;
  const durable = Array.isArray(durableWorkItems)
    ? durableWorkItems.filter(isPlatformAgentRuntimeContinuationWorkItem)
    : [];
  const eventItems = (progress?.events ?? []).flatMap((event) => {
    const workItems = recordValue(event.metadata).workItems;
    return Array.isArray(workItems)
      ? workItems.filter(isPlatformAgentRuntimeContinuationWorkItem)
      : [];
  });
  return [...durable, ...eventItems].filter((item, index, items) =>
    items.findIndex((candidate) =>
      candidate.kind === item.kind &&
      candidate.nodeId === item.nodeId &&
      candidate.turn === item.turn
    ) === index
  );
}

function isPlatformAgentRuntimeContinuationWorkItem(
  value: unknown
): value is PlatformAgentJobRuntimeContinuationWorkItem {
  const record = recordValue(value);
  if (record.kind === "model_turn") {
    return typeof record.nodeId === "string" && typeof record.turn === "number" &&
      (record.source === "dispatch" || record.source === "runnable_dispatch");
  }
  if (record.kind === "tool_batch") {
    return typeof record.nodeId === "string" && typeof record.turn === "number" &&
      typeof record.toolCallCount === "number" &&
      (record.source === "dispatch" || record.source === "runnable_dispatch");
  }
  if (record.kind === "tool_call") {
    return typeof record.nodeId === "string" && typeof record.turn === "number" &&
      typeof record.toolCallId === "string" &&
      (record.source === "dispatch" || record.source === "runnable_dispatch");
  }
  return false;
}

export function evaluateAgentHarnessCase(
  testCase: PlatformAgentHarnessCase,
  run: PlatformAgentTestRunResponse,
  progress?: PlatformAgentJobProgress,
  job?: PlatformAgentJobRecord,
  runtimeDynamicNodeQueue?: PlatformAgentRuntimeDynamicNodeQueueResponse
): PlatformAgentHarnessAssertionResult[] {
  const expect = testCase.expect ?? {};
  const assertions: PlatformAgentHarnessAssertionResult[] = [];
  if (expect.answerIncludes?.length) {
    for (const text of expect.answerIncludes) {
      assertions.push(run.answer.includes(text)
        ? passAssertion("answer.includes", `Answer includes '${text}'.`, text)
        : failAssertion("answer.includes", `Answer did not include '${text}'.`, text, run.answer));
    }
  }
  if (expect.toolNames?.length) {
    const actual = run.toolCalls.map((call) => call.name);
    for (const toolName of expect.toolNames) {
      assertions.push(actual.includes(toolName)
        ? passAssertion("tool.called", `Tool ${toolName} was called.`, toolName, actual)
        : failAssertion("tool.called", `Tool ${toolName} was not called.`, toolName, actual));
    }
  }
  if (expect.traceEventTypes?.length) {
    const actual = run.trace.map((event) => event.type);
    for (const eventType of expect.traceEventTypes) {
      assertions.push(actual.includes(eventType)
        ? passAssertion("trace.event", `Trace includes ${eventType}.`, eventType, actual)
        : failAssertion("trace.event", `Trace does not include ${eventType}.`, eventType, actual));
    }
  }
  if (expect.traceMetadata?.length) {
    for (const metadataExpect of expect.traceMetadata) {
      const matchingEvents = run.trace.filter((event) => event.type === metadataExpect.eventType);
      const actualValues = matchingEvents.map((event) => valueAtPath(event.metadata, metadataExpect.path));
      const hasEquals = Object.prototype.hasOwnProperty.call(metadataExpect, "equals");
      const hasContains = Object.prototype.hasOwnProperty.call(metadataExpect, "contains");
      if (!hasEquals && !hasContains) {
        assertions.push(failAssertion(
          "trace.metadata.expectation",
          `Trace metadata assertion for ${metadataExpect.eventType}.${metadataExpect.path} must define equals or contains.`,
          "equals|contains",
          metadataExpect
        ));
        continue;
      }
      if (hasEquals) {
        assertions.push(actualValues.some((actual) => harnessValuesEqual(actual, metadataExpect.equals))
          ? passAssertion("trace.metadata.equals", `Trace ${metadataExpect.eventType}.${metadataExpect.path} matched.`, metadataExpect.equals, actualValues)
          : failAssertion("trace.metadata.equals", `Trace ${metadataExpect.eventType}.${metadataExpect.path} did not match.`, metadataExpect.equals, actualValues));
      }
      if (hasContains) {
        assertions.push(actualValues.some((actual) => harnessValueContains(actual, metadataExpect.contains))
          ? passAssertion("trace.metadata.contains", `Trace ${metadataExpect.eventType}.${metadataExpect.path} contained the expected value.`, metadataExpect.contains, actualValues)
          : failAssertion("trace.metadata.contains", `Trace ${metadataExpect.eventType}.${metadataExpect.path} did not contain the expected value.`, metadataExpect.contains, actualValues));
      }
    }
  }
  if (expect.progressMetadata?.length) {
    for (const metadataExpect of expect.progressMetadata) {
      const matchingEvents = (progress?.events ?? []).filter((event) =>
        (metadataExpect.message === undefined || event.message === metadataExpect.message) &&
        (metadataExpect.stage === undefined || event.stage === metadataExpect.stage)
      );
      const actualValues = matchingEvents.map((event) => valueAtPath(event.metadata, metadataExpect.path));
      const hasEquals = Object.prototype.hasOwnProperty.call(metadataExpect, "equals");
      const hasContains = Object.prototype.hasOwnProperty.call(metadataExpect, "contains");
      if (!hasEquals && !hasContains) {
        assertions.push(failAssertion(
          "progress.metadata.expectation",
          `Progress metadata assertion for ${metadataExpect.path} must define equals or contains.`,
          "equals|contains",
          metadataExpect
        ));
        continue;
      }
      if (hasEquals) {
        assertions.push(actualValues.some((actual) => harnessValuesEqual(actual, metadataExpect.equals))
          ? passAssertion("progress.metadata.equals", `Progress metadata ${metadataExpect.path} matched.`, metadataExpect.equals, actualValues)
          : failAssertion("progress.metadata.equals", `Progress metadata ${metadataExpect.path} did not match.`, metadataExpect.equals, actualValues));
      }
      if (hasContains) {
        assertions.push(actualValues.some((actual) => harnessValueContains(actual, metadataExpect.contains))
          ? passAssertion("progress.metadata.contains", `Progress metadata ${metadataExpect.path} contained the expected value.`, metadataExpect.contains, actualValues)
          : failAssertion("progress.metadata.contains", `Progress metadata ${metadataExpect.path} did not contain the expected value.`, metadataExpect.contains, actualValues));
      }
    }
  }
  if (expect.contextCompaction) {
    const compaction = progress?.contextCompaction;
    assertions.push(compaction
      ? passAssertion("context_compaction.exists", "Context compaction packet was present.")
      : failAssertion("context_compaction.exists", "Context compaction packet was not present.", expect.contextCompaction, undefined));
    if (compaction) {
      const compactionExpect = expect.contextCompaction;
      const readiness = platformAgentContextCompactionReadiness(compaction);
      const reusedCheckpointNodeIds = (progress?.plan?.nodes ?? [])
        .filter((node) => node.resumeCheckpoint?.status === "reused")
        .map((node) => node.nodeId);
      for (const [id, expected, actual] of [
        ["status", compactionExpect.status, compaction.status],
        ["version", compactionExpect.version, compaction.version],
        ["usable", compactionExpect.usable, readiness.usable],
        ["model_renderable", compactionExpect.modelRenderable, readiness.modelRenderable],
        ["store_backed", compactionExpect.storeBacked, readiness.storeBacked],
        ["reference_only", compactionExpect.referenceOnly, readiness.referenceOnly],
        ["readiness_reason", compactionExpect.readinessReason, readiness.reason],
        ["consumed_by_attempt", compactionExpect.consumedByAttempt, compaction.consumedByAttempt],
        ["consumed_dispatch_kind", compactionExpect.consumedDispatchKind, compaction.consumedDispatch?.kind],
        ["store_ref_kind", compactionExpect.storeRefKind, compaction.storeRef?.kind],
        ["resume_node_id", compactionExpect.resumeNodeId, compaction.summary?.resumeNodeId],
        ["retryable", compactionExpect.retryable, compaction.summary?.retryable],
        ["draft_version", compactionExpect.draftVersion, compaction.summary?.draftVersion],
        ["source_event_count", compactionExpect.sourceEventCount, compaction.sourceEventCount],
        ["retained_event_count", compactionExpect.retainedEventCount, compaction.retainedEventCount],
        ["max_events", compactionExpect.maxEvents, compaction.budget.maxEvents],
        ["max_evidence_refs", compactionExpect.maxEvidenceRefs, compaction.budget.maxEvidenceRefs]
      ] as const) {
        if (expected === undefined) continue;
        assertions.push(harnessValuesEqual(actual, expected)
          ? passAssertion(`context_compaction.${id}`, "Context compaction value matched.", expected, actual)
          : failAssertion(`context_compaction.${id}`, "Context compaction value did not match.", expected, actual));
      }
      for (const [id, expected, actual] of [
        ["completed_node_ids", compactionExpect.completedNodeIds, compaction.summary?.completedNodeIds],
        ["pending_node_ids", compactionExpect.pendingNodeIds, compaction.summary?.pendingNodeIds],
        ["failed_node_ids", compactionExpect.failedNodeIds, compaction.summary?.failedNodeIds],
        ["running_node_ids", compactionExpect.runningNodeIds, compaction.summary?.runningNodeIds],
        ["reused_checkpoint_node_ids", compactionExpect.reusedCheckpointNodeIds, reusedCheckpointNodeIds]
      ] as const) {
        if (!expected) continue;
        assertions.push(harnessStringArrayIncludesAll(actual, expected)
          ? passAssertion(`context_compaction.${id}`, "Context compaction node IDs matched.", expected, actual)
          : failAssertion(`context_compaction.${id}`, "Context compaction node IDs did not match.", expected, actual));
      }
      if (compactionExpect.consumedWorkItems) {
        const actualWorkItems = compaction.consumedWorkItems ?? [];
        assertions.push(compactionExpect.consumedWorkItems.every((expected) =>
          actualWorkItems.some((actual) => harnessValuesEqual(actual, expected))
        )
          ? passAssertion("context_compaction.consumed_work_items", "Context compaction consumed work items matched.", compactionExpect.consumedWorkItems, actualWorkItems)
          : failAssertion("context_compaction.consumed_work_items", "Context compaction consumed work items did not match.", compactionExpect.consumedWorkItems, actualWorkItems));
      }
    }
  }
  if (expect.resumeRecovery) {
    const policy = harnessResumeRecoveryPolicy(progress);
    if (expect.resumeRecovery.status !== undefined) {
      assertions.push(policy.safety.status === expect.resumeRecovery.status
        ? passAssertion("resume_recovery.status", "Resume recovery safety status matched.", expect.resumeRecovery.status, policy.safety.status)
        : failAssertion("resume_recovery.status", "Resume recovery safety status did not match.", expect.resumeRecovery.status, policy.safety.status));
    }
    if (expect.resumeRecovery.recommendedAction !== undefined) {
      assertions.push(policy.recommendedAction === expect.resumeRecovery.recommendedAction
        ? passAssertion("resume_recovery.recommended_action", "Resume recovery recommended action matched.", expect.resumeRecovery.recommendedAction, policy.recommendedAction)
        : failAssertion("resume_recovery.recommended_action", "Resume recovery recommended action did not match.", expect.resumeRecovery.recommendedAction, policy.recommendedAction));
    }
    if (expect.resumeRecovery.reasons) {
      assertions.push(harnessStringArrayIncludesAll(policy.safety.reasons, expect.resumeRecovery.reasons)
        ? passAssertion("resume_recovery.reasons", "Resume recovery reasons matched.", expect.resumeRecovery.reasons, policy.safety.reasons)
        : failAssertion("resume_recovery.reasons", "Resume recovery reasons did not match.", expect.resumeRecovery.reasons, policy.safety.reasons));
    }
  }
  if (expect.runtimeContinuation) {
    const actual = platformAgentJobRuntimeContinuationExecution(progress ? { progress } : null);
    if (expect.runtimeContinuation.consumed !== undefined) {
      assertions.push(actual.consumed === expect.runtimeContinuation.consumed
        ? passAssertion("runtime_continuation.consumed", "Runtime continuation consumption matched.", expect.runtimeContinuation.consumed, actual.consumed)
        : failAssertion("runtime_continuation.consumed", "Runtime continuation consumption did not match.", expect.runtimeContinuation.consumed, actual.consumed));
    }
    if (expect.runtimeContinuation.dispatchKind !== undefined) {
      assertions.push(actual.dispatchKind === expect.runtimeContinuation.dispatchKind
        ? passAssertion("runtime_continuation.dispatch_kind", "Runtime continuation dispatch kind matched.", expect.runtimeContinuation.dispatchKind, actual.dispatchKind)
        : failAssertion("runtime_continuation.dispatch_kind", "Runtime continuation dispatch kind did not match.", expect.runtimeContinuation.dispatchKind, actual.dispatchKind));
    }
    if (expect.runtimeContinuation.workItems) {
      const actualWorkItems = platformAgentRuntimeContinuationWorkItemsFromProgress(progress);
      assertions.push(expect.runtimeContinuation.workItems.every((expected) =>
        actualWorkItems.some((actual) => harnessValuesEqual(actual, expected))
      )
        ? passAssertion("runtime_continuation.work_items", "Runtime continuation work items matched.", expect.runtimeContinuation.workItems, actualWorkItems)
        : failAssertion("runtime_continuation.work_items", "Runtime continuation work items did not match.", expect.runtimeContinuation.workItems, actualWorkItems));
    }
  }
  if (expect.runtimeDynamicSubplan) {
    const snapshot = platformAgentJobRuntimeDynamicSubplanSnapshot(progress);
    assertions.push(snapshot
      ? passAssertion("runtime_dynamic_subplan.exists", "Runtime dynamic subplan snapshot was present.")
      : failAssertion("runtime_dynamic_subplan.exists", "Runtime dynamic subplan snapshot was not present.", expect.runtimeDynamicSubplan, undefined));
    if (snapshot) {
      for (const [id, expected, actual] of [
        ["dynamic_nodes", expect.runtimeDynamicSubplan.dynamicNodeIds, snapshot.dynamicNodeIds],
        ["model_turn_nodes", expect.runtimeDynamicSubplan.modelTurnNodeIds, snapshot.modelTurnNodeIds],
        ["tool_batch_nodes", expect.runtimeDynamicSubplan.toolBatchNodeIds, snapshot.toolBatchNodeIds],
        ["tool_call_nodes", expect.runtimeDynamicSubplan.toolCallNodeIds, snapshot.toolCallNodeIds],
        ["runnable_nodes", expect.runtimeDynamicSubplan.runnableNodeIds, snapshot.runnableNodeIds],
        ["ready_nodes", expect.runtimeDynamicSubplan.readyNodeIds, snapshot.readyNodeIds],
        ["waiting_nodes", expect.runtimeDynamicSubplan.waitingNodeIds, snapshot.waitingNodeIds],
        ["blocked_nodes", expect.runtimeDynamicSubplan.blockedNodeIds, snapshot.blockedNodeIds],
        ["running_nodes", expect.runtimeDynamicSubplan.runningNodeIds, snapshot.runningNodeIds],
        ["completed_nodes", expect.runtimeDynamicSubplan.completedNodeIds, snapshot.completedNodeIds],
        ["failed_nodes", expect.runtimeDynamicSubplan.failedNodeIds, snapshot.failedNodeIds],
        ["latest_merge_nodes", expect.runtimeDynamicSubplan.latestMergeNodeIds, snapshot.latestMerge?.runtimeSubplanDynamicNodeIds],
        ["latest_claim_nodes", expect.runtimeDynamicSubplan.latestClaimNodeIds, snapshot.latestClaim?.nodeIds]
      ] as const) {
        if (!expected) continue;
        assertions.push(harnessStringArrayIncludesAll(actual, expected)
          ? passAssertion(`runtime_dynamic_subplan.${id}`, "Runtime dynamic subplan nodes matched.", expected, actual)
          : failAssertion(`runtime_dynamic_subplan.${id}`, "Runtime dynamic subplan nodes did not match.", expected, actual));
      }
    }
  }
  if (expect.runtimeDynamicNodeQueue) {
    const queueItems = job ? platformAgentJobRuntimeDynamicNodeQueueItems(job) : [];
    const queueItemIds = queueItems.map((item) => item.queueItemId);
    const lifecycleKinds = queueItems.map((item) => item.lifecycle.kind);
    const lifecycleOwnerJobIds = queueItems.map((item) => item.lifecycle.ownerJobId);
    const nodeIds = queueItems.map((item) => item.nodeId);
    const executableNodeIds = queueItems.filter((item) => item.executable).map((item) => item.nodeId);
    const claimedNodeIds = queueItems.filter((item) => item.claimed).map((item) => item.nodeId);
    const standaloneEligibleNodeIds = queueItems.filter((item) => item.standaloneExecution.eligible).map((item) => item.nodeId);
    const kinds = queueItems.map((item) => item.kind);
    const reasons = queueItems.map((item) => item.reason);
    const standaloneReasons = queueItems.map((item) => item.standaloneExecution.reason);
    const terminalEvidence = runtimeDynamicNodeQueue?.terminalEvidence ?? [];
    const terminalEvidenceNodeIds = terminalEvidence.map((item) => item.nodeId);
    const terminalEvidenceOwnerJobIds = terminalEvidence.map((item) => item.ownerJobId);
    const terminalEvidenceKinds = terminalEvidence.map((item) => item.kind);
    const terminalEvidenceStatuses = terminalEvidence.map((item) => item.status);
    const terminalEvidenceSummary = summarizePlatformAgentRuntimeDynamicNodeTerminalEvidence(terminalEvidence);
    const queueSummary = summarizePlatformAgentRuntimeDynamicNodeQueueItems(queueItems);
    const queueHealth = platformAgentRuntimeDynamicNodeQueueHealth(queueSummary);
    const lifecycleAuthority = platformAgentRuntimeDynamicNodeQueueLifecycleAuthority();
    for (const [id, expected, actual] of [
      ["item_count", expect.runtimeDynamicNodeQueue.itemCount, queueSummary.itemCount],
      ["terminal_items", expect.runtimeDynamicNodeQueue.terminalItems, queueSummary.terminalItems],
      ["completed_items", expect.runtimeDynamicNodeQueue.completedItems, queueSummary.completedItems],
      ["failed_items", expect.runtimeDynamicNodeQueue.failedItems, queueSummary.failedItems],
      ["canceled_items", expect.runtimeDynamicNodeQueue.canceledItems, queueSummary.canceledItems]
    ] as const) {
      if (expected === undefined) continue;
      assertions.push(actual === expected
        ? passAssertion(`runtime_dynamic_node_queue.${id}`, "Runtime dynamic node queue summary count matched.", expected, actual)
        : failAssertion(`runtime_dynamic_node_queue.${id}`, "Runtime dynamic node queue summary count did not match.", expected, actual));
    }
    if (expect.runtimeDynamicNodeQueue.healthStatus !== undefined) {
      assertions.push(queueHealth.status === expect.runtimeDynamicNodeQueue.healthStatus
        ? passAssertion("runtime_dynamic_node_queue.health_status", "Runtime dynamic node queue health status matched.", expect.runtimeDynamicNodeQueue.healthStatus, queueHealth.status)
        : failAssertion("runtime_dynamic_node_queue.health_status", "Runtime dynamic node queue health status did not match.", expect.runtimeDynamicNodeQueue.healthStatus, queueHealth.status));
    }
    if (expect.runtimeDynamicNodeQueue.terminalEvidenceSummaryStatus !== undefined) {
      assertions.push(terminalEvidenceSummary.status === expect.runtimeDynamicNodeQueue.terminalEvidenceSummaryStatus
        ? passAssertion("runtime_dynamic_node_queue.terminal_evidence_summary_status", "Runtime dynamic node terminal evidence summary status matched.", expect.runtimeDynamicNodeQueue.terminalEvidenceSummaryStatus, terminalEvidenceSummary.status)
        : failAssertion("runtime_dynamic_node_queue.terminal_evidence_summary_status", "Runtime dynamic node terminal evidence summary status did not match.", expect.runtimeDynamicNodeQueue.terminalEvidenceSummaryStatus, terminalEvidenceSummary.status));
    }
    for (const [id, expected, actual] of [
      ["lifecycle_authority_kind", expect.runtimeDynamicNodeQueue.lifecycleAuthorityKind, lifecycleAuthority.kind],
      ["lifecycle_authority_item_kind", expect.runtimeDynamicNodeQueue.lifecycleAuthorityItemKind, lifecycleAuthority.itemLifecycleKind],
      ["lifecycle_authority_storage", expect.runtimeDynamicNodeQueue.lifecycleAuthorityStorage, lifecycleAuthority.storageAuthority],
      ["lifecycle_authority_queue_rows", expect.runtimeDynamicNodeQueue.lifecycleAuthorityQueueRows, lifecycleAuthority.queueRows],
      ["lifecycle_authority_terminal_rows", expect.runtimeDynamicNodeQueue.lifecycleAuthorityTerminalRows, lifecycleAuthority.terminalRows],
      ["lifecycle_authority_terminal_authority", expect.runtimeDynamicNodeQueue.lifecycleAuthorityTerminalAuthority, lifecycleAuthority.terminalAuthority],
      ["lifecycle_authority_independent", expect.runtimeDynamicNodeQueue.lifecycleAuthorityIndependent, lifecycleAuthority.independentLifecycle]
    ] as const) {
      if (expected === undefined) continue;
      assertions.push(harnessValuesEqual(actual, expected)
        ? passAssertion(`runtime_dynamic_node_queue.${id}`, "Runtime dynamic node queue lifecycle authority matched.", expected, actual)
        : failAssertion(`runtime_dynamic_node_queue.${id}`, "Runtime dynamic node queue lifecycle authority did not match.", expected, actual));
    }
    for (const [id, expected, actual] of [
      ["terminal_evidence_items", expect.runtimeDynamicNodeQueue.terminalEvidenceItems, terminalEvidenceSummary.terminalEvidenceItems],
      ["terminal_evidence_owner_jobs", expect.runtimeDynamicNodeQueue.terminalEvidenceOwnerJobs, terminalEvidenceSummary.ownerJobs],
      ["terminal_evidence_completed_items", expect.runtimeDynamicNodeQueue.terminalEvidenceCompletedItems, terminalEvidenceSummary.completedItems],
      ["terminal_evidence_failed_items", expect.runtimeDynamicNodeQueue.terminalEvidenceFailedItems, terminalEvidenceSummary.failedItems],
      ["terminal_evidence_canceled_items", expect.runtimeDynamicNodeQueue.terminalEvidenceCanceledItems, terminalEvidenceSummary.canceledItems]
    ] as const) {
      if (expected === undefined) continue;
      assertions.push(actual === expected
        ? passAssertion(`runtime_dynamic_node_queue.${id}`, "Runtime dynamic node terminal evidence summary count matched.", expected, actual)
        : failAssertion(`runtime_dynamic_node_queue.${id}`, "Runtime dynamic node terminal evidence summary count did not match.", expected, actual));
    }
    for (const [id, expected, actual] of [
      ["queue_item_ids", expect.runtimeDynamicNodeQueue.queueItemIds, queueItemIds],
      ["lifecycle_kinds", expect.runtimeDynamicNodeQueue.lifecycleKinds, lifecycleKinds],
      ["lifecycle_owner_job_ids", expect.runtimeDynamicNodeQueue.lifecycleOwnerJobIds, lifecycleOwnerJobIds],
      ["node_ids", expect.runtimeDynamicNodeQueue.nodeIds, nodeIds],
      ["executable_node_ids", expect.runtimeDynamicNodeQueue.executableNodeIds, executableNodeIds],
      ["claimed_node_ids", expect.runtimeDynamicNodeQueue.claimedNodeIds, claimedNodeIds],
      ["standalone_eligible_node_ids", expect.runtimeDynamicNodeQueue.standaloneEligibleNodeIds, standaloneEligibleNodeIds],
      ["kinds", expect.runtimeDynamicNodeQueue.kinds, kinds],
      ["reasons", expect.runtimeDynamicNodeQueue.reasons, reasons],
      ["standalone_reasons", expect.runtimeDynamicNodeQueue.standaloneReasons, standaloneReasons],
      ["terminal_evidence_node_ids", expect.runtimeDynamicNodeQueue.terminalEvidenceNodeIds, terminalEvidenceNodeIds],
      ["terminal_evidence_owner_job_ids", expect.runtimeDynamicNodeQueue.terminalEvidenceOwnerJobIds, terminalEvidenceOwnerJobIds],
      ["terminal_evidence_kinds", expect.runtimeDynamicNodeQueue.terminalEvidenceKinds, terminalEvidenceKinds],
      ["terminal_evidence_statuses", expect.runtimeDynamicNodeQueue.terminalEvidenceStatuses, terminalEvidenceStatuses],
      ["terminal_evidence_summary_reasons", expect.runtimeDynamicNodeQueue.terminalEvidenceSummaryReasons, terminalEvidenceSummary.reasons],
      ["health_reasons", expect.runtimeDynamicNodeQueue.healthReasons, queueHealth.reasons]
    ] as const) {
      if (!expected) continue;
      assertions.push(harnessStringArrayIncludesAll(actual, expected)
        ? passAssertion(`runtime_dynamic_node_queue.${id}`, "Runtime dynamic node queue values matched.", expected, actual)
        : failAssertion(`runtime_dynamic_node_queue.${id}`, "Runtime dynamic node queue values did not match.", expected, actual));
    }
  }
  if (expect.runnerHandoff) {
    const handoff = progress?.runnerHandoff;
    assertions.push(handoff
      ? passAssertion("runner_handoff.exists", "Runner handoff evidence was present.")
      : failAssertion("runner_handoff.exists", "Runner handoff evidence was not present.", expect.runnerHandoff, undefined));
    if (handoff) {
      const packetSchemas = platformAgentRunnerHandoffPacketSchemas(handoff);
      const packetChainErrors = platformAgentRunnerHandoffValidationErrors(handoff, {
        resumeRecovery: harnessResumeRecoveryPolicy(progress)
      });
      const compactionReadiness = platformAgentContextCompactionReadiness(progress?.contextCompaction);
      if (expect.runnerHandoff.packetSchemas) {
        assertions.push(harnessStringArrayIncludesAll(packetSchemas, expect.runnerHandoff.packetSchemas)
          ? passAssertion("runner_handoff.packet_schemas", "Runner handoff packet schemas matched.", expect.runnerHandoff.packetSchemas, packetSchemas)
          : failAssertion("runner_handoff.packet_schemas", "Runner handoff packet schemas did not match.", expect.runnerHandoff.packetSchemas, packetSchemas));
      }
      if (expect.runnerHandoff.packetChainValid !== undefined) {
        const valid = packetChainErrors.length === 0;
        assertions.push(valid === expect.runnerHandoff.packetChainValid
          ? passAssertion("runner_handoff.packet_chain_valid", "Runner handoff packet chain validity matched.", expect.runnerHandoff.packetChainValid, valid)
          : failAssertion("runner_handoff.packet_chain_valid", "Runner handoff packet chain validity did not match.", expect.runnerHandoff.packetChainValid, valid));
      }
      if (expect.runnerHandoff.packetChainErrors) {
        assertions.push(harnessStringArrayIncludesAll(packetChainErrors, expect.runnerHandoff.packetChainErrors)
          ? passAssertion("runner_handoff.packet_chain_errors", "Runner handoff packet chain errors matched.", expect.runnerHandoff.packetChainErrors, packetChainErrors)
          : failAssertion("runner_handoff.packet_chain_errors", "Runner handoff packet chain errors did not match.", expect.runnerHandoff.packetChainErrors, packetChainErrors));
      }
      for (const [id, expected, actual] of [
        ["source", expect.runnerHandoff.source, handoff.source],
        ["execution_transport", expect.runnerHandoff.executionTransport, valueAtPath(handoff.executionPacket, "intent.transport")],
        ["execution_target_path", expect.runnerHandoff.executionTargetPath, valueAtPath(handoff.executionPacket, "intent.targetPath")],
        ["audit_plan_kind", expect.runnerHandoff.auditPlanKind, valueAtPath(handoff.auditPacket, "plan.kind")],
        ["audit_runnable", expect.runnerHandoff.auditRunnable, valueAtPath(handoff.auditPacket, "runnable")],
        ["result_status", expect.runnerHandoff.resultStatus, valueAtPath(handoff.resultPacket, "outcome.status")],
        ["result_plan_kind", expect.runnerHandoff.resultPlanKind, valueAtPath(handoff.resultPacket, "outcome.planKind")],
        ["follow_up_action", expect.runnerHandoff.followUpAction, valueAtPath(handoff.followUpPacket, "followUp.action")],
        ["follow_up_transport", expect.runnerHandoff.followUpTransport, valueAtPath(handoff.followUpPacket, "followUp.transport")],
        ["follow_up_target_path", expect.runnerHandoff.followUpTargetPath, valueAtPath(handoff.followUpPacket, "followUp.targetPath")],
        ["progress_stage", expect.runnerHandoff.progressStage, progress?.stage],
        ["plan_resume_node_id", expect.runnerHandoff.planResumeNodeId, progress?.plan?.resumeHint?.nodeId],
        ["plan_resume_retryable", expect.runnerHandoff.planResumeRetryable, progress?.plan?.resumeHint?.retryable],
        ["context_compaction_status", expect.runnerHandoff.contextCompactionStatus, progress?.contextCompaction?.status],
        ["context_compaction_usable", expect.runnerHandoff.contextCompactionUsable, compactionReadiness.usable],
        ["context_compaction_readiness_reason", expect.runnerHandoff.contextCompactionReadinessReason, compactionReadiness.reason],
        ["context_compaction_resume_node_id", expect.runnerHandoff.contextCompactionResumeNodeId, progress?.contextCompaction?.summary?.resumeNodeId]
      ] as const) {
        if (expected === undefined) continue;
        assertions.push(harnessValuesEqual(actual, expected)
          ? passAssertion(`runner_handoff.${id}`, "Runner handoff value matched.", expected, actual)
          : failAssertion(`runner_handoff.${id}`, "Runner handoff value did not match.", expected, actual));
      }
    }
  }
  if (expect.minToolCalls !== undefined) {
    assertions.push(run.toolCalls.length >= expect.minToolCalls
      ? passAssertion("tool.min_calls", "Tool call minimum satisfied.", expect.minToolCalls, run.toolCalls.length)
      : failAssertion("tool.min_calls", "Tool call minimum was not satisfied.", expect.minToolCalls, run.toolCalls.length));
  }
  if (expect.maxToolCalls !== undefined) {
    assertions.push(run.toolCalls.length <= expect.maxToolCalls
      ? passAssertion("tool.max_calls", "Tool call maximum satisfied.", expect.maxToolCalls, run.toolCalls.length)
      : failAssertion("tool.max_calls", "Tool call maximum was not satisfied.", expect.maxToolCalls, run.toolCalls.length));
  }
  if (expect.maxProviderCalls !== undefined) {
    const actual = run.llm?.providerCalls ?? 0;
    assertions.push(actual <= expect.maxProviderCalls
      ? passAssertion("llm.max_provider_calls", "Provider call maximum satisfied.", expect.maxProviderCalls, actual)
      : failAssertion("llm.max_provider_calls", "Provider call maximum was not satisfied.", expect.maxProviderCalls, actual));
  }
  if (expect.maxTotalTokens !== undefined) {
    const actual = run.llm?.usage?.totalTokens ?? 0;
    assertions.push(actual <= expect.maxTotalTokens
      ? passAssertion("llm.max_total_tokens", "Total token maximum satisfied.", expect.maxTotalTokens, actual)
      : failAssertion("llm.max_total_tokens", "Total token maximum was not satisfied.", expect.maxTotalTokens, actual));
  }
  if (expect.maxEstimatedCostUsd !== undefined) {
    const actual = run.llm?.cost?.estimatedUsd ?? 0;
    assertions.push(actual <= expect.maxEstimatedCostUsd
      ? passAssertion("llm.max_estimated_cost", "Estimated cost maximum satisfied.", expect.maxEstimatedCostUsd, actual)
      : failAssertion("llm.max_estimated_cost", "Estimated cost maximum was not satisfied.", expect.maxEstimatedCostUsd, actual));
  }
  if (expect.noToolErrors) {
    const errors = run.toolCalls.filter((call) => call.ok === false || Boolean(call.error));
    assertions.push(errors.length === 0
      ? passAssertion("tool.no_errors", "No tool errors were observed.")
      : failAssertion("tool.no_errors", "Tool errors were observed.", [], errors.map((call) => ({ name: call.name, error: call.error }))));
  }
  if (expect.proposalActionTypeId) {
    const actual = agentHarnessProposalActionTypeIds(run);
    assertions.push(actual.includes(expect.proposalActionTypeId)
      ? passAssertion("proposal.action_type", `Proposal action type ${expect.proposalActionTypeId} was produced.`, expect.proposalActionTypeId, actual)
      : failAssertion("proposal.action_type", `Proposal action type ${expect.proposalActionTypeId} was not produced.`, expect.proposalActionTypeId, actual));
  }
  if (!assertions.length) {
    assertions.push(passAssertion("case.executed", "Harness case executed without explicit assertions."));
  }
  return assertions;
}

export function aggregateAgentHarnessLlm(results: PlatformAgentHarnessCaseResult[]): NonNullable<PlatformAgentHarnessRunResponse["aggregate"]> {
  return results.reduce((aggregate, result) => ({
    providerCalls: aggregate.providerCalls + (result.run.llm?.providerCalls ?? 0),
    totalTokens: aggregate.totalTokens + (result.run.llm?.usage?.totalTokens ?? 0),
    estimatedCostUsd: aggregate.estimatedCostUsd + (result.run.llm?.cost?.estimatedUsd ?? 0)
  }), {
    providerCalls: 0,
    totalTokens: 0,
    estimatedCostUsd: 0
  });
}

export function evaluateAgentHarnessAggregate(
  expect: PlatformAgentHarnessRunRequest["aggregateExpect"],
  aggregate: NonNullable<PlatformAgentHarnessRunResponse["aggregate"]>
): PlatformAgentHarnessAssertionResult[] {
  if (!expect) return [];
  const assertions: PlatformAgentHarnessAssertionResult[] = [];
  if (expect.maxProviderCalls !== undefined) {
    assertions.push(aggregate.providerCalls <= expect.maxProviderCalls
      ? passAssertion("harness.max_provider_calls", "Harness provider call maximum satisfied.", expect.maxProviderCalls, aggregate.providerCalls)
      : failAssertion("harness.max_provider_calls", "Harness provider call maximum was not satisfied.", expect.maxProviderCalls, aggregate.providerCalls));
  }
  if (expect.maxTotalTokens !== undefined) {
    assertions.push(aggregate.totalTokens <= expect.maxTotalTokens
      ? passAssertion("harness.max_total_tokens", "Harness total token maximum satisfied.", expect.maxTotalTokens, aggregate.totalTokens)
      : failAssertion("harness.max_total_tokens", "Harness total token maximum was not satisfied.", expect.maxTotalTokens, aggregate.totalTokens));
  }
  if (expect.maxEstimatedCostUsd !== undefined) {
    assertions.push(aggregate.estimatedCostUsd <= expect.maxEstimatedCostUsd
      ? passAssertion("harness.max_estimated_cost", "Harness estimated cost maximum satisfied.", expect.maxEstimatedCostUsd, aggregate.estimatedCostUsd)
      : failAssertion("harness.max_estimated_cost", "Harness estimated cost maximum was not satisfied.", expect.maxEstimatedCostUsd, aggregate.estimatedCostUsd));
  }
  return assertions;
}

function harnessResumeRecoveryPolicy(progress?: PlatformAgentJobProgress) {
  const readiness = platformAgentContextCompactionReadiness(progress?.contextCompaction);
  const planReadiness = progress?.plan?.readiness;
  return platformAgentResumeRecoveryPolicy({
    diagnosticPayloadPresent: Boolean(progress),
    progressPresent: Boolean(progress),
    cursorPresent: false,
    resumeRetryable: progress?.plan?.resumeHint?.retryable,
    failedPlanNodeCount: planReadiness?.failedNodeIds.length,
    blockedPlanNodeCount: planReadiness?.blockedNodeIds.length,
    contextCompactionReadiness: progress?.contextCompaction ? readiness : undefined
  });
}
