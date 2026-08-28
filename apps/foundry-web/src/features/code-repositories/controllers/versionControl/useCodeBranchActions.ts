import { useState, type Dispatch, type SetStateAction } from "react";
import type {
  FileExplorerRecord,
  FoundryCodeBranch,
  FoundryCodeBranchComparison,
  FoundryCodeChangeSummary,
  FoundryCodeDiff,
  Selection
} from "../../../../shared/types";
import {
  checkoutCodeBranch,
  compareCodeBranches,
  createCodeBranch,
  deleteCodeBranch,
  mergeCodeBranch
} from "../../clients/version-control/codeBranchClient";

type UseCodeBranchActionsOptions = {
  branchCompareBase: string;
  branchCompareHead: string;
  branchComparison: FoundryCodeBranchComparison | null;
  defaultPortfolio: string;
  loadRepo: (repoId: string) => Promise<boolean>;
  mergeMessage: string;
  newBranchName: string;
  projectContext: FileExplorerRecord | null;
  repoId: string;
  resetOpenFiles: () => void;
  setBranchComparison: Dispatch<SetStateAction<FoundryCodeBranchComparison | null>>;
  setBranches: Dispatch<SetStateAction<FoundryCodeBranch[]>>;
  setChanges: Dispatch<SetStateAction<FoundryCodeChangeSummary | null>>;
  setDiff: Dispatch<SetStateAction<FoundryCodeDiff | null>>;
  setDiffPath: Dispatch<SetStateAction<string | null>>;
  setMergeMessage: Dispatch<SetStateAction<string>>;
  setNewBranchName: Dispatch<SetStateAction<string>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  onSelect: (selection: Selection) => void;
};

export function useCodeBranchActions({
  branchCompareBase,
  branchCompareHead,
  branchComparison,
  defaultPortfolio,
  loadRepo,
  mergeMessage,
  newBranchName,
  projectContext,
  repoId,
  resetOpenFiles,
  setBranchComparison,
  setBranches,
  setChanges,
  setDiff,
  setDiffPath,
  setMergeMessage,
  setNewBranchName,
  setNotice,
  onSelect
}: UseCodeBranchActionsOptions) {
  const [creatingBranch, setCreatingBranch] = useState(false);
  const [deletingBranch, setDeletingBranch] = useState("");
  const [comparingBranch, setComparingBranch] = useState(false);
  const [mergingBranch, setMergingBranch] = useState(false);

  async function handleBranchChange(branchName: string) {
    if (!repoId) return false;
    setNotice(null);
    try {
      const result = await checkoutCodeBranch(repoId, { defaultPortfolio, projectContext }, branchName);
      setBranches(result.branches);
      resetOpenFiles();
      await loadRepo(repoId);
      setNotice(`Checked out ${result.branch.name}.`);
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to checkout branch.");
      return false;
    }
  }

  async function handleCreateBranch(checkout: boolean) {
    if (!repoId) return false;
    const name = newBranchName.trim();
    if (!name) return false;
    setCreatingBranch(true);
    setNotice(null);
    try {
      const result = await createCodeBranch(repoId, { defaultPortfolio, projectContext }, name, checkout);
      setBranches(result.branches);
      setNewBranchName("");
      if (checkout) {
        resetOpenFiles();
        await loadRepo(repoId);
      }
      setNotice(checkout ? `Created and checked out ${result.branch.name}.` : `Created branch ${result.branch.name}.`);
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to create branch.");
      return false;
    } finally {
      setCreatingBranch(false);
    }
  }

  async function handleDeleteBranch(branchName: string) {
    if (!repoId || !branchName) return false;
    setDeletingBranch(branchName);
    setNotice(null);
    try {
      const result = await deleteCodeBranch(repoId, { defaultPortfolio, projectContext }, branchName);
      setBranches(result.branches);
      setNotice(`Deleted branch ${result.branch}.`);
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to delete branch.");
      return false;
    } finally {
      setDeletingBranch("");
    }
  }

  async function handleCompareBranches(base = branchCompareBase, head = branchCompareHead) {
    if (!repoId) return;
    if (!base || !head || base === head) {
      setNotice("Choose two different branches to compare.");
      return;
    }
    setComparingBranch(true);
    setNotice(null);
    try {
      const result = await compareCodeBranches(repoId, { defaultPortfolio, projectContext }, base, head);
      setBranchComparison(result.comparison);
      setDiff({
        repoId: result.comparison.repoId,
        branch: `${result.comparison.base}...${result.comparison.head}`,
        generatedAt: result.comparison.generatedAt,
        diff: result.comparison.diff,
        truncated: result.comparison.diffTruncated
      });
      setDiffPath(`${result.comparison.base}...${result.comparison.head}`);
      onSelect({ type: "foundryCodeBranchComparison", id: `${base}...${head}`, payload: result.comparison });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to compare branches.");
    } finally {
      setComparingBranch(false);
    }
  }

  async function handleMergeBranch(dryRun: boolean) {
    if (!repoId) return;
    const source = branchComparison?.head || branchCompareHead;
    const target = branchComparison?.base || branchCompareBase;
    if (!source || !target || source === target) {
      setNotice("Choose two different branches before merging.");
      return;
    }
    setMergingBranch(true);
    setNotice(null);
    try {
      const result = await mergeCodeBranch(repoId, { defaultPortfolio, projectContext }, {
        source,
        target,
        dryRun,
        message: mergeMessage.trim() || undefined
      });
      setBranches(result.branches);
      setChanges(result.changes);
      if (dryRun) {
        setNotice(`Merge validation passed: ${source} can merge into ${target}.`);
      } else {
        await loadRepo(repoId);
        setBranchComparison(null);
        setMergeMessage("");
        setNotice(result.commit ? `Merged ${source} into ${target} at ${result.commit.shortHash}.` : `Merged ${source} into ${target}.`);
        if (result.commit) {
          onSelect({ type: "foundryCodeCommit", id: result.commit.hash, payload: result.commit });
        }
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to merge branch.");
    } finally {
      setMergingBranch(false);
    }
  }

  return {
    comparingBranch,
    creatingBranch,
    deletingBranch,
    handleBranchChange,
    handleCompareBranches,
    handleCreateBranch,
    handleDeleteBranch,
    handleMergeBranch,
    mergingBranch
  };
}
