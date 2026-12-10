import type { ReactNode } from "react";
import type { ThemeMode } from "../../../shared/types";
import type { CodeCommand } from "./CodeCommandPalette";
import type { CodeRepositoryIdeViewProps } from "./CodeRepositoryIdeView";

export type CodeResourceWorkspaceChrome = {
  title: string;
  resourceLabel: string;
  versionLabel: string;
  dirty: boolean;
  busy: boolean;
  ready: boolean;
  settingsOpen: boolean;
  saveLabel: string;
  publishLabel: string;
  previewLabel: string;
  previewPath?: string;
  onSave: () => void;
  onPublish: () => void;
  onSettingsChange: (open: boolean) => void;
};

/** Resource persistence/publishing is supplied by adapters; the IDE layout is shared. */
export type CodeResourceWorkspaceAdapter = {
  chrome: CodeResourceWorkspaceChrome;
  ide: CodeRepositoryIdeViewProps;
  theme: ThemeMode;
  commands: CodeCommand[];
  dialogs?: ReactNode;
  message?: { text: string; error?: boolean };
  status: { dirtyFileCount: number; versionLabel: string; onOpenExplorer: () => void; onOpenSettings: () => void };
};
