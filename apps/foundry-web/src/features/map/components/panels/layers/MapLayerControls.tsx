import { Icon } from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import { propertyDisplayName } from "../../../../../shared/foundry-model";
import type { MapLayerState } from "../../../model/shared/mapTypes";
import { mapObjectGeoshapes } from "../../../model/data/mapGeoshapes";

export type MapLayerGeometryPanelProps = {
  layer: MapLayerState;
};

export function MapLayerGeometryPanel({ layer }: MapLayerGeometryPanelProps) {
  const i18n = useI18n();
  const bindings = layer.objectType.spatial?.pointBindings ?? [];
  const shapeBindings = layer.objectType.spatial?.shapeBindings ?? [];

  return (
    <div className="map-application__layer-geometry">
      <header>
        <Icon icon="geosearch" />
        <span>
          <strong>{i18n.t("map.geometrySource")}</strong>
          <small>{i18n.t("map.geometrySourceDescription")}</small>
        </span>
      </header>
      {bindings.map((binding) => {
        const longitudeProperty = layer.objectType.properties.find(
          (property) => property.id === binding.longitudePropertyId
        );
        const latitudeProperty = layer.objectType.properties.find(
          (property) => property.id === binding.latitudePropertyId
        );
        const mappedCount = layer.points.filter(
          (point) => point.bindingId === binding.bindingId
        ).length;
        return (
          <section key={binding.bindingId}>
            <header>
              <Icon icon="map-marker" />
              <span>
                <strong>{binding.bindingId}</strong>
                <small>{i18n.t("map.geopointBinding")}</small>
              </span>
              <output>{i18n.t("map.objectCount", { count: mappedCount })}</output>
            </header>
            <dl>
              <div>
                <dt>{i18n.t("map.longitudeProperty")}</dt>
                <dd>
                  {longitudeProperty
                    ? propertyDisplayName(longitudeProperty, i18n)
                    : binding.longitudePropertyId}
                </dd>
              </div>
              <div>
                <dt>{i18n.t("map.latitudeProperty")}</dt>
                <dd>
                  {latitudeProperty
                    ? propertyDisplayName(latitudeProperty, i18n)
                    : binding.latitudePropertyId}
                </dd>
              </div>
              <div>
                <dt>{i18n.t("map.spatialReference")}</dt>
                <dd>
                  {binding.spatialReference
                    ? `${binding.spatialReference.authority ?? "EPSG"}:${binding.spatialReference.srid}`
                    : i18n.t("map.inheritedSpatialReference")}
                </dd>
              </div>
            </dl>
          </section>
        );
      })}
      {shapeBindings.map((binding) => {
        const property = layer.objectType.properties.find(
          (candidate) => candidate.id === binding.propertyId
        );
        const mappedCount = mapObjectGeoshapes(
          layer.records,
          layer.objectType,
          binding.bindingId
        ).length;
        return (
          <section key={binding.bindingId}>
            <header>
              <Icon icon="polygon-filter" />
              <span>
                <strong>{binding.bindingId}</strong>
                <small>{i18n.t("map.geoshapeBinding")}</small>
              </span>
              <output>{i18n.t("map.objectCount", { count: mappedCount })}</output>
            </header>
            <dl>
              <div>
                <dt>{i18n.t("map.geoshapeProperty")}</dt>
                <dd>
                  {property ? propertyDisplayName(property, i18n) : binding.propertyId}
                </dd>
              </div>
              <div>
                <dt>{i18n.t("map.spatialReference")}</dt>
                <dd>
                  {binding.spatialReference
                    ? `${binding.spatialReference.authority ?? "EPSG"}:${binding.spatialReference.srid}`
                    : i18n.t("map.inheritedSpatialReference")}
                </dd>
              </div>
            </dl>
          </section>
        );
      })}
      {!bindings.length && !shapeBindings.length ? (
        <div className="map-application__geometry-empty">
          <Icon icon="warning-sign" />
          <strong>{i18n.t("map.noGeometryBinding")}</strong>
          <p>{i18n.t("map.noGeometryBindingDescription")}</p>
        </div>
      ) : null}
    </div>
  );
}
