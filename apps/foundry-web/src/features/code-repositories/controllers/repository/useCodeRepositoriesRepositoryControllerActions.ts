import type { SectionId } from "../../../../shared/types";
import type { CodeRepositoriesControllerState } from "../core/useCodeRepositoriesControllerState";
import { useCodeRepositoriesDeliveryControllerActions } from "../delivery/useCodeRepositoriesDeliveryControllerActions";
import type { CodeRepositoriesFileControllerActions } from "../files/useCodeRepositoriesFileControllerActions";
import { useCodeRepositoriesHomeControllerActions } from "../home/useCodeRepositoriesHomeControllerActions";

type UseCodeRepositoriesRepositoryControllerActionsOptions = {
  state: CodeRepositoriesControllerState;
  files: CodeRepositoriesFileControllerActions;
  onNavigate: (section: SectionId) => void;
};

export function useCodeRepositoriesRepositoryControllerActions({
  state,
  files,
  onNavigate
}: UseCodeRepositoriesRepositoryControllerActionsOptions) {
  const home = useCodeRepositoriesHomeControllerActions({ state, files });
  const delivery = useCodeRepositoriesDeliveryControllerActions({
    state,
    files,
    onNavigate
  });

  return {
    controllerRepositoryActions: {
      ...home.controllerHomeActions,
      ...delivery.controllerDeliveryActions
    }
  };
}

export type CodeRepositoriesRepositoryControllerActions = ReturnType<typeof useCodeRepositoriesRepositoryControllerActions>;
