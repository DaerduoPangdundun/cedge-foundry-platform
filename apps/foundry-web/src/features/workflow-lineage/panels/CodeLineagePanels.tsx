import { Button, Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import type { DataConnectionRegistryResponse, PlatformProjectResourceRecord } from "../../../shared/types";
import type { I18nApi, MessageKey } from "../../../i18n";
import { matchesQuery } from "../../../shared/utils";
import { codeLineageDataSourcesFromRegistry, codeLineageVertexCategories, type CodeLineageDataSource, type CodeLineageVertexCategoryKey } from "../domain/WorkflowLineageModel";

export function CodeLineageVertexPanel({
  dataConnection,
  datasetName,
  i18n,
  resource,
  selectedDataSourceId,
  onAddDataSource,
  onClose
}: {
  dataConnection: DataConnectionRegistryResponse | null;
  datasetName: string;
  i18n: I18nApi;
  resource: PlatformProjectResourceRecord;
  selectedDataSourceId: string | null;
  onAddDataSource: (source: CodeLineageDataSource) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<CodeLineageVertexCategoryKey | null>(null);
  const normalizedQuery = query.trim().toLowerCase();
  const resources = codeLineageDataSourcesFromRegistry(dataConnection, resource, datasetName);
  const categoryDefinitions = codeLineageVertexCategories.map((category) => ({
    ...category,
    count: resources.length
  }));
  const categories = categoryDefinitions.filter((category) =>
    category.count > 0 && i18n.t(category.labelKey).toLowerCase().includes(normalizedQuery)
  );
  const activeCategoryDefinition = categoryDefinitions.find((category) => category.key === activeCategory);
  const visibleResources = resources.filter((candidate) => {
    return matchesQuery(normalizedQuery, candidate.name, candidate.subtitle, candidate.owner, candidate.kind);
  });
  const showResources = Boolean(activeCategory) || Boolean(normalizedQuery);

  return (
    <aside
      aria-label={i18n.t("workflowLineage.codeLineage.panelTitle")}
      className="workflow-lineage-code-vertex-panel workflow-lineage-floating-ui"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose();
      }}
    >
      <header>
        <div>
          <strong>{i18n.t("workflowLineage.codeLineage.panelTitle")}</strong>
          <span>{i18n.t("workflowLineage.codeLineage.panelSubtitle", { dataset: datasetName })}</span>
        </div>
        <Button
          aria-label={i18n.t("workflowLineage.codeLineage.closePanel")}
          icon="cross"
          minimal
          onClick={onClose}
          small
          title={i18n.t("workflowLineage.codeLineage.closePanel")}
        />
      </header>
      <label className="workflow-lineage-code-vertex-search">
        <Icon icon="search" />
        <input
          aria-label={i18n.t("workflowLineage.codeLineage.searchPlaceholder")}
          autoFocus
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder={i18n.t("workflowLineage.codeLineage.searchPlaceholder")}
          value={query}
        />
      </label>
      {showResources ? (
        <div className="workflow-lineage-code-data-source-view">
          <header>
            <button type="button" onClick={() => {
              setActiveCategory(null);
              setQuery("");
            }}>
              <Icon icon="chevron-left" />
              <span>{i18n.t("workflowLineage.codeLineage.allCategories")}</span>
            </button>
            <strong>
              {activeCategoryDefinition
                ? `${i18n.t(activeCategoryDefinition.labelKey)} · ${i18n.number(visibleResources.length)}`
                : i18n.t("workflowLineage.codeLineage.resourceCount", { count: i18n.number(visibleResources.length) })}
            </strong>
          </header>
          <div className="workflow-lineage-code-data-source-list">
            {visibleResources.map((source) => (
              <button
                aria-pressed={selectedDataSourceId === source.id}
                className={source.primary ? "primary" : undefined}
                key={source.id}
                onClick={() => onAddDataSource(source)}
                type="button"
              >
                <Icon icon={source.icon as never} />
                <span>
                  <strong>{source.name}</strong>
                  <small>{source.subtitle}</small>
                </span>
                <Tag minimal>{source.owner}</Tag>
              </button>
            ))}
            {!visibleResources.length ? (
              <div className="workflow-lineage-empty compact">
                <Icon icon="search" />
                <strong>{i18n.t("workflowLineage.codeLineage.noDataSources")}</strong>
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="workflow-lineage-code-vertex-list">
          {categories.map((category) => (
            <button key={category.key} type="button" onClick={() => setActiveCategory(category.key)}>
              <span>
                <Icon icon={category.icon as never} />
                <strong>{i18n.t(category.labelKey)}</strong>
              </span>
              <Tag minimal>{i18n.number(category.count)}</Tag>
            </button>
          ))}
          {!categories.length ? (
            <div className="workflow-lineage-empty compact">
              <Icon icon="search" />
              <strong>{i18n.t("workflowLineage.codeLineage.noCategories")}</strong>
            </div>
          ) : null}
        </div>
      )}
    </aside>
  );
}

export function CodeLineageVertexDetails({
  i18n,
  vertex,
  onClose,
  onOpenDataset,
  onRemove
}: {
  i18n: I18nApi;
  vertex: CodeLineageDataSource;
  onClose: () => void;
  onOpenDataset: () => void;
  onRemove: () => void;
}) {
  return (
    <aside
      aria-label={i18n.t("workflowLineage.codeLineage.detailsTitle")}
      className="workflow-lineage-code-details-panel workflow-lineage-floating-ui"
    >
      <header>
        <div>
          <small>{i18n.t("workflowLineage.codeLineage.dataSourceNodeKind")}</small>
          <strong>{vertex.name}</strong>
        </div>
        <Button
          aria-label={i18n.t("workflowLineage.codeLineage.closeDetails")}
          icon="cross"
          minimal
          onClick={onClose}
          small
          title={i18n.t("workflowLineage.codeLineage.closeDetails")}
        />
      </header>
      <p>{vertex.subtitle}</p>
      <dl>
        <div>
          <dt>{i18n.t("workflowLineage.codeLineage.owner")}</dt>
          <dd>{vertex.owner}</dd>
        </div>
        <div>
          <dt>{i18n.t("workflowLineage.detail.kind")}</dt>
          <dd>{vertex.kind}</dd>
        </div>
        {vertex.system ? (
          <div>
            <dt>{i18n.t("workflowLineage.codeLineage.system")}</dt>
            <dd>{vertex.system}</dd>
          </div>
        ) : null}
        {vertex.endpoint ? (
          <div>
            <dt>{i18n.t("workflowLineage.codeLineage.endpoint")}</dt>
            <dd title={vertex.endpoint}>{vertex.endpoint}</dd>
          </div>
        ) : null}
        <div>
          <dt>{i18n.t("workflowLineage.codeLineage.output")}</dt>
          <dd>{vertex.outputName}</dd>
        </div>
      </dl>
      <footer>
        <Button icon="database" onClick={onOpenDataset} outlined small>
          {i18n.t("workflowLineage.codeLineage.openDataset")}
        </Button>
        <Button icon="trash" intent="danger" onClick={onRemove} outlined small>
          {i18n.t("workflowLineage.codeLineage.removeVertex")}
        </Button>
      </footer>
    </aside>
  );
}

export function CodeLineageCanvasVertices({
  expanded,
  flowAnimationEnabled,
  i18n,
  selectedVertexId,
  vertices,
  onOpenDataset,
  onSelect
}: {
  expanded: boolean;
  flowAnimationEnabled: boolean;
  i18n: I18nApi;
  selectedVertexId: string | null;
  vertices: CodeLineageDataSource[];
  onOpenDataset: () => void;
  onSelect: (id: string) => void;
}) {
  const graphHeight = Math.max(52, (vertices.length - 1) * 128 + 52);
  const firstCenterY = 26;
  const lastCenterY = 26 + (vertices.length - 1) * 128;
  const outputCenterY = (firstCenterY + lastCenterY) / 2;
  const outputName = vertices[0]?.outputName;
  const flowIndex = expanded && flowAnimationEnabled ? vertices.findIndex((vertex) => vertex.id === selectedVertexId) : -1;
  const flowCenterY = 26 + flowIndex * 128;
  const flowPath = flowIndex < 0 ? null
    : `M 0 ${flowCenterY} H 35${flowCenterY === outputCenterY ? "" : ` V ${outputCenterY}`} H 68`;
  return (
    <div
      className={expanded ? "workflow-lineage-code-canvas-vertices expanded" : "workflow-lineage-code-canvas-vertices"}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {vertices.map((vertex, index) => (
        <div
          className={selectedVertexId === vertex.id ? "workflow-lineage-code-lineage-row selected" : "workflow-lineage-code-lineage-row"}
          key={vertex.id}
          style={{ transform: `translate(0, ${index * 128}px)` }}
        >
          {expanded ? (
            <>
              <div className="workflow-lineage-code-policy-node" data-code-lineage-node>
                <small>{i18n.t("workflowLineage.codeLineage.networkPolicyNodeKind")}</small>
                <strong>{codeLineagePolicyLabel(vertex)}</strong>
              </div>
              <span className={`workflow-lineage-code-edge left${index === flowIndex ? " flow" : ""}`} aria-hidden />
            </>
          ) : null}
          <button
            aria-pressed={selectedVertexId === vertex.id}
            className={selectedVertexId === vertex.id
              ? "workflow-lineage-code-source-node selected"
              : "workflow-lineage-code-source-node"}
            data-code-lineage-node
            onClick={() => onSelect(vertex.id)}
            title={vertex.name}
            type="button"
          >
            <small>{i18n.t("workflowLineage.codeLineage.dataSourceNodeKind")}</small>
            <span>
              <Icon icon={vertex.icon as never} />
              <strong>{codeLineageVertexLabel(vertex)}</strong>
              <Icon icon="chevron-right" />
            </span>
          </button>
        </div>
      ))}
      {expanded && outputName ? (
        <>
          <svg
            aria-hidden
            className="workflow-lineage-code-merge-edges"
            preserveAspectRatio="none"
            style={{ height: graphHeight }}
            viewBox={`0 0 70 ${graphHeight}`}
          >
            <defs>
              <marker id="workflow-lineage-code-arrow" className={selectedVertexId ? "selected" : undefined} markerHeight="8" markerWidth="8" orient="auto" refX="7" refY="4">
                <path d="M 0 0 L 8 4 L 0 8 z" />
              </marker>
            </defs>
            {vertices.map((vertex, index) => (
              <path className={selectedVertexId === vertex.id ? "selected" : undefined} d={`M 0 ${26 + index * 128} H 35`} key={vertex.id} />
            ))}
            {vertices.length > 1 ? <path d={`M 35 ${firstCenterY} V ${lastCenterY}`} /> : null}
            <path className={selectedVertexId ? "selected" : undefined} d={`M 35 ${outputCenterY} H 68`} markerEnd="url(#workflow-lineage-code-arrow)" />
            {flowPath ? <path className="workflow-lineage-edge-flow" d={flowPath} /> : null}
          </svg>
          <button
            aria-label={i18n.t("workflowLineage.codeLineage.openDatasetNamed", { dataset: outputName })}
            className="workflow-lineage-code-dataset-node"
            data-code-lineage-node
            onClick={onOpenDataset}
            style={{ top: outputCenterY - 17 }}
            title={i18n.t("workflowLineage.codeLineage.openDatasetNamed", { dataset: outputName })}
            type="button"
          >
            <strong>{outputName}</strong>
          </button>
        </>
      ) : null}
    </div>
  );
}

export function CodeLineageGraphLegend({ expanded, i18n }: { expanded: boolean; i18n: I18nApi }) {
  const items = [
    { className: "data-source", labelKey: "workflowLineage.codeLineage.legend.dataSources" },
    { className: "dataset", labelKey: "workflowLineage.codeLineage.legend.dataset" },
    { className: "network-policy", labelKey: "workflowLineage.codeLineage.legend.networkPolicy" }
  ] as const satisfies ReadonlyArray<{ className: string; labelKey: MessageKey }>;

  return (
    <div className="workflow-lineage-code-legend workflow-lineage-floating-ui" aria-label={i18n.t("workflowLineage.codeLineage.legend.title")}>
      {(expanded ? items : items.slice(0, 1)).map((item) => (
        <span key={item.className}>
          <i className={item.className} aria-hidden />
          {i18n.t(item.labelKey)}
        </span>
      ))}
    </div>
  );
}

function codeLineageVertexLabel(vertex: CodeLineageDataSource): string {
  return vertex.name.includes(`(${vertex.owner})`) ? vertex.name : `${vertex.name} (${vertex.owner})`;
}

function codeLineagePolicyLabel(vertex: CodeLineageDataSource): string {
  if (!vertex.endpoint) return vertex.system ?? vertex.subtitle;
  try {
    const endpoint = new URL(vertex.endpoint);
    const port = endpoint.port || (endpoint.protocol === "https:" ? "443" : endpoint.protocol === "http:" ? "80" : "");
    return port ? `${endpoint.hostname} (Port ${port})` : endpoint.hostname;
  } catch {
    return vertex.endpoint;
  }
}
