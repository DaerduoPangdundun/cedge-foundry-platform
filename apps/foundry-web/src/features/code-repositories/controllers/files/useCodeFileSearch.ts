import { useCallback, useEffect, useState } from "react";
import type { FileExplorerRecord, FoundryCodeTreeItem } from "../../../../shared/types";
import { searchCodeRepositoryFiles } from "../../clients/codeRepositoryClient";

type UseCodeFileSearchOptions = {
  defaultPortfolio: string;
  projectContext: FileExplorerRecord | null;
  repoId: string;
  query: string;
  onNotice: (message: string) => void;
};

export function useCodeFileSearch({ defaultPortfolio, projectContext, repoId, query, onNotice }: UseCodeFileSearchOptions) {
  const [results, setResults] = useState<FoundryCodeTreeItem[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [searching, setSearching] = useState(false);

  const clearResults = useCallback(() => {
    setResults([]);
    setTruncated(false);
  }, []);

  useEffect(() => {
    const queryText = query.trim();
    if (!repoId || queryText.length < 2) {
      clearResults();
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const handle = window.setTimeout(() => {
      searchCodeRepositoryFiles(repoId, queryText, { defaultPortfolio, projectContext })
        .then((result) => {
          if (!active) return;
          setResults(result.files);
          setTruncated(result.truncated);
        })
        .catch((err) => {
          if (!active) return;
          onNotice(err instanceof Error ? err.message : "Failed to search files.");
          clearResults();
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(handle);
    };
  }, [clearResults, defaultPortfolio, onNotice, projectContext, query, repoId]);

  return {
    clearResults,
    results,
    searching,
    truncated
  };
}
