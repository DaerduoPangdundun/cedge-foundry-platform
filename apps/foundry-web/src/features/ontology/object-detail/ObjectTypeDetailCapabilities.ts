import type { MessageKey } from "../../../i18n";
import type { ObjectType } from "../../../shared/types";

export type ObjectTypeDeleteMode = "published_preflight" | "discard_draft" | "unavailable";

export type ObjectTypeDetailCapabilities = {
  configurationLocked: boolean;
  deleteLabelKey: MessageKey;
  deleteMode: ObjectTypeDeleteMode;
  canOpenObjectExplorer: boolean;
};

export function objectTypeDetailCapabilities(
  objectType: ObjectType
): ObjectTypeDetailCapabilities {
  const isLocalDraft = objectType.localDraft === true;
  const draftStatus = objectType.draftStatus;
  const discardableDraft = isLocalDraft
    && Boolean(objectType.draftId)
    && (draftStatus === "draft" || draftStatus === "validated" || draftStatus === "in_review");

  return {
    configurationLocked: isLocalDraft && draftStatus === "in_review",
    deleteLabelKey: isLocalDraft ? "detail.discardObjectTypeDraft" : "detail.deleteObjectType",
    deleteMode: discardableDraft
      ? "discard_draft"
      : isLocalDraft
        ? "unavailable"
        : "published_preflight",
    canOpenObjectExplorer: !isLocalDraft
  };
}
