export type GeneratedJoinTableRow = Record<string, string>;

export interface GeneratedJoinTableContract {
  version: 1;
  linkId: string;
  dataSourceId: string;
  columns: [string, string];
}

export interface GeneratedJoinTableQualityIssue {
  code: string;
  severity: "error";
  message: string;
  row?: number;
}

export interface GeneratedJoinTableMaintenanceResponse {
  ok: true;
  kind: "platform_generated_join_table_maintenance";
  generatedAt: string;
  resource: { projectId: string; resourceId: string; name: string; updatedAt: string; updatedBy: string };
  contract: GeneratedJoinTableContract;
  rows: GeneratedJoinTableRow[];
  quality: {
    status: "empty" | "passed" | "failed";
    rowCount: number;
    pageRowCount: number;
    issues: GeneratedJoinTableQualityIssue[];
  };
  relationship: {
    fromObjectTypeId: string;
    fromPropertyId: string;
    toObjectTypeId: string;
    toPropertyId: string;
  };
  referenceValidation: {
    status: "empty" | "passed" | "failed";
    checkedValues: number;
    source: "object_index_projection";
    issues: GeneratedJoinTableQualityIssue[];
  };
  page: { limit: number; truncated: boolean; nextCursor?: string };
  revision: number;
}

export interface GeneratedJoinTableMutation {
  operation: "upsert" | "delete";
  fromValue: string;
  toValue: string;
}

export interface GeneratedJoinTableCandidate {
  candidateId: string;
  approvalId?: string;
  approvalStatus?: "pending" | "approved" | "rejected";
  activationStatus: "draft" | "awaiting_review" | "ready" | "activated" | "superseded" | "conflict" | "rejected";
  requestedAt: string;
  requestedBy?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  baseRevision: number;
  mutationCount: number;
  contentDigest: string;
  activatedRevision?: number;
  activatedAt?: string;
  activatedBy?: string;
}

export interface GeneratedJoinTableCandidatesResponse {
  ok: true;
  kind: "platform_generated_join_table_candidates";
  generatedAt: string;
  projectId: string;
  resourceId: string;
  candidates: GeneratedJoinTableCandidate[];
}

export interface GeneratedJoinTableCandidateResponse {
  ok: true;
  generatedAt: string;
  candidate: GeneratedJoinTableCandidate;
}

export interface GeneratedJoinTableActivationResponse {
  ok: true;
  kind: "platform_generated_join_table_activation";
  generatedAt: string;
  candidate: GeneratedJoinTableCandidate;
  maintenance: GeneratedJoinTableMaintenanceResponse;
  materializationStatus: "ready" | "refresh_pending";
  warnings?: string[];
}

export interface GeneratedJoinTableActivationEvidenceResponse {
  ok: true;
  kind: "platform_generated_join_table_activation_evidence";
  generatedAt: string;
  projectId: string;
  resourceId: string;
  linkId: string;
  status: "verified" | "superseded" | "invalid";
  current: boolean;
  approval: { approvalId: string; status: "pending" | "approved" | "rejected"; consumedAt?: string; consumedBy?: string };
  candidate: { candidateId: string; baseRevision: number; mutationCount: number; contentDigest: string; activatedRevision?: number };
  activation: { id?: string; revision?: number; activatedAt?: string; activatedBy?: string };
  checks: Array<{ code: string; status: "passed" | "failed"; message: string }>;
}

export function generatedJoinTableMutationIssues(
  mutations: GeneratedJoinTableMutation[]
): GeneratedJoinTableQualityIssue[] {
  const issues: GeneratedJoinTableQualityIssue[] = [];
  const seen = new Set<string>();
  mutations.forEach((mutation, index) => {
    const fromValue = mutation.fromValue.trim();
    const toValue = mutation.toValue.trim();
    if (!fromValue || !toValue) {
      issues.push({ code: "blank_value", severity: "error", message: `Mutation ${index + 1} requires both relationship keys.`, row: index + 1 });
      return;
    }
    const key = `${fromValue}\u0000${toValue}`;
    if (seen.has(key)) {
      issues.push({ code: "duplicate_pair", severity: "error", message: `Mutation ${index + 1} duplicates a relationship pair.`, row: index + 1 });
    }
    seen.add(key);
  });
  return issues;
}

export function normalizedGeneratedJoinTableMutations(
  mutations: GeneratedJoinTableMutation[]
): GeneratedJoinTableMutation[] {
  return mutations.map((mutation) => ({
    operation: mutation.operation,
    fromValue: mutation.fromValue.trim(),
    toValue: mutation.toValue.trim()
  }));
}
