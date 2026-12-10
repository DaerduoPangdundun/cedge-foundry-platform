import { Icon, Tag } from "@blueprintjs/core";
import { ontologyScopedResourceKey } from "#shared/ontology";
import { EmptyState } from "../../../components/common";
import { useI18n } from "../../../i18n/context";
import type { OntologyRegistryResponse, Selection } from "../../../shared/types";
import { statusIntent } from "../../../shared/utils";
import { buildOntologyGraphModel } from "./OntologyGraphModel";
import "./OntologyGraph.css";

export function OntologyGraph({
  objectTypes,
  links,
  onSelect
}: {
  objectTypes: NonNullable<OntologyRegistryResponse["objectTypes"]>;
  links: NonNullable<OntologyRegistryResponse["links"]>;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const graph = buildOntologyGraphModel({ i18n, links, objectTypes });

  if (!graph.nodes.length) {
    return (
      <div className="graph-empty">
        <EmptyState title={i18n.t("ontology.noGraphNodes")} description={i18n.t("ontology.noGraphNodesDescription")} />
      </div>
    );
  }

  return (
    <div className="graph-canvas">
      <div className="graph-canvas__summary">
        <Tag minimal>{i18n.t("common.visibleObjects", { count: i18n.number(graph.nodes.length) })}</Tag>
        <Tag minimal>{i18n.t("common.visibleLinks", { count: i18n.number(graph.visibleLinks.length) })}</Tag>
        {graph.truncated ? (
          <Tag icon="warning-sign" intent="warning" minimal>
            {i18n.number(graph.nodes.length)}/{i18n.number(graph.totalNodes)} · {i18n.number(graph.visibleLinks.length)}/{i18n.number(graph.totalLinks)}
          </Tag>
        ) : null}
        <Tag minimal intent="success">{i18n.status("implemented")}: {i18n.number(graph.implementedVisibleLinks)}</Tag>
        <Tag minimal intent="warning">{i18n.status("planned")}: {i18n.number(graph.plannedVisibleLinks)}</Tag>
      </div>
      <div className="graph-canvas__stage">
        <svg className="graph-lines" role="presentation" viewBox="0 0 100 100" preserveAspectRatio="none">
          {graph.visibleLinks.map(({ edgeClassName, fromPosition, link, toPosition }) => (
            <line
              key={ontologyScopedResourceKey(link)}
              x1={fromPosition.left}
              y1={fromPosition.top}
              x2={toPosition.left}
              y2={toPosition.top}
              className={edgeClassName}
            />
          ))}
        </svg>
        {graph.nodeModels.map((node) => (
          <button
            aria-label={node.ariaLabel}
            className={node.className}
            key={node.node.id}
            onClick={() => onSelect({ type: "objectType", id: node.node.id, payload: node.node })}
            style={{ left: `${node.position.left}%`, top: `${node.position.top}%` }}
            title={node.title}
            type="button"
          >
            <Icon icon="cube" />
            <strong>{node.name}</strong>
            <small>{node.propertyLabel}</small>
            <span className="graph-node__meta">
              <Tag minimal intent={statusIntent(node.status)}>{i18n.status(node.status)}</Tag>
              <span>{node.relationshipLabel}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
