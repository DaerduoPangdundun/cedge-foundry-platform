import { useEffect, useState } from "react";
import type { DataConnectionRegistryResponse, FileExplorerRecord } from "../../../../shared/types";
import type { CodeActivityView } from "../../domain/codeTypes";
import { loadCodeDataConnectionRegistry } from "../../clients/integrations/codeDataConnectionClient";

type UseCodeDataConnectionRegistryOptions = {
  codeActivityView: CodeActivityView;
  defaultPortfolio: string;
  projectContext: FileExplorerRecord | null;
  onNotice: (message: string) => void;
};

export function useCodeDataConnectionRegistry({
  codeActivityView,
  defaultPortfolio,
  projectContext,
  onNotice
}: UseCodeDataConnectionRegistryOptions) {
  const [dataConnectionRegistry, setDataConnectionRegistry] = useState<DataConnectionRegistryResponse | null>(null);
  const [dataConnectionLoading, setDataConnectionLoading] = useState(false);
  const [selectedImportedSourceId, setSelectedImportedSourceId] = useState<string | null>(null);

  useEffect(() => {
    if (codeActivityView !== "externalSystems") return;
    let cancelled = false;
    setDataConnectionLoading(true);
    loadCodeDataConnectionRegistry({ defaultPortfolio, projectContext })
      .then((response) => {
        if (!cancelled) setDataConnectionRegistry(response);
      })
      .catch((err) => {
        if (!cancelled) {
          setDataConnectionRegistry(null);
          onNotice(err instanceof Error ? err.message : "Failed to load external systems.");
        }
      })
      .finally(() => {
        if (!cancelled) setDataConnectionLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [codeActivityView, defaultPortfolio, onNotice, projectContext]);

  return {
    dataConnectionLoading,
    dataConnectionRegistry,
    selectedImportedSourceId,
    setSelectedImportedSourceId
  };
}
