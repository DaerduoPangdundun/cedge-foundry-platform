import { Button, HTMLSelect, Icon } from "@blueprintjs/core";
import {
  useEffect,
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type WheelEvent
} from "react";
import { useI18n } from "../../../../i18n/context";
import { propertyDisplayName } from "../../../../shared/foundry-model";
import {
  clampMapSelectedTime,
  mapTimeBindingGroups,
  mapTimeAtPosition,
  mapTimelineEntryInViewport,
  mapPlaybackExtent,
  nextMapPlaybackStep,
  panMapTimeExtent,
  zoomMapTimeExtent,
  type MapTimeBinding,
  type MapTimeExtent,
  type MapTimelineBucket,
  type MapTimelineEntry,
  type MapViewportBounds
} from "../../model/time/mapTime";
import {
  formatMapTimeRange,
  formatMapTimestamp,
  mapTimestampFromInputValue,
  mapTimestampInputValue,
  type MapTimeDisplaySettings
} from "../../model/time/mapTimeFormat";
import "./MapTime.css";
import { MapTimeFilterControl } from "./MapTimeFilterControl";
import { MapTimeRangeControl } from "./MapTimeRangeControl";
import { useMapTimelinePointerInteraction } from "./useMapTimelinePointerInteraction";
import type { MapResolvedTimeSeries } from "../../model/time/mapTimeSeries";
import { MapTimelineSeriesRows } from "./MapTimelineSeriesRows";

const PLAYBACK_SPEEDS = [1, 2, 5, 10, 100] as const;

export type MapTimelineProps = {
  bindings: MapTimeBinding[];
  buckets: MapTimelineBucket[];
  entries: MapTimelineEntry[];
  extent: MapTimeExtent | null;
  filter: MapTimeExtent | null;
  latest: boolean;
  open: boolean;
  range: MapTimeExtent | null;
  selectedTime: number | null;
  series?: readonly MapResolvedTimeSeries[];
  timeSettings: MapTimeDisplaySettings;
  viewportBounds: MapViewportBounds | null;
  onClose: () => void;
  onEntrySelect: (entry: MapTimelineEntry) => void;
  onFilterChange: (filter: MapTimeExtent | null) => void;
  onLatest: () => void;
  onOpen: () => void;
  onRangeChange: (range: MapTimeExtent) => void;
  onSelectedTimeChange: (timestamp: number) => void;
  playing?: boolean;
  autoPauseAt?: readonly number[];
  onPlayingChange?: (playing: boolean) => void;
  onPlaybackPositionChange?: (timestamp: number) => void;
  selectedTimeChangeEnabled?: boolean;
  liveModeToggleEnabled?: boolean;
  onSeriesRemove?: (id: string) => void;
  onSeriesVisibilityToggle?: (id: string) => void;
};

export function MapTimeline(props: MapTimelineProps) {
  const i18n = useI18n();
  const [expanded, setExpanded] = useState(true);
  const [internalPlaying, setInternalPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const playbackClockRef = useRef<number | null>(null);
  const playbackPositionChangeRef = useRef(props.onPlaybackPositionChange);
  const visibleExtent = props.range ?? props.extent;
  const playbackExtent = visibleExtent
    ? mapPlaybackExtent(visibleExtent, props.filter)
    : null;
  const playing = props.playing ?? internalPlaying;
  const selectedTimeChangeEnabled = props.selectedTimeChangeEnabled !== false;
  const setPlaying = useCallback((next: boolean | ((current: boolean) => boolean)) => {
    const resolved = typeof next === "function" ? next(playing) : next;
    if (props.playing === undefined) setInternalPlaying(resolved);
    props.onPlayingChange?.(resolved);
  }, [playing, props.onPlayingChange, props.playing]);
  const pointerInteraction = useMapTimelinePointerInteraction({
    extent: visibleExtent,
    onFilterChange: props.onFilterChange,
    onInteractionStart: () => setPlaying(false),
    onSelectedTimeChange: (timestamp) => {
      if (selectedTimeChangeEnabled) props.onSelectedTimeChange(timestamp);
    }
  });

  useEffect(() => {
    setPlaying(false);
  }, [props.extent?.end, props.extent?.start]);

  useEffect(() => {
    if (!playing || !playbackExtent || props.selectedTime === null) {
      playbackClockRef.current = null;
      return undefined;
    }
    const selectedTime = props.selectedTime;
    playbackClockRef.current = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const previous = playbackClockRef.current ?? now;
      playbackClockRef.current = now;
      const step = nextMapPlaybackStep(
        selectedTime,
        now - previous,
        playbackSpeed,
        playbackExtent,
        props.autoPauseAt
      );
      props.onSelectedTimeChange(step.timestamp);
      if (step.autoPaused) setPlaying(false);
    }, 100);
    return () => window.clearInterval(timer);
  }, [
    playbackSpeed,
    playing,
    props.autoPauseAt,
    props.onSelectedTimeChange,
    props.selectedTime,
    playbackExtent,
    setPlaying
  ]);

  useEffect(() => {
    playbackPositionChangeRef.current = props.onPlaybackPositionChange;
  }, [props.onPlaybackPositionChange]);

  useEffect(() => {
    if (props.selectedTime !== null && Number.isFinite(props.selectedTime)) {
      playbackPositionChangeRef.current?.(props.selectedTime);
    }
  }, [props.selectedTime]);

  if (!props.open) {
    return (
      <Button
        className="map-application__series"
        disabled={!props.extent}
        icon="timeline-line-chart"
        onClick={props.onOpen}
        small
        text={i18n.t("map.timeline")}
      />
    );
  }
  if (!props.extent || !visibleExtent || props.selectedTime === null) return null;

  const selectedTime = props.selectedTime;
  const visibleDuration = Math.max(1, visibleExtent.end - visibleExtent.start);
  const bindingGroups = mapTimeBindingGroups(props.bindings);
  const cursorVisible = (
    selectedTime >= visibleExtent.start
    && selectedTime <= visibleExtent.end
  );
  function selectTimeFromPointer(
    event: MouseEvent<HTMLDivElement>,
    doubleClickOnly = false
  ) {
    if (!selectedTimeChangeEnabled) return;
    if (doubleClickOnly && event.detail < 2) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const timestamp = mapTimeAtPosition(
      event.clientX - bounds.left,
      bounds.width,
      visibleExtent!
    );
    setPlaying(false);
    props.onSelectedTimeChange(timestamp);
  }

  function adjustVisibleExtent(event: WheelEvent<HTMLDivElement>) {
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    const anchor = mapTimeAtPosition(
      event.clientX - bounds.left,
      bounds.width,
      visibleExtent!
    );
    if (event.ctrlKey || event.metaKey) {
      const delta = visibleDuration * (event.deltaY || event.deltaX) / 600;
      props.onRangeChange(panMapTimeExtent(visibleExtent!, props.extent!, delta));
      return;
    }
    const factor = Math.exp(event.deltaY * 0.0015);
    props.onRangeChange(zoomMapTimeExtent(
      visibleExtent!,
      props.extent!,
      anchor,
      factor
    ));
  }

  function adjustSelectedTimeFromKeyboard(event: KeyboardEvent<HTMLSpanElement>) {
    if (!selectedTimeChangeEnabled) return;
    const step = Math.max(1_000, Math.round(visibleDuration / 100));
    const largeStep = Math.max(step, Math.round(visibleDuration / 10));
    let next: number | null = null;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      next = selectedTime - step;
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      next = selectedTime + step;
    } else if (event.key === "PageDown") {
      next = selectedTime - largeStep;
    } else if (event.key === "PageUp") {
      next = selectedTime + largeStep;
    } else if (event.key === "Home") {
      next = visibleExtent!.start;
    } else if (event.key === "End") {
      next = visibleExtent!.end;
    }
    if (next === null) return;
    event.preventDefault();
    setPlaying(false);
    props.onSelectedTimeChange(clampMapSelectedTime(next, visibleExtent!));
  }

  return (
    <section
      className={`map-application__timeline${expanded ? "" : " is-collapsed"}`}
      aria-label={i18n.t("map.timeline")}
      style={{
        "--map-timeline-row-count": Math.max(1, bindingGroups.length + (props.series?.length ?? 0))
      } as CSSProperties}
    >
      <header>
        <Button icon="cross" minimal onClick={props.onClose} small />
        <MapTimeFilterControl
          available={props.extent}
          defaultRange={visibleExtent}
          filter={props.filter}
          onFilterChange={props.onFilterChange}
          onInteractionStart={() => setPlaying(false)}
          settings={props.timeSettings}
        />
        <label className="map-application__timeline-selected-time">
          <input
            aria-label={i18n.t("map.selectedTime")}
            disabled={!selectedTimeChangeEnabled}
            max={mapTimestampInputValue(visibleExtent.end, props.timeSettings.timeZone)}
            min={mapTimestampInputValue(visibleExtent.start, props.timeSettings.timeZone)}
            onChange={(event) => {
              const timestamp = mapTimestampFromInputValue(
                event.currentTarget.value,
                props.timeSettings.timeZone
              );
              if (!Number.isFinite(timestamp)) return;
              setPlaying(false);
              props.onSelectedTimeChange(timestamp);
            }}
            step="1"
            type="datetime-local"
            value={mapTimestampInputValue(selectedTime, props.timeSettings.timeZone)}
          />
        </label>
        {props.liveModeToggleEnabled !== false ? <Button
            active={props.latest}
            icon="updated"
            minimal
            onClick={() => {
              setPlaying(false);
              props.onRangeChange({ ...props.extent! });
              props.onLatest();
            }}
            small
            text={i18n.t("map.viewLatest")}
          /> : null}
        <Button
          aria-label={playing ? i18n.t("map.pause") : i18n.t("map.play")}
          icon={playing ? "pause" : "play"}
          intent={playing ? "primary" : "none"}
          minimal
          disabled={!selectedTimeChangeEnabled}
          onClick={() => setPlaying((current) => !current)}
          small
        />
        <HTMLSelect
          aria-label={i18n.t("map.playbackSpeed")}
          minimal
          onChange={(event) => setPlaybackSpeed(Number(event.currentTarget.value))}
          options={PLAYBACK_SPEEDS.map((speed) => ({
            label: `${speed}×`,
            value: speed
          }))}
          value={playbackSpeed}
        />
        <MapTimeRangeControl
          available={props.extent}
          range={visibleExtent}
          settings={props.timeSettings}
          onInteractionStart={() => setPlaying(false)}
          onRangeChange={props.onRangeChange}
        />
        <Button
          aria-label={i18n.t("map.zoomToFit")}
          icon="horizontal-distribution"
          minimal
          onClick={() => props.onRangeChange({ ...props.extent! })}
          small
        />
        <Button
          aria-label={expanded
            ? i18n.t("map.collapseTimeline")
            : i18n.t("map.expandTimeline")}
          icon={expanded ? "chevron-down" : "chevron-up"}
          minimal
          onClick={() => setExpanded((current) => !current)}
          small
        />
      </header>

      <div className="map-application__timeline-control">
        <div className="map-application__timeline-legend-heading">
          <strong>{i18n.t("map.layers")}</strong>
          <span>{bindingGroups.length}</span>
        </div>
        <div className="map-application__timeline-ruler">
          <time>{formatMapTimestamp(
            visibleExtent.start,
            i18n.locale,
            props.timeSettings
          )}</time>
          <input
            aria-label={i18n.t("map.selectedTime")}
            disabled={!selectedTimeChangeEnabled}
            max={visibleExtent.end}
            min={visibleExtent.start}
            onChange={(event) => {
              setPlaying(false);
              props.onSelectedTimeChange(Number(event.currentTarget.value));
            }}
            step={Math.max(1, Math.round(visibleDuration / 1000))}
            type="range"
            value={Math.min(visibleExtent.end, Math.max(visibleExtent.start, selectedTime))}
          />
          <time>{formatMapTimestamp(
            visibleExtent.end,
            i18n.locale,
            props.timeSettings
          )}</time>
        </div>
      </div>

      {expanded ? <div className="map-application__timeline-rows">
        {bindingGroups.map((group) => {
          const bindingIds = new Set(group.bindings.map((binding) => binding.id));
          const entries = props.entries.filter((entry) => (
            bindingIds.has(entry.bindingId)
            && entry.timestamp <= visibleExtent.end
            && entry.endTimestamp >= visibleExtent.start
          ));
          const buckets = props.buckets.filter((bucket) => (
            bindingIds.has(bucket.bindingId)
            && bucket.start <= visibleExtent.end
            && bucket.end >= visibleExtent.start
          ));
          const maximumBucketCount = Math.max(
            1,
            ...buckets.map((bucket) => bucket.count)
          );
          return (
            <div className="map-application__timeline-row" key={group.objectTypeId}>
              <div>
                <Icon icon="timeline-events" />
                <span>
                  <strong>{group.objectTypeName}</strong>
                  <small>
                    {group.bindings.map((binding) => timeBindingLabel(binding, i18n)).join(" · ")}
                  </small>
                </span>
              </div>
              <div
                className="map-application__timeline-track"
                onContextMenu={pointerInteraction.onTrackContextMenu}
                onDoubleClick={(event) => selectTimeFromPointer(event, true)}
                onPointerCancel={pointerInteraction.finishTrackPointer}
                onPointerDown={pointerInteraction.onTrackPointerDown}
                onPointerMove={pointerInteraction.onTrackPointerMove}
                onPointerUp={pointerInteraction.finishTrackPointer}
                onWheel={adjustVisibleExtent}
                title={i18n.t("map.timelineNavigationHint")}
              >
                {props.filter ? (
                  <span
                    aria-hidden="true"
                    className="map-application__timeline-filter-window"
                    style={timelineFilterStyle(props.filter, visibleExtent)}
                  />
                ) : null}
                {buckets.map((bucket) => {
                  const start = Math.max(bucket.start, visibleExtent.start);
                  const end = Math.min(bucket.end, visibleExtent.end);
                  return (
                    <span
                      aria-hidden="true"
                      className="map-application__timeline-density-bucket"
                      key={bucket.id}
                      style={{
                        left: `${((start - visibleExtent.start) / visibleDuration) * 100}%`,
                        width: `${Math.max(
                          0.18,
                          ((end - start) / visibleDuration) * 100
                        )}%`,
                        height: `${Math.max(
                          4,
                          Math.round(34 * bucket.count / maximumBucketCount)
                        )}px`,
                        backgroundColor: bucket.color
                      }}
                      title={`${bucket.count}`}
                    />
                  );
                })}
                {entries.map((entry) => {
                  const outsideViewport = !mapTimelineEntryInViewport(
                    entry,
                    props.viewportBounds
                  );
                  const visibleStart = Math.max(entry.timestamp, visibleExtent.start);
                  const visibleEnd = Math.min(entry.endTimestamp, visibleExtent.end);
                  const left = ((visibleStart - visibleExtent.start) / visibleDuration) * 100;
                  const width = ((visibleEnd - visibleStart) / visibleDuration) * 100;
                  const timeTitle = entry.shape === "bar"
                    ? formatMapTimeRange({
                      start: entry.timestamp,
                      end: entry.endTimestamp
                    }, i18n.locale, props.timeSettings)
                    : formatMapTimestamp(
                        entry.timestamp,
                        i18n.locale,
                        props.timeSettings
                      );
                  return (
                    <button
                      aria-label={`${entry.displayName} — ${timeTitle}`}
                      className={`is-${entry.shape}${outsideViewport ? " is-outside-viewport" : ""}`}
                      key={entry.id}
                      onClick={() => {
                        setPlaying(false);
                        props.onEntrySelect(entry);
                      }}
                      style={{
                        left: `${left}%`,
                        ...(entry.shape === "bar" ? { width: `${width}%` } : {}),
                        backgroundColor: entry.color
                      }}
                      title={`${entry.displayName} — ${timeTitle}`}
                      type="button"
                    />
                  );
                })}
                {cursorVisible ? (
                  <span
                    aria-label={i18n.t("map.selectedTime")}
                    aria-valuemax={visibleExtent.end}
                    aria-valuemin={visibleExtent.start}
                    aria-valuenow={selectedTime}
                    className="map-application__timeline-cursor"
                    onKeyDown={adjustSelectedTimeFromKeyboard}
                    onPointerCancel={pointerInteraction.finishCursorPointer}
                    onPointerDown={pointerInteraction.onCursorPointerDown}
                    onPointerMove={pointerInteraction.onCursorPointerMove}
                    onPointerUp={pointerInteraction.finishCursorPointer}
                    role="slider"
                    style={{
                      left: `${((selectedTime - visibleExtent.start) / visibleDuration) * 100}%`
                    }}
                    tabIndex={selectedTimeChangeEnabled ? 0 : -1}
                  />
                ) : null}
              </div>
            </div>
          );
        })}
        {props.series?.length && props.onSeriesRemove && props.onSeriesVisibilityToggle ? (
          <MapTimelineSeriesRows
            extent={visibleExtent}
            onRemove={props.onSeriesRemove}
            onToggleVisibility={props.onSeriesVisibilityToggle}
            selectedTime={selectedTime}
            series={props.series}
          />
        ) : null}
      </div> : null}
    </section>
  );
}

function timeBindingLabel(
  binding: MapTimeBinding,
  i18n: ReturnType<typeof useI18n>
): string {
  if (binding.shape === "track") return i18n.t("map.trackTimeline");
  return binding.shape === "diamond"
    ? propertyDisplayName(binding.timeProperty, i18n)
    : `${propertyDisplayName(binding.startProperty, i18n)} → ${propertyDisplayName(
      binding.endProperty,
      i18n
    )}`;
}

function timelineFilterStyle(
  filter: MapTimeExtent,
  visibleExtent: MapTimeExtent
): { left: string; width: string } {
  const duration = Math.max(1, visibleExtent.end - visibleExtent.start);
  const visibleStart = Math.max(filter.start, visibleExtent.start);
  const visibleEnd = Math.min(filter.end, visibleExtent.end);
  const left = ((visibleStart - visibleExtent.start) / duration) * 100;
  const width = Math.max(0, ((visibleEnd - visibleStart) / duration) * 100);
  return {
    left: `${left}%`,
    width: `${width}%`
  };
}
