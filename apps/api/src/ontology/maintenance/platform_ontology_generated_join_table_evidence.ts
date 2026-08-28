import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  GENERATED_JOIN_TABLE_APPROVAL_CONSUMER,
  generatedJoinTableCandidatePayload,
  readGeneratedJoinTableApproval,
  type GeneratedJoinTableApprovalGateway
} from "./platform_ontology_generated_join_table_approval.js";
import { PlatformGeneratedJoinTableError } from "./platform_ontology_generated_join_table_errors.js";
import { generatedJoinEdgeScope } from "./platform_ontology_generated_join_table_maintenance.js";

export interface PlatformGeneratedJoinTableActivationEvidenceResponse {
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

export async function loadGeneratedJoinTableActivationEvidence(
  context: {
    projects: PlatformProjectService;
    approvals: GeneratedJoinTableApprovalGateway;
    persistence?: PlatformPersistenceService;
    objectIndexNamespace?: string;
  },
  projectId: string,
  resourceId: string,
  approvalId: string,
  access: PlatformProjectAccessOptions
): Promise<PlatformGeneratedJoinTableActivationEvidenceResponse> {
  if (!context.projects.getResource || !context.persistence?.ontologyGeneratedJoinEdges || !context.objectIndexNamespace) {
    throw new PlatformGeneratedJoinTableError("generated join edge evidence persistence is unavailable", 503);
  }
  await context.projects.getResource(projectId, resourceId, access);
  const approval = await readGeneratedJoinTableApproval(context.approvals, approvalId);
  const payload = approval ? generatedJoinTableCandidatePayload(approval) : null;
  if (!approval || !payload || payload.projectId !== projectId || payload.resourceId !== resourceId) {
    throw new PlatformGeneratedJoinTableError("generated join edge candidate approval not found", 404);
  }
  const scope = generatedJoinEdgeScope({ objectIndexNamespace: context.objectIndexNamespace, projectId, resourceId, access });
  const [candidate, head] = await Promise.all([
    context.persistence.ontologyGeneratedJoinEdges.getCandidate(scope, payload.candidateId),
    context.persistence.ontologyGeneratedJoinEdges.getHead(scope)
  ]);
  const evidence = record(approval.consumption?.evidence);
  const consumed = approval.consumption?.consumer === GENERATED_JOIN_TABLE_APPROVAL_CONSUMER;
  const activated = candidate?.status === "activated" && candidate.activatedRevision !== undefined;
  const evidenceMatches = evidence?.candidateId === payload.candidateId
    && evidence?.baseRevision === payload.baseRevision
    && evidence?.mutationCount === payload.mutationCount
    && evidence?.contentDigest === payload.contentDigest
    && evidence?.activatedRevision === candidate?.activatedRevision;
  const current = Boolean(activated && candidate?.activatedRevision === head.revision);
  const checks = [
    check("candidate.present", Boolean(candidate), "The sealed relational candidate is present."),
    check("candidate.immutable", Boolean(candidate && candidate.status !== "draft"), "The candidate mutation set is sealed."),
    check("approval.approved", approval.status === "approved", "The governance decision is approved."),
    check("approval.consumed", consumed, "The approval is consumed by the v2 activation boundary."),
    check("activation.evidence", Boolean(evidenceMatches), "Consumption evidence binds candidate, base revision, mutation count and activated revision."),
    check("activation.head", Boolean(activated), "The candidate records an activated edge-store revision.")
  ];
  const invalid = checks.some((entry) => entry.status === "failed");
  return {
    ok: true,
    kind: "platform_generated_join_table_activation_evidence",
    generatedAt: new Date().toISOString(),
    projectId,
    resourceId,
    linkId: payload.linkId,
    status: invalid ? "invalid" : current ? "verified" : "superseded",
    current,
    approval: {
      approvalId,
      status: approval.status,
      ...(approval.consumption?.consumedAt ? { consumedAt: approval.consumption.consumedAt } : {}),
      ...(approval.consumption?.consumedBy ? { consumedBy: approval.consumption.consumedBy } : {})
    },
    candidate: {
      candidateId: payload.candidateId,
      baseRevision: payload.baseRevision,
      mutationCount: payload.mutationCount,
      contentDigest: payload.contentDigest,
      ...(candidate?.activatedRevision === undefined ? {} : { activatedRevision: candidate.activatedRevision })
    },
    activation: {
      ...(approval.consumption?.idempotencyKey ? { id: approval.consumption.idempotencyKey } : {}),
      ...(candidate?.activatedRevision === undefined ? {} : { revision: candidate.activatedRevision }),
      ...(candidate?.activatedAt ? { activatedAt: candidate.activatedAt } : {}),
      ...(candidate?.activatedBy ? { activatedBy: candidate.activatedBy } : {})
    },
    checks
  };
}

function check(code: string, passed: boolean, message: string) {
  return { code, status: passed ? "passed" as const : "failed" as const, message };
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
