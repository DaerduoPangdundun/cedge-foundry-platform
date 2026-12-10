import type { FoundryCodeTreeItem } from "../../../../shared/types";
import type { KeyboardEvent } from "react";

export type CodeExplorerProps = {
  allowFolders?: boolean;
  acceptedFileTypes?: string;
  newFilePlaceholder?: string;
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
  onDeleteDirectory?: (path: string) => void;
  onLoadDirectory: (item: FoundryCodeTreeItem) => Promise<void>;
  onNewFilePathChange: (path: string) => void;
  onOpenFile: (path: string) => void;
  onRenameFile: (path: string) => void;
  onRenameDirectory?: (path: string) => void;
  onSearchQueryChange: (query: string) => void;
  onToggleCreateFile: () => void;
  onUploadFile: (file: File) => void;
};

export type CodeTreeNodeProps = {
  item: FoundryCodeTreeItem;
  activePath?: string;
  level?: number;
  selectedPath: string;
  expandedPaths: Set<string>;
  loadingPaths: Set<string>;
  onActivate: (item: FoundryCodeTreeItem) => void;
  onSelect: (path: string) => void;
  onContextMenu: (item: FoundryCodeTreeItem, anchor: HTMLElement, x: number, y: number) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>, item: FoundryCodeTreeItem) => void;
};
