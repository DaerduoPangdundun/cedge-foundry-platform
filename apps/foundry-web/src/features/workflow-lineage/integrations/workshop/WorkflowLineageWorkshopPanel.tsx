import { Button, HTMLSelect, Icon, Tag } from "@blueprintjs/core";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import type {
  WorkshopDraftPayload,
  WorkshopWidgetInstance,
} from "#shared/workshop";
import type { I18nApi, MessageKey } from "../../../../i18n";
import { workflowLineageNodeMatchesFocusResource } from "../../bulk-actions/WorkflowLineageBulkOperations";

export function workflowLineageWorkshopDraftPayload(
  node: WorkflowLineageNode | undefined
): WorkshopDraftPayload | null {
  if (node?.kind !== "workshop" || !isRecord(node.payload)) return null;
  const payload = node.payload.payload;
  if (
    !isRecord(payload)
    || !Array.isArray(payload.widgets)
    || !Array.isArray(payload.variables)
    || !isRecord(payload.layout)
  ) return null;
  return payload as unknown as WorkshopDraftPayload;
}

export function workflowLineageWorkshopBackingNodes(
  workshopNode: WorkflowLineageNode,
  graphNodes: readonly WorkflowLineageNode[]
): WorkflowLineageNode[] {
  const payload = workflowLineageWorkshopDraftPayload(workshopNode);
  if (!payload) return [];
  const identifiers = new Set<string>();
  payload.variables.forEach((variable) => {
    if (variable.type.kind === "object_set") {
      variable.type.objectTypeIds.forEach((id) => identifiers.add(id));
    }
  });
  payload.widgets.forEach((widget) => {
    addConfigurationId(identifiers, widget, "actionTypeId");
    addConfigurationId(identifiers, widget, "functionId");
  });
  return graphNodes.filter((node) => (node.kind === "ontology" || node.kind === "action")
    && node.id !== workshopNode.id
    && Array.from(identifiers).some((identifier) => workflowLineageNodeMatchesFocusResource(node, identifier)));
}

export function workflowLineageWorkshopWidgetBackingNodeIds(
  widget: WorkshopWidgetInstance,
  payload: WorkshopDraftPayload,
  graphNodes: readonly WorkflowLineageNode[]
): string[] {
  const identifiers = new Set<string>();
  addConfigurationId(identifiers, widget, "actionTypeId");
  addConfigurationId(identifiers, widget, "functionId");
  const variableIds = [
    ...Object.values(widget.inputs),
    ...Object.values(widget.outputs),
  ].map((binding) => binding.variableId);
  payload.variables
    .filter((variable) => variableIds.includes(variable.id))
    .forEach((variable) => {
      if (variable.type.kind === "object_set") {
        variable.type.objectTypeIds.forEach((id) => identifiers.add(id));
      }
    });
  return graphNodes
    .filter((node) => Array.from(identifiers).some(
      (identifier) => workflowLineageNodeMatchesFocusResource(node, identifier)
    ))
    .map((node) => node.id);
}

export function WorkflowLineageWorkshopPanel({
  graphNodes,
  i18n,
  selectedNode,
  selectedNodeIds = [],
  workshopNodes,
  onApplicationSelect,
  onGraphNodesSelect
}: {
  graphNodes: readonly WorkflowLineageNode[];
  i18n: I18nApi;
  selectedNode: WorkflowLineageNode;
  selectedNodeIds?: readonly string[];
  workshopNodes: readonly WorkflowLineageNode[];
  onApplicationSelect: (node: WorkflowLineageNode) => void;
  onGraphNodesSelect: (nodeIds: string[]) => void;
}) {
  const payload = workflowLineageWorkshopDraftPayload(selectedNode);
  const backingNodes = workflowLineageWorkshopBackingNodes(selectedNode, graphNodes);
  const selectedNodeIdSet = new Set(selectedNodeIds);
  const purpose = isRecord(selectedNode.payload) && typeof selectedNode.payload.purpose === "string"
    ? selectedNode.payload.purpose
    : "";

  return (
    <div className="workflow-lineage-workshop-panel" data-testid="workflow-lineage-workshop-panel">
      <header>
        <div>
          <Icon icon="layout" />
          <span>
            <strong>{i18n.t("workshop.title" as MessageKey)}</strong>
            <small>{i18n.t("workflowLineage.workshop.application")}</small>
          </span>
        </div>
        <HTMLSelect
          aria-label={i18n.t("workflowLineage.workshop.application")}
          minimal
          onChange={(event) => {
            const nextNode = workshopNodes.find((node) => node.id === event.currentTarget.value);
            if (nextNode) onApplicationSelect(nextNode);
          }}
          value={selectedNode.id}
        >
          {workshopNodes.map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}
        </HTMLSelect>
      </header>
      {purpose ? <p>{purpose}</p> : null}
      <section>
        <div className="workflow-lineage-workshop-section-title">
          <strong>{i18n.t("workflowLineage.workshop.components")}</strong>
          <Tag minimal>{payload?.widgets.length ?? 0}</Tag>
        </div>
        <div className="workflow-lineage-workshop-component-list">
          {payload?.widgets.map((widget) => {
            const backingNodeIds = workflowLineageWorkshopWidgetBackingNodeIds(widget, payload, graphNodes);
            const selected = backingNodeIds.some((nodeId) => selectedNodeIdSet.has(nodeId));
            return (
              <Button
                alignText="left"
                aria-pressed={selected}
                className={selected ? "is-selected" : undefined}
                disabled={!backingNodeIds.length}
                fill
                icon="widget"
                key={widget.id}
                onClick={() => onGraphNodesSelect(backingNodeIds)}
                rightIcon={backingNodeIds.length ? "locate" : undefined}
                text={i18n.t(`workshop.widget.${widget.kind}` as MessageKey)}
              />
            );
          })}
          {!payload?.widgets.length ? (
            <span className="workflow-lineage-muted">{i18n.t("workflowLineage.workshop.noComponents")}</span>
          ) : null}
        </div>
      </section>
      <section>
        <div className="workflow-lineage-workshop-section-title">
          <strong>{i18n.t("workflowLineage.workshop.entities")}</strong>
          <Tag minimal>{backingNodes.length}</Tag>
        </div>
        <div className="workflow-lineage-workshop-entity-list">
          {backingNodes.map((node) => (
            <Button
              alignText="left"
              aria-pressed={selectedNodeIdSet.has(node.id)}
              className={selectedNodeIdSet.has(node.id) ? "is-selected" : undefined}
              fill
              icon={node.icon as never}
              key={node.id}
              onClick={() => onGraphNodesSelect([node.id])}
              rightIcon="locate"
              text={node.label}
            />
          ))}
          {!backingNodes.length ? (
            <span className="workflow-lineage-muted">{i18n.t("workflowLineage.workshop.noEntities")}</span>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function addConfigurationId(
  identifiers: Set<string>,
  widget: WorkshopWidgetInstance,
  key: string,
): void {
  const value = widget.configuration[key];
  if (typeof value === "string" && value.trim()) identifiers.add(value.trim());
}
