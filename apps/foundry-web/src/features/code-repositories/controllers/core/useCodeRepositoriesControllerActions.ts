import type { SectionId } from "../../../../shared/types";
import type { CodeRepositoriesControllerState } from "./useCodeRepositoriesControllerState";
import { useCodeRepositoriesFileControllerActions } from "../files/useCodeRepositoriesFileControllerActions";
import { useCodeRepositoriesRepositoryControllerActions } from "../repository/useCodeRepositoriesRepositoryControllerActions";

type UseCodeRepositoriesControllerActionsOptions = {
  state: CodeRepositoriesControllerState;
  onNavigate: (section: SectionId) => void;
};

export function useCodeRepositoriesControllerActions({
  state,
  onNavigate
}: UseCodeRepositoriesControllerActionsOptions) {
  const files = useCodeRepositoriesFileControllerActions(state);
  const repository = useCodeRepositoriesRepositoryControllerActions({
    state,
    files,
    onNavigate
  });

  return {
    controllerActions: {
      ...files.controllerFileActions,
      ...repository.controllerRepositoryActions,
      navigateToSection: onNavigate
    }
  };
}

export type CodeRepositoriesControllerActions = ReturnType<typeof useCodeRepositoriesControllerActions>;
