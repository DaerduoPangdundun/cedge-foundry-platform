import type { AgentRiskLevel } from "./index.js";
import type {
  PlatformStorageKernelReadSurfaceContract
} from "./platform_storage_kernel.js";

export type SearchResultKind = string;
export type SearchStorageReadSurfaceSource =
  | "global_search_projection"
  | "runtime_search_fallback";

export interface SearchStorageReadSurfaceContract extends PlatformStorageKernelReadSurfaceContract {
  source: SearchStorageReadSurfaceSource;
  snapshotId?: string;
}

export interface SearchStorageKernelMetadata {
  readSurface: SearchStorageReadSurfaceContract;
}

export interface SearchResult<
  TRaw = unknown,
  TKind extends SearchResultKind = SearchResultKind
> {
  score: number;
  kind: TKind;
  id: string;
  title: string;
  context: string;
  text: string;
  raw: TRaw;
  retrieval?: {
    layers: Array<"structured" | "keyword" | "embedding_placeholder">;
    structuredScore: number;
    keywordScore: number;
    embeddingScore: number;
    matchedFields: string[];
    matchedTerms: string[];
    reason: string;
  };
}

export interface HybridSearchResponse {
  query: string;
  expandedQuery: string;
  terms: string[];
  kind?: SearchResultKind;
  limit: number;
  results: SearchResult[];
  storage?: SearchStorageKernelMetadata;
  diagnostics: {
    strategy: "structured_keyword_embedding_placeholder";
    structured: {
      enabled: true;
      candidateCount: number;
      matchedFields: string[];
    };
    keyword: {
      enabled: true;
      candidateCount: number;
      expanded: boolean;
    };
    embedding: {
      enabled: false;
      status: "not_configured";
      reason: string;
    };
  };
}

export type EvidenceConfidence = "confirmed" | "inferred" | "missing";

export interface AgentEvidenceReference<TKind extends SearchResultKind = SearchResultKind> {
  refId: string;
  kind: TKind;
  id: string;
  title: string;
  context: string;
  score: number;
  objectNumber?: string;
  relationship?: string;
  preview?: string;
}

export interface AgentEvidenceFact {
  id: string;
  statement: string;
  confidence: EvidenceConfidence;
  sourceRefs: string[];
  rationale?: string;
}

export interface AgentEvidenceGap {
  id: string;
  label: string;
  severity: AgentRiskLevel;
  detail: string;
  requiredFor: string[];
}

export type AgentEvidenceAffectedObjectKind = string;

export interface AgentEvidenceAffectedObject<
  TKind extends AgentEvidenceAffectedObjectKind = AgentEvidenceAffectedObjectKind
> {
  kind: TKind;
  number?: string;
  name?: string;
  relationship?: string;
  sourceRefs: string[];
}

export interface AgentEvidencePackage {
  ok: true;
  kind: "agent_evidence_package";
  packageId: string;
  generatedAt: string;
  intent: string;
  query: string;
  riskLevel: AgentRiskLevel;
  summary: {
    title: string;
    evidenceCount: number;
    confirmedFactCount: number;
    assumptionCount: number;
    gapCount: number;
    affectedObjectCount: number;
  };
  evidence: AgentEvidenceReference[];
  confirmedFacts: AgentEvidenceFact[];
  assumptions: AgentEvidenceFact[];
  gaps: AgentEvidenceGap[];
  affectedObjects: AgentEvidenceAffectedObject[];
  recommendedActions: string[];
  guardrails: string[];
}
