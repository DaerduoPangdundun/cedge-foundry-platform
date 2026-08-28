import type { FoundryCodeTreeItem } from "../../../../shared/types";

export type CodeExplorerProps = {
  activePath?: string;
  creatingFile: boolean;
  fileSearchQuery: string;
  fileSearchResults: FoundryCodeTreeItem[];
  fileSearchTruncated: boolean;
  loadingTreePaths: Set<string>;
  newFilePath: string;
  searchingFiles: boolean;
  showCreateFile: boolean;
  tree: FoundryCodeTreeItem | null;
  onCreateFile: () => void;
  onCreateFolder: () => void;
  onDeleteFile: (path: string) => void;
  onLoadDirectory: (item: FoundryCodeTreeItem) => Promise<void>;
  onNewFilePathChange: (path: string) => void;
  onOpenFile: (path: string) => void;
  onRenameFile: (path: string) => void;
  onSearchQueryChange: (query: string) => void;
  onToggleCreateFile: () => void;
};

export type CodeTreeNodeProps = {
  item: FoundryCodeTreeItem;
  activePath?: string;
  level?: number;
  loadingPaths: Set<string>;
  onCreateFileAt: (basePath: string) => void;
  onCreateFolderAt: (basePath: string) => void;
  onDeleteFile: (path: string) => void;
  onLoadDirectory: (item: FoundryCodeTreeItem) => Promise<void>;
  onOpen: (item: FoundryCodeTreeItem) => void;
  onRenameFile: (path: string) => void;
};
