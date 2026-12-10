import type {
  PlatformAgentJobContextCompaction,
  PlatformAgentJobPlan,
  PlatformAgentJobPlanNode,
  PlatformAgentJobProgress,
  PlatformAgentJobProgressEvent,
  PlatformAgentJobRuntimeContinuationDispatch,
  PlatformAgentJobRuntimeContinuationWorkItem,
  PlatformAgentJobProgressStepStatus,
  PlatformAgentTestRunResponse,
  PlatformAgentValidationResult
} from "#shared/agents";
import {
  isUsablePlatformAgentContextCompaction,
  platformAgentContextCompactionReadiness,
  SUPPORTED_PLATFORM_AGENT_CONTEXT_COMPACTION_VERSION
} from "#shared/agents";
export {
  isUsablePlatformAgentContextCompaction,
  platformAgentContextCompactionReadiness,
  SUPPORTED_PLATFORM_AGENT_CONTEXT_COMPACTION_VERSION
};
import type {
  PlatformAgentContextCompactionSaveRecord,
  PlatformAgentContextCompactionStorePointer as PlatformAgentPersistenceContextCompactionStorePointer
} from "../support/platform_agent_persistence.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

type AgentSchemaContextCheckpoint = NonNullable<NonNullable<PlatformAgentJobContextCompaction["summary"]>["schemaContext"]>;
type AgentReadToolCheckpoint = NonNullable<NonNullable<PlatformAgentJobContextCompaction["summary"]>["readToolCheckpoints"]>[number];
type AgentModelToolCallCheckpoint = NonNullable<NonNullable<PlatformAgentJobContextCompaction["summary"]>["modelToolCallCheckpoints"]>[number];

export interface PlatformAgentContextCompactionPatch {
  draftVersion?: number;
  validation?: PlatformAgentValidationResult;
  schemaContext?: AgentSchemaContextCheckpoint;
  longTurnMemoryToolCalls?: PlatformAgentTestRunResponse["toolCalls"];
  modelToolCallCheckpoints?: AgentModelToolCallCheckpoint[];
  readToolCheckpoints?: AgentReadToolCheckpoint[];
}

export interface PlatformAgentContextCompactionPolicy {
  maxEvents: number;
  maxEvidenceRefs: number;
}

export const defaultPlatformAgentContextCompactionPolicy: PlatformAgentContextCompactionPolicy = {
  maxEvents: 20,
  maxEvidenceRefs: 40
};
export interface PlatformAgentContextCompactionProgressAdapter {
  initialPlan(updatedAt: string): PlatformAgentJobPlan;
  updatePlanNode(
    progress: PlatformAgentJobProgress,
    nodeId: string,
    status: PlatformAgentJobProgressStepStatus,
    message: string,
    updatedAt: string
  ): PlatformAgentJobProgress;
  appendProgressEvent(
    progress: PlatformAgentJobProgress,
    event: Omit<PlatformAgentJobProgressEvent, "eventId">
  ): PlatformAgentJobProgress;
  progressWithCounts(progress: PlatformAgentJobProgress): PlatformAgentJobProgress;
}

export interface PlatformAgentContextCompactionStoreRecord extends PlatformTenantScope {
  namespace: string;
  jobId: string;
  compaction: PlatformAgentJobContextCompaction;
  updatedAt: string;
}

export interface PlatformAgentContextCompactionStorePointer {
  kind: NonNullable<PlatformAgentJobContextCompaction["storeRef"]>["kind"];
  key: string;
  updatedAt: string;
}

export interface PlatformAgentContextCompactionStore {
  saveCompaction(
    record: PlatformAgentContextCompactionStoreRecord
  ): Promise<PlatformAgentContextCompactionStorePointer | void>;
  loadCompaction(
    namespace: string,
    jobId: string,
    tenant: PlatformTenantScope
  ): Promise<PlatformAgentJobContextCompaction | null>;
}

export interface PlatformAgentContextCompactionPersistence {
  saveAgentContextCompaction(
    record: PlatformAgentContextCompactionSaveRecord
  ): Promise<PlatformAgentPersistenceContextCompactionStorePointer | void>;
  loadAgentContextCompaction(
    namespace: string,
    jobId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformAgentJobContextCompaction | null>;
}

export function createPlatformAgentPersistenceContextCompactionStore(
  persistence: PlatformAgentContextCompactionPersistence
): PlatformAgentContextCompactionStore {
  return {
    async saveCompaction(record) {
      return await persistence.saveAgentContextCompaction(record);
    },
    async loadCompaction(namespace, jobId, tenant) {
      return await persistence.loadAgentContextCompaction(namespace, jobId, tenant);
    }
  };
}

export interface PlatformAgentContextCompactionModelRender {
  instruction?: string;
  payload?: {
    version: number;
    status: PlatformAgentJobContextCompaction["status"];
    reason?: string;
    summary: NonNullable<PlatformAgentJobContextCompaction["summary"]>;
    humanSummary?: PlatformAgentJobContextCompaction["humanSummary"];
    evidenceRefs?: PlatformAgentJobContextCompaction["evidenceRefs"];
  };
}

export interface PlatformAgentContextCompactionHumanSummaryPrompt {
  promptVersion: "agent-compaction-human-summary.v1";
  generatedAt: string;
  instruction: string;
  facts: {
    version: number;
    status: PlatformAgentJobContextCompaction["status"];
    reason?: string;
    objective?: string;
    resumeNodeId?: string;
    retryable?: boolean;
    draftVersion?: number;
    completedNodeIds: string[];
    pendingNodeIds: string[];
    failedNodeIds: string[];
    runningNodeIds: string[];
    evidenceRefs: Array<{
      kind: "progress_event" | "plan_node" | "attempt";
      id: string;
      label?: string;
      status?: string;
    }>;
  };
}

export function renderPlatformAgentContextCompactionForModel(
  compaction: PlatformAgentJobContextCompaction | undefined
): PlatformAgentContextCompactionModelRender {
  if (!isUsablePlatformAgentContextCompaction(compaction)) return {};
  return {
    instruction: "A prior queued run attempt produced compacted resume context. Treat it as durable orchestration state: avoid repeating completed work when the available tools and evidence make that safe, and continue from the resume node when it is still relevant.",
    payload: {
      version: compaction.version,
      status: compaction.status,
      reason: compaction.reason,
      summary: compaction.summary,
      humanSummary: compaction.humanSummary,
      evidenceRefs: compaction.evidenceRefs
    }
  };
}

function containsHumanSummaryFact(text: string, fact: string): boolean {
  return text.toLowerCase().includes(fact.trim().toLowerCase());
}

export function buildPlatformAgentContextCompactionHumanSummaryPrompt(
  compaction: PlatformAgentJobContextCompaction | undefined,
  generatedAt: string
): PlatformAgentContextCompactionHumanSummaryPrompt | null {
  if (!isUsablePlatformAgentContextCompaction(compaction)) return null;
  return {
    promptVersion: "agent-compaction-human-summary.v1",
    generatedAt,
    instruction: [
      "Write a concise operator-readable summary of the deterministic compaction facts.",
      "Do not add new facts, change resume safety, or infer permission to reuse failed or write/proposal evidence.",
      "Mention the resume node, retryability, failed/running work, and the most important evidence refs when present."
    ].join(" "),
    facts: {
      version: compaction.version,
      status: compaction.status,
      reason: compaction.reason,
      objective: compaction.summary.objective,
      resumeNodeId: compaction.summary.resumeNodeId,
      retryable: compaction.summary.retryable,
      draftVersion: compaction.summary.draftVersion,
      completedNodeIds: compaction.summary.completedNodeIds,
      pendingNodeIds: compaction.summary.pendingNodeIds,
      failedNodeIds: compaction.summary.failedNodeIds,
      runningNodeIds: compaction.summary.runningNodeIds,
      evidenceRefs: compaction.evidenceRefs ?? []
    }
  };
}

export function attachPlatformAgentContextCompactionHumanSummary(
  compaction: PlatformAgentJobContextCompaction,
  input: {
    kind: NonNullable<PlatformAgentJobContextCompaction["humanSummary"]>["kind"];
    generatedAt: string;
    text: string;
    model?: string;
    promptVersion?: string;
  }
): PlatformAgentJobContextCompaction {
  const text = input.text.trim();
  if (!text) {
    return {
      ...compaction,
      humanSummary: undefined
    };
  }
  return {
    ...compaction,
    humanSummary: {
      kind: input.kind,
      generatedAt: input.generatedAt,
      source: "deterministic_compaction_summary",
      text,
      ...(input.model ? { model: input.model } : {}),
      ...(input.promptVersion ? { promptVersion: input.promptVersion } : {})
    }
  };
}

export function createPlatformAgentContextCompactionHumanSummaryFromProviderText(
  compaction: PlatformAgentJobContextCompaction,
  prompt: PlatformAgentContextCompactionHumanSummaryPrompt,
  input: {
    generatedAt: string;
    text: string;
    model: string;
    promptVersion: string;
  }
): PlatformAgentJobContextCompaction | null {
  if (!isUsablePlatformAgentContextCompaction(compaction)) return null;
  if (prompt.promptVersion !== "agent-compaction-human-summary.v1") return null;
  if (input.promptVersion !== prompt.promptVersion) return null;
  const text = input.text.trim();
  const model = input.model.trim();
  if (!text || !model) return null;
  return attachPlatformAgentContextCompactionHumanSummary(compaction, {
    kind: "llm_assisted",
    generatedAt: input.generatedAt,
    text,
    model,
    promptVersion: prompt.promptVersion
  });
}

export interface PlatformAgentContextCompactionHumanSummaryProvider {
  model: string;
  summarize(prompt: PlatformAgentContextCompactionHumanSummaryPrompt): Promise<string> | string;
}

export interface PlatformAgentContextCompactionHumanSummaryQuality {
  status: "ok" | "warning" | "invalid";
  reasons: string[];
  checkedFacts: {
    promptVersion?: string;
    model?: string;
    resumeNodeId?: string;
    retryable?: boolean;
    failedNodeIds: string[];
    runningNodeIds: string[];
    evidenceRefCount: number;
  };
}

export async function generatePlatformAgentContextCompactionHumanSummary(
  compaction: PlatformAgentJobContextCompaction | undefined,
  generatedAt: string,
  provider: PlatformAgentContextCompactionHumanSummaryProvider
): Promise<PlatformAgentJobContextCompaction | null> {
  const prompt = buildPlatformAgentContextCompactionHumanSummaryPrompt(compaction, generatedAt);
  const model = provider.model.trim();
  if (!prompt || !model || !compaction) return null;
  const text = await provider.summarize(prompt);
  return createPlatformAgentContextCompactionHumanSummaryFromProviderText(compaction, prompt, {
    generatedAt,
    text,
    model,
    promptVersion: prompt.promptVersion
  });
}

export function evaluatePlatformAgentContextCompactionHumanSummaryQuality(
  compaction: PlatformAgentJobContextCompaction | undefined,
  prompt?: PlatformAgentContextCompactionHumanSummaryPrompt | null
): PlatformAgentContextCompactionHumanSummaryQuality {
  const reasons: string[] = [];
  const summary = compaction?.summary;
  const humanSummary = compaction?.humanSummary;
  const text = humanSummary?.text.trim() ?? "";
  const checkedFacts: PlatformAgentContextCompactionHumanSummaryQuality["checkedFacts"] = {
    promptVersion: humanSummary?.promptVersion,
    model: humanSummary?.model,
    resumeNodeId: summary?.resumeNodeId,
    retryable: summary?.retryable,
    failedNodeIds: summary?.failedNodeIds ?? [],
    runningNodeIds: summary?.runningNodeIds ?? [],
    evidenceRefCount: compaction?.evidenceRefs?.length ?? 0
  };

  if (!isUsablePlatformAgentContextCompaction(compaction)) {
    reasons.push("missing_deterministic_summary");
  }
  if (!humanSummary || !text) {
    reasons.push("missing_human_summary");
  }
  if (humanSummary && humanSummary.source !== "deterministic_compaction_summary") {
    reasons.push("unsupported_summary_source");
  }
  if (humanSummary?.kind === "llm_assisted") {
    if (!humanSummary.model?.trim()) reasons.push("missing_provider_model");
    if (humanSummary.promptVersion !== "agent-compaction-human-summary.v1") {
      reasons.push("unsupported_prompt_version");
    }
  }
  if (prompt) {
    if (prompt.promptVersion !== "agent-compaction-human-summary.v1") {
      reasons.push("unsupported_prompt_version");
    }
    if (humanSummary?.promptVersion && humanSummary.promptVersion !== prompt.promptVersion) {
      reasons.push("prompt_version_mismatch");
    }
    if (summary?.resumeNodeId !== prompt.facts.resumeNodeId) {
      reasons.push("prompt_resume_node_mismatch");
    }
  }

  if (!text || !summary) {
    return {
      status: reasons.length > 0 ? "invalid" : "ok",
      reasons,
      checkedFacts
    };
  }

  if (summary.resumeNodeId && !containsHumanSummaryFact(text, summary.resumeNodeId)) {
    reasons.push("missing_resume_node");
  }
  for (const nodeId of summary.failedNodeIds) {
    if (!containsHumanSummaryFact(text, nodeId)) {
      reasons.push("missing_failed_node");
      break;
    }
  }
  for (const nodeId of summary.runningNodeIds) {
    if (!containsHumanSummaryFact(text, nodeId)) {
      reasons.push("missing_running_node");
      break;
    }
  }
  if (summary.retryable === true && !/\bretry|retryable\b/i.test(text)) {
    reasons.push("missing_retryability");
  }
  if (summary.retryable === false && !/\bnon[- ]?retryable|not retryable|manual\b/i.test(text)) {
    reasons.push("missing_non_retryability");
  }
  if ((compaction.evidenceRefs?.length ?? 0) > 0) {
    const mentionsEvidence = compaction.evidenceRefs?.some((ref) => containsHumanSummaryFact(text, ref.id)) ?? false;
    if (!mentionsEvidence) reasons.push("missing_evidence_ref");
  }

  const invalidReasons = new Set([
    "missing_deterministic_summary",
    "missing_human_summary",
    "unsupported_summary_source",
    "missing_provider_model",
    "unsupported_prompt_version",
    "prompt_version_mismatch",
    "prompt_resume_node_mismatch"
  ]);
  return {
    status: reasons.some((reason) => invalidReasons.has(reason)) ? "invalid" : reasons.length > 0 ? "warning" : "ok",
    reasons,
    checkedFacts
  };
}

export function compactPlatformAgentRunJobContext(
  progress: PlatformAgentJobProgress,
  reason: string,
  updatedAt: string,
  retryable: boolean,
  adapter: PlatformAgentContextCompactionProgressAdapter,
  patch: PlatformAgentContextCompactionPatch = {},
  policy: PlatformAgentContextCompactionPolicy = defaultPlatformAgentContextCompactionPolicy
): PlatformAgentJobProgress {
  const plan = progress.plan ?? adapter.initialPlan(updatedAt);
  const retainedEvents = (progress.events ?? []).slice(-policy.maxEvents);
  const completedNodeIds = plan.nodes.filter((node) => node.status === "completed").map((node) => node.nodeId);
  const pendingNodeIds = plan.nodes.filter((node) => node.status === "pending").map((node) => node.nodeId);
  const failedNodeIds = plan.nodes.filter((node) => node.status === "failed").map((node) => node.nodeId);
  const runningNodeIds = plan.nodes.filter((node) => node.status === "running").map((node) => node.nodeId);
  const evidenceRefs: NonNullable<PlatformAgentJobProgress["contextCompaction"]>["evidenceRefs"] = [
    ...plan.nodes
      .filter((node) => node.status !== "pending" || node.nodeId === plan.resumeHint?.nodeId)
      .map((node) => ({
        kind: "plan_node" as const,
        id: node.nodeId,
        label: node.label,
        status: node.status
      })),
    ...retainedEvents.map((event) => ({
      kind: "progress_event" as const,
      id: event.eventId,
      label: event.message,
      status: event.stepStatus ?? event.stage
    }))
  ].slice(-policy.maxEvidenceRefs);

  return adapter.updatePlanNode({
    ...progress,
    contextCompaction: {
      version: 1,
      status: "compacted",
      updatedAt,
      reason,
      sourceEventCount: progress.events?.length ?? 0,
      retainedEventCount: retainedEvents.length,
      budget: {
        maxEvents: policy.maxEvents,
        maxEvidenceRefs: policy.maxEvidenceRefs
      },
      summary: {
        objective: progress.message,
        completedNodeIds,
        pendingNodeIds,
        failedNodeIds,
        runningNodeIds,
        ...(plan.resumeHint?.nodeId ? { resumeNodeId: plan.resumeHint.nodeId } : {}),
        retryable,
        ...(patch.draftVersion !== undefined ? { draftVersion: patch.draftVersion } : {}),
        ...(patch.validation ? { validation: patch.validation } : {}),
        ...(patch.schemaContext ? { schemaContext: patch.schemaContext } : {}),
        ...(patch.longTurnMemoryToolCalls ? { longTurnMemoryToolCalls: patch.longTurnMemoryToolCalls } : {}),
        ...(patch.modelToolCallCheckpoints ? { modelToolCallCheckpoints: patch.modelToolCallCheckpoints } : {}),
        ...(patch.readToolCheckpoints ? { readToolCheckpoints: patch.readToolCheckpoints } : {})
      },
      evidenceRefs
    }
  }, "agent-plan:context", "completed", "Compacted resumable run context.", updatedAt);
}

export function consumePlatformAgentRunJobContext(
  progress: PlatformAgentJobProgress | undefined,
  consumedAt: string,
  attempt: number,
  adapter: PlatformAgentContextCompactionProgressAdapter,
  options: {
    consumedDispatch?: PlatformAgentJobRuntimeContinuationDispatch;
    consumedWorkItems?: PlatformAgentJobRuntimeContinuationWorkItem[];
  } = {}
): PlatformAgentJobProgress | undefined {
  if (!isUsablePlatformAgentContextCompaction(progress?.contextCompaction)) return progress;
  const reusedNodeIds = new Set(progress.contextCompaction.summary?.completedNodeIds ?? []);
  const consumed = adapter.updatePlanNode({
    ...progress,
    contextCompaction: {
      ...progress.contextCompaction,
      status: "consumed",
      updatedAt: consumedAt,
      consumedAt,
      consumedByAttempt: attempt,
      ...(options.consumedDispatch ? { consumedDispatch: options.consumedDispatch } : {}),
      ...(options.consumedWorkItems?.length ? { consumedWorkItems: options.consumedWorkItems } : {})
    }
  }, "agent-plan:context", "completed", "Loaded compacted resume context for this attempt.", consumedAt);
  const plan = consumed.plan
    ? {
        ...consumed.plan,
        updatedAt: consumedAt,
        nodes: consumed.plan.nodes.map((node: PlatformAgentJobPlanNode) => reusedNodeIds.has(node.nodeId)
          ? {
              ...node,
              status: "completed" as const,
              completedAt: node.completedAt ?? consumedAt,
              resumeCheckpoint: {
                status: "reused" as const,
                consumedAt,
                consumedByAttempt: attempt
              }
            }
          : node)
      }
    : undefined;
  return adapter.progressWithCounts(adapter.appendProgressEvent({
    ...consumed,
    ...(plan ? { plan } : {}),
    stage: "running",
    message: "Loaded compacted resume context for this attempt.",
    updatedAt: consumedAt
  }, {
    createdAt: consumedAt,
    stage: "running",
    message: "Loaded compacted resume context for this attempt.",
    stepId: "agent-run:runtime",
    stepStatus: "running"
  }));
}
