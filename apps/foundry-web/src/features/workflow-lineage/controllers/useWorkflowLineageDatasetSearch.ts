import { useEffect, useState } from "react";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import { searchWorkflowLineageDatasets } from "../client/workflowLineageClient";

export type WorkflowLineageDatasetSearchResult =
  | { status: "loading" | "failed" }
  | { status: "ready"; items: Array<Pick<PlatformProjectResourceRecord, "projectId" | "resourceId" | "name">>; hasMore: boolean };

export function useWorkflowLineageDatasetSearch(projectId: string | null, query: string): WorkflowLineageDatasetSearchResult | null {
  const term = query.trim();
  const [result, setResult] = useState<{
    projectId: string;
    term: string;
    data: WorkflowLineageDatasetSearchResult;
  } | null>(null);

  useEffect(() => {
    setResult(null);
    if (!projectId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void searchWorkflowLineageDatasets(projectId, term, controller.signal).then(response => {
        if (controller.signal.aborted) return;
        const items = response.items.filter(resource => resource.projectId === projectId
          && resource.resourceType === "dataset" && resource.status === "active");
        setResult({ projectId, term, data: { status: "ready", items, hasMore: Boolean(response.page.nextCursor) } });
      }).catch(() => {
        if (!controller.signal.aborted) setResult({ projectId, term, data: { status: "failed" } });
      });
    }, 160);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, term]);

  if (!projectId) return null;
  return result?.projectId === projectId && result.term === term ? result.data : { status: "loading" };
}
