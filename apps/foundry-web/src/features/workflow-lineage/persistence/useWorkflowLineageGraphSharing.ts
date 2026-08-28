import { useCallback, useState } from "react";
import type {
  WorkflowLineageEdge,
  WorkflowLineageGraphColorMode,
  WorkflowLineageNode,
  WorkflowLineageOntologyPermission,
  WorkflowLineageResourcePermission,
  WorkflowLineageTextNode
} from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import { copyWorkflowLineageText } from "../controllers/WorkflowLineageControllerUtils";
import { downloadWorkflowLineageSvg } from "../graph/WorkflowLineageGraphExport";

export function useWorkflowLineageGraphSharing({
  graphColorMode,
  graphEdges,
  graphNodes,
  graphSaved,
  i18n,
  setNotice,
  textNodes,
  workflowName
}: {
  graphColorMode: WorkflowLineageGraphColorMode;
  graphEdges: readonly WorkflowLineageEdge[];
  graphNodes: readonly WorkflowLineageNode[];
  graphSaved: boolean;
  i18n: I18nApi;
  setNotice: (notice: string | null) => void;
  textNodes: readonly WorkflowLineageTextNode[];
  workflowName: string;
}) {
  const [graphShareCopied, setGraphShareCopied] = useState(false);
  const [graphShareFallbackUrl, setGraphShareFallbackUrl] = useState<string | null>(null);

  const copySavedGraphLink = useCallback(async () => {
    if (typeof window === "undefined" || !graphSaved) return;
    const url = new URL(window.location.href);
    url.searchParams.set("section", "workflowLineage");
    url.searchParams.set("openSavedGraph", "1");
    const copied = await copyWorkflowLineageText(url.toString());
    if (!copied) {
      setGraphShareCopied(false);
      setGraphShareFallbackUrl(url.toString());
      setNotice(i18n.t("workflowLineage.notice.graphLinkCopyFailed"));
      return;
    }
    setGraphShareCopied(true);
    setGraphShareFallbackUrl(null);
    setNotice(i18n.t("workflowLineage.notice.graphLinkCopied"));
  }, [graphSaved, i18n, setNotice]);

  const exportGraphSvg = useCallback((permissions?: {
    ontology?: ReadonlyMap<string, WorkflowLineageOntologyPermission>;
    resource?: ReadonlyMap<string, WorkflowLineageResourcePermission>;
  }) => {
    if (!downloadWorkflowLineageSvg({
      edges: graphEdges,
      graphColorMode,
      nodes: graphNodes,
      ontologyPermissionByNodeId: permissions?.ontology,
      resourcePermissionByNodeId: permissions?.resource,
      textNodes,
      workflowName
    })) return;
    setNotice(i18n.t("workflowLineage.notice.graphExported"));
  }, [graphColorMode, graphEdges, graphNodes, i18n, setNotice, textNodes, workflowName]);

  return {
    copySavedGraphLink,
    exportGraphSvg,
    graphShareCopied,
    graphShareFallbackUrl,
    setGraphShareFallbackUrl
  };
}
