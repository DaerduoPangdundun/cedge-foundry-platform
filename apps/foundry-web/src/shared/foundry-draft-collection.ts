import type { PublishedActionOverlayBinding } from "#shared/actions";
import { ontologyResourceBinding, ontologyScopedResourceKey } from "#shared/ontology";
import type { ActionType, LocalObjectType, ObjectType } from "./types";

function scopedProjectActionKey(resource: ActionType): string {
  return [resource.id, resource.projectId ?? resource.projectBinding?.projectId ?? ""].join("::");
}

function objectTypeKey(resource: ObjectType): string {
  return ontologyScopedResourceKey({ ...resource, kind: "object_type" });
}

function objectTypeProject(resource: ObjectType): string | undefined {
  return resource.projectId?.trim() || resource.projectBinding?.projectId?.trim();
}

export function mergeActionTypesWithDrafts(
  actionTypes: ActionType[],
  drafts: ActionType[],
  publishedOverlayBindings?: PublishedActionOverlayBinding[]
): ActionType[] {
  const overlayIdentities = new Set(publishedOverlayBindings?.map(ontologyScopedResourceKey));
  const registered = actionTypes.map((action): ActionType => overlayIdentities.has(ontologyScopedResourceKey(action))
    ? { ...action, draftStatus: "published" } : action);
  const orderedDrafts = drafts.slice().reverse();
  const workingDrafts = publishedOverlayBindings === undefined ? orderedDrafts
    : [...new Map(orderedDrafts.map((draft) => [scopedProjectActionKey(draft), draft])).values()]
      .filter((draft) => draft.draftStatus !== "published");
  if (!workingDrafts.length) return registered;
  const byId = new Map<string, ActionType>();
  for (const actionType of registered) byId.set(scopedProjectActionKey(actionType), actionType);
  for (const draft of workingDrafts) {
    const key = scopedProjectActionKey(draft);
    byId.set(key, { ...(byId.get(key) ?? {}), ...draft });
  }
  return Array.from(byId.values());
}

export function mergeObjectTypesWithDrafts(objectTypes: ObjectType[], drafts: LocalObjectType[]): ObjectType[] {
  const byScope = new Map(objectTypes.map(objectType => [objectTypeKey(objectType), objectType]));
  for (const draft of drafts.slice().reverse()) {
    const key = objectTypeKey(draft);
    const existing = byScope.get(key);
    const binding = ontologyResourceBinding(draft);
    if (existing || (binding.resourceId && binding.resourceType)) {
      byScope.set(key, { ...existing, ...draft });
      continue;
    }
    const candidates = [...byScope.values()].filter(candidate => {
      if (candidate.id !== draft.id || objectTypeProject(candidate) !== objectTypeProject(draft)) return false;
      const candidateBinding = ontologyResourceBinding(candidate);
      return (!binding.resourceId || candidateBinding.resourceId === binding.resourceId)
        && (!binding.resourceType || candidateBinding.resourceType === binding.resourceType);
    });
    const legacyTarget = candidates.length === 1 ? candidates[0] : undefined;
    if (!legacyTarget) {
      byScope.set(key, draft);
      continue;
    }
    const legacyBinding = ontologyResourceBinding(legacyTarget);
    byScope.set(objectTypeKey(legacyTarget), { ...legacyTarget, ...draft, ...legacyBinding,
      projectBinding: draft.projectBinding
        ? { ...legacyTarget.projectBinding, ...draft.projectBinding, ...legacyBinding }
        : legacyTarget.projectBinding });
  }
  return [...byScope.values()];
}

export function upsertDraftObject(drafts: LocalObjectType[], draft: LocalObjectType): LocalObjectType[] {
  const key = objectTypeKey(draft);
  return [draft, ...drafts.filter(item => objectTypeKey(item) !== key)];
}
