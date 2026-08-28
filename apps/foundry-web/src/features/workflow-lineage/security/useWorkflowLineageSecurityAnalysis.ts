import { useCallback, useEffect, useRef, useState } from "react";
import type { PlatformProjectPrincipalRecord } from "#shared/projects";
import type { WorkflowLineageSecurityAnalysisResponse } from "#shared/workflow-lineage";
import {
  loadWorkflowLineageSecurityAnalysis,
  loadWorkflowLineageSecurityPrincipals
} from "../client/workflowLineageClient";

export function useWorkflowLineageSecurityAnalysis({
  locale,
  projectId
}: {
  locale: string;
  projectId: string | null;
}) {
  const [analysis, setAnalysis] = useState<WorkflowLineageSecurityAnalysisResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [directoryBusy, setDirectoryBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [principals, setPrincipals] = useState<PlatformProjectPrincipalRecord[]>([]);
  const [query, setQuery] = useState("");
  const directoryRequestRef = useRef(0);

  useEffect(() => {
    setAnalysis(null);
    setError(null);
    setOpen(false);
    setPrincipals([]);
    setQuery("");
  }, [projectId]);

  useEffect(() => {
    if (!open || !projectId) return;
    const requestId = ++directoryRequestRef.current;
    const timeout = window.setTimeout(() => {
      setDirectoryBusy(true);
      setError(null);
      void loadWorkflowLineageSecurityPrincipals(projectId, query)
        .then((response) => {
          if (directoryRequestRef.current !== requestId) return;
          setPrincipals(response.items);
        })
        .catch((reason: unknown) => {
          if (directoryRequestRef.current !== requestId) return;
          setPrincipals([]);
          setError(errorMessage(reason));
        })
        .finally(() => {
          if (directoryRequestRef.current === requestId) setDirectoryBusy(false);
        });
    }, query ? 250 : 0);
    return () => window.clearTimeout(timeout);
  }, [open, projectId, query]);

  const analyze = useCallback(async (principal: PlatformProjectPrincipalRecord) => {
    if (!projectId) return null;
    setBusy(true);
    setError(null);
    try {
      const response = await loadWorkflowLineageSecurityAnalysis(projectId, principal.principalId, locale);
      setAnalysis(response);
      setOpen(false);
      return response;
    } catch (reason) {
      setError(errorMessage(reason));
      return null;
    } finally {
      setBusy(false);
    }
  }, [locale, projectId]);

  return {
    analysis,
    analyze,
    busy,
    close: () => setOpen(false),
    directoryBusy,
    error,
    open,
    openDialog: () => {
      setError(null);
      setOpen(true);
    },
    principals,
    query,
    setQuery
  };
}

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}
