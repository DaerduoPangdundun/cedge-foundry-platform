import type {
  FileExplorerRecord,
  PlatformAuthSessionResponse,
  PlatformRuntimeResponse,
  SectionId,
  Selection,
  ThemeMode
} from "../../../../shared/types";

export type CodeRepositoriesProps = {
  authSession: PlatformAuthSessionResponse | null;
  projectContext: FileExplorerRecord | null;
  query: string;
  runtime: PlatformRuntimeResponse | null;
  selection: Selection;
  theme: ThemeMode;
  onNavigate: (section: SectionId) => void;
  onOpenWorkflowLineage?: (resourceId: string) => void;
  onSelect: (selection: Selection) => void;
};
