import {
  Button,
  ButtonGroup,
  Tag
} from "@blueprintjs/core";
import type { WriteProposalRecord } from "#shared/actions";
import type { PlatformApplicationsResponse } from "#shared/applications";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformObjectRecord } from "#shared/objects";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import { objectTypeDisplayName, propertyDisplayName } from "../../../../shared/foundry-model";
import type { ObjectType } from "../../../../shared/types";
import {
  mapSelectionPropertyRows,
  mapSelectionSeries
} from "../../model/selection/mapSelectionDetails";
import type { MapFunctionStyleCandidate } from "../../model/functions/mapFunctionStyle";
import type {
  MapFunctionValuesBySource,
  MapLayerState,
  MapSelection
} from "../../model/shared/mapTypes";
import type { MapRelatedLink } from "../../model/data/mapData";
import type {
  MapTimeBinding,
  MapTimeExtent,
  MapTimelineEntry,
  MapViewportBounds
} from "../../model/time/mapTime";
import {
  formatMapTimeRange,
  formatMapTimestamp,
  type MapTimeDisplaySettings
} from "../../model/time/mapTimeFormat";
import {
  mapPinnedTimeSeriesForSelection,
  mapPinnedTimeSeriesId,
  mapTimeSeriesValueAt
} from "../../model/time/mapTimeSeries";
import { MapPanelObjectView } from "./MapPanelObjectView";
import { MapObjectFunctionPanel } from "./MapObjectFunctionPanel";
import { MapObjectSituationTab } from "./MapObjectSituationTab";

type SelectionTab = "properties" | "series" | "situation" | "object-view";

function selectionTabForObjectType(objectType: ObjectType | undefined): SelectionTab {
  if (objectType?.defaultSelectionPanel === "object_view") {
    return objectType.panelObjectView ? "object-view" : "properties";
  }
  if (objectType?.defaultSelectionPanel === "events") return "situation";
  return objectType?.defaultSelectionPanel ?? "properties";
}

export type MapObjectSelectionDetailProps = {
  actionParameterDefaults?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  applicationRegistry?: PlatformApplicationsResponse | null;
  availableActionIds?: readonly string[];
  bindings: MapTimeBinding[];
  entries: MapTimelineEntry[];
  extent: MapTimeExtent | null;
  functionStyleCandidates?: MapFunctionStyleCandidate[];
  logicFunctionDefinitions?: LogicFunctionDefinition[];
  functionStyleErrorsByLayerId?: Readonly<
    Record<string, Readonly<Record<string, string>>>
  >;
  functionStyleValuesByLayerId?: Readonly<Record<string, MapFunctionValuesBySource>>;
  linkedEventLimit: number;
  layers?: readonly MapLayerState[];
  mapResource?: PlatformProjectResourceRecord | null;
  onActionApplied?: (proposal: WriteProposalRecord) => void;
  onLinkedEventAdd?: (
    objectType: ObjectType,
    records: PlatformObjectRecord[]
  ) => void;
  onLinkedEventOpen?: (
    record: Pick<PlatformObjectRecord, "objectId" | "objectTypeId">
  ) => void;
  onLinkedEventTimeSelect?: (extent: MapTimeExtent) => void;
  onComputedFieldAdd?: (
    layerId: string,
    candidate: MapFunctionStyleCandidate
  ) => void;
  onComputedFieldRemove?: (layerId: string, fieldId: string) => void;
  onTimeSeriesToggle?: (selection: MapSelection, propertyId: string) => void;
  objectType?: ObjectType;
  projectId?: string;
  pinnedTimeSeriesIds?: ReadonlySet<string>;
  relatedLinks: readonly MapRelatedLink[];
  selectedTime: number | null;
  selection: MapSelection;
  timeSettings: MapTimeDisplaySettings;
  viewport: MapViewportBounds | null;
};

export function MapObjectSelectionDetail({
  actionParameterDefaults,
  applicationRegistry,
  availableActionIds,
  bindings,
  entries,
  extent,
  functionStyleCandidates = [],
  logicFunctionDefinitions = [],
  functionStyleErrorsByLayerId = {},
  functionStyleValuesByLayerId = {},
  linkedEventLimit,
  layers = [],
  mapResource,
  onActionApplied,
  onLinkedEventAdd,
  onLinkedEventOpen,
  onLinkedEventTimeSelect,
  onComputedFieldAdd,
  onComputedFieldRemove,
  onTimeSeriesToggle,
  objectType,
  projectId,
  pinnedTimeSeriesIds = new Set(),
  relatedLinks,
  selectedTime,
  selection,
  timeSettings,
  viewport
}: MapObjectSelectionDetailProps) {
  const i18n = useI18n();
  const [tab, setTab] = useState<SelectionTab>(() => selectionTabForObjectType(objectType));
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [pinnedPropertyIds, setPinnedPropertyIds] = useState<string[]>([]);
  const propertyRows = useMemo(() => mapSelectionPropertyRows(
    selection,
    objectType,
    (property) => propertyDisplayName(property, i18n)
  ), [i18n, objectType, selection]);
  const series = useMemo(() => mapSelectionSeries(
    selection,
    objectType,
    extent,
    (property) => propertyDisplayName(property, i18n)
  ), [extent, i18n, objectType, selection]);
  const orderedPropertyRows = [...propertyRows].sort((left, right) => (
    Number(pinnedPropertyIds.includes(right.propertyId))
    - Number(pinnedPropertyIds.includes(left.propertyId))
  ));

  useEffect(() => {
    setTab(selectionTabForObjectType(objectType));
    setPinnedOnly(false);
    setPinnedPropertyIds([]);
  }, [
    objectType?.defaultSelectionPanel,
    objectType?.panelObjectView?.id,
    selection.objectId,
    selection.objectTypeId
  ]);

  function togglePinned(propertyId: string) {
    setPinnedPropertyIds((current) => current.includes(propertyId)
      ? current.filter((id) => id !== propertyId)
      : [...current, propertyId]);
  }

  return (
    <div className="map-object-selection-detail">
      <header>
        <strong>{selection.displayName}</strong>
        <span>{objectType
          ? objectTypeDisplayName(objectType, i18n)
          : selection.objectTypeId}</span>
      </header>
      <dl className="map-application__selection-identity">
        <div>
          <dt>{i18n.t("map.objectType")}</dt>
          <dd>{selection.objectTypeId}</dd>
        </div>
        <div>
          <dt>{i18n.t("map.objectId")}</dt>
          <dd>{selection.objectId}</dd>
        </div>
        <div>
          <dt>{i18n.t("map.spatialBinding")}</dt>
          <dd>{selection.bindingId}</dd>
        </div>
      </dl>
      <ButtonGroup className="map-object-selection-detail__tabs" fill>
        <Button
          active={tab === "properties"}
          onClick={() => setTab("properties")}
          text={i18n.t("map.selectionProperties")}
        />
        <Button
          active={tab === "series"}
          onClick={() => setTab("series")}
          text={`${i18n.t("map.series")} (${series.length})`}
        />
        <Button
          active={tab === "situation"}
          onClick={() => setTab("situation")}
          text={i18n.t("map.situation")}
        />
        <Button
          active={tab === "object-view"}
          onClick={() => setTab("object-view")}
          text={i18n.t("map.objectView")}
        />
      </ButtonGroup>

      {tab === "properties" ? (
        <section className="map-object-selection-detail__properties">
          <header className="map-object-selection-detail__properties-header">
            <strong>{i18n.t("map.selectionProperties")}</strong>
          </header>
          <MapObjectFunctionPanel
            functionStyleCandidates={functionStyleCandidates}
            logicFunctionDefinitions={logicFunctionDefinitions}
            functionStyleErrorsByLayerId={functionStyleErrorsByLayerId}
            functionStyleValuesByLayerId={functionStyleValuesByLayerId}
            layers={layers}
            onComputedFieldAdd={onComputedFieldAdd}
            onComputedFieldRemove={onComputedFieldRemove}
            projectId={projectId}
            selection={selection}
          />
          {pinnedPropertyIds.length ? (
            <Button
              active={pinnedOnly}
              icon="pin"
              minimal
              onClick={() => setPinnedOnly((current) => !current)}
              small
              text={i18n.t("map.showPinnedPropertiesOnly")}
            />
          ) : null}
          {orderedPropertyRows.some((row) => (
            !pinnedOnly || pinnedPropertyIds.includes(row.propertyId)
          )) ? (
            <dl className="map-application__selection-properties">
              {orderedPropertyRows.filter((row) => (
                !pinnedOnly || pinnedPropertyIds.includes(row.propertyId)
              )).map((row) => {
                const pinned = pinnedPropertyIds.includes(row.propertyId);
                return (
                  <div
                    className={pinned ? "is-pinned" : ""}
                    key={row.propertyId}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      togglePinned(row.propertyId);
                    }}
                  >
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                    <Button
                      active={pinned}
                      aria-label={i18n.t(pinned ? "map.unpinProperty" : "map.pinProperty")}
                      icon="pin"
                      minimal
                      onClick={() => togglePinned(row.propertyId)}
                      small
                    />
                  </div>
                );
              })}
            </dl>
          ) : (
            <span className="map-application__selection-empty">
              {i18n.t("map.noObjectProperties")}
            </span>
          )}
          {selection.record?.updatedAt ? (
            <small className="map-application__selection-updated">
              {i18n.t("map.updatedAt")}: {selection.record.updatedAt}
            </small>
          ) : null}
        </section>
      ) : tab === "series" ? (
        <section className="map-object-selection-detail__temporal">
          {extent ? <small>{formatMapTimeRange(extent, i18n.locale, timeSettings)}</small> : null}
          {series.length ? series.map((item) => {
            const candidate = mapPinnedTimeSeriesForSelection(
              selection,
              item.propertyId,
              layers
            );
            const pinned = candidate
              ? pinnedTimeSeriesIds.has(mapPinnedTimeSeriesId(candidate))
              : false;
            const selectedValue = mapTimeSeriesValueAt(item.samples, selectedTime);
            return <article key={item.propertyId}>
              <header>
                <span>
                  <strong>{item.label}</strong>
                  <small>
                    {i18n.t("map.valueAtSelectedTime")}: {selectedValue?.value
                      ?? i18n.t("map.noValueAtSelectedTime")}
                  </small>
                </span>
                <Tag minimal>{item.samples.length}</Tag>
                <Button
                  active={pinned}
                  disabled={!candidate || !onTimeSeriesToggle}
                  icon={pinned ? "remove" : "timeline-line-chart"}
                  minimal
                  onClick={() => onTimeSeriesToggle?.(selection, item.propertyId)}
                  small
                  text={i18n.t(pinned
                    ? "map.removeSeriesFromTimeline"
                    : "map.addSeriesToTimeline")}
                />
              </header>
              <dl>
                {item.samples.slice(-20).reverse().map((sample) => (
                  <div key={`${sample.timestamp}:${sample.value}`}>
                    <dt>{formatMapTimestamp(
                      Date.parse(sample.timestamp),
                      i18n.locale,
                      timeSettings
                    )}</dt>
                    <dd>{sample.value}</dd>
                  </div>
                ))}
              </dl>
            </article>;
          }) : (
            <span className="map-application__selection-empty">{i18n.t("map.noSeries")}</span>
          )}
        </section>
      ) : tab === "situation" ? (
        <MapObjectSituationTab
          actionParameterDefaults={actionParameterDefaults}
          applicationRegistry={applicationRegistry}
          availableActionIds={availableActionIds}
          bindings={bindings}
          entries={entries}
          extent={extent}
          functionStyleCandidates={functionStyleCandidates}
          logicFunctionDefinitions={logicFunctionDefinitions}
          functionStyleErrorsByLayerId={functionStyleErrorsByLayerId}
          functionStyleValuesByLayerId={functionStyleValuesByLayerId}
          layers={layers}
          linkedEventLimit={linkedEventLimit}
          mapResource={mapResource}
          onActionApplied={onActionApplied}
          onComputedFieldAdd={onComputedFieldAdd}
          onComputedFieldRemove={onComputedFieldRemove}
          onLinkedEventAdd={onLinkedEventAdd}
          onLinkedEventOpen={onLinkedEventOpen}
          onLinkedEventTimeSelect={onLinkedEventTimeSelect}
          projectId={projectId}
          relatedLinks={relatedLinks}
          selectedTime={selectedTime}
          selection={selection}
          timeSettings={timeSettings}
          viewport={viewport}
        />
      ) : (
        <MapPanelObjectView
          i18n={i18n}
          objectType={objectType}
          propertyRows={propertyRows}
        />
      )}
    </div>
  );
}
