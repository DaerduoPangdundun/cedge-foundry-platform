import type { PlatformAgentRunRecord, PlatformAgentRunResponse, PlatformAgentRunsResponse } from "#shared/agents";
import { apiGet, apiPost } from "../../../shared/api";
import type {
  GothamSimulationExplanationDefinition,
  GothamSimulationLaunchResult,
  GothamSimulationLaunchTemplate,
  GothamSimulationResultMetric
} from "./gothamSimulationLaunchClient";

export type GothamDecisionExplanationCitationKind = "launch_asset" | "object_set" | "simulation_run" | "proposal" | "baseline_run";

export interface GothamDecisionExplanationCitation {
  id: string;
  kind: GothamDecisionExplanationCitationKind;
  label: string;
  reference: string;
  digest?: string;
  supports: string[];
}

export interface GothamDecisionExplanationClaim {
  statement: string;
  citationIds: string[];
}

export interface GothamDecisionExplanationDocument {
  headline: string;
  summary: string;
  findings: GothamDecisionExplanationClaim[];
  assumptions: GothamDecisionExplanationClaim[];
  uncertainties: GothamDecisionExplanationClaim[];
  recommendation: GothamDecisionExplanationClaim;
}

export interface GothamDecisionExplanationResult {
  contextDigest: string;
  citations: GothamDecisionExplanationCitation[];
  document: GothamDecisionExplanationDocument;
  run: Pick<PlatformAgentRunRecord, "runId" | "status" | "generatedAt" | "createdAt" | "llm" | "audit">;
}

export interface GothamDecisionExplanationOption {
  objectId: string;
  label: string;
  strategy?: string;
  feasible?: boolean;
  pareto?: boolean;
  assumptions: string[];
  reasons: string[];
  metrics: Array<GothamSimulationResultMetric & { value?: string }>;
}

export async function restoreGothamDecisionExplanation(
  template: GothamSimulationLaunchTemplate,
  result: GothamSimulationLaunchResult,
  options: readonly GothamDecisionExplanationOption[],
  signal?: AbortSignal
): Promise<GothamDecisionExplanationResult | null> {
  if (!template.explanation) return null;
  const prepared = await prepareDecisionExplanationContext(template, result, options);
  const response = await apiGet<PlatformAgentRunsResponse>(`${agentRunsPath(template, template.explanation)}&limit=25`, { signal });
  const run = selectRestorableDecisionExplanationRun(
    response.runs,
    prepared.contextDigest,
    new Set(prepared.citations.map((citation) => citation.id))
  );
  return run ? explanationResult(run, prepared) : null;
}

export function selectRestorableDecisionExplanationRun<
  T extends Pick<PlatformAgentRunRecord, "status" | "input" | "answer">
>(
  runs: readonly T[],
  contextDigest: string,
  allowedCitationIds: ReadonlySet<string>
): T | null {
  let firstInvalidRunError: unknown;
  for (const candidate of runs) {
    if (candidate.status !== "completed" || !candidate.input.includes(contextMarker(contextDigest))) continue;
    try {
      parseDecisionExplanationDocument(candidate.answer, allowedCitationIds);
      return candidate;
    } catch (error) {
      firstInvalidRunError ??= error;
    }
  }
  if (firstInvalidRunError) throw firstInvalidRunError;
  return null;
}

export async function runGothamDecisionExplanation(
  template: GothamSimulationLaunchTemplate,
  result: GothamSimulationLaunchResult,
  options: readonly GothamDecisionExplanationOption[],
  signal?: AbortSignal
): Promise<GothamDecisionExplanationResult> {
  const definition = template.explanation;
  if (!definition) throw new Error("The Simulation launch asset does not declare a Decision Explanation Agent.");
  const prepared = await prepareDecisionExplanationContext(template, result, options);
  const scope = agentScope(template, definition);
  const run = await apiPost<PlatformAgentRunResponse>(agentRunsPath(template, definition), {
    ...scope,
    input: explanationInput(definition, prepared.contextDigest),
    variables: { [definition.contextVariable]: JSON.stringify(prepared.context) },
    runtimeBudget: definition.runtimeBudget,
    dryRun: false
  }, { signal });
  return explanationResult({ ...run, createdAt: run.generatedAt }, prepared);
}

async function prepareDecisionExplanationContext(
  template: GothamSimulationLaunchTemplate,
  result: GothamSimulationLaunchResult,
  options: readonly GothamDecisionExplanationOption[]
) {
  const citations = decisionExplanationCitations(template, result);
  const context = {
    schemaVersion: "platform.decision-explanation-context/v1",
    citationCatalog: citations,
    truthBoundary: template.truthBoundary,
    inputClassification: template.inputClassification,
    run: {
      runId: result.run.runId,
      status: result.run.status,
      clockMode: result.run.clockMode,
      currentTick: result.run.currentTick,
      committedTick: result.ledger.events.length > 0 || result.ledger.metrics.length > 0 || result.ledger.states.length > 0,
      statusInterpretation: result.run.status === "running" && result.run.clockMode === "manual"
        ? "manual_clock_open; committed ticks are immutable and currently visible"
        : result.run.status,
      snapshot: result.run.snapshot,
      profileBinding: result.run.profileBinding,
      ledgerCounts: {
        events: result.ledger.events.length,
        metrics: result.ledger.metrics.length,
        states: result.ledger.states.length
      }
    },
    options: options.map((option) => ({
      objectId: option.objectId,
      label: option.label,
      strategy: option.strategy,
      feasible: option.feasible,
      pareto: option.pareto,
      assumptions: option.assumptions,
      infeasibleReasons: option.reasons,
      metrics: option.metrics.map((metric) => ({ label: metric.label, value: metric.value, unit: metric.unit }))
    })),
    proposal: result.proposal ? {
      proposalId: result.proposal.proposalId,
      status: result.proposal.status,
      actionTypeId: result.proposal.actionTypeId,
      approvalRequired: result.proposal.approvalRequired
    } : null,
    comparison: result.comparison ? {
      baselineRunId: result.comparison.baselineRun.runId,
      candidateRunId: result.run.runId,
      comparisonMode: result.comparison.response.comparisonMode,
      metrics: result.comparison.response.metrics
    } : null
  };
  return { citations, context, contextDigest: await sha256(canonicalJson(context)) };
}

function decisionExplanationCitations(
  template: GothamSimulationLaunchTemplate,
  result: GothamSimulationLaunchResult
): GothamDecisionExplanationCitation[] {
  const citations: GothamDecisionExplanationCitation[] = [
    {
      id: "C1",
      kind: "launch_asset",
      label: template.provenance.fileName,
      reference: template.provenance.fileId,
      digest: `sha256:${template.provenance.sha256}`,
      supports: ["truth boundary", "fact and assumption classification", "configured result-view meaning", "Agent binding"]
    },
    {
      id: "C2",
      kind: "object_set",
      label: "Frozen source ObjectSet",
      reference: template.bootstrap.body.savedObjectSetId,
      supports: ["source ObjectSet identity used by the frozen Simulation snapshot"]
    },
    {
      id: "C3",
      kind: "simulation_run",
      label: "Candidate Simulation Run",
      reference: result.run.runId,
      ...(result.run.profileBinding?.parametersHash ? { digest: result.run.profileBinding.parametersHash } : {}),
      supports: ["candidate run identity", "clock and committed-tick state", "solver outputs", "options", "metrics", "feasibility", "Pareto state"]
    }
  ];
  if (result.proposal) citations.push({
    id: "C4",
    kind: "proposal",
    label: "Governed Action Proposal",
    reference: result.proposal.proposalId,
    supports: ["Proposal identity", "approval and governance status", "bound Action identity"]
  });
  if (result.comparison) citations.push({
    id: `C${citations.length + 1}`,
    kind: "baseline_run",
    label: "Reference Simulation Run",
    reference: result.comparison.baselineRun.runId,
    ...(result.comparison.baselineRun.profileBinding?.parametersHash
      ? { digest: result.comparison.baselineRun.profileBinding.parametersHash }
      : {}),
    supports: ["reference run identity", "same-snapshot scenario deltas", "comparison metrics"]
  });
  return citations;
}

function explanationInput(definition: GothamSimulationExplanationDefinition, digest: string): string {
  return [
    contextMarker(digest),
    definition.prompt,
    "Use only the declared decisionContext variable. Return one JSON object and no Markdown.",
    "Every finding, assumption, uncertainty, and recommendation must contain one or more citationIds from citationCatalog.",
    "Schema: {headline:string,summary:string,findings:[{statement:string,citationIds:string[]}],assumptions:[...],uncertainties:[...],recommendation:{statement:string,citationIds:string[]}}"
  ].join("\n");
}

function contextMarker(digest: string): string {
  return `[decision-context-digest:sha256:${digest}]`;
}

function explanationResult(
  run: PlatformAgentRunRecord,
  prepared: Awaited<ReturnType<typeof prepareDecisionExplanationContext>>
): GothamDecisionExplanationResult {
  if (run.status !== "completed" || !run.llm.used || run.llm.dryRun || !run.audit.persisted || !run.validation.ok) {
    throw new Error(`Decision Explanation Agent run '${run.runId}' did not produce a persisted, validated model result.`);
  }
  return {
    contextDigest: prepared.contextDigest,
    citations: prepared.citations,
    document: parseDecisionExplanationDocument(run.answer, new Set(prepared.citations.map((citation) => citation.id))),
    run: {
      runId: run.runId,
      status: run.status,
      generatedAt: run.generatedAt,
      createdAt: run.createdAt,
      llm: run.llm,
      audit: run.audit
    }
  };
}

export function parseDecisionExplanationDocument(
  answer: string,
  allowedCitationIds: ReadonlySet<string>
): GothamDecisionExplanationDocument {
  const trimmed = answer.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let parsed: unknown;
  try { parsed = JSON.parse(trimmed); } catch { throw new Error("Decision Explanation Agent did not return valid JSON."); }
  const root = record(parsed, "explanation");
  return {
    headline: textValue(root.headline, "headline", 180),
    summary: textValue(root.summary, "summary", 1_500),
    findings: claims(root.findings, "findings", allowedCitationIds, 1, 8),
    assumptions: claims(root.assumptions, "assumptions", allowedCitationIds, 1, 8),
    uncertainties: claims(root.uncertainties, "uncertainties", allowedCitationIds, 1, 8),
    recommendation: claim(root.recommendation, "recommendation", allowedCitationIds)
  };
}

function claims(value: unknown, field: string, allowed: ReadonlySet<string>, minimum: number, maximum: number) {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum) {
    throw new Error(`${field} must contain between ${minimum} and ${maximum} cited claims.`);
  }
  return value.map((item, index) => claim(item, `${field}[${index}]`, allowed));
}

function claim(value: unknown, field: string, allowed: ReadonlySet<string>): GothamDecisionExplanationClaim {
  const item = record(value, field);
  const citationIds = Array.isArray(item.citationIds)
    ? [...new Set(item.citationIds.map((value) => textValue(value, `${field}.citationIds`, 20)))]
    : [];
  if (!citationIds.length || citationIds.some((id) => !allowed.has(id))) {
    throw new Error(`${field} must cite only identifiers from the current citation catalog.`);
  }
  return { statement: textValue(item.statement, `${field}.statement`, 800), citationIds };
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${field} must be an object.`);
  return value as Record<string, unknown>;
}

function textValue(value: unknown, field: string, maximum: number): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    throw new Error(`${field} must be a non-empty string no longer than ${maximum} characters.`);
  }
  return value.trim();
}

function agentRunsPath(template: GothamSimulationLaunchTemplate, definition: GothamSimulationExplanationDefinition): string {
  const query = new URLSearchParams({
    projectId: template.provenance.projectId,
    resourceId: definition.resourceId,
    resourceType: definition.resourceType
  });
  return `/api/agents/${encodeURIComponent(definition.agentId)}/runs?${query}`;
}

function agentScope(template: GothamSimulationLaunchTemplate, definition: GothamSimulationExplanationDefinition) {
  const projectBinding = {
    projectId: template.provenance.projectId,
    resourceId: definition.resourceId,
    resourceType: definition.resourceType
  } as const;
  return { ...projectBinding, projectBinding };
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item ?? null)).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).filter((key) => object[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(",")}}`;
}

async function sha256(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
