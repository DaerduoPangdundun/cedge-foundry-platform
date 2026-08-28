import type { Dispatch, SetStateAction } from "react";
import type {
  FileExplorerRecord,
  FoundryCodeChangeSummary,
  FoundryCodeDiff,
  Selection
} from "../../../../shared/types";
import { loadCodeDiff } from "../../clients/codeFileClient";

type UseCodeDiffActionsOptions = {
  defaultPortfolio: string;
  openFile: (path: string) => Promise<void>;
  projectContext: FileExplorerRecord | null;
  repoId: string;
  setDiff: Dispatch<SetStateAction<FoundryCodeDiff | null>>;
  setDiffPath: Dispatch<SetStateAction<string | null>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  onSelect: (selection: Selection) => void;
};

export function useCodeDiffActions({
  defaultPortfolio,
  openFile,
  projectContext,
  repoId,
  setDiff,
  setDiffPath,
  setNotice,
  onSelect
}: UseCodeDiffActionsOptions) {
  async function handleShowAllDiff() {
    if (!repoId) return;
    setNotice(null);
    try {
      const result = await loadCodeDiff(repoId, { defaultPortfolio, projectContext });
      setDiff(result.diff);
      setDiffPath(null);
      onSelect({ type: "foundryCodeDiff", id: repoId, payload: result.diff });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to load diff.");
    }
  }

  async function handleSelectChangeFile(file: FoundryCodeChangeSummary["files"][number]) {
    if (!repoId) return;
    setNotice(null);
    try {
      const result = await loadCodeDiff(repoId, { defaultPortfolio, projectContext }, file.path);
      setDiff(result.diff);
      setDiffPath(file.path);
      if (file.status !== "deleted") {
        await openFile(file.path);
      }
      onSelect({ type: "foundryCodeDiff", id: file.path, payload: result.diff });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to load file diff.");
    }
  }

  return {
    handleSelectChangeFile,
    handleShowAllDiff
  };
}
