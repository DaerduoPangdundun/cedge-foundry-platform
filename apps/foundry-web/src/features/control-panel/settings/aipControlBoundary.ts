import type {
  AipControlSettings,
  AipProviderConnection,
  AipRegisteredModel
} from "../../../shared/types";
import type { ControlPanelView } from "../shared/types";

export interface AipCredentialSavePlan<T> {
  canSaveCredential: boolean;
  persistSettings: boolean;
  target: T;
}

export function registeredModelCredentialSavePlan(
  settings: AipControlSettings,
  draft: AipRegisteredModel,
  canManageAipControl: boolean
): AipCredentialSavePlan<AipRegisteredModel> {
  const stored = settings.registeredModels.find((model) => model.id === draft.id || model.model === draft.model);
  return {
    canSaveCredential: Boolean(stored) || canManageAipControl,
    persistSettings: !stored && canManageAipControl,
    target: stored ?? draft
  };
}

export function providerCredentialSavePlan(
  settings: AipControlSettings,
  draft: AipProviderConnection,
  canManageAipControl: boolean
): AipCredentialSavePlan<AipProviderConnection> {
  const stored = settings.providerConnections.find((connection) => connection.id === draft.id);
  return {
    canSaveCredential: Boolean(stored) || canManageAipControl,
    persistSettings: !stored && canManageAipControl,
    target: stored ?? draft
  };
}

export function controlPanelViewRequiresAipSettings(view: ControlPanelView): boolean {
  return view === "aipSettings";
}
