import type {
  PlatformObjectFilterExpression,
  PlatformObjectRecord
} from "#shared/objects";
import type { OntologyResourceBinding } from "#shared/ontology";
import { Button, Icon, Popover, Spinner, Tag } from "@blueprintjs/core";
import type { Locale } from "../../../i18n";
import type { ObjectType, OntologyProperty } from "../../../shared/types";
import type { ObjectExplorerCopy } from "../presentation/objectExplorerCopy";
import {
  objectExplorerChartKind,
  objectExplorerMoveChart
} from "../domain/objectExplorerChartModel";
import { objectExplorerPropertyLabel } from "../domain/objectExplorerFilterModel";
import { useObjectExplorerCharts } from "../controllers/useObjectExplorerCharts";

export function ObjectExplorerExplorePerspective({
  binding,
  chartPropertyIds,
  copy,
  filterExpression,
  locale,
  objectType,
  projectId,
  query,
  chartUnavailable,
  records,
  totalLabel,
  onChartPropertyIdsChange,
  onFilter,
  onOpenRecord
}: {
  binding?: OntologyResourceBinding;
  chartPropertyIds: string[];
  copy: ObjectExplorerCopy;
  filterExpression?: PlatformObjectFilterExpression;
  locale: Locale;
  objectType: ObjectType;
  projectId?: string;
  query: string;
  chartUnavailable?: string;
  records: PlatformObjectRecord[];
  totalLabel: string;
  onChartPropertyIdsChange: (propertyIds: string[]) => void;
  onFilter: (property: OntologyProperty, value: unknown) => void;
  onOpenRecord: (record: PlatformObjectRecord) => void;
}) {
  const properties = objectType.properties ?? [];
  const chartProperties = chartPropertyIds.flatMap((propertyId) => {
    const property = properties.find((item) => item.id === propertyId);
    return property ? [property] : [];
  });
  const chartStates = useObjectExplorerCharts({
    ...binding,
    objectTypeId: objectType.id,
    propertyIds: !chartUnavailable && records.length ? chartProperties.map((property) => property.id) : [],
    projectId,
    query,
    filterExpression
  });
  const addableProperties = properties.filter((property) =>
    property.type !== "object"
    && property.type !== "vector"
    && !chartPropertyIds.includes(property.id)
  );

  return (
    <div className="object-explorer-explore-layout">
      <section className="object-explorer-chart-grid">
        {chartUnavailable ? <p className="object-explorer-preview-empty">{chartUnavailable}</p> : null}
        {!chartUnavailable ? chartProperties.map((property, index) => {
          const state = chartStates[property.id] ?? { data: [], loading: records.length > 0, error: null };
          const max = Math.max(1, ...state.data.map((datum) => datum.count));
          return (
            <article className="object-explorer-chart-card" key={property.id}>
              <header>
                <div>
                  <Icon icon={objectExplorerChartKind(property) === "histogram" ? "chart" : "list"} />
                  <strong>{objectExplorerPropertyLabel(property, locale)}</strong>
                </div>
                <div>
                  <Button
                    disabled={index === 0}
                    icon="chevron-left"
                    minimal
                    small
                    onClick={() => onChartPropertyIdsChange(
                      objectExplorerMoveChart(chartPropertyIds, property.id, -1)
                    )}
                  />
                  <Button
                    disabled={index === chartProperties.length - 1}
                    icon="chevron-right"
                    minimal
                    small
                    onClick={() => onChartPropertyIdsChange(
                      objectExplorerMoveChart(chartPropertyIds, property.id, 1)
                    )}
                  />
                  <Button
                    aria-label={`${copy.removeChart} ${objectExplorerPropertyLabel(property, locale)}`}
                    icon="cross"
                    minimal
                    small
                    onClick={() => onChartPropertyIdsChange(
                      chartPropertyIds.filter((propertyId) => propertyId !== property.id)
                    )}
                  />
                </div>
              </header>
              <div className="object-explorer-chart-card-body">
                {state.loading ? <Spinner size={22} /> : null}
                {state.error ? <small className="object-explorer-filter-error">{state.error}</small> : null}
                {!state.loading && !state.error && !state.data.length ? <small>{copy.chartDataUnavailable}</small> : null}
                {state.data.map((datum) => (
                  <button
                    disabled={datum.value === null}
                    key={datum.key}
                    onClick={() => onFilter(property, datum.value)}
                    type="button"
                  >
                    <span className="object-explorer-chart-value">{datum.value === null ? "—" : String(datum.value)}</span>
                    <span className="object-explorer-chart-bar-track">
                      <span style={{ width: `${Math.max(3, (datum.count / max) * 100)}%` }} />
                    </span>
                    <Tag minimal>{copy.number(datum.count)}</Tag>
                  </button>
                ))}
              </div>
            </article>
          );
        }) : null}
        {!chartUnavailable && addableProperties.length ? <Popover
          content={(
            <div className="object-explorer-add-chart-menu">
              {addableProperties.map((property) => (
                <Button
                  alignText="left"
                  icon={objectExplorerChartKind(property) === "histogram" ? "chart" : "list"}
                  key={property.id}
                  minimal
                  onClick={() => onChartPropertyIdsChange([...chartPropertyIds, property.id])}
                >
                  {objectExplorerPropertyLabel(property, locale)}
                </Button>
              ))}
            </div>
          )}
          placement="bottom"
        >
          <button className="object-explorer-add-chart-card" type="button">
            <Icon icon="add" size={22} />
            <strong>{copy.addChart}</strong>
          </button>
        </Popover> : null}
      </section>
      <aside className="object-explorer-preview-list">
        <header>
          <strong>{copy.previewResults}</strong>
          <Tag minimal>{copy.number(Math.min(records.length, 20))} / {totalLabel}</Tag>
        </header>
        {!records.length ? <p className="object-explorer-preview-empty">{copy.noRecords}</p> : null}
        <div>
          {records.slice(0, 20).map((record) => (
            <button key={`${record.objectTypeId}:${record.objectId}`} onClick={() => onOpenRecord(record)} type="button">
              <Icon icon="cube" />
              <span>
                <strong>{record.displayName || record.objectId}</strong>
                <small>{record.objectId}</small>
              </span>
              <Icon icon="chevron-right" />
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}
