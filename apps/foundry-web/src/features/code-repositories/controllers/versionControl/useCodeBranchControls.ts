import { useEffect, useState } from "react";
import type { FoundryCodeBranch, FoundryCodeBranchComparison } from "../../../../shared/types";

export function useCodeBranchControls(branches: FoundryCodeBranch[]) {
  const [newBranchName, setNewBranchName] = useState("");
  const [branchCompareBase, setBranchCompareBase] = useState("");
  const [branchCompareHead, setBranchCompareHead] = useState("");
  const [branchComparison, setBranchComparison] = useState<FoundryCodeBranchComparison | null>(null);
  const [mergeMessage, setMergeMessage] = useState("");

  useEffect(() => {
    if (!branches.length) return;
    const current = branches.find((branch) => branch.current) ?? branches[0];
    const fallbackHead = branches.find((branch) => branch.name !== current.name) ?? current;
    setBranchCompareBase((value) => branches.some((branch) => branch.name === value) ? value : current.name);
    setBranchCompareHead((value) => branches.some((branch) => branch.name === value) ? value : fallbackHead.name);
  }, [branches]);

  return {
    branchCompareBase,
    branchCompareHead,
    branchComparison,
    mergeMessage,
    newBranchName,
    setBranchCompareBase,
    setBranchCompareHead,
    setBranchComparison,
    setMergeMessage,
    setNewBranchName
  };
}
