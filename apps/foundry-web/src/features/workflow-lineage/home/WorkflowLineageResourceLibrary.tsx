import { Button, HTMLSelect, Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import type { WorkflowLineageNode, WorkflowLineageNodeKind } from "#shared/workflow-lineage";
import type { I18nApi, MessageKey } from "../../../i18n";
import { statusLabels } from "../domain/WorkflowLineageCoreModel";
import "./WorkflowLineageWorkspace.css";

export function WorkflowLineageResourceLibrary({ nodes, initialKind = "all", preferredNodeIds = new Set(), query, loading, disabled, i18n, onOpen }: {
  nodes: readonly WorkflowLineageNode[]; query: string; loading: boolean; disabled: boolean;
  preferredNodeIds?: ReadonlySet<string>;
  initialKind?: WorkflowLineageNodeKind | "all";
  i18n: I18nApi; onOpen: (node: WorkflowLineageNode) => void;
}) {
  const [kind, setKind] = useState<string>(initialKind);
  const [limit, setLimit] = useState(6);
  const resources = nodes.filter(node => node.kind !== "branch");
  const counts = new Map<WorkflowLineageNodeKind, number>();
  resources.forEach(node => counts.set(node.kind, (counts.get(node.kind) ?? 0) + 1));
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matching = resources.filter(node => (kind === "all" || node.kind === kind)
    && terms.every(term => [node.label, node.subtitle, node.resourceId, node.id].join(" ").toLocaleLowerCase().includes(term)))
    .sort((a, b) => Number(preferredNodeIds.has(b.id)) - Number(preferredNodeIds.has(a.id))
      || resourcePriority(a.kind) - resourcePriority(b.kind)
      || a.label.localeCompare(b.label, i18n.locale) || a.id.localeCompare(b.id));
  return <section className="workflow-lineage-library" aria-label={i18n.t("workflowLineage.workspace.resources")}>
    <header>
      <div><h2>{i18n.t("workflowLineage.workspace.resources")}</h2><p>{i18n.t("workflowLineage.workspace.resourcesHint")}</p></div>
      <HTMLSelect aria-label={i18n.t("workflowLineage.detail.kind")} value={kind} onChange={event => { setKind(event.currentTarget.value); setLimit(6); }}>
        <option value="all">{i18n.t("workflowLineage.filter.all")} ({resources.length})</option>
        {[...counts].sort(([a], [b]) => a.localeCompare(b)).map(([value, count]) =>
          <option key={value} value={value}>{i18n.t(`workflowLineage.kind.${value}` as MessageKey)} ({count})</option>)}
      </HTMLSelect>
    </header>
    {loading ? <p role="status">{i18n.t("status.loading")}</p> : <>
      <div className="workflow-lineage-library-list">
        {matching.slice(0, limit).map(node => <button type="button" key={node.id} disabled={disabled} onClick={() => onOpen(node)}>
          <Icon icon={node.icon as never} />
          <span><strong>{node.label}</strong><small>{node.subtitle || node.resourceId || node.id}</small></span>
          <span className="workflow-lineage-library-kind">{i18n.t(`workflowLineage.kind.${node.kind}` as MessageKey)}</span>
          <Tag minimal intent={node.status === "blocked" ? "danger" : node.status === "partial" ? "warning" : undefined}>{i18n.t(statusLabels[node.status])}</Tag>
          <Icon icon="chevron-right" />
        </button>)}
      </div>
      {!matching.length ? <p className="workflow-lineage-library-empty">{i18n.t("workflowLineage.noResources")}</p> : null}
      {matching.length > limit ? <Button minimal onClick={() => setLimit(value => value + 12)}>{i18n.t("workflowLineage.workspace.loadMore")}</Button> : null}
    </>}
  </section>;
}

function resourcePriority(kind: WorkflowLineageNodeKind): number {
  return ["workshop", "aip", "action", "ontology", "model", "source", "output", "sync", "toolbox", "draft"].indexOf(kind);
}
