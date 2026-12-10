import type { PlatformObjectRecord } from "#shared/objects";
import {
  Button,
  Callout,
  Checkbox,
  Dialog,
  Icon,
  InputGroup,
  Spinner,
  Tab,
  Tabs,
  Tag
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import {
  objectTypeDisplayName,
  propertyDisplayName
} from "../../../../shared/foundry-model";
import type { ObjectType } from "../../../../shared/types";
import {
  ObjectExplorerFilterBuilder,
  objectExplorerCopy,
  objectExplorerApiFilterExpression,
  objectExplorerEmptyFilterGroup,
  objectExplorerFilterTermCount,
  type ObjectExplorerFilterGroup,
  displayRecordValue,
  filterObjectTypeGroups,
  objectTypeGroups,
  recordColumns,
  useObjectExplorerQuery
} from "../../../object-explorer/public/objectExplorerPublic";
import { mapObjectPoints, spatialMapObjectTypes } from "../../model/data/mapData";
import { updateMapAddSelection } from "../../model/add/mapAddSelection";
import { mapObjectTracks } from "../../model/tracks/mapTracks";
import type { MapCatalogState } from "../../model/shared/mapTypes";
import type { MapOverlayDefinition } from "../../model/overlays/mapOverlays";
import { MapOverlayPicker } from "./MapOverlayPicker";

export type MapAddObjectsDialogProps = {
  catalogState: MapCatalogState;
  isOpen: boolean;
  objectSearchLimit?: number;
  projectId?: string;
  timeSeriesBuckets: number;
  activeOverlayResourceIds?: ReadonlySet<string>;
  automaticObjectSearch?: boolean;
  availableOverlays?: MapOverlayDefinition[];
  overlayError?: string | null;
  overlayLoading?: boolean;
  onAddOverlays?: (resourceIds: string[]) => void;
  onAddAllObjects: (objectType: ObjectType) => void;
  onAddSelected: (objectType: ObjectType, records: PlatformObjectRecord[]) => void;
  onClose: () => void;
};

const RECENT_OBJECT_TYPE_STORAGE_PREFIX = "foundry.map.recent-object-type";

export function MapAddObjectsDialog({
  catalogState,
  isOpen,
  objectSearchLimit = 100,
  projectId,
  timeSeriesBuckets,
  activeOverlayResourceIds = new Set(),
  automaticObjectSearch = true,
  availableOverlays = [],
  overlayError = null,
  overlayLoading = false,
  onAddOverlays = () => undefined,
  onAddAllObjects,
  onAddSelected,
  onClose
}: MapAddObjectsDialogProps) {
  const i18n = useI18n();
  const explorerCopy = objectExplorerCopy(i18n.locale);
  const [objectTypeQuery, setObjectTypeQuery] = useState("");
  const [objectQuery, setObjectQuery] = useState("");
  const [selectedObjectTypeId, setSelectedObjectTypeId] = useState<string | null>(null);
  const [selectedObjectIds, setSelectedObjectIds] = useState<Set<string>>(new Set());
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const [manualSearchArmed, setManualSearchArmed] = useState(false);
  const [filterRoot, setFilterRoot] = useState<ObjectExplorerFilterGroup>(
    () => objectExplorerEmptyFilterGroup()
  );
  const [selectedTab, setSelectedTab] = useState<"objects" | "overlays">("objects");
  const catalog = catalogState.status === "ready" ? catalogState.catalog : null;
  const spatialObjectTypes = useMemo(
    () => spatialMapObjectTypes(catalog),
    [catalog]
  );
  const groups = useMemo(
    () => objectTypeGroups(spatialObjectTypes, [], i18n.locale),
    [i18n.locale, spatialObjectTypes]
  );
  const visibleObjectTypes = useMemo(
    () => filterObjectTypeGroups(groups, objectTypeQuery, "all")
      .flatMap((group) => group.objectTypes)
      .map((card) => card.source),
    [groups, objectTypeQuery]
  );
  const selectedObjectType = useMemo(
    () => spatialObjectTypes.find((objectType) => objectType.id === selectedObjectTypeId) ?? null,
    [selectedObjectTypeId, spatialObjectTypes]
  );
  const activeSelectedObjectType = mapVisibleSelectedObjectType(
    selectedObjectType,
    visibleObjectTypes
  );
  const filterExpression = useMemo(
    () => objectExplorerApiFilterExpression(filterRoot),
    [filterRoot]
  );
  const queryState = useObjectExplorerQuery({
    objectTypeId: isOpen && (automaticObjectSearch || manualSearchArmed)
      ? activeSelectedObjectType?.id ?? null
      : null,
    projectId,
    query: objectQuery,
    filterExpression,
    limit: objectSearchLimit,
    timeSeriesBuckets
  });
  const records = useMemo(
    () => activeSelectedObjectType
      ? queryState.records.filter((record) => (
          mapObjectPoints([record], activeSelectedObjectType).length > 0
          || (activeSelectedObjectType.spatial?.trackBindings ?? []).some((binding) => (
            mapObjectTracks([record], activeSelectedObjectType, binding.bindingId).length > 0
          ))
        ))
      : [],
    [activeSelectedObjectType, queryState.records]
  );
  const selectedRecords = useMemo(
    () => records.filter((record) => selectedObjectIds.has(record.objectId)),
    [records, selectedObjectIds]
  );
  const previewColumns = useMemo(
    () => activeSelectedObjectType ? recordColumns(activeSelectedObjectType, records, 5) : [],
    [activeSelectedObjectType, records]
  );
  const allVisibleSelected = Boolean(records.length)
    && records.every((record) => selectedObjectIds.has(record.objectId));
  const filterCount = objectExplorerFilterTermCount(filterRoot);
  const canAddEntireObjectType = mapCanAddEntireObjectType({
    objectQuery,
    filterCount
  });

  useEffect(() => {
    if (isOpen) return;
    setObjectTypeQuery("");
    setObjectQuery("");
    setSelectedObjectTypeId(null);
    setSelectedObjectIds(new Set());
    setSelectionAnchorId(null);
    setFilterRoot(objectExplorerEmptyFilterGroup());
    setManualSearchArmed(false);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || selectedObjectTypeId || !spatialObjectTypes.length) return;
    const rememberedObjectTypeId = readRecentObjectType(projectId);
    const initialObjectType = spatialObjectTypes.find(
      (objectType) => objectType.id === rememberedObjectTypeId
    ) ?? visibleObjectTypes[0] ?? spatialObjectTypes[0];
    if (initialObjectType) selectObjectType(initialObjectType);
  }, [
    isOpen,
    projectId,
    selectedObjectTypeId,
    spatialObjectTypes,
    visibleObjectTypes
  ]);

  function selectObjectType(objectType: ObjectType) {
    setSelectedObjectTypeId(objectType.id);
    setObjectQuery("");
    setSelectedObjectIds(new Set());
    setSelectionAnchorId(null);
    setFilterRoot(objectExplorerEmptyFilterGroup());
    setManualSearchArmed(false);
    writeRecentObjectType(projectId, objectType.id);
  }

  function toggleVisible() {
    setSelectedObjectIds((current) => {
      const next = new Set(current);
      records.forEach((record) => {
        if (allVisibleSelected) next.delete(record.objectId);
        else next.add(record.objectId);
      });
      return next;
    });
  }

  function selectRecord(
    objectId: string,
    modifiers: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }
  ) {
    const result = updateMapAddSelection(
      selectedObjectIds,
      records.map((record) => record.objectId),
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
      className="map-application__add-dialog map-application__add-objects-dialog"
      isOpen={isOpen}
      onClose={() => !queryState.loading && onClose()}
      title={i18n.t("map.addToMap")}
    >
      <Tabs
        className="map-application__add-tabs"
        id="map-add-data-tabs"
        onChange={(tabId) => setSelectedTab(tabId === "overlays" ? "overlays" : "objects")}
        selectedTabId={selectedTab}
      >
        <Tab id="objects" title={explorerCopy.objects} />
        <Tab id="overlays" title={i18n.t("map.overlays")} />
      </Tabs>
      {selectedTab === "overlays" ? (
        <MapOverlayPicker
          activeResourceIds={activeOverlayResourceIds}
          available={availableOverlays}
          error={overlayError}
          loading={overlayLoading}
          onAdd={onAddOverlays}
          onClose={onClose}
          projectId={projectId}
        />
      ) : <div className="map-application__dialog-body">
        {catalogState.status === "loading" ? (
          <div className="map-application__dialog-loading">
            <Spinner size={24} />
            <span>{i18n.t("map.loadingObjectTypes")}</span>
          </div>
        ) : catalogState.status === "error" ? (
          <Callout intent="danger" title={i18n.t("map.catalogUnavailable")}>
            {catalogState.message}
          </Callout>
        ) : (
          <>
            <div className="map-application__mappable-only">
              <Checkbox
                checked
                disabled
                label={i18n.t("map.onlyShowingMappableObjects")}
              />
              <Tag icon="map-marker" minimal>{spatialObjectTypes.length}</Tag>
            </div>
            <div className="map-application__picker-grid">
              <section>
                <InputGroup
                  autoFocus
                  leftIcon="search"
                  onChange={(event) => setObjectTypeQuery(event.currentTarget.value)}
                  placeholder={explorerCopy.searchTypes}
                  value={objectTypeQuery}
                />
                <div className="map-application__object-types">
                  {visibleObjectTypes.map((objectType) => (
                    <button
                      aria-pressed={selectedObjectType?.id === objectType.id}
                      className={selectedObjectType?.id === objectType.id ? "is-selected" : ""}
                      key={objectType.id}
                      onClick={() => selectObjectType(objectType)}
                      type="button"
                    >
                      <Icon icon={(objectType.icon || "cube") as never} />
                      <span>
                        <strong>{objectTypeDisplayName(objectType, i18n)}</strong>
                        <small>
                          {objectType.objectCount ?? objectType.sampleCount ?? objectType.id}
                        </small>
                      </span>
                      <Icon icon="chevron-right" />
                    </button>
                  ))}
                </div>
                {objectTypeQuery.trim() && !visibleObjectTypes.length ? (
                  <Callout icon="search" title={i18n.t("map.noMatchingSpatialObjectTypes")}>
                    {i18n.t("map.noMatchingSpatialObjectTypesDescription")}
                  </Callout>
                ) : null}
              </section>

              <section>
                {activeSelectedObjectType ? (
                  <>
                    <div className="map-application__object-query-row">
                      <InputGroup
                        leftIcon="search"
                        onChange={(event) => {
                          setObjectQuery(event.currentTarget.value);
                          setSelectedObjectIds(new Set());
                          setSelectionAnchorId(null);
                          if (!automaticObjectSearch) setManualSearchArmed(false);
                        }}
                        placeholder={explorerCopy.searchObjects}
                        value={objectQuery}
                      />
                      <ObjectExplorerFilterBuilder
                        copy={explorerCopy}
                        filterRoot={filterRoot}
                        links={catalog?.links ?? []}
                        locale={i18n.locale}
                        objectType={activeSelectedObjectType}
                        objectTypes={spatialObjectTypes}
                        projectId={projectId}
                        onChange={(next) => {
                          setFilterRoot(next);
                          setSelectedObjectIds(new Set());
                          setSelectionAnchorId(null);
                          if (!automaticObjectSearch) setManualSearchArmed(false);
                        }}
                      />
                      {!automaticObjectSearch ? (
                        <Button icon="search" onClick={() => setManualSearchArmed(true)}>
                          {i18n.t("common.search")}
                        </Button>
                      ) : null}
                    </div>
                    <div className="map-application__picker-select-all">
                      <Checkbox
                        checked={allVisibleSelected}
                        disabled={!records.length}
                        label={i18n.t("map.selectVisibleObjects")}
                        onChange={toggleVisible}
                      />
                      <span>
                        {filterCount ? <Tag icon="filter" minimal>{filterCount}</Tag> : null}
                        {queryState.total !== null ? (
                          <Tag minimal>{i18n.number(queryState.total)}{queryState.totalMode === "lower_bound" ? "+" : ""}</Tag>
                        ) : null}
                        <Tag minimal>{i18n.t("map.selectedObjectCount", {
                          count: selectedObjectIds.size
                        })}</Tag>
                      </span>
                    </div>
                    {queryState.loading ? (
                      <div className="map-application__dialog-loading">
                        <Spinner size={22} />
                        <span>{i18n.t("map.loadingObjects")}</span>
                      </div>
                    ) : queryState.error ? (
                      <Callout intent="danger">{queryState.error}</Callout>
                    ) : records.length ? (
                      <div className="map-application__picker-records">
                        {records.map((record) => (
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
                              {previewColumns.length ? (
                                <em className="map-application__record-summary">
                                  {previewColumns.map((propertyId) => {
                                    const property = activeSelectedObjectType.properties?.find(
                                      (candidate) => candidate.id === propertyId
                                    );
                                    const label = property
                                      ? propertyDisplayName(property, i18n)
                                      : propertyId;
                                    return `${label}: ${displayRecordValue(record.properties[propertyId])}`;
                                  }).join("  ·  ")}
                                </em>
                              ) : null}
                            </span>
                          </label>
                        ))}
                      </div>
                    ) : (
                      <Callout icon="search" title={i18n.t("map.noObjectsFound")}>
                        {i18n.t("map.noObjectsFoundDescription")}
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
          </>
        )}

        {catalogState.status === "ready" && !spatialObjectTypes.length ? (
          <Callout icon="map-marker" title={i18n.t("map.noSpatialObjectTypes")}>
            {i18n.t("map.noSpatialObjectTypesDescription")}
          </Callout>
        ) : null}

        {queryState.hasMore && !canAddEntireObjectType ? (
          <Callout compact icon="warning-sign" intent="warning">
            {i18n.t("map.addAllLimitReached")}
          </Callout>
        ) : canAddEntireObjectType ? (
          <Callout compact icon="layers" intent="primary">
            {i18n.t("map.addEntireObjectTypeDescription")}
          </Callout>
        ) : null}

        <div className="map-application__dialog-actions">
          <Button
            disabled={queryState.loading}
            onClick={onClose}
            text={i18n.t("common.cancel")}
          />
          <Button
            disabled={!activeSelectedObjectType || !selectedRecords.length || queryState.loading}
            intent="primary"
            onClick={() => activeSelectedObjectType && onAddSelected(activeSelectedObjectType, selectedRecords)}
            text={i18n.t("map.addSelected")}
          />
          <Button
            disabled={!activeSelectedObjectType || !records.length || queryState.loading
              || (queryState.hasMore && !canAddEntireObjectType)}
            onClick={() => {
              if (!activeSelectedObjectType) return;
              if (canAddEntireObjectType) onAddAllObjects(activeSelectedObjectType);
              else onAddSelected(activeSelectedObjectType, records);
            }}
            text={canAddEntireObjectType
              ? i18n.t("map.addEntireObjectType", {
                  count: activeSelectedObjectType?.objectCount ?? queryState.total ?? records.length
                })
              : i18n.t("map.addAllCount", { count: records.length })}
            title={queryState.hasMore && !canAddEntireObjectType
              ? i18n.t("map.addAllLimitReached")
              : undefined}
          />
        </div>
      </div>}
    </Dialog>
  );
}

export function mapVisibleSelectedObjectType(
  selectedObjectType: ObjectType | null,
  visibleObjectTypes: readonly ObjectType[]
): ObjectType | null {
  return selectedObjectType && visibleObjectTypes.some(
    (objectType) => objectType.id === selectedObjectType.id
  )
    ? selectedObjectType
    : null;
}

export function mapCanAddEntireObjectType({
  objectQuery,
  filterCount
}: {
  objectQuery: string;
  filterCount: number;
}): boolean {
  return !objectQuery.trim() && filterCount === 0;
}

function recentObjectTypeStorageKey(projectId?: string): string {
  return `${RECENT_OBJECT_TYPE_STORAGE_PREFIX}:${projectId?.trim() || "unscoped"}`;
}

function readRecentObjectType(projectId?: string): string | null {
  try {
    return window.localStorage.getItem(recentObjectTypeStorageKey(projectId));
  } catch {
    return null;
  }
}

function writeRecentObjectType(projectId: string | undefined, objectTypeId: string): void {
  try {
    window.localStorage.setItem(recentObjectTypeStorageKey(projectId), objectTypeId);
  } catch {
    // Browsers can disable local storage; automatic selection still uses the first mappable type.
  }
}
