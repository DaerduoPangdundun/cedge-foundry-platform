import { randomUUID } from "node:crypto";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalListQuery,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  ControlPanelApprovalsResponse
} from "#shared/control-panel";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformControlPanelService } from "../../control_panel/platform_control_panel_contract.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformObjectService, PlatformOntologyService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { objectIndexProjectionRefreshJobId, objectIndexProjectionRefreshOperation } from "../../platform/objects/index/platform_object_index_lifecycle.js";
import type {
  PlatformGeneratedJoinEdgeActivationInput,
  PlatformGeneratedJoinEdgeCandidate,
  PlatformGeneratedJoinEdgeScope
} from "../storage/platform_ontology_generated_join_edge_persistence.js";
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
  planApprovalConsumption?: PlatformControlPanelService["planApprovalConsumption"];
}

interface GovernanceContext {
  projects: PlatformProjectService;
  approvals: GeneratedJoinTableApprovalGateway;
  ontology?: Pick<PlatformOntologyService, "registry" | "readRegistry">;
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
    return candidateRecord(approval.approval, payload, candidate);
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
    return stored ? candidateRecord(approval, payload, stored) : null;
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
  const resource = await requiredResource(context.projects, projectId, resourceId, access);
  const contract = platformGeneratedJoinTableContract(resource);
  const approval = await readGeneratedJoinTableApproval(context.approvals, approvalId);
  const payload = approval ? generatedJoinTableCandidatePayload(approval) : null;
  if (!approval || !payload || payload.projectId !== projectId || payload.resourceId !== resourceId) {
    throw new PlatformGeneratedJoinTableError("generated join edge candidate approval not found", 404);
  }
  if (approval.status !== "approved") throw new PlatformGeneratedJoinTableError(`generated join edge candidate approval is ${approval.status}`, 409);
  const scope = generatedJoinEdgeScope({ objectIndexNamespace: context.objectIndexNamespace, projectId, resourceId, access });
  const stored = await store.getCandidate(scope, payload.candidateId);
  if (!stored) throw new PlatformGeneratedJoinTableError("generated join edge candidate not found", 404);
  if (contract.linkId !== payload.linkId || stored.baseRevision !== payload.baseRevision ||
      stored.mutationCount !== payload.mutationCount || stored.contentDigest !== payload.contentDigest ||
      (stored.status !== "pending" && stored.status !== "activated")) {
    throw new PlatformGeneratedJoinTableError("approval no longer matches the sealed generated join edge candidate", 409);
  }
  const activatedRevision = stored.activatedRevision ?? stored.baseRevision + 1;
  const activationId = `${payload.candidateId}:${activatedRevision}`;
  if (approval.consumption && (approval.consumption.consumer !== GENERATED_JOIN_TABLE_APPROVAL_CONSUMER ||
      approval.consumption.idempotencyKey !== activationId)) {
    throw new PlatformGeneratedJoinTableError("candidate approval was consumed by another operation", 409);
  }
  const activatedAt = new Date().toISOString();
  const actor = access.actor ?? "platform";
  const approvalOperations = approval.consumption ? undefined : await planActivationApproval(
    context.approvals, approval, payload, activationId, activatedRevision, actor
  );
  const refreshOperation = await planObjectIndexRefresh(context, scope, approvalId, activationId, activatedAt, actor);
  const activation = await store.activateCandidate(scope, payload.candidateId, {
    activatedAt,
    activatedBy: actor,
    commitOperations: (receipt) => [
      ...(approvalOperations?.(receipt) ?? []),
      ...(refreshOperation ? [refreshOperation] : [])
    ]
  });
  const maintenance = await loadPlatformGeneratedJoinTableMaintenance({
    ...context,
    projectId,
    resourceId,
    access
  });
  const refreshJob = await context.persistence?.materializations
    ?.getMaterializationJob(scope.namespace, objectIndexProjectionRefreshJobId(activationId), scope)
    .catch(() => null);
  return {
    ok: true,
    kind: "platform_generated_join_table_activation",
    generatedAt: activatedAt,
    candidate: candidateRecord(approval, payload, activation.candidate),
    maintenance,
    materializationStatus: refreshJob?.status === "succeeded" ? "ready" : "refresh_pending"
  };
}

async function planActivationApproval(
  approvals: GeneratedJoinTableApprovalGateway,
  approval: ControlPanelApprovalRecord,
  payload: GeneratedJoinTableCandidatePayload,
  activationId: string,
  activatedRevision: number,
  actor: string
): Promise<NonNullable<PlatformGeneratedJoinEdgeActivationInput["commitOperations"]>> {
  if (!approvals.planApprovalConsumption) {
    throw new PlatformGeneratedJoinTableError("generated join edge approval transaction composition is unavailable", 503);
  }
  const plan = await approvals.planApprovalConsumption(approval.approvalId, {
    consumer: GENERATED_JOIN_TABLE_APPROVAL_CONSUMER,
    idempotencyKey: activationId,
    actor,
    expectedUpdatedAt: approval.updatedAt,
    evidence: {
      candidateId: payload.candidateId,
      baseRevision: payload.baseRevision,
      mutationCount: payload.mutationCount,
      contentDigest: payload.contentDigest,
      activatedRevision
    }
  });
  return ({ inserted, deleted }) => plan.operations.map((operation) => {
    if (operation.kind === "event.append") return operation;
    if (operation.kind !== "control-panel-approval.upsert" || !operation.approval.consumption) {
      throw new PlatformGeneratedJoinTableError("invalid generated join edge approval transaction operation", 500);
    }
    return {
      ...operation,
      approval: {
        ...operation.approval,
        consumption: {
          ...operation.approval.consumption,
          evidence: { ...operation.approval.consumption.evidence, inserted, deleted }
        }
      }
    };
  });
}

async function planObjectIndexRefresh(
  context: GovernanceContext,
  scope: PlatformGeneratedJoinEdgeScope,
  approvalId: string,
  activationId: string,
  requestedAt: string,
  actor: string
) {
  const { namespace, projectId, resourceId, organizationId, spaceId } = scope;
  const tenant = { organizationId, spaceId };
  const jobId = objectIndexProjectionRefreshJobId(activationId);
  const existing = await context.persistence?.materializations?.getMaterializationJob(namespace, jobId, tenant);
  if (existing && ["queued", "running", "succeeded"].includes(existing.status)) return;
  const latestSnapshot = await context.persistence?.objectIndex?.getLatestSnapshot(namespace, tenant);
  return {
    ...objectIndexProjectionRefreshOperation({
      refreshId: activationId,
      namespace,
      tenant,
      projectId,
      expectedSnapshotId: latestSnapshot?.snapshotId ?? null,
      approvalId,
      requestedAt,
      createdBy: actor,
      reason: "generated-join-edge-activation",
      diagnostics: [`projectId=${projectId}`, `resourceId=${resourceId}`, `activationId=${activationId}`]
    }),
    enqueueIfNeeded: true as const
  };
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
  stored: PlatformGeneratedJoinEdgeCandidate
): PlatformGeneratedJoinTableCandidate {
  const consumed = approval.consumption?.consumer === GENERATED_JOIN_TABLE_APPROVAL_CONSUMER;
  const activationStatus = stored.status === "activated"
    ? "activated"
    : consumed
      ? "superseded"
      : stored.status === "discarded"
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
    ...(stored.activatedRevision === undefined ? {} : { activatedRevision: stored.activatedRevision }),
    ...(stored.activatedAt ? { activatedAt: stored.activatedAt } : {}),
    ...(stored.activatedBy ? { activatedBy: stored.activatedBy } : {})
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
