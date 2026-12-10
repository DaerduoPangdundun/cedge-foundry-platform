import { AnchorButton, Button, HTMLSelect, Icon, Tab, Tabs, Tag } from "@blueprintjs/core";
import { useState } from "react";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi, MessageKey } from "../../../i18n";
import type { WorkflowLineageArtifactType, WorkflowLineageRelatedArtifact } from "../domain/WorkflowLineageArtifactRelations";
import { WorkflowLineageDatasetOperations } from "./WorkflowLineageDatasetOperations";

export type WorkflowLineageDatasetPanel = "properties" | "build" | "schedules" | "related";
export const workflowLineageDatasetPanelLabels = {
  properties: "workflowLineage.artifacts.properties",
  build: "pipeline.deployPanel.buildReport",
  schedules: "pipeline.schedule.title",
  related: "workflowLineage.artifacts.related"
} as const satisfies Record<WorkflowLineageDatasetPanel, MessageKey>;
const datasetPanelIcons = { properties: "database", build: "build", schedules: "calendar", related: "link" } as const;
type ArtifactSort = "name" | "newest" | "oldest" | "modified";

const artifactSortOptions = ["name", "newest", "oldest", "modified"] as const;

function compareArtifacts(a: WorkflowLineageRelatedArtifact, b: WorkflowLineageRelatedArtifact, sort: ArtifactSort, locale: string) {
  const nameOrder = a.node.label.localeCompare(b.node.label, locale, { numeric: true });
  if (sort === "name") return nameOrder;
  const aDate = sort === "modified" ? a.node.artifact?.updatedAt : a.node.artifact?.createdAt;
  const bDate = sort === "modified" ? b.node.artifact?.updatedAt : b.node.artifact?.createdAt;
  if (!aDate || !bDate) return Number(Boolean(bDate)) - Number(Boolean(aDate)) || nameOrder;
  return (sort === "oldest" ? aDate.localeCompare(bDate) : bDate.localeCompare(aDate)) || nameOrder;
}

export function WorkflowLineageDatasetDetails({
  dataset,
  i18n,
  panel,
  producer,
  relatedArtifacts,
  onClose,
  onLocate
}: {
  dataset: WorkflowLineageNode;
  i18n: I18nApi;
  panel: WorkflowLineageDatasetPanel;
  producer?: WorkflowLineageRelatedArtifact;
  relatedArtifacts: readonly WorkflowLineageRelatedArtifact[];
  onClose: () => void;
  onLocate: (node: WorkflowLineageNode) => void;
}) {
  const [filter, setFilter] = useState<WorkflowLineageArtifactType | "all">("all");
  const [sort, setSort] = useState<ArtifactSort>("name");
  const objectTypes = relatedArtifacts.filter((artifact) => artifact.type === "objectType");
  const resourceTypes = Array.from(new Set(relatedArtifacts.map((artifact) => artifact.type)));
  const columns = dataset.artifact?.publication?.columns;
  const visibleArtifacts = relatedArtifacts.filter((artifact) => filter === "all" || artifact.type === filter)
    .sort((a, b) => compareArtifacts(a, b, sort, i18n.locale));
  const objectTypesLabel = i18n.t("workflowLineage.resourceDetails.objectTypes");
  const configurationLabel = i18n.t("section.ontology.label");
  const closeLabel = i18n.t("common.close");
  const panelLabel = i18n.t(workflowLineageDatasetPanelLabels[panel]);
  const resourceTypeLabel = (type: WorkflowLineageArtifactType) => i18n.t(`workflowLineage.artifacts.type.${type}` as MessageKey);

  function empty(label: string) {
    return <p className="workflow-lineage-muted workflow-lineage-dataset-details__empty">{label}</p>;
  }

  const about = (
    <section className="workflow-lineage-dataset-details__body" aria-label={objectTypesLabel}>
      <div className="workflow-lineage-dataset-details__subheading">
        <strong>{objectTypesLabel}</strong>
        <Tag minimal>{i18n.number(objectTypes.length)}</Tag>
      </div>
      {objectTypes.map(({ node, href }) => (
        <div className="workflow-lineage-dataset-details__object" key={node.id}>
          <Button alignText="left" icon={(node.icon || "cube") as never} minimal small text={node.label}
            title={node.label} onClick={() => onLocate(node)} />
          <AnchorButton aria-label={`${configurationLabel} · ${node.label}`} href={href} icon="cog" minimal
            rel="noopener noreferrer" role="link" small target="_blank" title={configurationLabel} />
        </div>
      ))}
      {!objectTypes.length ? empty(i18n.t("common.none")) : null}
    </section>
  );

  const columnRows = columns?.length ? (
    <ul className="workflow-lineage-dataset-details__columns">
      {columns.map(column => <li key={column.key}>
        <strong title={column.key}>{column.label || column.key}</strong>
        <Tag minimal>{column.type}</Tag>
      </li>)}
    </ul>
  ) : empty(i18n.t("workflowLineage.artifacts.columnsUnavailable"));

  return (
    <aside
      aria-label={panelLabel}
      className="workflow-lineage-dataset-details workflow-lineage-floating-ui"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <header>
        <Icon icon={datasetPanelIcons[panel]} />
        <strong title={dataset.label}>{dataset.label}</strong>
        <Button aria-label={closeLabel} icon="cross" minimal small onClick={onClose} title={closeLabel} />
      </header>
      {panel === "properties" ? (
        <Tabs className="workflow-lineage-dataset-details__tabs" id="lineage-dataset-properties" renderActiveTabPanelOnly>
          <Tab id="about" title={i18n.t("workflowLineage.artifacts.about")} panel={about} />
          <Tab id="columns" title={i18n.t("workflowLineage.artifacts.columns")} panel={columnRows} />
        </Tabs>
      ) : panel === "related" ? (
        <section className="workflow-lineage-dataset-details__body" aria-label={panelLabel}>
          <div className="workflow-lineage-dataset-details__filters">
            <HTMLSelect aria-label={i18n.t("workflowLineage.resourceType")} value={filter}
              options={[{ value: "all", label: i18n.t("common.all") }, ...resourceTypes.map(type => ({ value: type, label: resourceTypeLabel(type) }))]}
              onChange={(event) => setFilter(event.currentTarget.value as typeof filter)} />
            <HTMLSelect aria-label={i18n.t("workflowLineage.artifacts.sort")} value={sort}
              options={artifactSortOptions.map(value => ({ value, label: i18n.t(`workflowLineage.artifacts.sort.${value}` as MessageKey) }))}
              onChange={(event) => setSort(event.currentTarget.value as ArtifactSort)} />
          </div>
          {visibleArtifacts.map(({ node, type, href }) => {
            const locateLabel = i18n.t("workflowLineage.artifacts.locate", { name: node.label });
            return <div className="workflow-lineage-dataset-details__artifact" key={node.id}>
              <Button aria-label={locateLabel} icon="locate" minimal small title={locateLabel} onClick={() => onLocate(node)} />
              <span>
                <a href={href} rel="noopener noreferrer" target="_blank" title={node.label}>{node.label}</a>
                <small>{resourceTypeLabel(type)}</small>
              </span>
            </div>;
          })}
          {!visibleArtifacts.length ? empty(i18n.t("workflowLineage.artifacts.empty")) : null}
        </section>
      ) : <WorkflowLineageDatasetOperations dataset={dataset} i18n={i18n} panel={panel} producer={producer} />}
    </aside>
  );
}
