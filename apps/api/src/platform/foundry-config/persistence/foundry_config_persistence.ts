import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type {
  FoundryConfigDraftKind,
  FoundryConfigDraftRecord,
  FoundryConfigDraftStatus,
  FoundryConfigOntologyOverlayApprovalRecord
} from "../contracts/foundry_config_types.js";

export interface FoundryConfigDraftCursor {
  updatedAt: string;
  draftId: string;
}

export interface FoundryConfigPublishedDraftCursor {
  publishedAt: string;
  draftId: string;
  publishedVersion: string;
  recordId: string;
}

export interface FoundryConfigDraftWriteExpectation {
  updatedAt?: string;
  status?: FoundryConfigDraftStatus;
}

export interface FoundryConfigDraftListOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: string;
  status?: FoundryConfigDraftStatus;
  kind?: FoundryConfigDraftKind;
  projectId?: string;
  branchId?: string;
  resourceId?: string;
  resourceType?: string;
}

export interface FoundryConfigBranchDraftScope extends PlatformTenantScope {
  projectId: string;
  branchIds: readonly string[];
}

export interface FoundryConfigPendingOntologyDraftScope extends PlatformTenantScope {
  projectId: string;
  branchIds?: readonly string[];
}

export interface FoundryConfigPublishedDraftListOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: string;
  publishedAtTo?: string;
  kind?: FoundryConfigDraftKind;
  /** Return only drafts whose payload contains at least one of these keys. */
  payloadKeys?: string[];
  projectId?: string;
  branchId?: string;
  resourceId?: string;
  resourceType?: string;
}

export interface FoundryConfigActionPublicationLookup extends PlatformTenantScope {
  actionTypeId: string;
  projectId?: string;
}

export type FoundryConfigPublishedDraftRecord = FoundryConfigDraftRecord & {
  /** Stable published resource id, kept outside the draft body. */
  recordId: string;
};

export interface FoundryConfigOverlayApprovalCursor {
  updatedAt: string;
  approvalId: string;
}

export interface FoundryConfigOverlayApprovalListOptions extends PlatformTenantScope {
  limit?: number;
  artifactDigest?: string;
}

export interface FoundryConfigOverlayApprovalPageOptions extends FoundryConfigOverlayApprovalListOptions {
  cursor?: FoundryConfigOverlayApprovalCursor;
}

export interface FoundryConfigOverlayApprovalPage {
  approvals: FoundryConfigOntologyOverlayApprovalRecord[];
  nextCursor?: FoundryConfigOverlayApprovalCursor;
}

export interface FoundryConfigTenantWriteScope extends PlatformTenantScope {
  namespace: string;
}

export interface FoundryConfigDraftUpsertOperation extends FoundryConfigTenantWriteScope {
  kind: "foundry-config.draft.upsert";
  draft: FoundryConfigDraftRecord;
  expected?: FoundryConfigDraftWriteExpectation;
}

export interface FoundryConfigPublishedDraftUpsertOperation extends FoundryConfigTenantWriteScope {
  kind: "foundry-config.published-draft.upsert";
  recordId: string;
  draft: FoundryConfigDraftRecord;
  updatedAt: string;
  ontologyProjectionWritten?: true;
}

export interface FoundryConfigWorkspaceSetOperation extends FoundryConfigTenantWriteScope {
  kind: "foundry-config.workspace.set";
  latestPublished: Record<string, unknown>;
  updatedAt: string;
}

export interface FoundryConfigAuditAppendOperation extends FoundryConfigTenantWriteScope {
  kind: "foundry-config.audit.append";
  eventType: string;
  draftId?: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface FoundryConfigAuditEventRecord extends PlatformTenantScope {
  eventId: string;
  namespace: string;
  eventType: string;
  draftId?: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface FoundryConfigAuditEventListOptions extends PlatformTenantScope {
  draftId?: string;
  limit?: number;
}

export interface FoundryConfigOverlayApprovalUpsertOperation extends FoundryConfigTenantWriteScope {
  kind: "foundry-config.overlay-approval.upsert";
  approval: FoundryConfigOntologyOverlayApprovalRecord;
  expectedStatus?: "approved";
}

export type FoundryConfigWriteOperation =
  | FoundryConfigDraftUpsertOperation
  | FoundryConfigPublishedDraftUpsertOperation
  | FoundryConfigWorkspaceSetOperation
  | FoundryConfigAuditAppendOperation
  | FoundryConfigOverlayApprovalUpsertOperation;

export interface FoundryConfigPersistence {
  getDraft(namespace: string, draftId: string, tenant?: PlatformTenantScope): Promise<FoundryConfigDraftRecord | null>;
  listDrafts(namespace: string, options?: FoundryConfigDraftListOptions): Promise<FoundryConfigDraftRecord[]>;
  hasActiveBranchDrafts(namespace: string, scope: FoundryConfigBranchDraftScope): Promise<boolean>;
  listPendingOntologyDrafts(namespace: string, scope: FoundryConfigPendingOntologyDraftScope): Promise<FoundryConfigDraftRecord[]>;
  getPublishedDraft(namespace: string, recordId: string, tenant?: PlatformTenantScope): Promise<FoundryConfigDraftRecord | null>;
  /**
   * Read a bounded set of published records in one tenant-scoped operation.
   * Marketplace projections use this to restore metadata-only product entries
   * without issuing one database query per product.
   */
  getPublishedDraftsByRecordIds?(
    namespace: string,
    recordIds: string[],
    tenant?: PlatformTenantScope
  ): Promise<FoundryConfigPublishedDraftRecord[]>;
  listPublishedDrafts(namespace: string, options?: FoundryConfigPublishedDraftListOptions): Promise<FoundryConfigDraftRecord[]>;
  listActionTypePublications?(namespace: string, lookup: FoundryConfigActionPublicationLookup): Promise<FoundryConfigDraftRecord[]>;
  listPublishedOntologyDrafts(namespace: string, tenant?: PlatformTenantScope): Promise<FoundryConfigDraftRecord[]>;
  getWorkspaceLatestPublished(namespace: string, tenant?: PlatformTenantScope): Promise<Record<string, unknown> | undefined>;
  listAuditEvents?(namespace: string, options?: FoundryConfigAuditEventListOptions): Promise<FoundryConfigAuditEventRecord[]>;
  listOverlayApprovals(namespace: string, options?: FoundryConfigOverlayApprovalListOptions): Promise<FoundryConfigOntologyOverlayApprovalRecord[]>;
  listOverlayApprovalsPage(namespace: string, options?: FoundryConfigOverlayApprovalPageOptions): Promise<FoundryConfigOverlayApprovalPage>;
  getOverlayApproval(namespace: string, approvalId: string, tenant?: PlatformTenantScope): Promise<FoundryConfigOntologyOverlayApprovalRecord | null>;
}

export function encodeFoundryConfigDraftCursor(draft: Pick<FoundryConfigDraftRecord, "updatedAt" | "draftId">): string {
  return Buffer.from(JSON.stringify({ updatedAt: draft.updatedAt, draftId: draft.draftId }), "utf8").toString("base64url");
}

export function decodeFoundryConfigDraftCursor(cursor: string | undefined): FoundryConfigDraftCursor | null {
  if (!cursor) return null;
  try {
    if (!/^[A-Za-z0-9_-]{1,2048}$/.test(cursor)) throw new Error("invalid cursor encoding");
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Partial<FoundryConfigDraftCursor>;
    if (
      typeof parsed.updatedAt !== "string" ||
      !parsed.updatedAt.trim() ||
      typeof parsed.draftId !== "string" ||
      !parsed.draftId.trim()
    ) {
      throw new Error("invalid cursor payload");
    }
    return { updatedAt: parsed.updatedAt, draftId: parsed.draftId };
  } catch {
    throw new Error("invalid Foundry Config draft cursor");
  }
}

export function foundryConfigDraftAfterCursor(
  draft: Pick<FoundryConfigDraftRecord, "updatedAt" | "draftId">,
  cursor: FoundryConfigDraftCursor
): boolean {
  return draft.updatedAt < cursor.updatedAt || (draft.updatedAt === cursor.updatedAt && draft.draftId < cursor.draftId);
}

export function encodeFoundryConfigPublishedDraftCursor(draft: Pick<FoundryConfigDraftRecord, "publishedAt" | "updatedAt" | "draftId" | "publishedVersion"> & { recordId?: string }): string {
  return Buffer.from(JSON.stringify({
    publishedAt: draft.publishedAt ?? draft.updatedAt,
    draftId: draft.draftId,
    publishedVersion: draft.publishedVersion ?? "",
    recordId: draft.recordId ?? publishedDraftRecordIdFromDraft(draft)
  }), "utf8").toString("base64url");
}

export function decodeFoundryConfigPublishedDraftCursor(cursor: string | undefined): FoundryConfigPublishedDraftCursor | null {
  if (!cursor) return null;
  try {
    if (!/^[A-Za-z0-9_-]{1,2048}$/.test(cursor)) throw new Error("invalid cursor encoding");
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Partial<FoundryConfigPublishedDraftCursor>;
    if (
      typeof parsed.publishedAt !== "string" ||
      !parsed.publishedAt.trim() ||
      typeof parsed.draftId !== "string" ||
      !parsed.draftId.trim() ||
      typeof parsed.publishedVersion !== "string" ||
      typeof parsed.recordId !== "string" ||
      !parsed.recordId.trim()
    ) {
      throw new Error("invalid cursor payload");
    }
    return {
      publishedAt: parsed.publishedAt,
      draftId: parsed.draftId,
      publishedVersion: parsed.publishedVersion,
      recordId: parsed.recordId
    };
  } catch {
    throw new Error("invalid Foundry Config published draft cursor");
  }
}

export function foundryConfigPublishedDraftAfterCursor(
  draft: Pick<FoundryConfigDraftRecord, "publishedAt" | "updatedAt" | "draftId" | "publishedVersion"> & { recordId?: string },
  cursor: FoundryConfigPublishedDraftCursor
): boolean {
  const publishedAt = draft.publishedAt ?? draft.updatedAt;
  const publishedVersion = draft.publishedVersion ?? "";
  const recordId = draft.recordId ?? publishedDraftRecordIdFromDraft(draft);
  return publishedAt > cursor.publishedAt ||
    (publishedAt === cursor.publishedAt && draft.draftId > cursor.draftId) ||
    (publishedAt === cursor.publishedAt && draft.draftId === cursor.draftId && publishedVersion > cursor.publishedVersion) ||
    (publishedAt === cursor.publishedAt && draft.draftId === cursor.draftId && publishedVersion === cursor.publishedVersion && recordId > cursor.recordId);
}

function publishedDraftRecordIdFromDraft(draft: Pick<FoundryConfigDraftRecord, "draftId" | "publishedVersion">): string {
  return `${draft.draftId}-${draft.publishedVersion ?? "imported"}`;
}
