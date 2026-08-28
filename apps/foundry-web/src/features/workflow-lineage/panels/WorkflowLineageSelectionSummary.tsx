import { Button, Tag } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi, MessageKey } from "../../../i18n";
import { statusIntent } from "../../../shared/utils";
import { statusLabels } from "../domain/WorkflowLineageModel";

export function WorkflowLineageSelectionSummary({
  i18n,
  nodes,
  onClear,
  onDeleteResources,
  onPublishWorkshop,
  onUpdateActionCriteria,
  onUpgradeFunctions,
  onUpgradeWorkshopFunctions,
  onReplaceModels,
  onRemove
}: {
  i18n: I18nApi;
  nodes: WorkflowLineageNode[];
  onClear: () => void;
  onDeleteResources?: () => void;
  onPublishWorkshop?: () => void;
  onUpdateActionCriteria?: () => void;
  onUpgradeFunctions?: () => void;
  onUpgradeWorkshopFunctions?: () => void;
  onReplaceModels?: () => void;
  onRemove: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const kindCounts = useMemo(() => countWorkflowLineageNodeValues(nodes, (node) => node.kind), [nodes]);
  const statusCounts = useMemo(() => countWorkflowLineageNodeValues(nodes, (node) => node.status), [nodes]);

  async function copyNames() {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    await navigator.clipboard.writeText(nodes.map((node) => node.label).join("\n"));
    setCopied(true);
  }

  return (
    <aside
      aria-label={i18n.t("workflowLineage.multiSelection.title", { count: i18n.number(nodes.length) })}
      className="workflow-lineage-multi-selection-panel workflow-lineage-floating-ui"
    >
      <header>
        <div>
          <small>{i18n.t("workflowLineage.multiSelection.histogram")}</small>
          <strong>{i18n.t("workflowLineage.multiSelection.title", { count: i18n.number(nodes.length) })}</strong>
        </div>
        <Button
          aria-label={i18n.t("workflowLineage.multiSelection.clear")}
          icon="cross"
          minimal
          onClick={onClear}
          small
          title={i18n.t("workflowLineage.multiSelection.clear")}
        />
      </header>
      <section>
        <strong>{i18n.t("workflowLineage.multiSelection.nodeTypes")}</strong>
        {kindCounts.map(([kind, count]) => (
          <span key={kind}>
            {i18n.t(`workflowLineage.kind.${kind}` as MessageKey)}
            <Tag minimal>{i18n.number(count)}</Tag>
          </span>
        ))}
      </section>
      <section>
        <strong>{i18n.t("workflowLineage.multiSelection.statuses")}</strong>
        {statusCounts.map(([status, count]) => (
          <span key={status}>
            {i18n.t(statusLabels[status as keyof typeof statusLabels])}
            <Tag minimal intent={statusIntent(status as WorkflowLineageNode["status"])}>{i18n.number(count)}</Tag>
          </span>
        ))}
      </section>
      <footer>
        <Button icon={copied ? "tick" : "clipboard"} onClick={() => { void copyNames(); }} outlined small>
          {i18n.t(copied ? "workflowLineage.multiSelection.namesCopied" : "workflowLineage.multiSelection.copyNames")}
        </Button>
        <Button icon="trash" intent="danger" onClick={onRemove} outlined small>
          {i18n.t("workflowLineage.graphActions.removeFromGraph")}
        </Button>
        {onDeleteResources ? (
          <Button icon="trash" intent="danger" onClick={onDeleteResources} small>
            {i18n.t("workflowLineage.bulkDelete.deleteResources")}
          </Button>
        ) : null}
        {onPublishWorkshop ? (
          <Button icon="cloud-upload" intent="primary" onClick={onPublishWorkshop} small>
            {i18n.t("workflowLineage.bulkPublish.publishWorkshop")}
          </Button>
        ) : null}
        {onUpdateActionCriteria ? (
          <Button icon="form" intent="primary" onClick={onUpdateActionCriteria} small>
            {i18n.t("workflowLineage.bulkActionCriteria.update")}
          </Button>
        ) : null}
        {onUpgradeFunctions ? (
          <Button icon="function" intent="primary" onClick={onUpgradeFunctions} small>
            {i18n.t("workflowLineage.bulkFunctionUpgrade.upgrade")}
          </Button>
        ) : null}
        {onUpgradeWorkshopFunctions ? (
          <Button icon="layout" intent="primary" onClick={onUpgradeWorkshopFunctions} small>
            {i18n.t("workflowLineage.bulkWorkshopFunctionUpgrade.upgrade")}
          </Button>
        ) : null}
        {onReplaceModels ? (
          <Button icon="exchange" intent="primary" onClick={onReplaceModels} small>
            {i18n.t("workflowLineage.bulkModelReplacement.replace")}
          </Button>
        ) : null}
      </footer>
    </aside>
  );
}

function countWorkflowLineageNodeValues(
  nodes: WorkflowLineageNode[],
  valueForNode: (node: WorkflowLineageNode) => string
): Array<[string, number]> {
  const counts = new Map<string, number>();
  nodes.forEach((node) => {
    const value = valueForNode(node);
    counts.set(value, (counts.get(value) ?? 0) + 1);
  });
  return Array.from(counts.entries()).sort(([left], [right]) => left.localeCompare(right));
}
