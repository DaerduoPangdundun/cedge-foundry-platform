import {
  Button,
  ButtonGroup,
  Icon,
  InputGroup,
  NumericInput,
  TextArea
} from "@blueprintjs/core";
import { lazy, Suspense, useState } from "react";
import type { WriteProposalRecord } from "#shared/actions";
import type { PlatformApplicationsResponse } from "#shared/applications";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import { useI18n } from "../../../../i18n/context";
import type { MessageKey } from "../../../../i18n";
import type { ObjectType } from "../../../../shared/types";
import type { MapSelection } from "../../model/shared/mapTypes";
import type {
  MapFunctionValuesBySource,
  MapLayerState
} from "../../model/shared/mapTypes";
import type { MapFunctionStyleCandidate } from "../../model/functions/mapFunctionStyle";
import type {
  MapTimeBinding,
  MapTimeExtent,
  MapTimelineEntry,
  MapViewportBounds
} from "../../model/time/mapTime";
import type { MapTimeDisplaySettings } from "../../model/time/mapTimeFormat";
import type {
  MapAnnotation,
  MapAnnotationOperationError
} from "../../model/annotations/mapAnnotations";
import type { MapDistanceUnits } from "../../model/settings/mapUserSettings";
import type { MapDrawingSearchAroundEdge } from "../../model/tools/mapTools";
import type { MapRelatedLink } from "../../model/data/mapData";
import type { MapAnnotationEditMode } from "../../runtime/hooks/useMapAnnotationEditRuntime";
import type { MapObjectSelectionDetailProps } from "./MapObjectSelectionDetail";
import { MapSearchAroundEdgeDetail } from "./MapSearchAroundEdgeDetail";

const MapObjectSelectionDetail = lazy(() =>
  import("./MapObjectSelectionDetail").then(module => ({ default: module.MapObjectSelectionDetail }))
);
const MapMultiSelectionSituationPanel = lazy(() =>
  import("./MapMultiSelectionSituationPanel").then(module => ({ default: module.MapMultiSelectionSituationPanel }))
);

export type MapAnnotationEditingControls = {
  beginReplace: () => void;
  buffer: (distance: number) => void;
  error: MapAnnotationOperationError | null;
  mode: MapAnnotationEditMode;
  setMode: (mode: MapAnnotationEditMode) => void;
  units: MapDistanceUnits;
};

export type MapRightPanelProps = {
  actionParameterDefaults?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  applicationRegistry?: PlatformApplicationsResponse | null;
  availableActionIds?: readonly string[];
  annotation: MapAnnotation | null;
  annotations: MapAnnotation[];
  annotationEditing: MapAnnotationEditingControls;
  bindings: MapTimeBinding[];
  entries: MapTimelineEntry[];
  extent: MapTimeExtent | null;
  functionStyleCandidates?: MapFunctionStyleCandidate[];
  logicFunctionDefinitions?: LogicFunctionDefinition[];
  functionStyleErrorsByLayerId?: Readonly<
    Record<string, Readonly<Record<string, string>>>
  >;
  functionStyleValuesByLayerId?: Readonly<Record<string, MapFunctionValuesBySource>>;
  layers: readonly MapLayerState[];
  linkedEventLimit: number;
  mapResource?: PlatformProjectResourceRecord | null;
  onAnnotationChange: (title: string, notes: string) => void;
  onAnnotationFocus: (annotation: MapAnnotation) => void;
  onActionApplied?: (proposal: WriteProposalRecord) => void;
  onSelectionFocus: (selection: MapSelection) => void;
  onLinkedEventAdd?: MapObjectSelectionDetailProps["onLinkedEventAdd"];
  onLinkedEventOpen?: MapObjectSelectionDetailProps["onLinkedEventOpen"];
  onLinkedEventTimeSelect?: MapObjectSelectionDetailProps["onLinkedEventTimeSelect"];
  onComputedFieldAdd?: MapObjectSelectionDetailProps["onComputedFieldAdd"];
  onComputedFieldRemove?: MapObjectSelectionDetailProps["onComputedFieldRemove"];
  onTimeSeriesToggle?: MapObjectSelectionDetailProps["onTimeSeriesToggle"];
  pinnedTimeSeriesIds?: MapObjectSelectionDetailProps["pinnedTimeSeriesIds"];
  projectId?: string;
  relatedLinks: readonly MapRelatedLink[];
  selectedTime: number | null;
  selectedObjectType?: ObjectType;
  selection: MapSelection | null;
  selections: MapSelection[];
  searchAroundEdge?: MapDrawingSearchAroundEdge;
  timeSettings: MapTimeDisplaySettings;
  viewport: MapViewportBounds | null;
};

const annotationOperationMessageKeys: Record<MapAnnotationOperationError, MessageKey> = {
  "invalid-coordinate": "map.annotationOperation.invalid-coordinate",
  "invalid-distance": "map.annotationOperation.invalid-distance",
  "unsupported-shape": "map.annotationOperation.unsupported-shape",
  "empty-result": "map.annotationOperation.empty-result",
  "complex-result": "map.annotationOperation.complex-result"
};

export function MapRightPanel({
  actionParameterDefaults,
  applicationRegistry,
  availableActionIds,
  annotation,
  annotations,
  annotationEditing,
  bindings,
  entries,
  extent,
  functionStyleCandidates,
  logicFunctionDefinitions,
  functionStyleErrorsByLayerId,
  functionStyleValuesByLayerId,
  layers,
  linkedEventLimit,
  mapResource,
  onAnnotationChange,
  onAnnotationFocus,
  onActionApplied,
  onLinkedEventAdd,
  onLinkedEventOpen,
  onLinkedEventTimeSelect,
  onComputedFieldAdd,
  onComputedFieldRemove,
  onTimeSeriesToggle,
  onSelectionFocus,
  pinnedTimeSeriesIds,
  projectId,
  relatedLinks,
  selectedTime,
  selectedObjectType,
  selection,
  selections,
  searchAroundEdge,
  timeSettings,
  viewport
}: MapRightPanelProps) {
  const i18n = useI18n();
  const [bufferDistance, setBufferDistance] = useState(1);
  return (
    <aside className="map-application__right-panel">
      <div className="map-application__right-heading">
        <strong>{i18n.t("map.selection")}</strong>
      </div>
      <div className="map-application__right-content">
        {searchAroundEdge ? (
          <MapSearchAroundEdgeDetail edge={searchAroundEdge} layers={layers} />
        ) : selections.length > 1 ? (
          <Suspense fallback={<span role="status">{i18n.t("common.loading")}</span>}>
            <MapMultiSelectionSituationPanel
              annotations={annotations}
              applicationRegistry={applicationRegistry}
              layers={layers}
              onAnnotationFocus={onAnnotationFocus}
              onSelectionFocus={onSelectionFocus}
              projectId={projectId}
              selections={selections}
            />
          </Suspense>
        ) : annotations.length + selections.length > 1 ? (
          <div className="map-application__selection-list">
            <header>
              <strong>{i18n.t("map.selectedItemCount", {
                count: annotations.length + selections.length
              })}</strong>
              <span>{i18n.t("map.multiSelectionHint")}</span>
            </header>
            <div>
              {annotations.map((selected) => (
                <button
                  key={selected.id}
                  onClick={() => onAnnotationFocus(selected)}
                  type="button"
                >
                  <Icon icon="edit" />
                  <span>
                    <strong>{selected.title || i18n.t("map.untitledAnnotation")}</strong>
                    <small>{i18n.t(`map.annotation.${selected.shape}`)}</small>
                  </span>
                </button>
              ))}
              {selections.map((selected) => (
                <button
                  key={`${selected.objectTypeId}:${selected.objectId}:${selected.bindingId}`}
                  onClick={() => onSelectionFocus(selected)}
                  type="button"
                >
                  <Icon icon="map-marker" />
                  <span>
                    <strong>{selected.displayName}</strong>
                    <small>{selected.objectTypeId}</small>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : annotation ? (
          <div className="map-application__selection-detail">
            <header>
              <strong>{annotation.title || i18n.t("map.untitledAnnotation")}</strong>
              <span>{i18n.t(`map.annotation.${annotation.shape}`)}</span>
            </header>
            <label className="map-application__annotation-field">
              <span>{i18n.t("map.annotationTitle")}</span>
              <InputGroup
                maxLength={500}
                onChange={(event) => onAnnotationChange(
                  event.currentTarget.value,
                  annotation.notes
                )}
                value={annotation.title}
              />
            </label>
            <label className="map-application__annotation-field">
              <span>{i18n.t("map.annotationNotes")}</span>
              <TextArea
                fill
                maxLength={10_000}
                onChange={(event) => onAnnotationChange(
                  annotation.title,
                  event.currentTarget.value
                )}
                value={annotation.notes}
              />
            </label>
            <section className="map-application__annotation-modify">
              <strong>{i18n.t("map.modifyAnnotation")}</strong>
              <ButtonGroup fill>
                <Button
                  active={annotationEditing.mode === "vertices"}
                  icon="edit"
                  onClick={() => annotationEditing.setMode(
                    annotationEditing.mode === "vertices" ? "none" : "vertices"
                  )}
                  text={i18n.t("map.editVertices")}
                />
                <Button
                  active={annotationEditing.mode === "translate"}
                  icon="move"
                  onClick={() => annotationEditing.setMode(
                    annotationEditing.mode === "translate" ? "none" : "translate"
                  )}
                  text={i18n.t("map.moveAnnotation")}
                />
              </ButtonGroup>
              <Button
                fill
                icon="refresh"
                onClick={annotationEditing.beginReplace}
                text={i18n.t("map.replaceGeometry")}
              />
              {annotation.shape !== "text" ? (
                <div className="map-application__annotation-buffer">
                  <NumericInput
                    fill
                    onValueChange={(value) => setBufferDistance(value)}
                    value={bufferDistance}
                  />
                  <span>{annotationEditing.units === "metric"
                    ? "km"
                    : annotationEditing.units === "imperial" ? "mi" : "nmi"}</span>
                  <Button
                    disabled={!Number.isFinite(bufferDistance) || bufferDistance === 0}
                    onClick={() => annotationEditing.buffer(bufferDistance)}
                    text={i18n.t("map.applyBuffer")}
                  />
                </div>
              ) : null}
              {annotationEditing.error ? (
                <small className="map-application__annotation-error">
                  {i18n.t(annotationOperationMessageKeys[annotationEditing.error])}
                </small>
              ) : null}
            </section>
          </div>
        ) : selection ? (
          <Suspense fallback={<span role="status">{i18n.t("common.loading")}</span>}>
            <MapObjectSelectionDetail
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
              linkedEventLimit={linkedEventLimit}
              layers={layers}
              mapResource={mapResource}
              onActionApplied={onActionApplied}
              onLinkedEventAdd={onLinkedEventAdd}
              onLinkedEventOpen={onLinkedEventOpen}
              onLinkedEventTimeSelect={onLinkedEventTimeSelect}
              onComputedFieldAdd={onComputedFieldAdd}
              onComputedFieldRemove={onComputedFieldRemove}
              onTimeSeriesToggle={onTimeSeriesToggle}
              objectType={selectedObjectType}
              projectId={projectId}
              pinnedTimeSeriesIds={pinnedTimeSeriesIds}
              relatedLinks={relatedLinks}
              selectedTime={selectedTime}
              selection={selection}
              timeSettings={timeSettings}
              viewport={viewport}
            />
          </Suspense>
        ) : (
          <span>{i18n.t("map.noSelection")}</span>
        )}
      </div>
    </aside>
  );
}
