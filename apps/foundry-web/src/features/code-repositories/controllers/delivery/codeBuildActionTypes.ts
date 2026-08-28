import type { Dispatch, SetStateAction } from "react";
import type { I18nApi } from "../../../../i18n";
import type {
  FileExplorerRecord,
  FoundryCodeBranch,
  FoundryCodeBuildRecord,
  FoundryCodeCheck,
  FoundryCodeFile,
  FoundryCodeLineage,
  FoundryCodePreview,
  FoundryCodeProposal,
  FoundryCodeProjectContext,
  FoundryCodeRepo,
  SectionId,
  Selection
} from "../../../../shared/types";
import type { CodeMode } from "../../domain/codeTypes";

export type UseCodeBuildActionsOptions = {
  activeFile: FoundryCodeFile | null;
  codeProjectContext: FoundryCodeProjectContext | undefined;
  currentBranch?: FoundryCodeBranch;
  defaultPortfolio: string;
  i18n: I18nApi;
  projectContext: FileExplorerRecord | null;
  repo: FoundryCodeRepo | null;
  repoId: string;
  refreshChecksAndChanges: (targetRepoId?: string) => Promise<void>;
  setBuilds: Dispatch<SetStateAction<FoundryCodeBuildRecord[]>>;
  setChecks: Dispatch<SetStateAction<FoundryCodeCheck[]>>;
  setLineage: Dispatch<SetStateAction<FoundryCodeLineage | null>>;
  setMode: Dispatch<SetStateAction<CodeMode>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setPreview: Dispatch<SetStateAction<FoundryCodePreview | null>>;
  setProposals: Dispatch<SetStateAction<FoundryCodeProposal[]>>;
  setWorkspaceProposals: Dispatch<SetStateAction<FoundryCodeProposal[]>>;
  onNavigate: (section: SectionId) => void;
  onSelect: (selection: Selection) => void;
};
