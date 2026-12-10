import { ontologyScopedResourceKey, type OntologyObjectTypeDefinition } from "#shared/ontology";
import type { MessageKey } from "../../../i18n";
import { projectBindingFromUnknown } from "../../../shared/project-binding-model";
import type { ObjectType } from "../../../shared/types";

export type ObjectTypeDeleteMode = "published_preflight" | "discard_draft" | "unavailable";

export type ObjectTypeDetailCapabilities = {
  configurationLocked: boolean;
  deleteLabelKey: MessageKey;
  deleteMode: ObjectTypeDeleteMode;
  canOpenObjectExplorer: boolean;
};

export function objectTypeDetailCapabilities(
  objectType: ObjectType,
  publishedObjectTypes: readonly ObjectType[]
): ObjectTypeDetailCapabilities {
  const isLocalDraft = objectType.localDraft === true;
  const draftStatus = objectType.draftStatus;
  const discardableDraft = isLocalDraft
    && Boolean(objectType.draftId)
    && (draftStatus === "draft" || draftStatus === "validated" || draftStatus === "in_review");

  const selectedKey = ontologyScopedResourceKey({ ...objectType, kind: "object_type" });
  const hasPublishedDefinition = publishedObjectTypes.some(candidate => candidate.id === objectType.id
    && ontologyScopedResourceKey({ ...candidate, kind: "object_type" }) === selectedKey);
  return {
    configurationLocked: isLocalDraft && draftStatus === "in_review",
    deleteLabelKey: isLocalDraft ? "detail.discardObjectTypeDraft" : "detail.deleteObjectType",
    deleteMode: discardableDraft
      ? "discard_draft"
      : isLocalDraft
        ? "unavailable"
        : "published_preflight",
    canOpenObjectExplorer: !isLocalDraft && hasPublishedDefinition
  };
}

export function objectTypeSecurityContext(
  objectType: ObjectType,
  currentProjectId: string | null | undefined,
  publishedTypes: readonly Pick<OntologyObjectTypeDefinition, "id" | "projectBinding" | "security">[]
) {
  const binding = objectType.projectBinding ?? projectBindingFromUnknown(objectType);
  const projectId = currentProjectId ?? binding?.projectId;
  if (!projectId || (binding && binding.projectId !== projectId)) return undefined;

  const published = publishedTypes.find((item) => {
    if (item.id !== objectType.id) return false;
    const publishedBinding = item.projectBinding ?? projectBindingFromUnknown(item);
    return publishedBinding?.projectId === binding?.projectId
      && publishedBinding?.resourceId === binding?.resourceId
      && publishedBinding?.resourceType === binding?.resourceType;
  });
  return {
    projectId,
    resourceId: binding?.resourceId,
    resourceType: binding?.resourceType,
    canTestPublishedPolicies: Boolean(published && published.security?.canTestPolicies !== false)
  };
}
