import type { PlatformObjectQueryResponse } from "#shared/objects";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { useEffect, useMemo, useState } from "react";
import type { DatasetPreviewTable } from "../../../dataset-preview/domain/datasetPreviewModel";
import { apiGet } from "../../../../shared/api";
import {
  workflowLineageObjectPreviewRequest,
  workflowLineageObjectPreviewTable
} from "./WorkflowLineageObjectPreviewModel";

export function useWorkflowLineageObjectPreview({
  locale,
  node,
  projectId
}: {
  locale: string;
  node: WorkflowLineageNode | undefined;
  projectId: string | null;
}): { active: boolean; error: boolean; loading: boolean; table: DatasetPreviewTable | null } {
  const request = useMemo(
    () => workflowLineageObjectPreviewRequest(node, projectId),
    [node, projectId]
  );
  const [state, setState] = useState<{
    error: boolean;
    loading: boolean;
    requestUrl: string | null;
    table: DatasetPreviewTable | null;
  }>({ error: false, loading: false, requestUrl: null, table: null });

  useEffect(() => {
    if (!request || !node) {
      setState({ error: false, loading: false, requestUrl: null, table: null });
      return;
    }
    let cancelled = false;
    setState({ error: false, loading: true, requestUrl: request.url, table: null });
    apiGet<PlatformObjectQueryResponse>(request.url)
      .then((response) => {
        if (!cancelled) {
          setState({
            error: false,
            loading: false,
            requestUrl: request.url,
            table: workflowLineageObjectPreviewTable(node, response, locale)
          });
        }
      })
      .catch(() => {
        if (!cancelled) setState({ error: true, loading: false, requestUrl: request.url, table: null });
      });
    return () => {
      cancelled = true;
    };
  }, [locale, node, request]);

  if (state.requestUrl !== request?.url) {
    return { active: Boolean(request), error: false, loading: Boolean(request), table: null };
  }
  return { active: Boolean(request), error: state.error, loading: state.loading, table: state.table };
}
