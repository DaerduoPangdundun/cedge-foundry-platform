import type { CodeRepositoriesProps } from "./codeRepositoriesControllerContract";
import { createCodeRepositoriesControllerModel } from "./codeRepositoriesControllerModel";
import { useCodeRepositoriesControllerActions } from "./useCodeRepositoriesControllerActions";
import { useCodeRepositoriesControllerState } from "./useCodeRepositoriesControllerState";

export type { CodeRepositoriesProps } from "./codeRepositoriesControllerContract";

export function useCodeRepositoriesController({
  authSession,
  projectContext,
  query,
  runtime,
  selection,
  theme,
  onNavigate,
  onOpenWorkflowLineage,
  onSelect
}: CodeRepositoriesProps) {
  const state = useCodeRepositoriesControllerState({
    authSession,
    projectContext,
    query,
    runtime,
    selection,
    theme,
    onOpenWorkflowLineage,
    onSelect
  });
  const actions = useCodeRepositoriesControllerActions({
    state,
    onNavigate
  });

  return createCodeRepositoriesControllerModel({
    ...state.controllerState,
    ...actions.controllerActions
  });
}

export type CodeRepositoriesController = ReturnType<typeof useCodeRepositoriesController>;
