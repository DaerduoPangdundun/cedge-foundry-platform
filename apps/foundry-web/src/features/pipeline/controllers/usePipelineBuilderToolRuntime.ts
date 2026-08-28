import type { I18nApi, MessageKey } from "../../../i18n";
import { actionLabelKeys } from "../core/pipelineConstants";
import {
  usePipelineToolActionController,
  type UsePipelineToolActionControllerInput,
  type PipelineToolActionController
} from "./usePipelineToolActionController";

export function usePipelineBuilderToolRuntime({
  i18n,
  onLayoutChanged,
  ...input
}: Omit<
  UsePipelineToolActionControllerInput,
  | "actionLabel"
  | "activeNodeRequiredNotice"
  | "assistExplainQuestion"
  | "addDataReadyNotice"
  | "addOutputUnavailableNotice"
  | "currentSelectionLabel"
  | "layoutAppliedNotice"
  | "onLayoutChanged"
  | "removeUnavailableNotice"
  | "parametersNotice"
  | "stageNotice"
  | "toolUnavailableNotice"
  | "trainedModelUnavailableNotice"
  | "welcomeNotice"
> & {
  i18n: I18nApi;
  onLayoutChanged: () => void;
}): PipelineToolActionController {
  return usePipelineToolActionController({
    ...input,
    actionLabel: (actionId) => i18n.t(actionLabelKeys[actionId]),
    activeNodeRequiredNotice: (action) => i18n.t("pipeline.notice.selectNodeForAction", { action }),
    assistExplainQuestion: i18n.t("assist.suggestionExplain" as MessageKey),
    addDataReadyNotice: i18n.t("pipeline.notice.addDataReady"),
    addOutputUnavailableNotice: i18n.t("pipeline.notice.addOutputRequiresTabularNode"),
    currentSelectionLabel: i18n.t("pipeline.currentSelection"),
    layoutAppliedNotice: i18n.t("pipeline.notice.layoutApplied"),
    onLayoutChanged,
    removeUnavailableNotice: i18n.t("pipeline.notice.removeRequiresLocalNode"),
    parametersNotice: i18n.t("pipeline.notice.parametersOpened"),
    stageNotice: (action, target) => i18n.t("pipeline.notice.actionStaged", { action, target }),
    toolUnavailableNotice: (action) => i18n.t("pipeline.notice.toolUnavailable", { action }),
    trainedModelUnavailableNotice: i18n.t("pipeline.notice.trainedModelRequiresTabularPreview"),
    welcomeNotice: (actionId) => i18n.t(`pipeline.welcome.notice.${actionId}` as MessageKey)
  });
}
