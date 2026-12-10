import { createContext, useContext, type ComponentType } from "react";
import type { PlatformAuthSessionResponse } from "../shared/types";

export interface WorkspaceEdition {
  applicationDirectoryHomeHref?: string;
  mcpConnectionHelpHref?: string;
  loadProjectFileQuotaBytes?: () => Promise<number>;
  observeAccountActivity?: (sessionId: string) => (() => void) | undefined;
  AccountUsageView?: ComponentType<{ session: PlatformAuthSessionResponse }>;
  AuthLegalLinks?: ComponentType;
}

export const WorkspaceEditionContext = createContext<WorkspaceEdition>({});

export function useWorkspaceEdition(): WorkspaceEdition {
  return useContext(WorkspaceEditionContext);
}
