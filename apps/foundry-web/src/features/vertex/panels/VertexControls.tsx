import { VERTEX_GRAPH_LAYOUTS, type VertexGraphState } from "#shared/vertex";
import { Button, FormGroup, HTMLSelect, Switch, Tag } from "@blueprintjs/core";
import type { VertexController } from "../controllers/useVertexController";
import { VertexScenarioPanel } from "./VertexScenarioPanel";
import { useI18n } from "../../../i18n/context";

export function VertexControls({
  graph,
  controller,
  canWrite,
  onChange,
  onRemoveLayer
}: {
  graph: VertexGraphState;
  controller: VertexController;
  canWrite: boolean;
  onChange: (graph: VertexGraphState) => void;
  onRemoveLayer: (layerId: string) => void;
}) {
  const i18n = useI18n();
  const layoutLabels: Record<VertexGraphState["layout"], string> = {
    auto: i18n.t("vertex.layout.auto"),
    cluster: i18n.t("vertex.layout.cluster"),
    circular: i18n.t("vertex.layout.circular"),
    "hierarchy-left-right": i18n.t("vertex.layout.hierarchyLeftRight"),
    "hierarchy-top-bottom": i18n.t("vertex.layout.hierarchyTopBottom"),
    grid: i18n.t("vertex.layout.grid"),
    radial: i18n.t("vertex.layout.radial"),
    cartesian: i18n.t("vertex.layout.cartesian")
  };
  return (
    <aside className="vertex-controls">
      <section>
        <h3>{i18n.t("vertex.display")}</h3>
        <FormGroup label={i18n.t("vertex.layout")}>
          <HTMLSelect
            fill
            disabled={!canWrite}
            value={graph.layout}
            onChange={(event) => onChange({ ...graph, layout: event.currentTarget.value as VertexGraphState["layout"] })}
          >
            {VERTEX_GRAPH_LAYOUTS.map((layout) => <option key={layout} value={layout}>{layoutLabels[layout]}</option>)}
          </HTMLSelect>
        </FormGroup>
        <Switch checked={graph.showEdgeLabels} disabled={!canWrite} label={i18n.t("vertex.showEdgeLabels")} onChange={() => onChange({ ...graph, showEdgeLabels: !graph.showEdgeLabels })} />
        <Switch checked={graph.showEvents} disabled={!canWrite} label={i18n.t("vertex.showEventBadges")} onChange={() => onChange({ ...graph, showEvents: !graph.showEvents })} />
      </section>
      <section>
        <h3>{i18n.t("vertex.layers")}</h3>
        {graph.layers.map((layer) => (
          <article className="vertex-layer-row" key={layer.id}>
            <span className="vertex-swatch" style={{ background: layer.color }} />
            <div><strong>{layer.name}</strong><small>{layer.objectTypeId}</small></div>
            {canWrite ? <Button minimal small icon="trash" aria-label={i18n.t("vertex.removeLayer", { name: layer.name })} onClick={() => onRemoveLayer(layer.id)} /> : null}
          </article>
        ))}
      </section>
      <section>
        <h3>{i18n.t("vertex.filters")}</h3>
        {graph.filters.map((filter) => (
          <Tag key={filter.id} onRemove={canWrite ? () => onChange({ ...graph, filters: graph.filters.filter((item) => item.id !== filter.id) }) : undefined}>
            {filter.propertyId} {filter.operator === "include" ? "=" : "!="} {filter.values.join(", ")}
          </Tag>
        ))}
        {!graph.filters.length ? <p className="vertex-muted">{i18n.t("vertex.filtersEmpty")}</p> : null}
      </section>
      <section>
        <h3>{i18n.t("vertex.time")}</h3>
        <Switch
          checked={graph.timeSelection.enabled}
          disabled={!canWrite}
          label={i18n.t("vertex.enableTimeWindow")}
          onChange={() => {
            const enabled = !graph.timeSelection.enabled;
            const now = new Date();
            const from = new Date(now.getTime() - 86_400_000);
            onChange({
              ...graph,
              timeSelection: {
                ...graph.timeSelection,
                enabled,
                ...(enabled ? {
                  from: graph.timeSelection.from ?? from.toISOString(),
                  to: graph.timeSelection.to ?? now.toISOString(),
                  cursor: graph.timeSelection.cursor ?? now.toISOString()
                } : {})
              }
            });
          }}
        />
        {graph.traversals.length ? <p className="vertex-muted">{i18n.t("vertex.savedPaths", { count: graph.traversals.length })}</p> : null}
      </section>
      <VertexScenarioPanel
        graph={graph}
        scenarios={controller.scenarios}
        runs={controller.scenarioRuns}
        metrics={controller.scenarioMetrics}
        comparison={controller.scenarioComparison}
        tickPreview={controller.scenarioTickPreview}
        actionTypes={controller.scenarioActionTypes}
        actionValidations={controller.scenarioActionValidations}
        capabilities={controller.scenarioCapabilities}
        proposalEvidence={controller.scenarioProposalEvidence}
        rankings={controller.scenarioRankings}
        projectId={controller.projectId}
        resourceId={controller.activeResource?.resourceId ?? ""}
        canWrite={canWrite}
        loading={controller.scenarioLoading}
        onSelectScenario={controller.selectScenario}
        onSetParameter={controller.setScenarioParameter}
        onAddAction={controller.addScenarioAction}
        onRemoveAction={controller.removeScenarioAction}
        onSetActionTarget={controller.setScenarioActionTarget}
        onSetActionParameter={controller.setScenarioActionParameter}
        onAddObjective={controller.addScenarioObjective}
        onUpdateObjective={controller.updateScenarioObjective}
        onRemoveObjective={controller.removeScenarioObjective}
        onSelectRun={controller.selectScenarioRun}
        onSetBaseline={controller.setScenarioBaseline}
        onRun={() => void controller.runScenario()}
        onPreviewTick={() => void controller.previewScenarioTick()}
        onAdvanceTick={() => void controller.advanceScenarioTick()}
        onCompare={() => void controller.compareScenarioRuns()}
        onRankCandidates={() => void controller.rankScenarioCandidates()}
      />
    </aside>
  );
}
