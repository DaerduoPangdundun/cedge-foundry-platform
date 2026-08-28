import { HTMLTable, Icon, Tag } from "@blueprintjs/core";
import { EmptyState } from "../../../components/common";
import { useI18n } from "../../../i18n/context";
import type { DataConnectionRegistryResponse, Selection } from "../../../shared/types";
import { matchesQuery, statusIntent } from "../../../shared/utils";
import {
  linkDisplayName,
  objectTypeDescription,
  objectTypeDisplayName,
  patternDisplayName,
  propertyDisplayName,
  scenarioOntologyObjects
} from "../../../shared/foundry-model";
import {
  analysisPropertyRows,
  metricWidth,
  scenarioLabel,
  type LinkType,
  type ObjectMetric,
  type ObjectType,
  type QueryPattern,
  type Scenario
} from "../AnalysisViewModel";

export function ObjectExplorer({
  activeLinks,
  activeMetric,
  activeObject,
  activePatterns,
  dataConnection,
  onSelect
}: {
  activeLinks: LinkType[];
  activeMetric: ObjectMetric | null;
  activeObject: ObjectType | null;
  activePatterns: QueryPattern[];
  dataConnection: DataConnectionRegistryResponse | null;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  if (!activeObject) return <EmptyState title={i18n.t("analysis.noObjectTitle")} description={i18n.t("analysis.noObjectDescription")} />;
  const propertyRows = analysisPropertyRows(activeObject);
  const mappedSources = (dataConnection?.sources ?? []).filter((source) =>
    activeObject.dataSources?.some((sourceId) => source.ontologyDataSources.includes(sourceId) || source.id === sourceId)
  );

  return (
    <div className="analysis-object-explorer">
      <div className="analysis-object-header">
        <div>
          <span>{i18n.t("analysis.objectSet")}</span>
          <h1>{objectTypeDisplayName(activeObject, i18n)}</h1>
          <p>{objectTypeDescription(activeObject, i18n) ?? i18n.t("analysis.noDescription")}</p>
          {activeMetric?.savedObjectSetId ? (
            <Tag minimal icon="database" className="analysis-objectset-tag">{activeMetric.savedObjectSetId}</Tag>
          ) : null}
        </div>
        <div className="analysis-object-metrics">
          <MetricCell label={i18n.t("analysis.metric.properties")} value={activeMetric?.propertyCount ?? propertyRows.length} />
          <MetricCell label={i18n.t("analysis.metric.links")} value={activeMetric?.linkCount ?? activeLinks.length} />
          <MetricCell label={i18n.t("analysis.metric.samples")} value={activeMetric?.sampleCount ?? activeObject.sampleCount ?? activeObject.sampleIds?.length ?? 0} />
        </div>
      </div>

      <div className="analysis-object-grid">
        <section>
          <h2>{i18n.t("analysis.properties")}</h2>
          <HTMLTable compact striped className="analysis-table">
            <thead>
              <tr>
                <th>{i18n.t("analysis.propertyName")}</th>
                <th>{i18n.t("analysis.propertyType")}</th>
                <th>{i18n.t("analysis.sourceField")}</th>
                <th>{i18n.t("analysis.required")}</th>
              </tr>
            </thead>
            <tbody>
              {propertyRows.map((property) => (
                <tr key={property.id} onClick={() => onSelect({ type: "analysisProperty", id: property.id, payload: property })}>
                  <td>{propertyDisplayName(property, i18n)}</td>
                  <td>{property.type ?? i18n.t("status.unknown")}</td>
                  <td>{property.sourceField ?? i18n.t("common.notAvailable")}</td>
                  <td>{property.required ? i18n.t("bool.yes") : i18n.t("bool.no")}</td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
        </section>

        <section>
          <h2>{i18n.t("analysis.relatedLinks")}</h2>
          <div className="analysis-link-list">
            {activeLinks.map((link) => (
              <button key={link.id} type="button" onClick={() => onSelect({ type: "analysisLink", id: link.id, payload: link })}>
                <Icon icon="layout-hierarchy" />
                <span>
                  <strong>{linkDisplayName(link, i18n)}</strong>
                  <small>{link.from}{" \u2192 "}{link.to}</small>
                </span>
                <Tag minimal intent={statusIntent(link.status ?? (link.implemented ? "ready" : "planned"))}>
                  {i18n.status(link.status ?? (link.implemented ? "ready" : "planned"))}
                </Tag>
              </button>
            ))}
            {!activeLinks.length ? <EmptyState title={i18n.t("analysis.noLinksTitle")} description={i18n.t("analysis.noLinksDescription")} /> : null}
          </div>
        </section>
      </div>

      <div className="analysis-strip">
        <section>
          <h2>{i18n.t("analysis.queryPatterns")}</h2>
          <div className="analysis-chip-row">
            {activePatterns.map((pattern) => <Tag key={pattern.id} minimal icon="path-search">{patternDisplayName(pattern, i18n)}</Tag>)}
            {!activePatterns.length ? <small>{i18n.t("analysis.noQueryPatternStarts")}</small> : null}
          </div>
        </section>
        <section>
          <h2>{i18n.t("analysis.sourceCoverage")}</h2>
          <div className="analysis-chip-row">
            {mappedSources.map((source) => <Tag key={source.id} minimal icon="database" intent={statusIntent(source.status)}>{source.name}</Tag>)}
            {!mappedSources.length ? <small>{i18n.t("analysis.noMappedSource")}</small> : null}
          </div>
        </section>
      </div>
    </div>
  );
}

export function MetricsPanel({
  maxLinkCount,
  maxSampleCount,
  metrics,
  onSelect
}: {
  maxLinkCount: number;
  maxSampleCount: number;
  metrics: ObjectMetric[];
  onSelect: (object: ObjectType) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="analysis-metrics-panel">
      <section className="analysis-chart">
        <h2>{i18n.t("analysis.sampleCoverage")}</h2>
        {metrics.map((metric) => (
          <button key={metric.object.id} type="button" onClick={() => onSelect(metric.object)}>
            <span>{objectTypeDisplayName(metric.object, i18n)}</span>
            <div><i style={{ width: metricWidth(metric.sampleCount, maxSampleCount) }} /></div>
            <strong>{i18n.number(metric.sampleCount)}</strong>
          </button>
        ))}
      </section>
      <section className="analysis-chart">
        <h2>{i18n.t("analysis.relationshipDensity")}</h2>
        {metrics.map((metric) => (
          <button key={metric.object.id} type="button" onClick={() => onSelect(metric.object)}>
            <span>{objectTypeDisplayName(metric.object, i18n)}</span>
            <div><i style={{ width: metricWidth(metric.linkCount, maxLinkCount) }} /></div>
            <strong>{i18n.number(metric.linkCount)}</strong>
          </button>
        ))}
      </section>
    </div>
  );
}

export function ScenarioPanel({
  scenarios,
  query,
  onSelect
}: {
  scenarios: Scenario[];
  query: string;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const visibleScenarios = scenarios.filter((scenario) =>
    matchesQuery(query, scenario.id, scenario.title, scenario.ontology, scenario.requiredToolboxes, scenario.currentGaps, scenario.nextAction)
  );
  return (
    <div className="analysis-scenario-panel">
      {visibleScenarios.map((scenario) => (
        <button key={scenario.id} type="button" onClick={() => onSelect({ type: "analysisScenario", id: scenario.id, payload: scenario })}>
          <Icon icon="flows" />
          <span>
            <strong>{scenarioLabel(scenario)}</strong>
            <small>{scenarioOntologyObjects(scenario).slice(0, 3).join(", ") || scenario.nextAction || i18n.t("analysis.scenarioFallback")}</small>
          </span>
          <Tag minimal intent={statusIntent(scenario.status)}>
            {i18n.status(scenario.status ?? "planned")}
          </Tag>
        </button>
      ))}
      {!visibleScenarios.length ? <EmptyState title={i18n.t("analysis.noScenariosTitle")} description={i18n.t("analysis.noScenariosDescription")} /> : null}
    </div>
  );
}

export function AnalysisDetail({
  activeLinks,
  activeMetric,
  activeObject,
  activePatterns,
  dataConnection
}: {
  activeLinks: LinkType[];
  activeMetric: ObjectMetric | null;
  activeObject: ObjectType | null;
  activePatterns: QueryPattern[];
  dataConnection: DataConnectionRegistryResponse | null;
}) {
  const i18n = useI18n();
  if (!activeObject) return <EmptyState title={i18n.t("analysis.noSelectionTitle")} description={i18n.t("analysis.noSelectionDescription")} />;
  const mappedSources = dataConnection?.sources.filter((source) =>
    activeObject.dataSources?.some((sourceId) => source.ontologyDataSources.includes(sourceId) || source.id === sourceId)
  ) ?? [];

  return (
    <>
      <div className="analysis-detail-head">
        <Icon icon="cube" />
        <div>
          <h2>{objectTypeDisplayName(activeObject, i18n)}</h2>
          <p>{activeObject.primaryKey ?? i18n.t("analysis.noPrimaryKey")}</p>
        </div>
      </div>
      <dl className="analysis-detail-list">
        <dt>{i18n.t("analysis.identifier")}</dt><dd>{activeObject.id}</dd>
        <dt>{i18n.t("analysis.category")}</dt><dd>{activeObject.category ?? i18n.t("common.notAvailable")}</dd>
        <dt>{i18n.t("analysis.displayField")}</dt><dd>{activeObject.displayField ?? i18n.t("common.notAvailable")}</dd>
        <dt>{i18n.t("analysis.lifecycle")}</dt><dd>{activeObject.lifecycleStates?.join(", ") || i18n.t("common.notAvailable")}</dd>
      </dl>
      <DetailSection title={i18n.t("analysis.objectSet")} icon="database" items={[
        activeMetric?.savedObjectSetId,
        activeMetric?.sourceObjectSetId
      ].filter((item): item is string => Boolean(item))} />
      <DetailSection title={i18n.t("analysis.dataSources")} icon="database" items={mappedSources.map((source) => `${source.name} (${i18n.status(source.status)})`)} />
      <DetailSection title={i18n.t("analysis.derivedSignals")} icon="pulse" items={activeObject.derivedSignals ?? []} />
      <DetailSection title={i18n.t("analysis.mappedTools")} icon="box" items={activeObject.mappedTools ?? activeObject.tools ?? []} />
      <DetailSection title={i18n.t("analysis.relationshipLinks")} icon="layout-hierarchy" items={activeLinks.map((link) => linkDisplayName(link, i18n))} />
      <DetailSection title={i18n.t("analysis.queryPatterns")} icon="path-search" items={activePatterns.map((pattern) => patternDisplayName(pattern, i18n))} />
    </>
  );
}

function MetricCell({ label, value }: { label: string; value: number }) {
  const i18n = useI18n();
  return (
    <div>
      <span>{label}</span>
      <strong>{i18n.number(value)}</strong>
    </div>
  );
}

function DetailSection({ title, icon, items }: { title: string; icon: string; items: string[] }) {
  const i18n = useI18n();
  return (
    <section className="analysis-detail-section">
      <h3><Icon icon={icon as never} /> {title}</h3>
      <div>
        {items.map((item) => <Tag key={item} minimal>{item}</Tag>)}
        {!items.length ? <small>{i18n.t("analysis.none")}</small> : null}
      </div>
    </section>
  );
}
