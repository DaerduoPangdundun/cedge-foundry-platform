import { Icon, Popover, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import "./WorkflowLineageObjectLinks.css";

export function workflowLineageObjectLinkEdges(
  edges: readonly WorkflowLineageEdge[]
): WorkflowLineageEdge[] {
  return edges.filter((edge) => Boolean(edge.objectLink));
}

export function WorkflowLineageObjectLinks({
  edges,
  i18n,
  selectedNode
}: {
  edges: readonly WorkflowLineageEdge[];
  i18n: I18nApi;
  selectedNode: WorkflowLineageNode | undefined;
}) {
  const objectLinks = workflowLineageObjectLinkEdges(edges);
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const selectedLink = objectLinks.find((edge) => edge.id === selectedLinkId);

  useEffect(() => {
    setSelectedLinkId(null);
  }, [selectedNode?.id]);

  if (!objectLinks.length) return null;

  return (
    <div className="workflow-lineage-object-links" data-testid="workflow-lineage-object-links">
      {objectLinks.map((edge) => {
        const details = edge.objectLink!;
        const expanded = selectedLinkId === edge.id;
        return (
          <Popover
            content={<WorkflowLineageObjectLinkUsageList compact edge={edge} i18n={i18n} />}
            hoverOpenDelay={180}
            interactionKind="hover"
            key={edge.id}
            placement="right-start"
          >
            <button
              aria-expanded={expanded}
              className="workflow-lineage-object-link-row"
              data-link-id={details.linkTypeId}
              onClick={() => setSelectedLinkId((current) => current === edge.id ? null : edge.id)}
              type="button"
            >
              <Icon icon={edge.to === selectedNode?.id ? "arrow-left" : "arrow-right"} />
              <span>
                <strong>{edge.label ?? details.linkTypeId}</strong>
                <small>{details.fromObjectTypeId} → {details.toObjectTypeId}</small>
              </span>
              {details.usages.some((usage) => usage.edited) ? (
                <Icon
                  className="workflow-lineage-object-link-edited"
                  icon="edit"
                  title={i18n.t("workflowLineage.objectLink.edited")}
                />
              ) : null}
              <Tag minimal>{i18n.number(details.usageCount)}</Tag>
              <Icon icon={expanded ? "chevron-down" : "chevron-right"} />
            </button>
          </Popover>
        );
      })}

      {selectedLink ? (
        <div className="workflow-lineage-object-link-detail" data-testid="workflow-lineage-object-link-detail">
          <header>
            <Icon icon="many-to-many" />
            <span>
              <strong>{selectedLink.label ?? selectedLink.objectLink!.linkTypeId}</strong>
              <small>{selectedLink.objectLink!.linkTypeId}</small>
            </span>
          </header>
          {selectedLink.objectLink!.description ? <p>{selectedLink.objectLink!.description}</p> : null}
          <dl>
            <dt>{i18n.t("workflowLineage.objectLink.cardinality")}</dt>
            <dd>{selectedLink.objectLink!.cardinality.replaceAll("_", " ")}</dd>
            <dt>{i18n.t("workflowLineage.objectLink.joinMethod")}</dt>
            <dd>{selectedLink.objectLink!.joinMethod?.replaceAll("_", " ") ?? "—"}</dd>
            <dt>{i18n.t("workflowLineage.objectLink.properties")}</dt>
            <dd>{[selectedLink.objectLink!.sourceProperty, selectedLink.objectLink!.targetProperty]
              .filter(Boolean).join(" → ") || "—"}</dd>
          </dl>
          <WorkflowLineageObjectLinkUsageList edge={selectedLink} i18n={i18n} />
        </div>
      ) : null}
    </div>
  );
}

function WorkflowLineageObjectLinkUsageList({
  compact = false,
  edge,
  i18n
}: {
  compact?: boolean;
  edge: WorkflowLineageEdge;
  i18n: I18nApi;
}) {
  const details = edge.objectLink!;
  return (
    <div className={compact
      ? "workflow-lineage-object-link-usage-popover"
      : "workflow-lineage-object-link-usages"}
    >
      <header>
        <strong>{i18n.t("workflowLineage.objectLink.usages")}</strong>
        <Tag minimal>{i18n.number(details.usageCount)}</Tag>
      </header>
      <div>
        {details.usages.map((usage) => (
          <div key={`${usage.nodeId}:${usage.paths.join("|")}`}>
            <Icon icon={usage.edited ? "edit" : usage.confidence === "declared" ? "endorsed" : "path-search"} />
            <span>
              <strong>{usage.nodeLabel}</strong>
              <small>{usage.paths.join(", ")}</small>
            </span>
            {usage.edited ? <Tag intent="warning" minimal>{i18n.t("workflowLineage.objectLink.edited")}</Tag> : null}
          </div>
        ))}
        {!details.usages.length ? (
          <span className="workflow-lineage-muted">{i18n.t("workflowLineage.objectLink.noUsages")}</span>
        ) : null}
      </div>
      {compact ? <footer>{i18n.t("workflowLineage.objectLink.selectForDetails")}</footer> : null}
    </div>
  );
}
