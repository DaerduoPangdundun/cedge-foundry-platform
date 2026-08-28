import type {
  PlatformObjectFilterExpression,
  PlatformObjectRecord
} from "#shared/objects";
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
  chartPropertyIds,
  copy,
  filterExpression,
  locale,
  objectType,
  projectId,
  records,
  total,
  onChartPropertyIdsChange,
  onFilter,
  onOpenRecord
}: {
  chartPropertyIds: string[];
  copy: ObjectExplorerCopy;
  filterExpression?: PlatformObjectFilterExpression;
  locale: Locale;
  objectType: ObjectType;
  projectId?: string;
  records: PlatformObjectRecord[];
  total: number;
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
    objectTypeId: objectType.id,
    propertyIds: chartProperties.map((property) => property.id),
    projectId,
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
        {chartProperties.map((property, index) => {
          const state = chartStates[property.id] ?? { data: [], loading: true, error: null };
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
                    <Tag minimal>{datum.count.toLocaleString()}</Tag>
                  </button>
                ))}
              </div>
            </article>
          );
        })}
        <Popover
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
        </Popover>
      </section>
      <aside className="object-explorer-preview-list">
        <header>
          <strong>{copy.previewResults}</strong>
          <Tag minimal>{Math.min(records.length, 20)} / {total.toLocaleString()}</Tag>
        </header>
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
