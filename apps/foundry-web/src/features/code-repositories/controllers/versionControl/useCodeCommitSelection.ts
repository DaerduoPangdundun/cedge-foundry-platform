import { useEffect, useState } from "react";
import type { FoundryCodeChangeSummary } from "../../../../shared/types";

export function useCodeCommitSelection(changes: FoundryCodeChangeSummary | null) {
  const [selectedCommitPaths, setSelectedCommitPaths] = useState<string[]>([]);
  const [selectionTouched, setSelectionTouched] = useState(false);

  useEffect(() => {
    const paths = (changes?.files ?? []).map((file) => file.path);
    if (!paths.length) {
      setSelectedCommitPaths([]);
      setSelectionTouched(false);
      return;
    }
    setSelectedCommitPaths((current) => {
      const available = new Set(paths);
      const filtered = current.filter((path) => available.has(path));
      return selectionTouched ? filtered : paths;
    });
  }, [changes, selectionTouched]);

  function toggleCommitPath(path: string, selected: boolean) {
    setSelectionTouched(true);
    setSelectedCommitPaths((current) => {
      const next = new Set(current);
      if (selected) next.add(path);
      else next.delete(path);
      return [...next];
    });
  }

  function toggleAllCommitPaths(selected: boolean) {
    setSelectionTouched(true);
    setSelectedCommitPaths(selected ? (changes?.files ?? []).map((file) => file.path) : []);
  }

  function resetCommitSelection() {
    setSelectionTouched(false);
    setSelectedCommitPaths([]);
  }

  return {
    resetCommitSelection,
    selectedCommitPaths,
    toggleAllCommitPaths,
    toggleCommitPath
  };
}
