import { Icon } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { MapLayerState } from "../../model/shared/mapTypes";
import type {
  MapDrawingObjectIdentity,
  MapDrawingSearchAroundEdge
} from "../../model/tools/mapTools";

type MapSearchAroundEdgeDetailProps = {
  edge: MapDrawingSearchAroundEdge;
  layers: readonly MapLayerState[];
};

export function MapSearchAroundEdgeDetail({
  edge,
  layers
}: MapSearchAroundEdgeDetailProps) {
  const i18n = useI18n();
  return (
    <div className="map-application__selection-detail">
      <header>
        <strong>{i18n.t("map.searchAroundEdge")}</strong>
        <span>{i18n.t("map.searchAroundFunctionResult")}</span>
      </header>
      <EdgeObject
        identity={edge.source}
        label={i18n.t("map.searchAroundEdgeSource")}
        layers={layers}
      />
      <EdgeObject
        identity={edge.target}
        label={i18n.t("map.searchAroundEdgeTarget")}
        layers={layers}
      />
      <section className="map-application__search-around-intermediaries">
        <strong>{i18n.t("map.searchAroundIntermediaries")}</strong>
        {edge.intermediaries.length ? edge.intermediaries.map((identity) => (
          <EdgeObject
            identity={identity}
            key={`${identity.objectTypeId}:${identity.objectId}`}
            layers={layers}
          />
        )) : (
          <span>{i18n.t("map.searchAroundNoIntermediaries")}</span>
        )}
      </section>
    </div>
  );
}

function EdgeObject({
  identity,
  label,
  layers
}: {
  identity: MapDrawingObjectIdentity;
  label?: string;
  layers: readonly MapLayerState[];
}) {
  const layer = layers.find(({ objectType }) => objectType.id === identity.objectTypeId);
  const point = layer?.points.find(({ objectId }) => objectId === identity.objectId);
  return (
    <div className="map-application__search-around-object">
      <Icon icon="cube" />
      <span>
        {label ? <small>{label}</small> : null}
        <strong>{point?.displayName || identity.objectId}</strong>
        <small>{layer?.name || identity.objectTypeId}</small>
      </span>
    </div>
  );
}
