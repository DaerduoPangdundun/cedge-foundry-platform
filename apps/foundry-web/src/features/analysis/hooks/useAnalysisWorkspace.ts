import type { AnalysisWorkspaceResponse } from "#shared/analysis";
import { useEffect, useState } from "react";
import { loadAnalysisWorkspace } from "../services/analysisService";

export function useAnalysisWorkspace({
  locale,
  ontologyVersion,
  projectId
}: {
  locale: string;
  ontologyVersion?: string;
  projectId?: string;
}) {
  const [workspace, setWorkspace] = useState<AnalysisWorkspaceResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadAnalysisWorkspace(locale, projectId)
      .then((result) => {
        if (!cancelled) setWorkspace(result);
      })
      .catch(() => {
        if (!cancelled) setWorkspace(null);
      });
    return () => {
      cancelled = true;
    };
  }, [locale, ontologyVersion, projectId]);

  return workspace;
}
