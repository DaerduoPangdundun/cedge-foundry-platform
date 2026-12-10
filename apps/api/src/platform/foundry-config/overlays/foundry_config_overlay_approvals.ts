import { randomUUID } from "node:crypto";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { foundryConfigApprovalPolicyDefaults } from "../../../core/runtime/runtime_env.js";
import type { FoundryConfigOverlayApprovalCursor, FoundryConfigOverlayApprovalListOptions, FoundryConfigOverlayApprovalUpsertOperation } from "../persistence/foundry_config_persistence.js";
import type {
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigOntologyOverlayArtifactEvaluation,
  FoundryConfigOntologyOverlayImportPreview,
  FoundryConfigOntologyOverlayImportRequest
} from "../contracts/foundry_config_types.js";

class FoundryConfigOverlayApprovalError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function configPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function assertApprovalId(approvalId: string): void {
  if (!/^[a-zA-Z0-9-]+$/.test(approvalId)) {
    throw new FoundryConfigOverlayApprovalError("invalid ontology overlay approval id", 400);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
}

function numberValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function isoString(value: unknown): string | undefined {
  const raw = stringValue(value);
  if (!raw) return undefined;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

function effectiveApprovalPolicyBody(request: FoundryConfigOntologyOverlayImportRequest | unknown): Record<string, unknown> {
  const body = { ...(isRecord(request) ? request : {}) };
  const defaults = foundryConfigApprovalPolicyDefaults();
  if (defaults.requireApproval) body.requireApproval = true;
  if (defaults.requireChangeTicket) body.requireChangeTicket = true;
  if (defaults.requireSeparateImporter) body.requireSeparateImporter = true;
  if (
    defaults.approvalTtlSeconds &&
    body.approvalTtlSeconds === undefined &&
    !stringValue(body.approvalExpiresAt) &&
    !stringValue(body.expiresAt)
  ) {
    body.approvalTtlSeconds = defaults.approvalTtlSeconds;
  }
  if (defaults.sourceRuntimeId && !stringValue(body.sourceRuntimeId)) {
    body.sourceRuntimeId = defaults.sourceRuntimeId;
  }
  if (defaults.targetRuntimeId && !stringValue(body.targetRuntimeId)) {
    body.targetRuntimeId = defaults.targetRuntimeId;
  }
  if (defaults.environment && !stringValue(body.environment)) {
    body.environment = defaults.environment;
  }
  return body;
}

function validateApprovalPolicyBinding(
  approval: FoundryConfigOntologyOverlayApprovalRecord,
  body: Record<string, unknown>,
  key: "sourceRuntimeId" | "targetRuntimeId" | "environment",
  label: string,
  errors: string[]
): void {
  const approvedValue = approval.policy?.[key];
  const requestValue = stringValue(body[key]);
  if (requestValue && !approvedValue) {
    errors.push(`ontology overlay approval is missing ${label} policy`);
    return;
  }
  if (!approvedValue) return;
  if (!requestValue) {
    errors.push(`ontology overlay import request must include ${label}`);
    return;
  }
  if (approvedValue !== requestValue) {
    errors.push(`ontology overlay approval ${label} does not match the import request`);
  }
}

function requireFoundryConfigOverlayApprovalPersistence(
  persistence?: PlatformPersistenceService
): PlatformPersistenceService & { foundryConfig: NonNullable<PlatformPersistenceService["foundryConfig"]> } {
  if (!persistence?.foundryConfig) {
    throw new FoundryConfigOverlayApprovalError("PostgreSQL persistence is required for Foundry Config overlay approvals", 503);
  }
  return persistence as PlatformPersistenceService & { foundryConfig: NonNullable<PlatformPersistenceService["foundryConfig"]> };
}

export async function writeFoundryConfigOntologyOverlayApproval(
  _appRoot: string,
  approval: FoundryConfigOntologyOverlayApprovalRecord,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<void> {
  const persistenceService = requireFoundryConfigOverlayApprovalPersistence(persistence);
  await persistenceService.writeBatch([foundryConfigOntologyOverlayApprovalOperation(approval, storage)]);
}

export function foundryConfigOntologyOverlayApprovalOperation(
  approval: FoundryConfigOntologyOverlayApprovalRecord,
  storage: PlatformStorageOptions = {},
  tenant: PlatformTenantScope = {}
): FoundryConfigOverlayApprovalUpsertOperation {
  return {
    kind: "foundry-config.overlay-approval.upsert",
    namespace: configPersistenceNamespace(storage),
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
    ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {}),
    approval
  };
}

export async function listFoundryConfigOntologyOverlayApprovals(
  _appRoot: string,
  options: FoundryConfigOverlayApprovalListOptions = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<FoundryConfigOntologyOverlayApprovalRecord[]> {
  const persistenceService = requireFoundryConfigOverlayApprovalPersistence(persistence);
  return await persistenceService.foundryConfig.listOverlayApprovals(configPersistenceNamespace(storage), {
    limit: options.limit ?? 20,
    ...(options.artifactDigest ? { artifactDigest: options.artifactDigest } : {}),
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {})
  });
}

async function findLatestMatchingFoundryConfigOntologyOverlayApproval(
  _appRoot: string,
  artifact: FoundryConfigOntologyOverlayArtifactEvaluation,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryConfigOntologyOverlayApprovalRecord | undefined> {
  const persistenceService = requireFoundryConfigOverlayApprovalPersistence(persistence);
  let cursor: FoundryConfigOverlayApprovalCursor | undefined;
  const seenCursors = new Set<string>();
  do {
    const page = await persistenceService.foundryConfig.listOverlayApprovalsPage(configPersistenceNamespace(storage), {
      limit: 100,
      ...tenant,
      artifactDigest: artifact.digest,
      ...(cursor ? { cursor } : {})
    });
    const matching = page.approvals.find((record) =>
      record.status === "approved" &&
      record.artifact.digest === artifact.digest &&
      record.artifact.artifactId === artifact.artifactId
    );
    if (matching) return matching;

    const nextCursor = page.nextCursor;
    const cursorKey = nextCursor ? `${nextCursor.updatedAt}\0${nextCursor.approvalId}` : undefined;
    if (!nextCursor) {
      cursor = undefined;
    } else if (!cursorKey || seenCursors.has(cursorKey)) {
      throw new Error("Foundry Config overlay approval pagination cursor did not advance");
    } else {
      seenCursors.add(cursorKey);
      cursor = nextCursor;
    }
  } while (cursor);

  return undefined;
}

async function getFoundryConfigOntologyOverlayApproval(
  _appRoot: string,
  approvalId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryConfigOntologyOverlayApprovalRecord | null> {
  assertApprovalId(approvalId);
  const persistenceService = requireFoundryConfigOverlayApprovalPersistence(persistence);
  return await persistenceService.foundryConfig.getOverlayApproval(configPersistenceNamespace(storage), approvalId, tenant);
}

function approvalExpiresAtFromRequest(
  body: Record<string, unknown>,
  approvedAt: string
): string | undefined {
  const explicit = isoString(body.approvalExpiresAt) ?? isoString(body.expiresAt);
  if (explicit) return explicit;
  const ttlSeconds = numberValue(body.approvalTtlSeconds);
  if (!ttlSeconds || ttlSeconds <= 0) return undefined;
  return new Date(new Date(approvedAt).getTime() + ttlSeconds * 1000).toISOString();
}

function approvalPolicyFromRequest(body: Record<string, unknown>): FoundryConfigOntologyOverlayApprovalRecord["policy"] {
  return {
    requireSignature: true,
    ...(body.requireChangeTicket === true ? { requireChangeTicket: true } : {}),
    ...(body.requireSeparateImporter === true ? { requireSeparateImporter: true } : {}),
    ...(stringValue(body.sourceRuntimeId) ? { sourceRuntimeId: stringValue(body.sourceRuntimeId) } : {}),
    ...(stringValue(body.targetRuntimeId) ? { targetRuntimeId: stringValue(body.targetRuntimeId) } : {}),
    ...(stringValue(body.environment) ? { environment: stringValue(body.environment) } : {})
  };
}

export function validateFoundryConfigOntologyOverlayApprovalPolicyRequest(
  request: FoundryConfigOntologyOverlayImportRequest | unknown
): { errors: string[]; warnings: string[] } {
  const body = effectiveApprovalPolicyBody(request);
  const defaults = foundryConfigApprovalPolicyDefaults();
  const errors: string[] = [];
  const warnings: string[] = [];
  const explicitExpiresAt = stringValue(body.approvalExpiresAt) || stringValue(body.expiresAt);
  const ttlSeconds = numberValue(body.approvalTtlSeconds);

  if (body.requireChangeTicket === true && !stringValue(body.changeTicket)) {
    errors.push("ontology overlay approval policy requires a change ticket");
  }
  if (explicitExpiresAt) {
    const parsed = isoString(explicitExpiresAt);
    if (!parsed) {
      errors.push("ontology overlay approval expiration must be an ISO date");
    } else if (new Date(parsed).getTime() <= Date.now()) {
      errors.push("ontology overlay approval expiration must be in the future");
    }
  }
  if (body.approvalTtlSeconds !== undefined && (!ttlSeconds || ttlSeconds <= 0)) {
    errors.push("ontology overlay approval TTL must be a positive number of seconds");
  }
  if (defaults.requireRuntimeBinding) {
    if (!stringValue(body.sourceRuntimeId)) {
      errors.push("ontology overlay approval policy requires a source runtime id");
    }
    if (!stringValue(body.targetRuntimeId)) {
      errors.push("ontology overlay approval policy requires a target runtime id");
    }
    if (!stringValue(body.environment)) {
      errors.push("ontology overlay approval policy requires an environment");
    }
  }
  if (body.requireSeparateImporter === true && !stringValue(body.approvedBy)) {
    warnings.push("approval requires a verified reviewer before importer separation can be enforced");
  }

  return {
    errors: uniqueStrings(errors),
    warnings: uniqueStrings(warnings)
  };
}

export function createFoundryConfigOntologyOverlayApprovalRecord(
  preview: FoundryConfigOntologyOverlayImportPreview,
  request: FoundryConfigOntologyOverlayImportRequest | unknown,
  approvedAt: string,
  approvedBy: string
): FoundryConfigOntologyOverlayApprovalRecord {
  const body = effectiveApprovalPolicyBody(request);
  const expiresAt = approvalExpiresAtFromRequest(body, approvedAt);
  return {
    approvalId: randomUUID(),
    kind: "foundry_config_ontology_overlay_approval",
    status: "approved",
    createdAt: approvedAt,
    updatedAt: approvedAt,
    approvedAt,
    approvedBy,
    ...(expiresAt ? { expiresAt } : {}),
    ...(stringValue(body.changeTicket) ? { changeTicket: stringValue(body.changeTicket) } : {}),
    notes: stringArray(body.notes),
    artifact: preview.artifact,
    policy: approvalPolicyFromRequest(body),
    preview: {
      generatedAt: preview.generatedAt,
      ...(preview.targetOntology ? { targetOntology: preview.targetOntology } : {}),
      overlays: preview.overlays,
      promoted: preview.promoted,
      diff: preview.diff.summary,
      warnings: preview.warnings
    }
  };
}

export async function resolveFoundryConfigOntologyOverlayImportApproval(
  appRoot: string,
  request: FoundryConfigOntologyOverlayImportRequest | unknown,
  artifact: FoundryConfigOntologyOverlayArtifactEvaluation,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  importedBy?: string,
  tenant: PlatformTenantScope = {}
): Promise<{
  approval?: FoundryConfigOntologyOverlayApprovalRecord;
  errors: string[];
  warnings: string[];
}> {
  const body = effectiveApprovalPolicyBody(request);
  const approvalId = stringValue(body.approvalId);
  const requireApproval = body.requireApproval === true;
  if (!approvalId && !requireApproval) {
    return { errors: [], warnings: [] };
  }

  const approval = approvalId
    ? await getFoundryConfigOntologyOverlayApproval(appRoot, approvalId, storage, persistence, tenant)
    : await findLatestMatchingFoundryConfigOntologyOverlayApproval(appRoot, artifact, storage, persistence, tenant);
  const errors: string[] = [];
  const warnings: string[] = [];
  const defaults = foundryConfigApprovalPolicyDefaults();

  if (!approval) {
    errors.push(approvalId
      ? `ontology overlay approval ${approvalId} was not found`
      : "ontology overlay import requires a persisted approval record");
    return { errors, warnings };
  }
  if (approval.status !== "approved") {
    errors.push(`ontology overlay approval ${approval.approvalId} is ${approval.status}`);
  }
  if (approval.artifact.digest !== artifact.digest || approval.artifact.artifactId !== artifact.artifactId) {
    errors.push("ontology overlay approval does not match the bundle artifact digest");
  }
  if (!approval.artifact.digestVerified || !approval.artifact.signatureVerified) {
    errors.push("ontology overlay approval was not created from a verified signed artifact");
  }
  if (approval.expiresAt && new Date(approval.expiresAt).getTime() <= Date.now()) {
    errors.push(`ontology overlay approval ${approval.approvalId} expired at ${approval.expiresAt}`);
  }
  if ((body.requireChangeTicket === true || approval.policy?.requireChangeTicket === true) && !approval.changeTicket) {
    errors.push("ontology overlay approval requires a change ticket");
  }
  if ((body.requireSeparateImporter === true || approval.policy?.requireSeparateImporter === true) && importedBy && approval.approvedBy === importedBy) {
    errors.push("ontology overlay approval importer must be different from the approver");
  }
  if (body.approvalTtlSeconds !== undefined && !approval.expiresAt) {
    errors.push("ontology overlay approval requires an expiration");
  }
  if (defaults.requireRuntimeBinding) {
    if (!stringValue(body.sourceRuntimeId)) errors.push("ontology overlay import policy requires a source runtime id");
    if (!stringValue(body.targetRuntimeId)) errors.push("ontology overlay import policy requires a target runtime id");
    if (!stringValue(body.environment)) errors.push("ontology overlay import policy requires an environment");
  }
  validateApprovalPolicyBinding(approval, body, "sourceRuntimeId", "source runtime", errors);
  validateApprovalPolicyBinding(approval, body, "targetRuntimeId", "target runtime", errors);
  validateApprovalPolicyBinding(approval, body, "environment", "environment", errors);
  if (!approvalId) {
    warnings.push(`using latest matching ontology overlay approval ${approval.approvalId}`);
  }
  return {
    approval,
    errors: uniqueStrings(errors),
    warnings: uniqueStrings(warnings)
  };
}
