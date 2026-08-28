import type { PlatformObjectRecord } from "#shared/objects";
import type { VertexGraphState } from "#shared/vertex";
import { Button, ButtonGroup, Icon, Tag } from "@blueprintjs/core";
import { useState, type MouseEvent } from "react";
import type { RegistryObjectType } from "../../../shared/types";
import { vertexTimelineEntries, vertexTimelinePosition, vertexTimelineTracks } from "../domain/vertexTimelineModel";
import { useI18n } from "../../../i18n/context";

function eventPercent(event: MouseEvent<HTMLElement>): number {
  const bounds = event.currentTarget.getBoundingClientRect();
  return Math.min(100, Math.max(0, ((event.clientX - bounds.left) / Math.max(bounds.width, 1)) * 100));
}

function timeAtPercent(from: string, to: string, percent: number): string {
  const start = Date.parse(from);
  return new Date(start + ((Date.parse(to) - start) * percent) / 100).toISOString();
}

export function VertexEventTimeline({ graph, recordsByLayer, objectTypes, onChange }: {
  graph: VertexGraphState;
  recordsByLayer: ReadonlyMap<string, readonly PlatformObjectRecord[]>;
  objectTypes: readonly RegistryObjectType[];
  onChange: (graph: VertexGraphState) => void;
}) {
  const i18n = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [selectionStart, setSelectionStart] = useState<number | null>(null);
  const [selectionEnd, setSelectionEnd] = useState<number | null>(null);
  if (!graph.showEvents || !graph.timeSelection.enabled || !graph.timeSelection.from || !graph.timeSelection.to) return null;
  const entries = vertexTimelineEntries(graph, recordsByLayer, objectTypes);
  const tracks = vertexTimelineTracks(entries, objectTypes);
  const from = graph.timeSelection.from;
  const to = graph.timeSelection.to;
  const cursor = graph.timeSelection.cursor ?? to;
  const rowHeight = 38;
  const plotHeight = expanded ? Math.max(70, tracks.length * rowHeight) : 70;
  const selectionLeft = selectionStart === null || selectionEnd === null ? null : Math.min(selectionStart, selectionEnd);
  const selectionWidth = selectionStart === null || selectionEnd === null ? null : Math.abs(selectionEnd - selectionStart);

  function updateCursor(percent: number) {
    onChange({ ...graph, timeSelection: { ...graph.timeSelection, cursor: timeAtPercent(from, to, percent) } });
  }

  return (
    <section className="vertex-event-timeline" aria-label={i18n.t("vertex.timelineAria")}>
      <header>
        <div><Icon icon="timeline-events" /><strong>{i18n.t("vertex.events")}</strong><Tag minimal>{entries.length}</Tag>{graph.timeSelection.filterFrom ? <Tag intent="primary">{i18n.t("vertex.timeFilter")}</Tag> : null}</div>
        <ButtonGroup minimal>
          {graph.timeSelection.filterFrom ? <Button small icon="filter-remove" onClick={() => onChange({ ...graph, timeSelection: { ...graph.timeSelection, filterFrom: undefined, filterTo: undefined } })}>{i18n.t("vertex.clearFilter")}</Button> : null}
          <Button small icon={expanded ? "chevron-down" : "chevron-up"} onClick={() => setExpanded((value) => !value)}>{expanded ? i18n.t("vertex.collapse") : i18n.t("vertex.byObjectType")}</Button>
          <Button small icon="zoom-to-fit" onClick={() => {
            if (!entries.length) return;
            const nextFrom = entries[0]!.start;
            const nextTo = entries.reduce((latest, entry) => entry.end > latest ? entry.end : latest, entries[0]!.end);
            onChange({ ...graph, timeSelection: { ...graph.timeSelection, from: nextFrom, to: nextTo, cursor: nextFrom, filterFrom: undefined, filterTo: undefined } });
          }}>{i18n.t("vertex.zoomToFit")}</Button>
        </ButtonGroup>
      </header>
      <div className="vertex-event-timeline__body">
        {expanded ? (
          <div className="vertex-event-timeline__labels" style={{ height: plotHeight }}>
            {tracks.map((track) => <span key={track.objectTypeId} style={{ height: rowHeight }}>{track.label}</span>)}
          </div>
        ) : null}
        <div
          className="vertex-event-timeline__plot"
          style={{ height: plotHeight }}
          onMouseDown={(event) => {
            if (!event.shiftKey) return;
            const percent = eventPercent(event);
            setSelectionStart(percent);
            setSelectionEnd(percent);
          }}
          onMouseMove={(event) => { if (selectionStart !== null) setSelectionEnd(eventPercent(event)); }}
          onMouseUp={(event) => {
            if (selectionStart === null) return;
            const end = eventPercent(event);
            const left = Math.min(selectionStart, end);
            const right = Math.max(selectionStart, end);
            setSelectionStart(null);
            setSelectionEnd(null);
            if (right - left < 0.5) return;
            onChange({
              ...graph,
              timeSelection: {
                ...graph.timeSelection,
                filterFrom: timeAtPercent(from, to, left),
                filterTo: timeAtPercent(from, to, right),
                cursor: timeAtPercent(from, to, left)
              }
            });
          }}
          onMouseLeave={() => { if (selectionStart !== null) { setSelectionStart(null); setSelectionEnd(null); } }}
          onDoubleClick={(event) => updateCursor(eventPercent(event))}
        >
          {expanded ? tracks.map((track, index) => <span key={track.objectTypeId} className="vertex-event-timeline__row" style={{ top: index * rowHeight, height: rowHeight }} />) : null}
          {graph.timeSelection.filterFrom && graph.timeSelection.filterTo ? (
            <span className="vertex-event-timeline__filter" style={{
              left: `${vertexTimelinePosition(graph.timeSelection.filterFrom, from, to)}%`,
              width: `${vertexTimelinePosition(graph.timeSelection.filterTo, from, to) - vertexTimelinePosition(graph.timeSelection.filterFrom, from, to)}%`
            }} />
          ) : null}
          {selectionLeft !== null && selectionWidth !== null ? <span className="vertex-event-timeline__selection" style={{ left: `${selectionLeft}%`, width: `${selectionWidth}%` }} /> : null}
          <button type="button" className="vertex-event-timeline__cursor" aria-label={i18n.t("vertex.timelineCursor")} style={{ left: `${vertexTimelinePosition(cursor, from, to)}%` }} />
          {entries.map((entry) => {
            const trackIndex = expanded ? Math.max(0, tracks.findIndex((track) => track.objectTypeId === entry.objectTypeId)) : 0;
            const left = vertexTimelinePosition(entry.start, from, to);
            const right = vertexTimelinePosition(entry.end, from, to);
            return (
              <button
                key={entry.id}
                type="button"
                className="vertex-event-timeline__event"
                title={`${entry.label} - ${new Date(entry.start).toLocaleString(i18n.locale)}`}
                style={{ left: `${left}%`, top: trackIndex * rowHeight + (expanded ? 4 : 18), width: `${Math.max(0.5, right - left)}%` }}
                onClick={(event) => { event.stopPropagation(); updateCursor(left); }}
              >
                <span>{entry.label}</span>{entry.intent ? <small>{entry.intent}</small> : null}
              </button>
            );
          })}
          {!entries.length ? <p>{i18n.t("vertex.noEvents")}</p> : null}
        </div>
      </div>
      <footer><span>{new Date(from).toLocaleString(i18n.locale)}</span><strong>{i18n.t("vertex.timelineHelp")}</strong><span>{new Date(to).toLocaleString(i18n.locale)}</span></footer>
    </section>
  );
}
