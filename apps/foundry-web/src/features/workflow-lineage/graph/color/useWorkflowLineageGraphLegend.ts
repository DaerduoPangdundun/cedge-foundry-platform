import { useMemo } from "react";
import type { IconName } from "@blueprintjs/icons";
import type {
  WorkflowLineageAipUsageMetric,
  WorkflowLineageAipUsageOutcome,
  WorkflowLineageCustomColorGroup,
  WorkflowLineageGraphColorMode,
  WorkflowLineageNode
} from "#shared/workflow-lineage";
import type { I18nApi, MessageKey } from "../../../../i18n";
import { statusLabels } from "../../domain/WorkflowLineageModel";
import {
  workflowLineageAipUsage,
  workflowLineageAipUsageValue
} from "../../panels/WorkflowLineageAipUsagePanel";
import {
  workflowLineageActionRule,
  workflowLineageOntologyStatus
} from "../../controllers/WorkflowLineageControllerUtils";
import {
  workflowLineageMetadataColorAccent,
  workflowLineageMetadataColorModes,
  workflowLineageMetadataColorValue,
  type WorkflowLineageMetadataColorMode
} from "./WorkflowLineageOfficialColorModes";

export interface WorkflowLineageGraphLegendItem {
  color?: string;
  count: number;
  icon?: IconName;
  label: string;
  value: string;
}

export function useWorkflowLineageGraphLegend({
  aipUsageNodes,
  aipUsageOutcome,
  customColorGroups,
  graphColorMode,
  graphMemberNodes,
  i18n
}: {
  aipUsageNodes: readonly WorkflowLineageNode[];
  aipUsageOutcome: WorkflowLineageAipUsageOutcome;
  customColorGroups: readonly WorkflowLineageCustomColorGroup[];
  graphColorMode: WorkflowLineageGraphColorMode;
  graphMemberNodes: readonly WorkflowLineageNode[];
  i18n: I18nApi;
}): WorkflowLineageGraphLegendItem[] {
  return useMemo(() => {
    if (graphColorMode === "custom") {
      return customColorGroups.map((group) => ({
        color: group.color,
        count: group.nodeIds.length,
        label: group.name,
        value: group.id
      }));
    }

    if (graphColorMode === "modelRequests" || graphColorMode === "tokenUsage") {
      const metric: WorkflowLineageAipUsageMetric = graphColorMode === "modelRequests"
        ? "model_requests"
        : "token_usage";
      return aipUsageNodes.flatMap((node) => {
        const usage = workflowLineageAipUsage(node);
        return usage ? [{
          count: workflowLineageAipUsageValue(usage, metric, aipUsageOutcome),
          label: node.label,
          value: node.id.replace(/[^a-zA-Z0-9_-]+/g, "-")
        }] : [];
      }).sort((left, right) => right.count - left.count || left.label.localeCompare(right.label, i18n.locale));
    }

    const counts = new Map<string, number>();
    const icons = new Map<string, IconName>();
    graphMemberNodes.forEach((node) => {
      const value = workflowLineageMetadataColorModes.includes(graphColorMode as WorkflowLineageMetadataColorMode)
        ? workflowLineageMetadataColorValue(node, graphColorMode as WorkflowLineageMetadataColorMode)
        : graphColorMode === "nodeType"
        ? node.kind
        : graphColorMode === "ontologyStatus"
          ? workflowLineageOntologyStatus(node)
          : graphColorMode === "actionRule"
            ? workflowLineageActionRule(node)
          : graphColorMode === "status"
            ? node.status
            : graphColorMode === "branch"
              ? node.branchState
              : null;
      if (!value) return;
      counts.set(value, (counts.get(value) ?? 0) + 1);
      if (graphColorMode === "nodeType" && !icons.has(value)) {
        icons.set(value, node.icon as IconName);
      }
    });

    return Array.from(counts.entries()).map(([value, count]) => ({
      ...(graphColorMode === "nodeType" ? { icon: icons.get(value) } : {}),
      ...(workflowLineageMetadataColorModes.includes(graphColorMode as WorkflowLineageMetadataColorMode)
        ? { color: workflowLineageMetadataColorAccent(value, graphColorMode as WorkflowLineageMetadataColorMode) }
        : {}),
      count,
      label: graphColorMode === "nodeType"
        ? i18n.t(`workflowLineage.kind.${value}` as MessageKey)
        : workflowLineageMetadataColorModes.includes(graphColorMode as WorkflowLineageMetadataColorMode)
          ? metadataLegendLabel(value, graphColorMode as WorkflowLineageMetadataColorMode, i18n)
        : graphColorMode === "ontologyStatus"
          ? i18n.t(`workflowLineage.ontologyStatus.${value}` as MessageKey)
          : graphColorMode === "actionRule"
            ? i18n.t(`workflowLineage.actionRule.${value}` as MessageKey)
          : graphColorMode === "status"
            ? i18n.t(statusLabels[value as keyof typeof statusLabels])
            : value === "live"
              ? i18n.t("common.mainBranch")
              : i18n.t(value === "changed" ? "workflowLineage.legend.changed" : "workflowLineage.legend.branch"),
      value
    })).sort((left, right) => left.label.localeCompare(right.label, i18n.locale));
  }, [aipUsageNodes, aipUsageOutcome, customColorGroups, graphColorMode, graphMemberNodes, i18n]);
}

function metadataLegendLabel(
  value: string,
  mode: WorkflowLineageMetadataColorMode,
  i18n: I18nApi
): string {
  if (mode === "outOfDateFunctions") {
    return i18n.t(`workflowLineage.colorValue.${value}` as MessageKey);
  }
  if (mode === "usage" || mode === "applicationViews") {
    return i18n.t("workflowLineage.colorValue.views", { count: i18n.number(Number(value)) });
  }
  if (mode === "lastModified" && /^\d{4}-\d{2}$/.test(value)) {
    return new Intl.DateTimeFormat(i18n.locale, { month: "short", year: "numeric" })
      .format(new Date(`${value}-01T00:00:00.000Z`));
  }
  if (mode === "automationExpiration" && Number.isFinite(Date.parse(value))) {
    return new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium" }).format(new Date(value));
  }
  return value;
}
