import { useState, type Dispatch, type SetStateAction } from "react";
import type {
  FileExplorerRecord,
  FoundryCodeBranch,
  FoundryCodeChangeSummary,
  FoundryCodeCommit,
  FoundryCodeDiff,
  Selection
} from "../../../../shared/types";
import { createCodeCommit, loadCodeCommitRefreshState } from "../../clients/version-control/codeCommitClient";

type UseCodeCommitActionsOptions = {
  autoGenerateCommitMessages: boolean;
  changes: FoundryCodeChangeSummary | null;
  commitTargetPaths: string[];
  defaultPortfolio: string;
  projectContext: FileExplorerRecord | null;
  repoId: string;
  resetCommitSelection: () => void;
  saveDirtyOpenFiles: () => Promise<boolean>;
  setBranches: Dispatch<SetStateAction<FoundryCodeBranch[]>>;
  setChanges: Dispatch<SetStateAction<FoundryCodeChangeSummary | null>>;
  setCommits: Dispatch<SetStateAction<FoundryCodeCommit[]>>;
  setDiff: Dispatch<SetStateAction<FoundryCodeDiff | null>>;
  setDiffPath: Dispatch<SetStateAction<string | null>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  onSelect: (selection: Selection) => void;
};

export function useCodeCommitActions({
  autoGenerateCommitMessages,
  changes,
  commitTargetPaths,
  defaultPortfolio,
  projectContext,
  repoId,
  resetCommitSelection,
  saveDirtyOpenFiles,
  setBranches,
  setChanges,
  setCommits,
  setDiff,
  setDiffPath,
  setNotice,
  onSelect
}: UseCodeCommitActionsOptions) {
  const [commitMessage, setCommitMessage] = useState("");
  const [committing, setCommitting] = useState(false);

  async function handleCommit() {
    if (!repoId) return;
    const files = commitTargetPaths;
    if (changes?.files.length && !files.length) {
      setNotice("Select at least one changed file to commit.");
      return;
    }
    if (!autoGenerateCommitMessages && !commitMessage.trim()) {
      setNotice("Enter a commit message before committing these changes.");
      return;
    }
    setCommitting(true);
    setNotice(null);
    try {
      const saved = await saveDirtyOpenFiles();
      if (!saved) return;
      const message = commitMessage.trim() || (
        files.length === 1
          ? `Update ${files[0]}`
          : files.length
            ? `Update ${files.length} code files`
            : "Update code repository"
      );
      const result = await createCodeCommit(repoId, { defaultPortfolio, projectContext }, {
        message,
        files: files.length ? files : undefined
      });
      const refreshState = await loadCodeCommitRefreshState(repoId, { defaultPortfolio, projectContext });
      setBranches(refreshState.branches);
      setChanges(result.changes);
      setDiff(refreshState.diff);
      setDiffPath(null);
      setCommits(refreshState.commits);
      setCommitMessage("");
      resetCommitSelection();
      setNotice(`Committed ${result.commit.shortHash}.`);
      onSelect({ type: "foundryCodeCommit", id: result.commit.hash, payload: result.commit });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to commit changes.");
    } finally {
      setCommitting(false);
    }
  }

  return {
    commitMessage,
    committing,
    handleCommit,
    setCommitMessage
  };
}
