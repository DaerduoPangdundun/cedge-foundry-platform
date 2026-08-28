import { randomUUID } from "node:crypto";
import type {
  AgentRiskLevel
} from "#shared";
import type {
  AgentEvidenceAffectedObject,
  AgentEvidenceFact,
  AgentEvidenceGap,
  AgentEvidencePackage,
  AgentEvidenceReference,
  SearchResult
} from "#shared/evidence";

export interface EvidencePackageBuildInput {
  query?: string;
  question?: string;
  intent?: string;
  limit?: number;
  requiredEvidence?: string[];
  recommendedActions?: string[];
}

export interface EvidencePackageBuildContext {
  query: string;
  intent: string;
  limit: number;
  requiredEvidence: string[];
  recommendedActions: string[];
  results: SearchResult[];
  references: AgentEvidenceReference[];
}

export interface EvidencePackageRiskContext extends EvidencePackageBuildContext {
  confirmedFacts: AgentEvidenceFact[];
  assumptions: AgentEvidenceFact[];
  gaps: AgentEvidenceGap[];
  affectedObjects: AgentEvidenceAffectedObject[];
}

export interface EvidencePackageAdapter {
  defaultQuery: string;
  defaultIntent: string;
  search: (query: string, limit: number) => SearchResult[];
  reference: (result: SearchResult, index: number) => AgentEvidenceReference;
  confirmedFacts: (context: EvidencePackageBuildContext) => AgentEvidenceFact[];
  assumptions?: (context: EvidencePackageBuildContext) => AgentEvidenceFact[];
  gaps: (context: EvidencePackageBuildContext) => AgentEvidenceGap[];
  affectedObjects: (context: EvidencePackageBuildContext) => AgentEvidenceAffectedObject[];
  riskLevel: (context: EvidencePackageRiskContext) => AgentRiskLevel;
  recommendedActions?: (context: EvidencePackageRiskContext) => string[];
  guardrails?: (context: EvidencePackageRiskContext) => string[];
}

function objectInput(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
}

function textInput(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? Array.from(new Set(value.map((item) => String(item).trim()).filter(Boolean))) : [];
}

function boundedLimit(value: unknown, fallback: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.floor(parsed), max);
}

export function buildCoreAgentEvidencePackage(
  input: unknown,
  adapter: EvidencePackageAdapter,
  seedResults?: SearchResult[]
): AgentEvidencePackage {
  const payload = objectInput(input) as EvidencePackageBuildInput;
  const query = textInput(payload.query, textInput(payload.question, adapter.defaultQuery));
  const intent = textInput(payload.intent, adapter.defaultIntent);
  const limit = boundedLimit(payload.limit, 10, 30);
  const requiredEvidence = stringArray(payload.requiredEvidence);
  const requestedActions = stringArray(payload.recommendedActions);
  const results = seedResults?.length ? seedResults.slice(0, limit) : adapter.search(query, limit);
  const references = results.map(adapter.reference);
  const context: EvidencePackageBuildContext = {
    query,
    intent,
    limit,
    requiredEvidence,
    recommendedActions: requestedActions,
    results,
    references
  };
  const confirmedFacts = adapter.confirmedFacts(context).slice(0, 12);
  const assumptions = (adapter.assumptions?.(context) ?? []).slice(0, 8);
  const gaps = adapter.gaps(context).slice(0, 16);
  const affectedObjects = adapter.affectedObjects(context).slice(0, 20);
  const riskContext: EvidencePackageRiskContext = {
    ...context,
    confirmedFacts,
    assumptions,
    gaps,
    affectedObjects
  };

  return {
    ok: true,
    kind: "agent_evidence_package",
    packageId: randomUUID(),
    generatedAt: new Date().toISOString(),
    intent,
    query,
    riskLevel: adapter.riskLevel(riskContext),
    summary: {
      title: query.slice(0, 140),
      evidenceCount: references.length,
      confirmedFactCount: confirmedFacts.length,
      assumptionCount: assumptions.length,
      gapCount: gaps.length,
      affectedObjectCount: affectedObjects.length
    },
    evidence: references,
    confirmedFacts,
    assumptions,
    gaps,
    affectedObjects,
    recommendedActions: [
      ...requestedActions,
      ...(adapter.recommendedActions?.(riskContext) ?? [])
    ],
    guardrails: adapter.guardrails?.(riskContext) ?? []
  };
}
