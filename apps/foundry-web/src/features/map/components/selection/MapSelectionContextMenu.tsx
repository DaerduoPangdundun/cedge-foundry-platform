import { Icon } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { MapLayerState, MapSelection } from "../../model/shared/mapTypes";

export type MapSelectionMenuPosition = {
  x: number;
  y: number;
  align: "left" | "right";
};

export type MapSelectionContextMenuProps = {
  annotationCount: number;
  canCreateShape: boolean;
  canFilterToSelection: boolean;
  canSearchAround: boolean;
  canSelectCurrentType: boolean;
  layers: MapLayerState[];
  position: MapSelectionMenuPosition;
  selections: MapSelection[];
  onClose: () => void;
  onCreateShape: () => void;
  onDelete: () => void;
  onFilterToSelection: () => void;
  onInvert: () => void;
  onMoveToExistingLayer: (layerId: string) => void;
  onMoveToNewLayer: () => void;
  onSearchAround: () => void;
  onSelectAll: () => void;
  onSelectCurrentType: () => void;
  onSelectIntersecting: () => void;
};

function canMoveToLayer(
  layers: MapLayerState[],
  target: MapLayerState,
  selections: MapSelection[]
): boolean {
  const ids = new Set(selections.map((selection) => selection.objectId));
  const targetIds = new Set(target.points.map((point) => point.objectId));
  const missingFromTarget = [...ids].some((id) => !targetIds.has(id));
  const presentElsewhere = layers.some((layer) => (
    layer.id !== target.id
    && layer.objectType.id === target.objectType.id
    && layer.points.some((point) => ids.has(point.objectId))
  ));
  return missingFromTarget || presentElsewhere;
}

export function MapSelectionContextMenu({
  annotationCount,
  canCreateShape,
  canFilterToSelection,
  canSearchAround,
  canSelectCurrentType,
  layers,
  position,
  selections,
  onClose,
  onCreateShape,
  onDelete,
  onFilterToSelection,
  onInvert,
  onMoveToExistingLayer,
  onMoveToNewLayer,
  onSearchAround,
  onSelectAll,
  onSelectCurrentType,
  onSelectIntersecting
}: MapSelectionContextMenuProps) {
  const i18n = useI18n();
  const objectTypeId = selections[0]?.objectTypeId;
  const homogeneous = Boolean(
    objectTypeId
    && selections.every((selection) => selection.objectTypeId === objectTypeId)
  );
  const compatibleLayers = homogeneous
    ? layers.filter((layer) => layer.objectType.id === objectTypeId)
    : [];
  const menuStyle = position.align === "right"
    ? { right: `calc(100% - ${position.x}px)`, top: position.y }
    : { left: position.x, top: position.y };
  const selectedCount = annotationCount + selections.length;
  const run = (action: () => void) => {
    action();
    onClose();
  };

  return (
    <div
      className="map-selection-menu__dismiss"
      onContextMenu={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={onClose}
      role="presentation"
    >
      <div
        className={`map-selection-menu${annotationCount ? " is-single-column" : ""}`}
        onPointerDown={(event) => event.stopPropagation()}
        style={menuStyle}
      >
        <div className="map-selection-menu__primary">
          <div className="map-selection-menu__summary">
            {i18n.t("map.selectedItemCount", { count: selectedCount })}
          </div>
          {canSearchAround ? (
            <button onClick={() => run(onSearchAround)} type="button">
              <Icon icon="graph" />
              <span>{i18n.t("map.searchAround")}</span>
            </button>
          ) : null}
          <button onClick={() => run(onSelectAll)} type="button">
            <Icon icon="select" />
            <span>{i18n.t("map.selectAll")}</span>
          </button>
          {canSelectCurrentType ? (
            <button onClick={() => run(onSelectCurrentType)} type="button">
              <Icon icon="selection" />
              <span>{i18n.t("map.selectAllCurrentType")}</span>
            </button>
          ) : null}
          <button onClick={() => run(onInvert)} type="button">
            <Icon icon="swap-horizontal" />
            <span>{i18n.t("map.invertSelection")}</span>
          </button>
          <button onClick={() => run(onSelectIntersecting)} type="button">
            <Icon icon="intersection" />
            <span>{i18n.t("map.selectIntersecting")}</span>
          </button>
          <button
            disabled={!canCreateShape}
            onClick={() => run(onCreateShape)}
            title={!canCreateShape
              ? i18n.t("map.tileSelectionShapeUnavailable")
              : undefined}
            type="button"
          >
            <Icon icon="polygon-filter" />
            <span>{i18n.t("map.createShapeFromSelection")}</span>
          </button>
          {selections.length ? (
            <button
              disabled={!canFilterToSelection}
              onClick={() => run(onFilterToSelection)}
              title={!canFilterToSelection
                ? i18n.t("map.tileSelectionFilterUnavailable")
                : undefined}
              type="button"
            >
              <Icon icon="filter-keep" />
              <span>{i18n.t("map.filterToSelectedObjects")}</span>
            </button>
          ) : null}
          <button onClick={() => run(onDelete)} type="button">
            <Icon icon="trash" />
            <span>{i18n.t("map.delete")}</span>
          </button>
          {annotationCount === 0 ? (
            <div className="map-selection-menu__active-action">
              <Icon icon="layers" />
              <span>{i18n.t("map.moveToLayer")}</span>
              <Icon icon="chevron-right" />
            </div>
          ) : null}
        </div>
        {annotationCount === 0 ? <div className="map-selection-menu__submenu">
          {homogeneous ? (
            <>
              {compatibleLayers.map((layer) => (
                <button
                  disabled={!canMoveToLayer(layers, layer, selections)}
                  key={layer.id}
                  onClick={() => onMoveToExistingLayer(layer.id)}
                  type="button"
                >
                  <span
                    className="map-selection-menu__swatch"
                    style={{ backgroundColor: layer.color }}
                  />
                  <span>{layer.name}</span>
                  <small>{layer.points.length}</small>
                </button>
              ))}
              <div className="map-selection-menu__separator" />
              <button onClick={onMoveToNewLayer} type="button">
                <Icon icon="new-layer" />
                <span>
                  {i18n.t("map.moveSelectionToNewLayer", {
                    count: selections.length
                  })}
                </span>
              </button>
            </>
          ) : (
            <p>{i18n.t("map.moveSameObjectTypeOnly")}</p>
          )}
        </div> : null}
      </div>
    </div>
  );
}
