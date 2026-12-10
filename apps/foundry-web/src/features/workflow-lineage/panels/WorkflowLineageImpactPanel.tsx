import { Button, HTMLSelect, Icon, Tag } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type { WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi, MessageKey } from "../../../i18n";
import { workflowLineageImpact } from "../domain/WorkflowLineageImpact";
import "../home/WorkflowLineageWorkspace.css";

export function WorkflowLineageImpactPanel({ nodes, edges, selectedNodeIds, i18n, onSelect }: {
  nodes: readonly WorkflowLineageNode[]; edges: readonly WorkflowLineageEdge[]; selectedNodeIds: readonly string[];
  i18n: I18nApi; onSelect: (ids: string[]) => void;
}) {
  const [direction, setDirection] = useState<"upstream" | "downstream">("downstream");
  const [query, setQuery] = useState("");
  const impact = useMemo(() => workflowLineageImpact(nodes, edges, selectedNodeIds, direction), [nodes, edges, selectedNodeIds, direction]);
  const visible = impact.filter(({ node }) => [node.label, node.subtitle, node.resourceId].join(" ").toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <section className="workflow-lineage-impact" aria-label={i18n.t("workflowLineage.workspace.impact")}>
    <header>
      <HTMLSelect aria-label={i18n.t("workflowLineage.workspace.direction")} value={direction} onChange={event => setDirection(event.currentTarget.value as typeof direction)}>
        <option value="downstream">{i18n.t("workflowLineage.downstream")}</option>
        <option value="upstream">{i18n.t("workflowLineage.upstream")}</option>
      </HTMLSelect>
      <input aria-label={i18n.t("workflowLineage.workspace.searchImpact")} placeholder={i18n.t("workflowLineage.workspace.searchImpact")} value={query} onChange={event => setQuery(event.currentTarget.value)} />
      <Tag minimal>{i18n.number(impact.length)}</Tag>
      <Button small disabled={!visible.length} onClick={() => onSelect([...selectedNodeIds, ...visible.map(({ node }) => node.id)])}>{i18n.t("workflowLineage.workspace.showImpact")}</Button>
    </header>
    <p>{i18n.t("workflowLineage.workspace.impactHint")}</p>
    <div className="workflow-lineage-impact-list">
      {visible.map(({ node, distance }) => <button type="button" key={node.id} onClick={() => onSelect([node.id])}>
        <Icon icon={node.icon as never} /><strong>{node.label}</strong>
        <span>{i18n.t(`workflowLineage.kind.${node.kind}` as MessageKey)}</span>
        <small>{i18n.t(distance === 1 ? "workflowLineage.workspace.direct" : "workflowLineage.workspace.hops", { count: i18n.number(distance) })}</small>
      </button>)}
    </div>
    {!visible.length ? <p>{i18n.t(selectedNodeIds.length ? "workflowLineage.workspace.noImpact" : "workflowLineage.noSelection")}</p> : null}
  </section>;
}
