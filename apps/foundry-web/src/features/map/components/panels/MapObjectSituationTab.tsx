import {
  Button,
  ButtonGroup,
  Callout,
  HTMLSelect,
  Icon,
  Spinner,
  Switch,
  Tag,
  TextArea
} from "@blueprintjs/core";
import type { WriteProposalRecord } from "#shared/actions";
import type { PlatformApplicationsResponse } from "#shared/applications";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformObjectRecord } from "#shared/objects";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type { ObjectType } from "../../../../shared/types";
import type { MapFunctionStyleCandidate } from "../../model/functions/mapFunctionStyle";
import { mapLinkedEventIsActive } from "../../model/events/mapLinkedEvents";
import { mapSelectionEvents } from "../../model/selection/mapSelectionDetails";
import type {
  MapFunctionValuesBySource,
  MapLayerState,
  MapSelection
} from "../../model/shared/mapTypes";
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
import type { MapRelatedLink } from "../../model/data/mapData";
import { useMapLinkedEvents } from "../../runtime/hooks/useMapLinkedEvents";
import { useMapOperationalAwareness } from "../../runtime/hooks/useMapOperationalAwareness";
import { MapObjectActions } from "../actions/MapObjectActions";
import { MapObjectDecisionPanel } from "./MapObjectDecisionPanel";
import { MapObjectFunctionPanel } from "./MapObjectFunctionPanel";

export type MapObjectSituationTabProps = {
  actionParameterDefaults?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  applicationRegistry?: PlatformApplicationsResponse | null;
  availableActionIds?: readonly string[];
  bindings: MapTimeBinding[];
  entries: MapTimelineEntry[];
  extent: MapTimeExtent | null;
  functionStyleCandidates?: readonly MapFunctionStyleCandidate[];
  logicFunctionDefinitions?: readonly LogicFunctionDefinition[];
  functionStyleErrorsByLayerId?: Readonly<
    Record<string, Readonly<Record<string, string>>>
  >;
  functionStyleValuesByLayerId?: Readonly<Record<string, MapFunctionValuesBySource>>;
  layers: readonly MapLayerState[];
  linkedEventLimit: number;
  mapResource?: PlatformProjectResourceRecord | null;
  onActionApplied?: (proposal: WriteProposalRecord) => void;
  onComputedFieldAdd?: (
    layerId: string,
    candidate: MapFunctionStyleCandidate
  ) => void;
  onComputedFieldRemove?: (layerId: string, fieldId: string) => void;
  onLinkedEventAdd?: (objectType: ObjectType, records: PlatformObjectRecord[]) => void;
  onLinkedEventOpen?: (
    record: Pick<PlatformObjectRecord, "objectId" | "objectTypeId">
  ) => void;
  onLinkedEventTimeSelect?: (extent: MapTimeExtent) => void;
  projectId?: string;
  relatedLinks: readonly MapRelatedLink[];
  selectedTime: number | null;
  selection: MapSelection;
  timeSettings: MapTimeDisplaySettings;
  viewport: MapViewportBounds | null;
};

export function MapObjectSituationTab({
  actionParameterDefaults,
  applicationRegistry,
  availableActionIds,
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
  onActionApplied,
  onComputedFieldAdd,
  onComputedFieldRemove,
  onLinkedEventAdd,
  onLinkedEventOpen,
  onLinkedEventTimeSelect,
  projectId,
  relatedLinks,
  selectedTime,
  selection,
  timeSettings,
  viewport
}: MapObjectSituationTabProps) {
  const i18n = useI18n();
  const [showInactiveEvents, setShowInactiveEvents] = useState(false);
  const [assessmentFocus, setAssessmentFocus] = useState("");
  const events = useMemo(
    () => mapSelectionEvents(selection, entries, bindings, extent),
    [bindings, entries, extent, selection]
  );
  const linkedEvents = useMapLinkedEvents({
    limit: linkedEventLimit,
    projectId,
    relatedLinks,
    selection
  });
  const visibleLinkedEvents = linkedEvents.events.filter((event) => (
    selectedTime === null
    || showInactiveEvents
    || mapLinkedEventIsActive(event, selectedTime)
  ));
  const awareness = useMapOperationalAwareness({
    applicationRegistry,
    availableActionIds,
    layers,
    mapResource,
    projectId,
    selectedTime,
    selection,
    viewport
  });
  useEffect(() => {
    setAssessmentFocus(awareness.suggestedPrompts[0] ?? "");
  }, [awareness.application?.applicationId, awareness.suggestedPrompts]);

  return (
    <section className="map-object-situation">
      <section className="map-object-situation__awareness">
        <header>
          <span>
            <Icon icon="predictive-analysis" />
            <strong>{i18n.t("map.gothamAwareness")}</strong>
          </span>
          <Tag intent="primary" minimal>{i18n.t("map.platformAwareAgent")}</Tag>
        </header>
        {applicationRegistry == null ? (
          <div className="map-object-situation__loading">
            <Spinner size={16} />
            <span>{i18n.t("map.loadingAwarenessAgents")}</span>
          </div>
        ) : !awareness.applications.length ? (
          <Callout compact icon="info-sign">
            {i18n.t("map.noAwarenessAgent")}
          </Callout>
        ) : (
          <>
            <label className="map-object-situation__field">
              <span>{i18n.t("map.awarenessAgent")}</span>
              <HTMLSelect
                fill
                value={awareness.application?.applicationId ?? ""}
                onChange={(event) => awareness.onApplicationChange(event.currentTarget.value)}
              >
                {awareness.applications.map((application) => (
                  <option key={application.applicationId} value={application.applicationId}>
                    {application.title}
                  </option>
                ))}
              </HTMLSelect>
            </label>
            {awareness.application ? (
              <small className="map-object-situation__description">
                {awareness.application.description || i18n.t("map.awarenessAgentDescription")}
              </small>
            ) : null}
            {awareness.loading ? (
              <div className="map-object-situation__loading">
                <Spinner size={16} />
                <span>{i18n.t("map.loadingCurrentSituation")}</span>
              </div>
            ) : awareness.situation ? (
              <SituationSummary situation={awareness.situation} />
            ) : null}
            <label className="map-object-situation__field">
              <span>{i18n.t("map.assessmentFocus")}</span>
              <TextArea
                fill
                maxLength={4_000}
                onChange={(event) => setAssessmentFocus(event.currentTarget.value)}
                placeholder={i18n.t("map.assessmentFocusPlaceholder")}
                rows={3}
                value={assessmentFocus}
              />
            </label>
            {awareness.error ? (
              <Callout compact intent="danger">
                {awareness.timedOut
                  ? i18n.t("map.assessmentTimedOut")
                  : awareness.error}
              </Callout>
            ) : null}
            {awareness.running ? (
              <Button
                fill
                icon="stop"
                intent="warning"
                onClick={awareness.cancelAssessment}
                text={i18n.t("map.cancelAssessment")}
              />
            ) : (
              <Button
                disabled={!assessmentFocus.trim()}
                fill
                icon="predictive-analysis"
                intent="primary"
                onClick={() => void awareness.runAssessment(assessmentFocus)}
                text={i18n.t("map.assessCurrentSituation")}
              />
            )}
            {awareness.run?.focus && awareness.run.situation ? (
              <article className="map-object-situation__assessment">
                <header>
                  <strong>{i18n.t("map.situationAssessment")}</strong>
                  <Tag
                    intent={awareness.run.run.status === "completed" ? "success" : "warning"}
                    minimal
                  >
                    {awareness.run.run.status}
                  </Tag>
                </header>
                <p>{awareness.run.run.answer}</p>
                <div className="map-object-situation__evidence">
                  <span>{i18n.t("map.assessmentEvidence")}</span>
                  <Tag minimal>{i18n.t("map.situationSources", {
                    count: awareness.run.situation.summary.sources
                  })}</Tag>
                  <Tag minimal>{i18n.t("map.agentToolCalls", {
                    count: awareness.run.run.toolCalls.length
                  })}</Tag>
                  <Tag minimal>{i18n.t("map.applicableActionCount", {
                    count: awareness.run.applicableActionTypeIds.length
                  })}</Tag>
                </div>
                {awareness.run.run.toolCalls.map((call, index) => (
                  <small key={`${call.name}:${index}`}>
                    {call.name}: {call.resultSummary}
                  </small>
                ))}
              </article>
            ) : null}
          </>
        )}
      </section>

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

      <MapObjectDecisionPanel
        applicationRegistry={applicationRegistry}
        projectId={projectId}
        selection={selection}
      />

      <MapObjectActions
        actionParameterDefaults={actionParameterDefaults}
        availableActionIds={awareness.actionTypeIds}
        onActionApplied={onActionApplied}
        projectId={projectId}
        selection={selection}
      />

      <section className="map-object-selection-detail__temporal map-object-situation__events">
        <header className="map-object-situation__section-heading">
          <span>
            <Icon icon="timeline-events" />
            <strong>{i18n.t("map.observedEvents")}</strong>
          </span>
          <Tag minimal>{events.length + linkedEvents.events.length}</Tag>
        </header>
        {extent ? <small>{formatMapTimeRange(extent, i18n.locale, timeSettings)}</small> : null}
        {linkedEvents.loading ? <span>{i18n.t("map.linkedEventsLoading")}</span> : null}
        {linkedEvents.error ? <span role="alert">{linkedEvents.error}</span> : null}
        {linkedEvents.events.length && selectedTime !== null ? (
          <Switch
            checked={showInactiveEvents}
            label={i18n.t("map.showInactiveEvents")}
            onChange={(event) => setShowInactiveEvents(event.currentTarget.checked)}
          />
        ) : null}
        {linkedEvents.truncated ? (
          <small>{i18n.t("map.linkedEventsTruncated", {
            loaded: linkedEvents.events.length,
            total: linkedEvents.total
          })}</small>
        ) : null}
        {visibleLinkedEvents.map((event) => {
          const active = mapLinkedEventIsActive(event, selectedTime);
          const mappable = Boolean(
            event.objectType.spatial?.pointBindings.length
            || event.objectType.spatial?.shapeBindings?.length
          );
          return (
            <article className={active ? "is-active" : ""} key={event.id}>
              <header>
                <strong>{event.record.displayName?.trim() || event.record.objectId}</strong>
                <Tag intent={active ? "success" : "none"} minimal>
                  {i18n.t(active ? "map.activeEvent" : "map.inactiveEvent")}
                </Tag>
              </header>
              <span>{event.start === event.end
                ? formatMapTimestamp(event.start, i18n.locale, timeSettings)
                : formatMapTimeRange({
                    start: event.start,
                    end: event.end
                  }, i18n.locale, timeSettings)}</span>
              {event.intent ? <small>{event.intent}</small> : null}
              <ButtonGroup fill>
                <Button
                  icon="document-open"
                  onClick={() => onLinkedEventOpen?.(event.record)}
                  text={i18n.t("map.openEventInObjectExplorer")}
                />
                <Button
                  icon="time"
                  onClick={() => onLinkedEventTimeSelect?.({
                    start: event.start,
                    end: event.end
                  })}
                  text={i18n.t("map.selectEventTime")}
                />
                {mappable ? (
                  <Button
                    icon="add-to-artifact"
                    onClick={() => onLinkedEventAdd?.(event.objectType, [event.record])}
                    text={i18n.t("map.addEventToMap")}
                  />
                ) : null}
              </ButtonGroup>
            </article>
          );
        })}
        {events.map((event) => (
          <article key={event.id}>
            <header>
              <strong>{event.displayName}</strong>
              <Icon icon={event.shape === "bar" ? "timeline-bar-chart" : "timeline-events"} />
            </header>
            <span>{event.shape === "bar"
              ? formatMapTimeRange({
                  start: event.timestamp,
                  end: event.endTimestamp
                }, i18n.locale, timeSettings)
              : formatMapTimestamp(event.timestamp, i18n.locale, timeSettings)}</span>
          </article>
        ))}
        {!events.length && !visibleLinkedEvents.length && !linkedEvents.loading ? (
          <span className="map-application__selection-empty">{i18n.t("map.noEvents")}</span>
        ) : null}
      </section>
    </section>
  );
}

function SituationSummary({
  situation
}: {
  situation: NonNullable<ReturnType<typeof useMapOperationalAwareness>["situation"]>;
}) {
  const i18n = useI18n();
  return (
    <div className="map-object-situation__summary">
      <div>
        <Tag
          intent={situation.state === "ready"
            ? "success"
            : situation.state === "blocked" ? "danger" : "warning"}
          minimal
        >
          {i18n.t(`map.situationState.${situation.state}`)}
        </Tag>
        <span>{i18n.t("map.situationObjectCount", {
          count: situation.summary.returned
        })}</span>
      </div>
      {situation.sources.map((source) => (
        <div className="map-object-situation__source" key={source.objectSetId}>
          <span>
            <strong>{source.label}</strong>
            <small>{source.operationalRole}</small>
          </span>
          <Tag minimal>{source.returned}/{source.total}</Tag>
        </div>
      ))}
      {!situation.sources.length ? (
        <small>{i18n.t("map.focusOnlySituation")}</small>
      ) : null}
    </div>
  );
}
