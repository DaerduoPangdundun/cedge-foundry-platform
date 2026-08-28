import { randomUUID } from "node:crypto";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalListQuery,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  ControlPanelApprovalsResponse
} from "#shared/control-panel";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformObjectService, PlatformOntologyService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { objectIndexProjectionRefreshJobId, objectIndexProjectionRefreshOperation } from "../../platform/objects/platform_object_index_lifecycle.js";
import { PlatformGeneratedJoinTableError } from "./platform_ontology_generated_join_table_errors.js";
import {
  generatedJoinEdgeScope,
  loadPlatformGeneratedJoinTableMaintenance,
  normalizeGeneratedJoinEdgeMutations,
  platformGeneratedJoinTableContract,
  type PlatformGeneratedJoinTableMaintenanceResponse
} from "./platform_ontology_generated_join_table_maintenance.js";
import { validateGeneratedJoinTableReferences } from "./platform_ontology_generated_join_table_references.js";

const APPROVAL_MODULE_ID = "approvals";
const APPROVAL_PAYLOAD_KIND = "generated_join_edge_candidate_v2";
export const GENERATED_JOIN_TABLE_APPROVAL_CONSUMER = "ontology.generated-join-edge.activation.v2";
const MAX_APPROVAL_PAGES = 20;

export interface GeneratedJoinTableApprovalGateway {
  approvals(query?: ControlPanelApprovalListQuery): Promise<ControlPanelApprovalsResponse>;
  getApproval?(approvalId: string): Promise<ControlPanelApprovalRecord>;
  createApproval(request: ControlPanelApprovalCreateRequest): Promise<ControlPanelApprovalResponse>;
  consumeApproval?(
    approvalId: string,
    request: {
      consumer: string;
      idempotencyKey: string;
      actor?: string;
      evidence?: Record<string, unknown>;
      expectedUpdatedAt?: string;
    }
  ): Promise<ControlPanelApprovalResponse>;
}

interface GovernanceContext {
  projects: PlatformProjectService;
  approvals: GeneratedJoinTableApprovalGateway;
  ontology?: Pick<PlatformOntologyService, "registry">;
  objects?: Pick<PlatformObjectService, "query">;
  objectAccess?: PlatformObjectSetAccessRequest;
  persistence?: PlatformPersistenceService;
  objectIndexNamespace?: string;
}

export interface GeneratedJoinTableCandidatePayload {
  kind: typeof APPROVAL_PAYLOAD_KIND;
  projectId: string;
  resourceId: string;
  linkId: string;
  candidateId: string;
  baseRevision: number;
  mutationCount: number;
  contentDigest: string;
  requestedAt: string;
}

export interface PlatformGeneratedJoinTableCandidate {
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

export interface PlatformGeneratedJoinTableCandidateListResponse {
  ok: true;
  kind: "platform_generated_join_table_candidates";
  generatedAt: string;
  projectId: string;
  resourceId: string;
  candidates: PlatformGeneratedJoinTableCandidate[];
}

export interface PlatformGeneratedJoinTableActivationResponse {
  ok: true;
  kind: "platform_generated_join_table_activation";
  generatedAt: string;
  candidate: PlatformGeneratedJoinTableCandidate;
  maintenance: PlatformGeneratedJoinTableMaintenanceResponse;
  materializationStatus: "ready" | "refresh_pending";
  warnings?: string[];
}

export async function createGeneratedJoinTableCandidate(
  context: GovernanceContext,
  projectId: string,
  resourceId: string,
  request: { baseRevision?: unknown },
  access: PlatformProjectAccessOptions
): Promise<PlatformGeneratedJoinTableCandidate> {
  const store = requiredStore(context);
  const resource = await requiredResource(context.projects, projectId, resourceId, access);
  platformGeneratedJoinTableContract(resource);
  const baseRevision = safeInteger(request.baseRevision, "baseRevision");
  const candidate = await store.createCandidate(generatedJoinEdgeScope({
    objectIndexNamespace: context.objectIndexNamespace,
    projectId,
    resourceId,
    access
  }), {
    candidateId: randomUUID(),
    baseRevision,
    createdAt: new Date().toISOString(),
    createdBy: access.actor ?? "platform"
  });
  return {
    candidateId: candidate.candidateId,
    activationStatus: "draft",
    requestedAt: candidate.createdAt,
    requestedBy: candidate.createdBy,
    baseRevision: candidate.baseRevision,
    mutationCount: candidate.mutationCount,
    contentDigest: candidate.contentDigest
  };
}

export async function appendGeneratedJoinTableCandidateMutations(
  context: GovernanceContext,
  projectId: string,
  resourceId: string,
  candidateId: string,
  request: { expectedMutationCount?: unknown; mutations?: unknown },
  access: PlatformProjectAccessOptions
): Promise<PlatformGeneratedJoinTableCandidate> {
  const store = requiredStore(context);
  const resource = await requiredResource(context.projects, projectId, resourceId, access);
  const contract = platformGeneratedJoinTableContract(resource);
  const normalized = normalizeGeneratedJoinEdgeMutations(request.mutations);
  if (normalized.issues.length) {
    throw new PlatformGeneratedJoinTableError(
      `generated join edge validation failed: ${normalized.issues.map((issue) => issue.message).join(" ")}`,
      400
    );
  }
  const upserts = normalized.mutations.filter((mutation) => mutation.operation === "upsert");
  if (upserts.length) {
    const references = await validateGeneratedJoinTableReferences({
      ontology: context.ontology,
      objects: context.objects,
      objectAccess: context.objectAccess,
      projectId,
      resourceId,
      linkId: contract.linkId,
      dataSourceId: contract.dataSourceId,
      columns: contract.columns,
      rows: upserts.map((mutation) => ({
        [contract.columns[0]]: mutation.fromValue,
        [contract.columns[1]]: mutation.toValue
      }))
    });
    if (references.validation.issues.length) {
      throw new PlatformGeneratedJoinTableError(
        `generated join edge reference validation failed: ${references.validation.issues.map((issue) => issue.message).join(" ")}`,
        400
      );
    }
  }
  const candidate = await store.appendCandidateMutations(
    generatedJoinEdgeScope({ objectIndexNamespace: context.objectIndexNamespace, projectId, resourceId, access }),
    candidateId,
    safeInteger(request.expectedMutationCount, "expectedMutationCount"),
    normalized.mutations
  );
  return {
    candidateId,
    activationStatus: "draft",
    requestedAt: candidate.createdAt,
    requestedBy: candidate.createdBy,
    baseRevision: candidate.baseRevision,
    mutationCount: candidate.mutationCount,
    contentDigest: candidate.contentDigest
  };
}

export async function requestGeneratedJoinTableCandidateApproval(
  context: GovernanceContext,
  projectId: string,
  resourceId: string,
  candidateId: string,
  request: { expectedMutationCount?: unknown; title?: unknown; summary?: unknown },
  access: PlatformProjectAccessOptions
): Promise<PlatformGeneratedJoinTableCandidate> {
  const store = requiredStore(context);
  const resource = await requiredResource(context.projects, projectId, resourceId, access);
  const contract = platformGeneratedJoinTableContract(resource);
  const requestedAt = new Date().toISOString();
  const candidate = await store.sealCandidate(
    generatedJoinEdgeScope({ objectIndexNamespace: context.objectIndexNamespace, projectId, resourceId, access }),
    candidateId,
    safeInteger(request.expectedMutationCount, "expectedMutationCount"),
    requestedAt
  );
  const payload: GeneratedJoinTableCandidatePayload = {
    kind: APPROVAL_PAYLOAD_KIND,
    projectId,
    resourceId,
    linkId: contract.linkId,
    candidateId,
    baseRevision: candidate.baseRevision,
    mutationCount: candidate.mutationCount,
    contentDigest: candidate.contentDigest,
    requestedAt
  };
  try {
    const approval = await context.approvals.createApproval({
      moduleId: APPROVAL_MODULE_ID,
      title: text(request.title) ?? `Activate ${contract.linkId} relationship mutations`,
      summary: text(request.summary) ?? `Review ${candidate.mutationCount} bounded relationship mutations before activation.`,
      requestedBy: access.actor,
      payload: payload as unknown as Record<string, unknown>
    });
    return candidateRecord(approval.approval, payload, candidate.status, candidate.activatedRevision);
  } catch (error) {
    await store.discardCandidate(
      generatedJoinEdgeScope({ objectIndexNamespace: context.objectIndexNamespace, projectId, resourceId, access }),
      candidateId
    );
    throw error;
  }
}

export async function listGeneratedJoinTableCandidates(
  context: GovernanceContext,
  projectId: string,
  resourceId: string,
  access: PlatformProjectAccessOptions
): Promise<PlatformGeneratedJoinTableCandidateListResponse> {
  const store = requiredStore(context);
  await requiredResource(context.projects, projectId, resourceId, access);
  const scope = generatedJoinEdgeScope({ objectIndexNamespace: context.objectIndexNamespace, projectId, resourceId, access });
  const approvals = await listCandidateApprovals(context.approvals);
  const candidates = await Promise.all(approvals.map(async (approval) => {
    const payload = generatedJoinTableCandidatePayload(approval);
    if (!payload || payload.projectId !== projectId || payload.resourceId !== resourceId) return null;
    const stored = await store.getCandidate(scope, payload.candidateId);
    return stored ? candidateRecord(approval, payload, stored.status, stored.activatedRevision) : null;
  }));
  return {
    ok: true,
    kind: "platform_generated_join_table_candidates",
    generatedAt: new Date().toISOString(),
    projectId,
    resourceId,
    candidates: candidates.filter((candidate): candidate is PlatformGeneratedJoinTableCandidate => Boolean(candidate))
      .sort((left, right) => right.requestedAt.localeCompare(left.requestedAt))
  };
}

export async function activateGeneratedJoinTableCandidate(
  context: GovernanceContext,
  projectId: string,
  resourceId: string,
  approvalId: string,
  access: PlatformProjectAccessOptions
): Promise<PlatformGeneratedJoinTableActivationResponse> {
  const store = requiredStore(context);
  const approval = await readGeneratedJoinTableApproval(context.approvals, approvalId);
  const payload = approval ? generatedJoinTableCandidatePayload(approval) : null;
  if (!approval || !payload || payload.projectId !== projectId || payload.resourceId !== resourceId) {
    throw new PlatformGeneratedJoinTableError("generated join edge candidate approval not found", 404);
  }
  if (approval.status !== "approved") throw new PlatformGeneratedJoinTableError(`generated join edge candidate approval is ${approval.status}`, 409);
  if (approval.consumption && approval.consumption.consumer !== GENERATED_JOIN_TABLE_APPROVAL_CONSUMER) {
    throw new PlatformGeneratedJoinTableError("candidate approval was consumed by another operation", 409);
  }
  const scope = generatedJoinEdgeScope({ objectIndexNamespace: context.objectIndexNamespace, projectId, resourceId, access });
  const activatedAt = new Date().toISOString();
  const activation = await store.activateCandidate(scope, payload.candidateId, {
    activatedAt,
    activatedBy: access.actor ?? "platform"
  });
  const activatedRevision = activation.candidate.activatedRevision ?? activation.head.revision;
  const activationId = `${payload.candidateId}:${activatedRevision}`;
  const evidence = {
    candidateId: payload.candidateId,
    baseRevision: payload.baseRevision,
    mutationCount: payload.mutationCount,
    contentDigest: payload.contentDigest,
    activatedRevision,
    inserted: activation.inserted,
    deleted: activation.deleted
  };
  if (!approval.consumption && context.approvals.consumeApproval) {
    await context.approvals.consumeApproval(approvalId, {
      consumer: GENERATED_JOIN_TABLE_APPROVAL_CONSUMER,
      idempotencyKey: activationId,
      actor: access.actor,
      expectedUpdatedAt: approval.updatedAt,
      evidence
    });
  }
  const warnings: string[] = [];
  try {
    await enqueueObjectIndexRefresh(context, projectId, resourceId, approvalId, activationId, access);
  } catch (error) {
    warnings.push(`Object Index refresh remains pending: ${error instanceof Error ? error.message : String(error)}`);
  }
  const maintenance = await loadPlatformGeneratedJoinTableMaintenance({
    ...context,
    projectId,
    resourceId,
    access
  });
  return {
    ok: true,
    kind: "platform_generated_join_table_activation",
    generatedAt: activatedAt,
    candidate: candidateRecord(approval, payload, "activated", activatedRevision),
    maintenance,
    materializationStatus: warnings.length ? "refresh_pending" : "ready",
    ...(warnings.length ? { warnings } : {})
  };
}

async function enqueueObjectIndexRefresh(
  context: GovernanceContext,
  projectId: string,
  resourceId: string,
  approvalId: string,
  activationId: string,
  access: PlatformProjectAccessOptions
): Promise<void> {
  if (!context.persistence || !context.objectIndexNamespace) throw new Error("Object Index persistence is unavailable");
  const tenant = {
    ...(access.organizationId ? { organizationId: access.organizationId } : {}),
    ...(access.spaceId ? { spaceId: access.spaceId } : {})
  };
  const jobId = objectIndexProjectionRefreshJobId(activationId);
  const existing = await context.persistence.materializations?.getMaterializationJob(context.objectIndexNamespace, jobId, tenant);
  if (existing && ["queued", "running", "succeeded"].includes(existing.status)) return;
  const latestSnapshot = await context.persistence.objectIndex?.getLatestSnapshot(context.objectIndexNamespace, tenant);
  if (!latestSnapshot) throw new Error("a current Object Index snapshot is required");
  const requestedAt = new Date().toISOString();
  await context.persistence.writeBatch([objectIndexProjectionRefreshOperation({
    refreshId: activationId,
    namespace: context.objectIndexNamespace,
    tenant,
    projectId,
    expectedSnapshotId: latestSnapshot.snapshotId,
    approvalId,
    requestedAt,
    createdBy: access.actor ?? "platform",
    reason: "generated-join-edge-activation",
    diagnostics: [`projectId=${projectId}`, `resourceId=${resourceId}`, `activationId=${activationId}`]
  })]);
}

async function listCandidateApprovals(approvals: GeneratedJoinTableApprovalGateway): Promise<ControlPanelApprovalRecord[]> {
  const records: ControlPanelApprovalRecord[] = [];
  let cursor: ControlPanelApprovalListQuery["cursor"];
  for (let page = 0; page < MAX_APPROVAL_PAGES; page += 1) {
    const response = await approvals.approvals({ moduleId: APPROVAL_MODULE_ID, limit: 100, ...(cursor ? { cursor } : {}) });
    records.push(...response.items.filter((approval) => Boolean(generatedJoinTableCandidatePayload(approval))));
    if (!response.page.nextCursor) return records;
    cursor = response.page.nextCursor;
  }
  throw new PlatformGeneratedJoinTableError("candidate approval pagination exceeded", 503);
}

export async function readGeneratedJoinTableApproval(
  approvals: GeneratedJoinTableApprovalGateway,
  approvalId: string
): Promise<ControlPanelApprovalRecord | null> {
  if (approvals.getApproval) {
    try { return await approvals.getApproval(approvalId); } catch { return null; }
  }
  return (await listCandidateApprovals(approvals)).find((approval) => approval.approvalId === approvalId) ?? null;
}

function candidateRecord(
  approval: ControlPanelApprovalRecord,
  payload: GeneratedJoinTableCandidatePayload,
  storedStatus: "draft" | "pending" | "activated" | "discarded",
  activatedRevision?: number
): PlatformGeneratedJoinTableCandidate {
  const consumed = approval.consumption?.consumer === GENERATED_JOIN_TABLE_APPROVAL_CONSUMER;
  const activationStatus = storedStatus === "activated"
    ? "activated"
    : consumed
      ? "superseded"
      : storedStatus === "discarded"
        ? "conflict"
        : approval.status === "rejected"
          ? "rejected"
          : approval.status === "approved" ? "ready" : "awaiting_review";
  return {
    candidateId: payload.candidateId,
    approvalId: approval.approvalId,
    approvalStatus: approval.status,
    activationStatus,
    requestedAt: payload.requestedAt,
    ...(approval.requestedBy ? { requestedBy: approval.requestedBy } : {}),
    ...(approval.reviewedAt ? { reviewedAt: approval.reviewedAt } : {}),
    ...(approval.reviewedBy ? { reviewedBy: approval.reviewedBy } : {}),
    baseRevision: payload.baseRevision,
    mutationCount: payload.mutationCount,
    contentDigest: payload.contentDigest,
    ...(activatedRevision === undefined ? {} : { activatedRevision }),
    ...(storedStatus === "activated" && approval.consumption?.consumedAt ? { activatedAt: approval.consumption.consumedAt } : {}),
    ...(storedStatus === "activated" && approval.consumption?.consumedBy ? { activatedBy: approval.consumption.consumedBy } : {})
  };
}

export function generatedJoinTableCandidatePayload(approval: ControlPanelApprovalRecord): GeneratedJoinTableCandidatePayload | null {
  const payload = approval.payload;
  if (!payload || payload.kind !== APPROVAL_PAYLOAD_KIND) return null;
  const projectId = text(payload.projectId);
  const resourceId = text(payload.resourceId);
  const linkId = text(payload.linkId);
  const candidateId = text(payload.candidateId);
  const requestedAt = text(payload.requestedAt);
  const contentDigest = text(payload.contentDigest);
  if (!projectId || !resourceId || !linkId || !candidateId || !requestedAt || !contentDigest || !/^[a-f0-9]{64}$/u.test(contentDigest)) return null;
  if (!isSafeNonNegativeInteger(payload.baseRevision) || !isSafeNonNegativeInteger(payload.mutationCount)) return null;
  return {
    kind: APPROVAL_PAYLOAD_KIND,
    projectId,
    resourceId,
    linkId,
    candidateId,
    baseRevision: payload.baseRevision,
    mutationCount: payload.mutationCount,
    contentDigest,
    requestedAt
  };
}

function requiredStore(context: GovernanceContext) {
  const store = context.persistence?.ontologyGeneratedJoinEdges;
  if (!store || !context.objectIndexNamespace) throw new PlatformGeneratedJoinTableError("generated join edge persistence is unavailable", 503);
  return store;
}

async function requiredResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  access: PlatformProjectAccessOptions
) {
  if (!projects.getResource) throw new PlatformGeneratedJoinTableError("project resource reads are unavailable", 503);
  return (await projects.getResource(projectId, resourceId, access)).resource;
}

function safeInteger(value: unknown, name: string): number {
  if (!isSafeNonNegativeInteger(value)) throw new PlatformGeneratedJoinTableError(`${name} must be a non-negative safe integer`, 400);
  return value;
}

function isSafeNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
