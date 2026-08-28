import type {
  PipelineActionId,
  PipelineNode
} from "../core/pipelineTypes";

export type PipelineToolActionOrigin = "toolbar" | "nodeMenu" | "overlay";

export type PipelineToolActionResetPlan = {
  clearJoinState: boolean;
  clearTransformEditor: boolean;
  closeActionMenu: true;
  closeModelPicker: boolean;
  closeOutputTypeMenu: boolean;
};

export type PipelineToolActionStep =
  | { kind: "activeNodeRequiredNotice"; actionId: PipelineActionId }
  | { kind: "createLocalOutputFromActiveNode"; resetName: true }
  | { kind: "layout" }
  | { kind: "noop" }
  | { kind: "openDataSelection" }
  | { kind: "openModelPicker" }
  | { kind: "openOutputTypeMenu" }
  | { kind: "openParametersPanel" }
  | { kind: "openCustomFunctionsPanel" }
  | { kind: "openAssistExplain" }
  | { kind: "openTransformEditor"; initialKind?: "splitString" }
  | { kind: "openUploadDialog" }
  | { kind: "removeActiveNode" }
  | { kind: "selectBatchInferenceFromActiveNode" }
  | { kind: "stageNotice"; actionId: PipelineActionId }
  | { kind: "startJoinDraft" }
  | { kind: "startUnionDraft" }
  | { kind: "startWelcomeFoundryData" }
  | { kind: "toolUnavailableNotice"; actionId: PipelineActionId };

export type PipelineToolActionEffect =
  | { kind: "clearJoinState" }
  | { kind: "clearTransformEditor" }
  | { kind: "closeActionMenu" }
  | { kind: "closeModelPicker" }
  | { kind: "closeOutputTypeMenu" }
  | PipelineToolActionStep;

export type PipelineToolActionPlanInput = {
  actionId: PipelineActionId;
  hasActiveNode: boolean;
  origin: PipelineToolActionOrigin;
  pipelineStarted: boolean;
};

const unavailablePipelineToolActionIds = new Set<PipelineActionId>(["text", "useLlm", "generate"]);

export function pipelineToolActionIsUnavailable(actionId: PipelineActionId, activeNode?: PipelineNode | null): boolean {
  if (actionId === "addOutput" && activeNode) {
    return activeNode.kind === "output" || activeNode.localPreview?.kind !== "tabular";
  }
  return unavailablePipelineToolActionIds.has(actionId);
}

export function pipelineToolActionResetPlan(actionId: PipelineActionId): PipelineToolActionResetPlan {
  return {
    closeActionMenu: true,
    closeModelPicker: actionId !== "trainedModel",
    closeOutputTypeMenu: actionId !== "addOutput" && actionId !== "addPipelineOutput",
    clearJoinState: actionId !== "join",
    clearTransformEditor: actionId !== "transform"
  };
}

export function pipelineToolActionEffectsFromResetPlan(
  resetPlan: PipelineToolActionResetPlan
): PipelineToolActionEffect[] {
  const effects: PipelineToolActionEffect[] = [];
  if (resetPlan.closeActionMenu) effects.push({ kind: "closeActionMenu" });
  if (resetPlan.closeModelPicker) effects.push({ kind: "closeModelPicker" });
  if (resetPlan.closeOutputTypeMenu) effects.push({ kind: "closeOutputTypeMenu" });
  if (resetPlan.clearJoinState) effects.push({ kind: "clearJoinState" });
  if (resetPlan.clearTransformEditor) effects.push({ kind: "clearTransformEditor" });
  return effects;
}

export function pipelineToolActionSteps({
  actionId,
  hasActiveNode,
  origin,
  pipelineStarted
}: PipelineToolActionPlanInput): PipelineToolActionStep[] {
  if (!pipelineStarted && actionId === "addData") return [{ kind: "startWelcomeFoundryData" }];
  if (actionId === "select") return [{ kind: "noop" }];
  if (actionId === "addOutput" || actionId === "addPipelineOutput") {
    return [{ kind: "openOutputTypeMenu" }];
  }
  if (actionId === "join") {
    return hasActiveNode
      ? [{ kind: "startJoinDraft" }, { kind: "activeNodeRequiredNotice", actionId }]
      : [{ kind: "activeNodeRequiredNotice", actionId }];
  }
  if (actionId === "union") {
    return hasActiveNode
      ? [{ kind: "startUnionDraft" }, { kind: "activeNodeRequiredNotice", actionId }]
      : [{ kind: "activeNodeRequiredNotice", actionId }];
  }
  if (actionId === "remove") {
    return hasActiveNode
      ? [{ kind: "removeActiveNode" }]
      : [{ kind: "activeNodeRequiredNotice", actionId }];
  }
  if (actionId === "layout") return [{ kind: "layout" }];
  if (actionId === "trainedModel") {
    return origin === "nodeMenu" || hasActiveNode
      ? [{ kind: "selectBatchInferenceFromActiveNode" }, { kind: "openModelPicker" }]
      : [{ kind: "activeNodeRequiredNotice", actionId }];
  }
  if (actionId === "transform") {
    return hasActiveNode
      ? [{ kind: "openTransformEditor" }, { kind: "activeNodeRequiredNotice", actionId }]
      : [{ kind: "activeNodeRequiredNotice", actionId }];
  }
  if (actionId === "split") {
    return hasActiveNode
      ? [{ kind: "openTransformEditor", initialKind: "splitString" }, { kind: "activeNodeRequiredNotice", actionId }]
      : [{ kind: "activeNodeRequiredNotice", actionId }];
  }
  if (actionId === "addData") return [{ kind: "openDataSelection" }];
  if (actionId === "parameters") return [{ kind: "openParametersPanel" }];
  if (actionId === "customFunctions") return [{ kind: "openCustomFunctionsPanel" }];
  if (actionId === "explain") return [{ kind: "openAssistExplain" }];
  if (pipelineToolActionIsUnavailable(actionId)) {
    return [{ kind: "toolUnavailableNotice", actionId }];
  }
  return [{ kind: "stageNotice", actionId }];
}

export function pipelineToolActionPlan(input: PipelineToolActionPlanInput): PipelineToolActionEffect[] {
  return [
    ...pipelineToolActionEffectsFromResetPlan(pipelineToolActionResetPlan(input.actionId)),
    ...pipelineToolActionSteps(input)
  ];
}
