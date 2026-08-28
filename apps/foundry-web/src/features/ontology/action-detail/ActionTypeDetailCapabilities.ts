import type { MessageKey } from "../../../i18n";
import type { ActionType } from "../../../shared/types";

export type ActionTypeDetailCapabilities = {
  canEditDefinition: boolean;
  canCreateDeleteProposal: boolean;
  deleteDisabledReasonKey?: MessageKey;
};

export function actionTypeDetailCapabilities(
  actionType: ActionType,
  canEdit: boolean,
  projectId: string | null
): ActionTypeDetailCapabilities {
  const canCreateDeleteProposal = canEdit && !actionType.localDraft && Boolean(projectId);
  return {
    canEditDefinition: canEdit,
    canCreateDeleteProposal,
    deleteDisabledReasonKey: canCreateDeleteProposal
      ? undefined
      : "actionDetail.delete.unavailable"
  };
}
