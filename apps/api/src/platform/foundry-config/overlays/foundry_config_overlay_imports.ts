import { randomUUID } from "node:crypto";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { foundryConfigApprovalPolicyDefaults } from "../../../core/runtime/runtime_env.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { foundryConfigContextTenant } from "../access/foundry_config_tenant.js";
import {
  applyPlatformOntologyPromotionDraft,
  createPlatformOntologyPromotionPromoted,
  validateOntologyDefinitions,
  type PlatformOntologyDefinitions,
  type PlatformOntologyPromotionPromoted,
  type PlatformOntologyPromotionValidationIssue
} from "../../../ontology/promotion/platform_ontology_promotion_validation.js";
import { projectScopeFields } from "../../../ontology/promotion/platform_ontology_promotion_validation_payload.js";
import {
  FoundryConfigError,
  type FoundryConfigDraftKind,
  type FoundryConfigDraftRecord,
  type FoundryConfigOntologyOverlayDiffChange,
  type FoundryConfigOntologyOverlayDiffSection,
  type FoundryConfigOntologyOverlayImportConflict,
  type FoundryConfigOntologyOverlayImportConflictRecordSummary,
  type FoundryConfigOntologyOverlayImportPreview,
  type FoundryConfigOntologyOverlayImportRequest,
  type FoundryConfigValidation,
  type FoundryConfigValidationContext
} from "../contracts/foundry_config_types.js";
import {
  canonicalJson,
  evaluateOntologyOverlayBundleArtifact,
  ontologyOverlayBundleInput
} from "./foundry_config_overlay_artifacts.js";
import {
  assertFoundryConfigDraftId,
  foundryConfigPublishedRecordId,
  getFoundryConfigDraftRecord,
  getFoundryConfigPublishedDraftRecord
} from "../drafts/foundry_config_draft_store.js";

export interface FoundryConfigOntologyOverlayImportPlanItem {
  overlay: FoundryConfigDraftRecord;
  publishedRecordId: string;
  writeDraft: boolean;
  writePublished: boolean;
}

export function normalizeOntologyOverlayBundle(input: unknown): FoundryConfigDraftRecord[] {
  const bundle = ontologyOverlayBundleInput(input);
  const overlays = isRecord(bundle) ? bundle.overlays : undefined;
  if (!Array.isArray(overlays)) {
    throw new FoundryConfigError("ontology overlay bundle must include overlays[]", 400);
  }
  return overlays.map(normalizeImportedOverlay);
}

export async function planOntologyOverlayImports(
  appRoot: string,
  overlays: FoundryConfigDraftRecord[],
  body: Record<string, unknown>,
  importedAt: string,
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<{ items: FoundryConfigOntologyOverlayImportPlanItem[]; skipped: number }> {
  const items: FoundryConfigOntologyOverlayImportPlanItem[] = [];
  const seenDrafts = new Map<string, FoundryConfigDraftRecord>();
  const seenPublished = new Map<string, FoundryConfigDraftRecord>();
  const conflicts: FoundryConfigOntologyOverlayImportConflict[] = [];
  let skipped = 0;

  for (const overlay of overlays) {
    const candidate = importedOverlayRecord(overlay, body, importedAt);
    const publishedRecordId = foundryConfigPublishedRecordId(candidate);
    const draftSeen = seenDrafts.get(candidate.draftId);
    const publishedSeen = seenPublished.get(publishedRecordId);
    const bundleConflicts = [
      ontologyOverlayImportConflict(draftSeen ?? null, candidate, "draft", "bundle", candidate.draftId),
      ontologyOverlayImportConflict(publishedSeen ?? null, candidate, "published", "bundle", publishedRecordId, publishedRecordId)
    ].filter((conflict): conflict is FoundryConfigOntologyOverlayImportConflict => Boolean(conflict));
    conflicts.push(...bundleConflicts);
    if (bundleConflicts.length) continue;
    if (draftSeen || publishedSeen) {
      skipped += 1;
      continue;
    }
    seenDrafts.set(candidate.draftId, candidate);
    seenPublished.set(publishedRecordId, candidate);

    const [existingDraft, existingPublished] = await Promise.all([
      getFoundryConfigDraftRecordIfExists(appRoot, candidate.draftId, storage, persistence, tenant),
      getFoundryConfigPublishedDraftRecord(appRoot, publishedRecordId, storage, persistence, tenant)
    ]);
    const storeConflicts = [
      ontologyOverlayImportConflict(existingDraft, candidate, "draft", "store", candidate.draftId),
      ontologyOverlayImportConflict(existingPublished, candidate, "published", "store", publishedRecordId, publishedRecordId)
    ].filter((conflict): conflict is FoundryConfigOntologyOverlayImportConflict => Boolean(conflict));
    conflicts.push(...storeConflicts);
    if (storeConflicts.length) continue;

    const writeDraft = !existingDraft;
    const writePublished = !existingPublished;
    if (!writeDraft && !writePublished) {
      skipped += 1;
      continue;
    }
    items.push({ overlay: candidate, publishedRecordId, writeDraft, writePublished });
  }

  if (conflicts.length) {
    throw new FoundryConfigError(ontologyOverlayImportConflictMessage(conflicts[0]), 409, { conflicts });
  }

  return { items, skipped };
}

export async function validateOntologyOverlayImportBundle(
  overlays: FoundryConfigDraftRecord[],
  context: FoundryConfigValidationContext
): Promise<{ errors: string[]; warnings: string[] }> {
  const evaluation = await evaluateOntologyOverlayImportBundle(overlays, context);
  return {
    errors: evaluation.errors,
    warnings: evaluation.warnings
  };
}

export async function previewFoundryConfigOntologyOverlayImport(
  request: FoundryConfigOntologyOverlayImportRequest | unknown = {},
  context: FoundryConfigValidationContext = {}
): Promise<FoundryConfigOntologyOverlayImportPreview> {
  const overlays = normalizeOntologyOverlayBundle(request);
  const artifact = evaluateOntologyOverlayBundleArtifact(request);
  const evaluation = await evaluateOntologyOverlayImportBundle(overlays, context);
  const errors = uniqueStrings([...artifact.errors, ...evaluation.errors]);
  const warnings = uniqueStrings([...artifact.warnings, ...evaluation.warnings]);
  const promoted = evaluation.promoted;
  const diffBase = evaluation.activeOntology && evaluation.candidate
    ? {
        objectTypes: diffDefinitions(evaluation.activeOntology.objectTypes, evaluation.candidate.objectTypes, promoted.objectTypeIds),
        links: diffDefinitions(evaluation.activeOntology.links, evaluation.candidate.links, promoted.linkIds),
        dataSources: diffDefinitions(evaluation.activeOntology.dataSources, evaluation.candidate.dataSources, promoted.dataSourceIds),
        queryPatterns: diffDefinitions(evaluation.activeOntology.queryPatterns, evaluation.candidate.queryPatterns, promoted.queryPatternIds),
        sharedProperties: diffDefinitions(evaluation.activeOntology.sharedProperties ?? [], evaluation.candidate.sharedProperties, promoted.sharedPropertyIds),
        groups: diffDefinitions(evaluation.activeOntology.groups ?? [], evaluation.candidate.groups, promoted.groupIds),
        interfaces: diffDefinitions(evaluation.activeOntology.interfaces ?? [], evaluation.candidate.interfaces, promoted.interfaceIds),
        valueTypes: diffDefinitions(evaluation.activeOntology.valueTypes ?? [], evaluation.candidate.valueTypes, promoted.valueTypeIds),
        ontologyCodeRepositories: diffDefinitions(evaluation.activeOntology.ontologyCodeRepositories ?? [], evaluation.candidate.ontologyCodeRepositories, promoted.ontologyCodeRepositoryIds)
      }
    : {
        objectTypes: emptyDiffSection(),
        links: emptyDiffSection(),
        dataSources: emptyDiffSection(),
        queryPatterns: emptyDiffSection(),
        sharedProperties: emptyDiffSection(),
        groups: emptyDiffSection(),
        interfaces: emptyDiffSection(),
        valueTypes: emptyDiffSection(),
        ontologyCodeRepositories: emptyDiffSection()
      };
  const diff = {
    ...diffBase,
    summary: summarizeDiff({ ...diffBase, summary: { added: 0, updated: 0, deleted: 0, unchanged: 0, total: 0 } })
  };
  return {
    ok: errors.length === 0,
    kind: "foundry_config_ontology_overlay_import_preview",
    generatedAt: nowIso(),
    ...(evaluation.activeOntology
      ? {
          targetOntology: {
            version: evaluation.activeOntology.version,
            configured: evaluation.activeOntology.configuration.configured,
            mode: evaluation.activeOntology.configuration.mode
          }
        }
      : {}),
    overlays: overlays.length,
    artifact: artifact.artifact,
    approvalPolicy: foundryConfigApprovalPolicyDefaults(),
    errors,
    warnings,
    promoted,
    diff
  };
}

function normalizeImportedOverlay(value: unknown, index: number): FoundryConfigDraftRecord {
  if (!isRecord(value)) {
    throw new FoundryConfigError(`overlay ${index + 1} must be an object`, 400);
  }
  const kind = stringValue(value.kind) as FoundryConfigDraftKind;
  if (!isOntologyDraftKind(kind)) {
    throw new FoundryConfigError(`overlay ${index + 1} kind must be ontology_object_type or ontology`, 400);
  }
  const payload = normalizePayload(value.payload);
  const payloadScope = projectScopeFields(payload);
  const scope = projectScopeFields(value, payloadScope);
  if (payloadScope.projectId && scope.projectId !== payloadScope.projectId) {
    throw new FoundryConfigError(`overlay ${index + 1} project scope differs from its payload`, 400);
  }
  const now = nowIso();
  const publishedAt = isoString(value.publishedAt, isoString(value.updatedAt, now));
  const draftId = stringValue(value.draftId) || randomUUID();
  assertFoundryConfigDraftId(draftId);
  const publishedVersion = stringValue(value.publishedVersion) || `foundry-config-imported-${publishedAt.replace(/[:.]/g, "-")}`;
  return {
    draftId,
    kind,
    title: stringValue(value.title) || payloadTitle(kind, payload),
    status: "published",
    createdAt: isoString(value.createdAt, publishedAt),
    updatedAt: isoString(value.updatedAt, publishedAt),
    createdBy: stringValue(value.createdBy) || "imported",
    ...scope,
    payload,
    notes: stringArray(value.notes),
    ...(isRecord(value.validation) ? { validation: value.validation as unknown as FoundryConfigValidation } : {}),
    ...(isRecord(value.review) ? { review: value.review as FoundryConfigDraftRecord["review"] } : {}),
    publishedAt,
    publishedBy: stringValue(value.publishedBy) || "imported",
    publishedVersion
  };
}

function importedOverlayReview(
  overlay: FoundryConfigDraftRecord,
  body: Record<string, unknown>
): FoundryConfigDraftRecord["review"] | undefined {
  const changeTicket = stringValue(body.changeTicket) || overlay.review?.changeTicket;
  const notes = uniqueStrings([
    ...(overlay.review?.notes ?? []),
    ...stringArray(body.notes)
  ]);
  const review = {
    ...overlay.review,
    ...(changeTicket ? { changeTicket } : {}),
    ...(notes.length ? { notes } : {})
  };
  return Object.keys(review).length ? review : undefined;
}

function importedOverlayRecord(
  overlay: FoundryConfigDraftRecord,
  body: Record<string, unknown>,
  importedAt: string
): FoundryConfigDraftRecord {
  const review = importedOverlayReview(overlay, body);
  return {
    ...overlay,
    updatedAt: importedAt,
    ...(review ? { review } : {})
  };
}

function ontologyOverlayImportSemantic(record: FoundryConfigDraftRecord): Record<string, unknown> {
  return {
    draftId: record.draftId,
    kind: record.kind,
    title: record.title,
    status: record.status,
    payload: record.payload,
    publishedAt: record.publishedAt,
    publishedBy: record.publishedBy,
    publishedVersion: record.publishedVersion
  };
}

function sameOntologyOverlayImportSemantic(left: FoundryConfigDraftRecord, right: FoundryConfigDraftRecord): boolean {
  return canonicalJson(ontologyOverlayImportSemantic(left)) === canonicalJson(ontologyOverlayImportSemantic(right));
}

function errorStatusCode(error: unknown): number | undefined {
  const status = error && typeof error === "object" ? (error as { status?: unknown }).status : undefined;
  return typeof status === "number" ? status : undefined;
}

async function getFoundryConfigDraftRecordIfExists(
  appRoot: string,
  draftId: string,
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryConfigDraftRecord | null> {
  try {
    return await getFoundryConfigDraftRecord(appRoot, draftId, storage, persistence, tenant);
  } catch (error) {
    if (errorStatusCode(error) === 404) return null;
    throw error;
  }
}

function ontologyOverlayImportConflictRecordSummary(
  record: FoundryConfigDraftRecord
): FoundryConfigOntologyOverlayImportConflictRecordSummary {
  return {
    draftId: record.draftId,
    kind: record.kind,
    title: record.title,
    ...(record.publishedAt ? { publishedAt: record.publishedAt } : {}),
    ...(record.publishedVersion ? { publishedVersion: record.publishedVersion } : {})
  };
}

function ontologyOverlayImportConflict(
  existing: FoundryConfigDraftRecord | null,
  candidate: FoundryConfigDraftRecord,
  kind: "draft" | "published",
  source: "bundle" | "store",
  id: string,
  publishedRecordId?: string
): FoundryConfigOntologyOverlayImportConflict | null {
  if (!existing || sameOntologyOverlayImportSemantic(existing, candidate)) return null;
  return {
    kind,
    source,
    id,
    draftId: candidate.draftId,
    ...(publishedRecordId ? { publishedRecordId } : {}),
    ...(candidate.publishedVersion ? { publishedVersion: candidate.publishedVersion } : {}),
    existing: ontologyOverlayImportConflictRecordSummary(existing),
    candidate: ontologyOverlayImportConflictRecordSummary(candidate)
  };
}

function ontologyOverlayImportConflictMessage(conflict: FoundryConfigOntologyOverlayImportConflict): string {
  const scope = conflict.source === "bundle" ? "bundle" : "existing";
  const label = conflict.kind === "published" ? "published record" : "draft";
  return `ontology overlay import conflicts with ${scope} ${label} ${conflict.id}`;
}

async function evaluateOntologyOverlayImportBundle(
  overlays: FoundryConfigDraftRecord[],
  context: FoundryConfigValidationContext
): Promise<{
  activeOntology?: OntologyRegistryResponse;
  candidate?: PlatformOntologyDefinitions;
  promoted: PlatformOntologyPromotionPromoted;
  errors: string[];
  warnings: string[];
}> {
  const scope = { ...foundryConfigContextTenant(context), scope: "all" as const };
  const activeOntology = context.readOntologyForAuthoring
    ? await context.readOntologyForAuthoring(scope)
    : context.ontology?.(scope);
  const promoted = createPlatformOntologyPromotionPromoted();
  if (!activeOntology) {
    return {
      promoted,
      errors: [],
      warnings: ["Active ontology registry is unavailable; imported overlays will be validated when the runtime registry refreshes."]
    };
  }
  const issues: PlatformOntologyPromotionValidationIssue[] = [];
  if (!activeOntology.configuration.validation.ok) {
    for (const message of activeOntology.configuration.validation.errors) {
      issues.push({
        severity: "error",
        field: "governance",
        value: activeOntology.version,
        message: `Active ontology registry is invalid: ${message}`
      });
    }
  }
  const definitions: PlatformOntologyDefinitions = {
    objectTypes: [...activeOntology.objectTypes],
    links: [...activeOntology.links],
    dataSources: [...activeOntology.dataSources],
    sourceMappings: [...(activeOntology.sourceMappings ?? [])],
    queryPatterns: [...activeOntology.queryPatterns],
    sharedProperties: [...(activeOntology.sharedProperties ?? [])],
    groups: [...(activeOntology.groups ?? [])],
    interfaces: [...(activeOntology.interfaces ?? [])],
    valueTypes: [...(activeOntology.valueTypes ?? [])],
    ontologyCodeRepositories: [...(activeOntology.ontologyCodeRepositories ?? [])]
  };
  for (const overlay of overlays) {
    applyPlatformOntologyPromotionDraft(definitions, {
      draftId: overlay.draftId,
      kind: overlay.kind,
      payload: overlay.payload
    }, promoted, issues, {
      publishedValueTypeBaseline: { ...definitions, valueTypes: [...definitions.valueTypes], spaceId: context.tenant?.spaceId }
    });
  }
  validateOntologyDefinitions(definitions, issues, new Set([
    ...promoted.objectTypeIds,
    ...promoted.linkIds,
    ...promoted.dataSourceIds,
    ...promoted.sourceMappingIds,
    ...promoted.queryPatternIds,
    ...promoted.sharedPropertyIds,
    ...promoted.groupIds,
    ...promoted.interfaceIds,
    ...promoted.valueTypeIds,
    ...promoted.ontologyCodeRepositoryIds
  ]));
  return {
    activeOntology,
    candidate: definitions,
    promoted: {
      objectTypeIds: uniqueStrings(promoted.objectTypeIds),
      linkIds: uniqueStrings(promoted.linkIds),
      dataSourceIds: uniqueStrings(promoted.dataSourceIds),
      sourceMappingIds: uniqueStrings(promoted.sourceMappingIds),
      queryPatternIds: uniqueStrings(promoted.queryPatternIds),
      sharedPropertyIds: uniqueStrings(promoted.sharedPropertyIds),
      groupIds: uniqueStrings(promoted.groupIds),
      interfaceIds: uniqueStrings(promoted.interfaceIds),
      valueTypeIds: uniqueStrings(promoted.valueTypeIds),
      ontologyCodeRepositoryIds: uniqueStrings(promoted.ontologyCodeRepositoryIds)
    },
    errors: uniqueStrings(issues.filter((issue) => issue.severity === "error").map((issue) => issue.message)),
    warnings: uniqueStrings(issues.filter((issue) => issue.severity === "warning").map((issue) => issue.message))
  };
}

function emptyDiffSection(): FoundryConfigOntologyOverlayDiffSection {
  return {
    added: 0,
    updated: 0,
    deleted: 0,
    unchanged: 0,
    total: 0,
    entries: []
  };
}

function diffDefinitions<T extends { id: string }>(
  current: T[],
  candidate: T[],
  ids: string[]
): FoundryConfigOntologyOverlayDiffSection {
  const currentById = new Map(current.map((item) => [item.id, item]));
  const candidateById = new Map(candidate.map((item) => [item.id, item]));
  const entries = uniqueStrings(ids)
    .map((id) => {
      const before = currentById.get(id);
      const after = candidateById.get(id);
      if (!before && !after) return null;
      const change: FoundryConfigOntologyOverlayDiffChange = before
        ? after
          ? canonicalJson(before) === canonicalJson(after) ? "unchanged" : "updated"
          : "deleted"
        : "added";
      return { id, change };
    })
    .filter((entry): entry is FoundryConfigOntologyOverlayDiffSection["entries"][number] => Boolean(entry))
    .sort((left, right) => left.id.localeCompare(right.id));
  return {
    added: entries.filter((entry) => entry.change === "added").length,
    updated: entries.filter((entry) => entry.change === "updated").length,
    deleted: entries.filter((entry) => entry.change === "deleted").length,
    unchanged: entries.filter((entry) => entry.change === "unchanged").length,
    total: entries.length,
    entries
  };
}

function summarizeDiff(sections: FoundryConfigOntologyOverlayImportPreview["diff"]): FoundryConfigOntologyOverlayImportPreview["diff"]["summary"] {
  const values = [
    sections.objectTypes,
    sections.links,
    sections.dataSources,
    sections.queryPatterns,
    sections.sharedProperties,
    sections.groups,
    sections.interfaces,
    sections.valueTypes,
    sections.ontologyCodeRepositories
  ];
  return {
    added: values.reduce((total, section) => total + section.added, 0),
    updated: values.reduce((total, section) => total + section.updated, 0),
    deleted: values.reduce((total, section) => total + section.deleted, 0),
    unchanged: values.reduce((total, section) => total + section.unchanged, 0),
    total: values.reduce((total, section) => total + section.total, 0)
  };
}

function isOntologyDraftKind(kind: FoundryConfigDraftKind): boolean {
  return kind === "ontology_object_type" || kind === "ontology";
}

function normalizePayload(input: unknown): Record<string, unknown> {
  if (!isRecord(input)) {
    throw new FoundryConfigError("payload must be an object", 400);
  }
  return { ...input };
}

function payloadTitle(kind: FoundryConfigDraftKind, payload: Record<string, unknown>, explicitTitle?: string): string {
  const title = stringValue(explicitTitle);
  if (title) return title;
  return (
    stringValue(payload.name) ||
    stringValue(payload.label) ||
    stringValue(payload.title) ||
    stringValue(payload.id) ||
    `${kind} draft`
  );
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

function isoString(value: unknown, fallback = nowIso()): string {
  if (typeof value !== "string" || !value.trim()) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
}

function nowIso(): string {
  return new Date().toISOString();
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter((value) => value.trim()).map((value) => value.trim())));
}
