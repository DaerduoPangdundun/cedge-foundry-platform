import { Button, Icon } from "@blueprintjs/core";
import type { WorkflowLineageAipUsageMetric, WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi, MessageKey } from "../../../../i18n";
import { compact, statusLabels } from "../../domain/WorkflowLineageModel";
import type { WorkflowLineageNodeDependencyGroup } from "./useWorkflowLineageNodeDependencies";

interface WorkflowLineageNodeCardContentProps {
  activeAipUsageMetric: WorkflowLineageAipUsageMetric;
  aipUsageValue: number | null;
  branchResourceCount: number;
  dependencyGroups: readonly WorkflowLineageNodeDependencyGroup[];
  foreignOntologyLabel?: string;
  graphColorModeLabel: string;
  i18n: I18nApi;
  node: WorkflowLineageNode;
  onToggleDependencyGroup: (group: WorkflowLineageNodeDependencyGroup) => void;
  resourceCount: number;
}

export function WorkflowLineageNodeCardContent({
  activeAipUsageMetric,
  aipUsageValue,
  branchResourceCount,
  dependencyGroups,
  foreignOntologyLabel,
  graphColorModeLabel,
  i18n,
  node,
  onToggleDependencyGroup,
  resourceCount
}: WorkflowLineageNodeCardContentProps) {
  const statusLabel = i18n.t(statusLabels[node.status]);
  const diagnostic = node.provenance.diagnostics?.[0];
  const issueLabel = diagnostic ? `${statusLabel}: ${diagnostic}` : statusLabel;
  return (
    <>
      {node.kind !== "source" ? <span className="workflow-lineage-node-port in" aria-hidden /> : null}
      {node.kind !== "output" ? <span className="workflow-lineage-node-port out" aria-hidden /> : null}
      <span className="workflow-lineage-node-header">
        <span className="workflow-lineage-node-icon"><Icon icon={node.icon as never} /></span>
        <strong title={node.label}>{compact(node.label, 25)}</strong>
        <span className="workflow-lineage-node-flags">
          {node.status === "partial" || node.status === "blocked" ? (
            <span aria-label={issueLabel} className="workflow-lineage-node-warning" title={issueLabel}>
              <Icon icon="warning-sign" />
            </span>
          ) : null}
          {foreignOntologyLabel !== undefined ? (
            <span
              aria-label={i18n.t("workflowLineage.ontology.foreign", {
                ontology: foreignOntologyLabel
              })}
              className="workflow-lineage-node-ontology-warning"
              title={i18n.t("workflowLineage.ontology.foreign", {
                ontology: foreignOntologyLabel
              })}
            >
              <Icon icon="warning-sign" />
            </span>
          ) : null}
          {branchResourceCount ? (
            <span
              aria-label={`${i18n.t("workflowLineage.resourcesOnBranch")}: ${i18n.number(branchResourceCount)}`}
              className="workflow-lineage-node-resource-badge"
              title={`${i18n.t("workflowLineage.resourcesOnBranch")}: ${i18n.number(branchResourceCount)}`}
            >
              <Icon icon="git-branch" />
              {i18n.number(branchResourceCount)}
            </span>
          ) : null}
        </span>
      </span>
      <span className="workflow-lineage-node-copy">
        <small>{compact(node.subtitle, 34)}</small>
      </span>
      <span className="workflow-lineage-node-metrics">
        {aipUsageValue !== null ? <span aria-label={`${graphColorModeLabel}: ${i18n.number(aipUsageValue)}`} className="workflow-lineage-node-aip-usage" title={`${graphColorModeLabel}: ${i18n.number(aipUsageValue)}`}><Icon icon={activeAipUsageMetric === "token_usage" ? "numerical" : "predictive-analysis"} />{i18n.number(aipUsageValue)}</span> : null}
        {dependencyGroups.map((group) => {
          const kindLabel = i18n.t(`workflowLineage.kind.${group.kind}` as MessageKey);
          const actionLabel = i18n.t(
            group.expanded
              ? "workflowLineage.dependency.hide"
              : "workflowLineage.dependency.show",
            {
              count: i18n.number(group.count),
              kind: kindLabel
            }
          );
          return (
            <Button
              active={group.expanded}
              aria-label={actionLabel}
              aria-pressed={group.expanded}
              className="workflow-lineage-node-dependency"
              icon={group.icon as never}
              key={group.id}
              minimal
              onClick={(event) => {
                event.stopPropagation();
                onToggleDependencyGroup(group);
              }}
              onDoubleClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
              small
              text={i18n.number(group.count)}
              title={actionLabel}
            />
          );
        })}
        <span aria-label={`${i18n.t("workflowLineage.detail.resources")}: ${i18n.number(resourceCount)}`} title={`${i18n.t("workflowLineage.detail.resources")}: ${i18n.number(resourceCount)}`}><Icon icon="git-branch" />{i18n.number(resourceCount)}</span>
      </span>
    </>
  );
}
