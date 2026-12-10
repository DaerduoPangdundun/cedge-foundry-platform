import type { Dispatch, SetStateAction } from "react";
import type { I18nApi } from "../../../../i18n";
import type {
  FileExplorerRecord,
  FoundryCodeChangeSummary,
  FoundryCodeFile,
  FoundryCodeLineage,
  FoundryCodeTreeItem,
  Selection
} from "../../../../shared/types";
import type { CodeNewRepositoryTemplate, OpenFileBuffer } from "../../domain/codeTypes";

type CodeFileRepositoryContext = {
  
  projectContext: FileExplorerRecord | null;
  refreshChecksAndChanges: (targetRepoId?: string) => Promise<void>;
  repoId: string;
};

type CodeFileTreeSetters = {
  setLoadingTreePaths: Dispatch<SetStateAction<Set<string>>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setTree: Dispatch<SetStateAction<FoundryCodeTreeItem | null>>;
};

type CodeFileWorkspaceSetters = CodeFileTreeSetters & {
  setLineage: Dispatch<SetStateAction<FoundryCodeLineage | null>>;
};

type CodeFileEditorSetters = {
  setActiveFile: Dispatch<SetStateAction<FoundryCodeFile | null>>;
  setEditorContent: Dispatch<SetStateAction<string>>;
  setFileBuffers: Dispatch<SetStateAction<Record<string, OpenFileBuffer>>>;
  setOriginalContent: Dispatch<SetStateAction<string>>;
  onSelect: (selection: Selection) => void;
};

export type UseCodeFileCreateActionsOptions = CodeFileRepositoryContext & CodeFileTreeSetters & {
  clearFileSearchResults: () => void;
  i18n: I18nApi;
  newFilePath: string;
  openFile: (path: string, targetRepoId?: string) => Promise<void>;
  setFileSearchQuery: Dispatch<SetStateAction<string>>;
  setNewFilePath: Dispatch<SetStateAction<string>>;
  setNewRepositoryTemplateOpen: Dispatch<SetStateAction<boolean>>;
  setNewRepositoryWizardTemplate: Dispatch<SetStateAction<CodeNewRepositoryTemplate | null>>;
  setShowCreateFile: Dispatch<SetStateAction<boolean>>;
};

export type UseCodeFileSaveActionsOptions = CodeFileRepositoryContext & CodeFileWorkspaceSetters & CodeFileEditorSetters & {
  activeFile: FoundryCodeFile | null;
  editorContent: string;
  fileBuffers: Record<string, OpenFileBuffer>;
  i18n: I18nApi;
  originalContent: string;
};

export type UseCodeFileMutationActionsOptions = CodeFileRepositoryContext & CodeFileWorkspaceSetters & CodeFileEditorSetters & {
  activeFile: FoundryCodeFile | null;
  fileBuffers: Record<string, OpenFileBuffer>;
  clearFileSearchResults: () => void;
  closeFileOperationDialogs: () => void;
  deleteDialogPath: string;
  editorDirty: boolean;
  openFile: (path: string, targetRepoId?: string) => Promise<void>;
  openTabs: string[];
  renameDialogPath: string;
  renameDialogValue: string;
  setChanges: Dispatch<SetStateAction<FoundryCodeChangeSummary | null>>;
  setDiffPath: Dispatch<SetStateAction<string | null>>;
  setFileSearchQuery: Dispatch<SetStateAction<string>>;
  setOpenTabs: Dispatch<SetStateAction<string[]>>;
};
