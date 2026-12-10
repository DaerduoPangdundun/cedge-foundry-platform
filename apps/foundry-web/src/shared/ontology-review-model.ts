import type { OntologyWorkingState, OntologyWorkingStateResourceRef } from "#shared/ontology";
import type { FoundryConfigDraftRecord } from "./types";

const pendingStatuses = new Set(["draft", "validated", "in_review"]);
const ontologyPayloadKeys = [
  "objectTypes",
  "links",
  "dataSources",
  "queryPatterns",
  "sharedProperties",
  "groups",
  "interfaces",
  "valueTypes",
  "ontologyCodeRepositories"
] as const;

export function isPendingOntologyDraft(draft: FoundryConfigDraftRecord): boolean {
  return pendingStatuses.has(draft.status)
    && (draft.kind === "ontology_object_type" || draft.kind === "ontology" || draft.kind === "action_type");
}

export function countFoundryReviewEdits(drafts: FoundryConfigDraftRecord[]): number {
  return drafts.filter(isPendingOntologyDraft).reduce((sum, draft) => sum + draftEditCount(draft), 0);
}

export function pendingReviewDrafts(drafts: FoundryConfigDraftRecord[] | undefined): FoundryConfigDraftRecord[] {
  return (drafts ?? []).filter(isPendingOntologyDraft);
}

export function scopedPendingReviewDrafts(
  drafts: FoundryConfigDraftRecord[] | undefined,
  options: { projectId?: string; focusDraftIds?: string[] }
): FoundryConfigDraftRecord[] {
  const pending = pendingReviewDrafts(drafts);
  const focusDraftIds = new Set((options.focusDraftIds ?? []).filter(Boolean));
  if (focusDraftIds.size) return pending.filter((draft) => focusDraftIds.has(draft.draftId));
  if (!options.projectId) return pending;
  return pending.filter((draft) => draftProjectId(draft) === options.projectId);
}

export function selectedPendingReviewDrafts(
  drafts: FoundryConfigDraftRecord[] | undefined,
  draftIds: string[]
): FoundryConfigDraftRecord[] {
  const selectedDraftIds = new Set(draftIds);
  return pendingReviewDrafts(drafts).filter((draft) => selectedDraftIds.has(draft.draftId));
}

export function resourcesAwaitingOntologyApproval(workingState: OntologyWorkingState): OntologyWorkingStateResourceRef[] {
  return workingState.policyIssues.flatMap((issue) =>
    issue.code === "resource_approval_required" ? [issue.resource] : []
  );
}

function draftProjectId(draft: FoundryConfigDraftRecord): string | undefined {
  return draft.projectBinding?.projectId ?? draft.projectId;
}

function draftEditCount(draft: FoundryConfigDraftRecord): number {
  const payload = draft.payload ?? {};
  if (draft.kind === "ontology") {
    return Math.max(
      1,
      ontologyPayloadKeys.reduce((sum, key) => sum + recordArray(payload[key]).length, 0)
        + deletedOntologyDefinitionIds(payload).length
    );
  }
  // The workspace badge counts changed Ontology resources, not every populated
  // field inside one resource payload. Field-level differences belong in the
  // review dialog and must not make one object type look like dozens of edits.
  return 1;
}

function isDeletePayload(payload: Record<string, unknown>): boolean {
  const operation = stringValue(payload.operation) ?? stringValue(payload.action) ?? stringValue(payload.change);
  return payload.deleted === true || payload.delete === true || payload.remove === true || operation === "delete" || operation === "remove" || operation === "deleted";
}

function deletedOntologyDefinitionIds(payload: Record<string, unknown>): string[] {
  const deletions = isRecord(payload.deletions) ? payload.deletions : {};
  return Array.from(new Set(ontologyPayloadKeys.flatMap((key) => {
    const singular = key.endsWith("ies") ? `${key.slice(0, -3)}y` : key.endsWith("s") ? key.slice(0, -1) : key;
    const idKey = `${singular}Ids`;
    const deletedCollectionKey = `deleted${upperFirst(key)}`;
    const deletedIdCollectionKey = `deleted${upperFirst(idKey)}`;
    const removeCollectionKey = `remove${upperFirst(key)}`;
    return [
      ...stringArray(payload[deletedCollectionKey]),
      ...stringArray(payload[deletedIdCollectionKey]),
      ...stringArray(payload[removeCollectionKey]),
      ...stringArray(deletions[key]),
      ...stringArray(deletions[idKey]),
      ...recordArray(deletions[key]).map((item) => stringValue(item.id) ?? "")
    ];
  }).filter(Boolean)));
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(stringValue).filter((item): item is string => Boolean(item)) : [];
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function upperFirst(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
