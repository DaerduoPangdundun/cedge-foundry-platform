import { useI18n } from "../../../../i18n/context";
import { propertyDisplayName } from "../../../../shared/foundry-model";
import { localizedLogicText } from "../../../../shared/ontology-function-model";
import {
  mapCategoricalLegendEntries,
  mapContinuousColorRenderDomain,
  resolvedMapLayerStyle
} from "../../model/layers/mapLayerStyle";
import { isMapPointDisplay } from "../../model/displays/mapDisplays";
import type {
  MapFunctionValuesBySource,
  MapLayerState
} from "../../model/shared/mapTypes";
import type { MapChoroplethLegend } from "../../runtime/hooks/useMapChoroplethRuntime";
import {
  mapFunctionStyleCandidateForSource,
  type MapFunctionStyleCandidate
} from "../../model/functions/mapFunctionStyle";

export type MapLayerLegendContentProps = {
  categoricalCounts?: Readonly<Record<string, number>>;
  choroplethLegends?: readonly MapChoroplethLegend[];
  functionStyleCandidates?: readonly MapFunctionStyleCandidate[];
  functionStyleValues?: MapFunctionValuesBySource;
  hiddenEntryIds?: readonly string[];
  layer: MapLayerState;
  propertyDomain?: readonly [number, number];
};

export function MapLayerLegendContent({
  categoricalCounts,
  choroplethLegends,
  functionStyleCandidates = [],
  functionStyleValues,
  hiddenEntryIds = [],
  layer,
  propertyDomain
}: MapLayerLegendContentProps) {
  const i18n = useI18n();
  const style = resolvedMapLayerStyle(layer.style);
  const hidden = new Set(hiddenEntryIds);
  const colorStyle = style.color;
  const continuousColorDomain = mapContinuousColorRenderDomain(
    layer.records,
    layer.style,
    functionStyleValues,
    new Set((layer.objectType.timeSeriesProperties ?? []).map(({ propertyId }) => propertyId)),
    propertyDomain
  );
  const colorValueSource = colorStyle.mode === "fixed" ? undefined : colorStyle.valueSource;
  const colorProperty = colorStyle.mode === "fixed"
    || colorValueSource?.type !== "property"
    ? undefined
    : layer.objectType.properties.find(
        (property) => property.id === colorValueSource.propertyId
      );
  const colorTimeSeriesProperty = colorStyle.mode === "continuous"
    && colorValueSource?.type === "time-series"
      ? layer.objectType.properties.find(
          (property) => property.id === colorValueSource.propertyId
        )
      : undefined;
  const propertyName = colorProperty
    ? propertyDisplayName(colorProperty, i18n)
    : colorStyle.mode === "continuous" && colorStyle.valueSource.type === "time-series"
      ? `${colorTimeSeriesProperty
          ? propertyDisplayName(colorTimeSeriesProperty, i18n)
          : colorStyle.valueSource.propertyId} · ${i18n.t("map.timeSeriesValue")}`
    : colorStyle.mode !== "fixed" && colorStyle.valueSource.type === "function"
      ? mapFunctionSourceLabel(
          colorStyle.valueSource,
          functionStyleCandidates,
          layer.objectType.id,
          i18n
        )
      : i18n.t("map.fixedColor");
  const categories = mapCategoricalLegendEntries(
    layer.records,
    layer.style,
    layer.color,
    functionStyleValues,
    categoricalCounts
  );
  const clusterDisplays = style.displays
    .filter(isMapPointDisplay)
    .filter((display) => display.cluster.enabled);
  const sizedDisplays = style.displays
    .filter(isMapPointDisplay)
    .filter((display) => display.radiusStyle.mode === "value");

  return (
    <div className="map-application__legend-content">
      {!hidden.has("color") && style.color.mode === "fixed" ? (
        <section>
          <strong>{i18n.t("map.markerColoredBy", { property: propertyName })}</strong>
          <span className="map-application__legend-fixed-color" style={{ background: layer.color }} />
        </section>
      ) : null}

      {!hidden.has("color") && style.color.mode === "categorical" ? (
        <section>
          <strong>{i18n.t("map.markerColoredBy", { property: propertyName })}</strong>
          <div className="map-application__legend-categories">
            {categories.map((entry) => (
              <span key={entry.value}>
                <i style={{ background: entry.color }} />
                <span title={entry.value}>{entry.value}</span>
                <small>{entry.count}</small>
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {!hidden.has("color") && style.color.mode === "continuous" ? (
        <section>
          <strong>{i18n.t("map.markerColoredBy", { property: propertyName })}</strong>
          <span
            className="map-application__legend-gradient"
            style={{
              background: `linear-gradient(90deg, ${style.color.startColor}, ${style.color.endColor})`
            }}
          />
          <span className="map-application__legend-range">
            <small>{continuousColorDomain?.[0] ?? style.color.min}</small>
            <small>{continuousColorDomain?.[1] ?? style.color.max}</small>
          </span>
        </section>
      ) : null}

      {choroplethLegends?.filter(
        (legend) => !hidden.has(`choropleth:${legend.displayId}`)
      ).map((legend) => (
        <section key={`choropleth-${legend.displayId}`}>
          <strong>{i18n.t("map.choropleth.legend")}</strong>
          <span
            className="map-application__legend-gradient"
            style={{
              background: legend.metricDomain
                ? `linear-gradient(90deg, ${legend.startColor}, ${legend.endColor})`
                : legend.noDataColor
            }}
          />
          {legend.metricDomain ? (
            <span className="map-application__legend-range">
              <small>{legend.metricDomain.min}</small>
              <small>{legend.metricDomain.max}</small>
            </span>
          ) : null}
          <small>
            {i18n.t("map.choropleth.regions", { count: legend.matchedRegions })}
            {legend.unmatchedRegions
              ? ` · ${i18n.t("map.choropleth.unmatched", { count: legend.unmatchedRegions })}`
              : ""}
          </small>
        </section>
      ))}

      {sizedDisplays.filter(
        (display) => !hidden.has(`radius:${display.id}`)
      ).map((display) => {
        const radiusStyle = display.radiusStyle;
        if (radiusStyle.mode === "ontology-meters") {
          const property = layer.objectType.properties.find(
            (candidate) => candidate.id === radiusStyle.propertyId
          );
          return (
            <section key={`radius-${display.id}`}>
              <strong>{i18n.t("map.markerSizedBy", {
                property: property ? propertyDisplayName(property, i18n) : radiusStyle.propertyId
              })}</strong>
              <small>{i18n.t("map.ontologyRadiusMeters")}</small>
            </section>
          );
        }
        if (radiusStyle.mode !== "value") return null;
        const valueSource = radiusStyle.valueSource;
        const property = valueSource.type === "property"
          ? layer.objectType.properties.find(
              (candidate) => candidate.id === valueSource.propertyId
            )
          : undefined;
        const timeSeriesProperty = valueSource.type === "time-series"
          ? layer.objectType.properties.find(
              (candidate) => candidate.id === valueSource.propertyId
            )
          : undefined;
        const sourceName = property
          ? propertyDisplayName(property, i18n)
          : valueSource.type === "time-series"
            ? `${timeSeriesProperty
                ? propertyDisplayName(timeSeriesProperty, i18n)
                : valueSource.propertyId} · ${i18n.t("map.timeSeriesValue")}`
            : valueSource.type === "function"
              ? mapFunctionSourceLabel(
                  valueSource,
                  functionStyleCandidates,
                  layer.objectType.id,
                  i18n
                )
              : null;
        if (!sourceName) return null;
        return (
          <section key={`radius-${display.id}`}>
            <strong>{i18n.t("map.markerSizedBy", { property: sourceName })}</strong>
            <small>
              {radiusStyle.mapping === "none"
                ? i18n.t("map.directMapping")
                : i18n.t("map.scaledMapping", {
                    inputMin: radiusStyle.inputMin,
                    inputMax: radiusStyle.inputMax,
                    outputMin: radiusStyle.outputMin,
                    outputMax: radiusStyle.outputMax
                  })}
            </small>
          </section>
        );
      })}

      {!hidden.has("opacity") && style.opacityStyle.mode === "time" ? (
        <section>
          <strong>{i18n.t("map.timeOpacityLegend")}</strong>
          <span>
            {i18n.t("map.activeOpacity")} {Math.round(style.opacityStyle.activeOpacity * 100)}%
            {" · "}
            {i18n.t("map.inactiveOpacity")}{" "}
            {Math.round(style.opacityStyle.inactiveOpacity * 100)}%
          </span>
          <small>
            {i18n.t("map.activeTimeBuffer")} {style.opacityStyle.activeBufferSeconds}
            {" · "}
            {i18n.t("map.fadeDuration")} {style.opacityStyle.fadeDurationSeconds}
          </small>
        </section>
      ) : null}

      {clusterDisplays.filter(
        (display) => !hidden.has(`cluster:${display.id}`)
      ).map((display) => {
        const property = display.cluster.propertyId
          ? layer.objectType.properties.find(
              (candidate) => candidate.id === display.cluster.propertyId
            )
          : undefined;
        const aggregation = display.cluster.aggregation === "sum"
          ? i18n.t("map.clusterAggregationSum")
          : display.cluster.aggregation === "average"
            ? i18n.t("map.clusterAggregationAverage")
            : i18n.t("map.clusterAggregationCount");
        const visuals = [
          i18n.t("map.clusterLabel"),
          ...(display.cluster.radiusByValue ? [i18n.t("map.clusterSize")] : []),
          ...(display.cluster.colorByValue ? [i18n.t("map.clusterColor")] : [])
        ];
        return (
          <section className="map-application__cluster-legend" key={display.id}>
            <strong>{i18n.t("map.clusterLegend")}</strong>
            <span>
              {aggregation}
              {property ? ` · ${propertyDisplayName(property, i18n)}` : ""}
            </span>
            <small>{visuals.join(" · ")}</small>
          </section>
        );
      })}
    </div>
  );
}

function mapFunctionSourceLabel(
  source: Parameters<typeof mapFunctionStyleCandidateForSource>[1],
  candidates: readonly MapFunctionStyleCandidate[],
  objectTypeId: string,
  i18n: ReturnType<typeof useI18n>
): string {
  const candidate = mapFunctionStyleCandidateForSource(
    candidates,
    source,
    objectTypeId
  );
  return candidate
    ? localizedLogicText(
        candidate.definition.title,
        i18n,
        candidate.definition.id
      )
    : source.functionId;
}
