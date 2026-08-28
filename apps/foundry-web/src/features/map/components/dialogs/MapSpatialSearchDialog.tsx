import type { PlatformObjectRecord } from "#shared/objects";
import {
  Button,
  Callout,
  Checkbox,
  Dialog,
  HTMLSelect,
  Icon,
  NumericInput,
  Spinner,
  Tag
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import { objectTypeDisplayName } from "../../../../shared/foundry-model";
import type { ObjectType } from "../../../../shared/types";
import {
  defaultMapSpatialQuery,
  type MapDistanceUnit,
  type MapSpatialPredicate,
  type MapSpatialQuery
} from "../../model/add/mapSpatialSearch";
import { updateMapAddSelection } from "../../model/add/mapAddSelection";
import type { MapDrawing } from "../../model/tools/mapTools";

export type MapSpatialSearchDialogProps = {
  drawing: MapDrawing | null;
  error: string | null;
  isOpen: boolean;
  loading: boolean;
  objectTypes: ObjectType[];
  resultRecords: PlatformObjectRecord[];
  selectedObjectType: ObjectType | null;
  onAddAll: () => void;
  onAddSelected: (records: PlatformObjectRecord[]) => void;
  onClose: () => void;
  onSearch: (objectType: ObjectType, query: MapSpatialQuery) => void;
};

export function MapSpatialSearchDialog({
  drawing,
  error,
  isOpen,
  loading,
  objectTypes,
  resultRecords,
  selectedObjectType,
  onAddAll,
  onAddSelected,
  onClose,
  onSearch
}: MapSpatialSearchDialogProps) {
  const i18n = useI18n();
  const [query, setQuery] = useState<MapSpatialQuery>(defaultMapSpatialQuery);
  const [selectedObjectIds, setSelectedObjectIds] = useState<Set<string>>(new Set());
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const selectedRecords = useMemo(
    () => resultRecords.filter((record) => selectedObjectIds.has(record.objectId)),
    [resultRecords, selectedObjectIds]
  );
  const allResultsSelected = Boolean(resultRecords.length)
    && resultRecords.every((record) => selectedObjectIds.has(record.objectId));

  useEffect(() => {
    setSelectedObjectIds(new Set());
    setSelectionAnchorId(null);
  }, [resultRecords]);

  useEffect(() => {
    if (isOpen) return;
    setQuery(defaultMapSpatialQuery);
    setSelectedObjectIds(new Set());
    setSelectionAnchorId(null);
  }, [isOpen]);

  function search(objectType: ObjectType) {
    setSelectedObjectIds(new Set());
    setSelectionAnchorId(null);
    onSearch(objectType, query);
  }

  function toggleAllResults() {
    setSelectedObjectIds(allResultsSelected
      ? new Set()
      : new Set(resultRecords.map((record) => record.objectId)));
  }

  function selectRecord(
    objectId: string,
    modifiers: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }
  ) {
    const result = updateMapAddSelection(
      selectedObjectIds,
      resultRecords.map((record) => record.objectId),
      objectId,
      selectionAnchorId,
      {
        additive: modifiers.ctrlKey || modifiers.metaKey,
        range: modifiers.shiftKey
      }
    );
    setSelectedObjectIds(result.selectedIds);
    setSelectionAnchorId(result.anchorId);
  }

  return (
    <Dialog
      className="map-application__add-dialog map-application__spatial-search-dialog"
      isOpen={isOpen}
      onClose={() => !loading && onClose()}
      title={i18n.t("map.geospatialSearch")}
    >
      <div className="map-application__dialog-body">
        {drawing ? (
          <Callout icon="polygon-filter" title={i18n.t("map.searchShapeReady")}>
            {i18n.t("map.searchShapeDescription")}
            <Tag minimal>{i18n.t(`map.draw${capitalize(drawing.shape)}`)}</Tag>
          </Callout>
        ) : null}

        <div className="map-application__spatial-query">
          <label>
            <span>{i18n.t("map.spatialCondition")}</span>
            <HTMLSelect
              disabled={loading}
              fill
              onChange={(event) => {
                const predicate = event.currentTarget.value as MapSpatialPredicate;
                setQuery((current) => ({
                  ...current,
                  predicate
                }));
              }}
              value={query.predicate}
            >
              <option value="intersects">{i18n.t("map.intersectsShape")}</option>
              <option value="withinDistance">{i18n.t("map.withinDistanceOfShape")}</option>
            </HTMLSelect>
          </label>
          {query.predicate === "withinDistance" ? (
            <>
              <label>
                <span>{i18n.t("map.distance")}</span>
                <NumericInput
                  allowNumericCharactersOnly
                  disabled={loading}
                  fill
                  min={0}
                  onValueChange={(distance) => setQuery((current) => ({
                    ...current,
                    distance: Number.isFinite(distance) ? Math.max(0, distance) : 0
                  }))}
                  value={query.distance}
                />
              </label>
              <label>
                <span>{i18n.t("map.distanceUnit")}</span>
                <HTMLSelect
                  disabled={loading}
                  fill
                  onChange={(event) => {
                    const unit = event.currentTarget.value as MapDistanceUnit;
                    setQuery((current) => ({
                      ...current,
                      unit
                    }));
                  }}
                  value={query.unit}
                >
                  <option value="meters">{i18n.t("map.meters")}</option>
                  <option value="kilometers">{i18n.t("map.kilometers")}</option>
                  <option value="nauticalMiles">{i18n.t("map.nauticalMiles")}</option>
                </HTMLSelect>
              </label>
            </>
          ) : null}
          <Button
            disabled={!selectedObjectType || loading}
            icon="search"
            onClick={() => selectedObjectType && search(selectedObjectType)}
            text={i18n.t("map.runSpatialSearch")}
          />
        </div>

        <div className="map-application__picker-grid map-application__spatial-results-grid">
          <section>
            <div className="map-application__object-types">
              {objectTypes.map((objectType) => (
                <button
                  aria-pressed={selectedObjectType?.id === objectType.id}
                  className={selectedObjectType?.id === objectType.id ? "is-selected" : ""}
                  disabled={loading}
                  key={objectType.id}
                  onClick={() => search(objectType)}
                  type="button"
                >
                  <Icon icon="cube" />
                  <span>
                    <strong>{objectTypeDisplayName(objectType, i18n)}</strong>
                    <small>{objectType.objectCount ?? objectType.sampleCount ?? objectType.id}</small>
                  </span>
                  {selectedObjectType?.id === objectType.id
                    ? <Icon icon="tick" />
                    : <Icon icon="chevron-right" />}
                </button>
              ))}
            </div>
          </section>
          <section>
            {loading ? (
              <div className="map-application__dialog-loading">
                <Spinner size={22} />
                <span>{i18n.t("map.runningSpatialSearch")}</span>
              </div>
            ) : error ? (
              <Callout intent="warning">{error}</Callout>
            ) : selectedObjectType ? (
              <>
                <div className="map-application__picker-select-all">
                  <Checkbox
                    checked={allResultsSelected}
                    disabled={!resultRecords.length}
                    label={i18n.t("map.selectVisibleObjects")}
                    onChange={toggleAllResults}
                  />
                  <span>
                    <Tag minimal>{i18n.t("map.spatialSearchResultCount", {
                      count: resultRecords.length
                    })}</Tag>
                    <Tag minimal>{i18n.t("map.selectedObjectCount", {
                      count: selectedObjectIds.size
                    })}</Tag>
                  </span>
                </div>
                {resultRecords.length ? (
                  <div className="map-application__picker-records">
                    {resultRecords.map((record) => (
                      <label
                        key={record.objectId}
                        onClick={(event) => {
                          event.preventDefault();
                          selectRecord(record.objectId, event);
                        }}
                      >
                        <Checkbox
                          checked={selectedObjectIds.has(record.objectId)}
                          onChange={() => undefined}
                        />
                        <span>
                          <strong>{record.displayName?.trim() || record.objectId}</strong>
                          <small>{record.objectId}</small>
                        </span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <Callout icon="search" title={i18n.t("map.spatialSearchNoResults")}>
                    {i18n.t("map.spatialSearchReadyToAdd")}
                  </Callout>
                )}
              </>
            ) : (
              <Callout icon="cube" title={i18n.t("map.chooseObjectType")}>
                {i18n.t("map.chooseObjectTypeDescription")}
              </Callout>
            )}
          </section>
        </div>

        <div className="map-application__dialog-actions">
          <Button disabled={loading} onClick={onClose} text={i18n.t("common.cancel")} />
          <Button
            disabled={!selectedRecords.length || loading}
            intent="primary"
            onClick={() => onAddSelected(selectedRecords)}
            text={i18n.t("map.addSelected")}
          />
          <Button
            disabled={!selectedObjectType || !resultRecords.length || loading}
            onClick={onAddAll}
            text={i18n.t("map.addAllCount", { count: resultRecords.length })}
          />
        </div>
      </div>
    </Dialog>
  );
}

type CapitalizedDrawingShape = "Point" | "Line" | "Polygon" | "Rectangle" | "Circle";

function capitalize(value: MapDrawing["shape"]): CapitalizedDrawingShape {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}` as CapitalizedDrawingShape;
}
