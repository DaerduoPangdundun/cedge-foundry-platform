import type { SqlStudioAiModelSelection } from "#shared/sql-studio";
import type { AipControlSettingsResponse } from "../../../shared/types";

export function sqlStudioDefaultAiModel(aipControl: AipControlSettingsResponse | null): SqlStudioAiModelSelection | null {
  if (!aipControl) return null;
  const defaultModelId = aipControl.settings.defaultChatModelId?.trim()
    || aipControl.effective.defaultChatModel?.trim()
    || "";
  const model = aipControl.settings.registeredModels.find((item) =>
    item.kind === "chat" && item.id === defaultModelId
  ) ?? aipControl.settings.registeredModels.find((item) =>
    item.kind === "chat" && item.status === "enabled"
  );
  if (!model && !defaultModelId) return null;
  return {
    id: model?.id ?? defaultModelId,
    label: model?.displayName?.trim() || model?.model?.trim() || defaultModelId,
    provider: model?.provider,
    model: model?.model,
    source: "aip-control"
  };
}
