import type { ActionType, LocalObjectType, ObjectType } from "./types";

function scopedProjectActionKey(resource: { id: string; projectBinding?: { projectId?: string } }): string {
  return [resource.id, resource.projectBinding?.projectId ?? ""].join("::");
}

function scopedProjectObjectTypeKey(resource: {
  id: string;
  projectBinding?: { projectId?: string };
}): string {
  return [resource.id, resource.projectBinding?.projectId ?? ""].join("::");
}

export function mergeActionTypesWithDrafts(actionTypes: ActionType[], drafts: ActionType[]): ActionType[] {
  const byId = new Map<string, ActionType>();
  for (const actionType of actionTypes) byId.set(scopedProjectActionKey(actionType), actionType);
  for (const draft of drafts.slice().reverse()) {
    const key = scopedProjectActionKey(draft);
    byId.set(key, { ...(byId.get(key) ?? {}), ...draft });
  }
  return Array.from(byId.values());
}

export function mergeObjectTypesWithDrafts(objectTypes: ObjectType[], drafts: LocalObjectType[]): ObjectType[] {
  const byId = new Map<string, ObjectType>();
  for (const objectType of objectTypes) byId.set(scopedProjectObjectTypeKey(objectType), objectType);
  for (const draft of drafts.slice().reverse()) {
    const key = scopedProjectObjectTypeKey(draft);
    byId.set(key, { ...(byId.get(key) ?? {}), ...draft });
  }
  return Array.from(byId.values());
}

export function upsertDraftObject(drafts: LocalObjectType[], draft: LocalObjectType): LocalObjectType[] {
  const key = scopedProjectObjectTypeKey(draft);
  return [draft, ...drafts.filter((item) =>
    scopedProjectObjectTypeKey(item) !== key && item.draftId !== draft.draftId
  )];
}
