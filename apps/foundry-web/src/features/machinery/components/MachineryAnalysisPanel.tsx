import { Button, ButtonGroup, Callout, Icon, Tag } from "@blueprintjs/core";
import type {
  MachineryConformanceSummary,
  MachineryDurationBucket,
} from "../domain/MachineryAnalysisModel";
import type {
  MachineryGraphSelection,
  MachineryProcessDefinition,
  MachineryProcessLogEvent,
  MachineryProcessObservation,
  MachineryRuntimeExploreResponse,
} from "#shared/machinery";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import {
  machineryAnalysisOutputProcessIds,
  machineryDurationDistribution,
  machineryPathSummaries,
  machinerySelectionProcessIds,
} from "../domain/MachineryAnalysisModel";
import type { MachineryMonitorSummary } from "../domain/MachineryProcessModel";
import { MACHINERY_PANEL_ICONS } from "./machineryIconography";

export function MachineryAnalysisPanel({
  conformance,
  definition,
  events,
  monitorSummary,
  onClose,
  onClearGraphSelection,
  onHoverPath,
  outputBaselineProcessIds,
  processObservations,
  runtimeExplore,
  selection,
}: {
  conformance: MachineryConformanceSummary;
  definition: MachineryProcessDefinition;
  events: readonly MachineryProcessLogEvent[];
  monitorSummary?: MachineryMonitorSummary | null;
  onClose: () => void;
  /** Path selection is exclusive with graph selection; clear the graph when
   * the user explicitly chooses a path so the output filter is unambiguous. */
  onClearGraphSelection?: () => void;
  onHoverPath: (states: readonly string[]) => void;
  outputBaselineProcessIds: readonly string[];
  processObservations: readonly MachineryProcessObservation[];
  runtimeExplore?: MachineryRuntimeExploreResponse | null;
  selection: MachineryGraphSelection;
}) {
  const i18n = useI18n();
  const onHoverPathRef = useRef(onHoverPath);
  const [view, setView] = useState<"paths" | "duration">("paths");
  const [selectedPathIds, setSelectedPathIds] = useState<string[]>([]);
  const [selectedDurationIndexes, setSelectedDurationIndexes] = useState<number[]>([]);
  const [durationAnchor, setDurationAnchor] = useState<number | null>(null);
  const focusedProcessObjectId = definition.containers.find(
    (container) => container.id === definition.layout.focusedContainerId,
  )?.processObjectId ?? definition.containers.find(
    (container) => !container.parentContainerId,
  )?.processObjectId;
  const focusedEvents = useMemo(
    () => events.filter((event) => event.processObjectId === focusedProcessObjectId),
    [events, focusedProcessObjectId],
  );
  const paths = useMemo(() => runtimeExplore
    ? runtimeExplore.paths.map((path) => ({
        ...path,
        processIds: [],
      }))
    : machineryPathSummaries(focusedEvents), [focusedEvents, runtimeExplore]);
  const pathsAvailable = runtimeExplore?.capabilities.paths.available ?? true;
  const durationAvailable = runtimeExplore?.capabilities.duration.available ?? true;
  const graphProcessIds = useMemo(
    () => selection
      ? machinerySelectionProcessIds(
          definition,
          events,
          selection,
          processObservations,
        )
      : null,
    [definition, events, processObservations, selection],
  );
  const distribution = useMemo(() => runtimeExplore
    ? runtimeExplore.duration.map((bucket) => ({
        ...bucket,
        maxMillis: bucket.maxExclusive ?? Number.POSITIVE_INFINITY,
        processIds: [],
      }))
    : machineryDurationDistribution(focusedEvents, 6, {
        definition,
        selection,
      }), [definition, focusedEvents, runtimeExplore, selection]);
  const selectedPathProcessIdGroups = selectedPathIds.flatMap((pathId) => {
    const path = paths.find((candidate) => candidate.id === pathId);
    return path ? [path.processIds] : [];
  });
  const selectedDurationProcessIdGroups = selectedDurationIndexes.flatMap((index) => {
    const bucket = distribution[index];
    return bucket ? [bucket.processIds] : [];
  });
  const outputProcessIds = machineryAnalysisOutputProcessIds({
    allProcessIds: outputBaselineProcessIds,
    graphProcessIds,
    pathProcessIdGroups: selectedPathProcessIdGroups,
    durationProcessIdGroups: selectedDurationProcessIdGroups,
  });
  const runtimeOutputCount = runtimeExplore
    ? selectedPathIds.length
      ? selectedPathIds.reduce(
          (total, pathId) => total + (runtimeExplore.paths.find((path) => path.id === pathId)?.count ?? 0),
          0,
        )
      : selectedDurationIndexes.length
        ? selectedDurationIndexes.reduce(
            (total, index) => total + (runtimeExplore.duration[index]?.count ?? 0),
            0,
          )
        : selection && runtimeExplore.graphSelectionCount !== undefined
          ? runtimeExplore.graphSelectionCount
        : runtimeExplore.processCount
    : null;
  const maxBucket = Math.max(1, ...distribution.map((bucket) => bucket.count));

  useEffect(() => {
    onHoverPathRef.current = onHoverPath;
  }, [onHoverPath]);

  useEffect(() => {
    // A graph selection may be combined with duration ranges. Only path
    // selections are mutually exclusive with graph selection, so preserve the
    // duration range while the user changes the node or edge filter.
    setSelectedPathIds([]);
    onHoverPathRef.current([]);
  }, [selection?.kind, selection?.id]);

  useEffect(() => {
    if (!pathsAvailable) {
      setSelectedPathIds((current) => current.length ? [] : current);
      onHoverPathRef.current([]);
    }
    if (!durationAvailable) {
      setSelectedDurationIndexes((current) => current.length ? [] : current);
      setDurationAnchor(null);
    }
    setView((current) => {
      if (current === "paths" && !pathsAvailable && durationAvailable) return "duration";
      if (current === "duration" && !durationAvailable && pathsAvailable) return "paths";
      return current;
    });
  }, [durationAvailable, pathsAvailable]);

  // The analysis panel follows the focused process. Path and duration
  // selections from the previous process must not carry over when the user
  // focuses a parent or subprocess with an overlapping bucket layout.
  useEffect(() => {
    setSelectedPathIds([]);
    setSelectedDurationIndexes([]);
    setDurationAnchor(null);
    onHoverPathRef.current([]);
  }, [focusedProcessObjectId]);

  useEffect(() => {
    const currentPathIds = new Set(paths.map((path) => path.id));
    setSelectedPathIds((current) =>
      current.filter((pathId) => currentPathIds.has(pathId)),
    );
  }, [paths]);

  useEffect(() => {
    setSelectedDurationIndexes((current) =>
      current.filter((index) => index < distribution.length),
    );
    setDurationAnchor((current) =>
      current !== null && current >= distribution.length ? null : current,
    );
  }, [distribution.length]);

  function togglePath(pathId: string) {
    onClearGraphSelection?.();
    setSelectedDurationIndexes([]);
    setDurationAnchor(null);
    setSelectedPathIds((current) =>
      current.includes(pathId)
        ? current.filter((candidate) => candidate !== pathId)
        : [...current, pathId],
    );
  }

  function toggleDuration(index: number, extendRange: boolean) {
    // Duration ranges combine with a graph selection, but a selected path
    // takes precedence over every other output filter in the official widget.
    setSelectedPathIds([]);
    onHoverPathRef.current([]);
    setSelectedDurationIndexes((current) => {
      if (extendRange && durationAnchor !== null) {
        const from = Math.min(durationAnchor, index);
        const to = Math.max(durationAnchor, index);
        return Array.from({ length: to - from + 1 }, (_, offset) => from + offset);
      }
      return current.includes(index)
        ? current.filter((candidate) => candidate !== index)
        : [...current, index].sort((left, right) => left - right);
    });
    setDurationAnchor(index);
  }

  function clearAnalysisSelection() {
    setSelectedPathIds([]);
    setSelectedDurationIndexes([]);
    setDurationAnchor(null);
    onHoverPath([]);
  }

  return (
    <aside className="machinery-analysis-panel">
      <header>
        <div className="machinery-analysis-panel-heading">
          <span aria-hidden="true" className="machinery-analysis-panel-heading-icon">
            <Icon
              icon={monitorSummary
                ? MACHINERY_PANEL_ICONS.monitor
                : MACHINERY_PANEL_ICONS.analysis}
              size={16}
            />
          </span>
          <div className="machinery-analysis-panel-heading-copy">
            <strong>{i18n.t(
              monitorSummary ? "machinery.mode.monitor" : "machinery.analysis.title",
            )}</strong>
            <span>
              {i18n.t("machinery.analysis.summary", {
                conforming: conformance.conforming,
                deviating: conformance.deviating,
                unknown: conformance.unknown ?? 0,
              })}
            </span>
          </div>
        </div>
        <Button
          aria-label={i18n.t("machinery.analysis.close")}
          className="machinery-analysis-panel-close"
          icon="cross"
          minimal
          onClick={onClose}
          small
          title={i18n.t("machinery.analysis.close")}
        />
      </header>
      {monitorSummary ? (
        <div
          aria-label={i18n.t("machinery.mode.monitor")}
          className="machinery-analysis-monitor-metrics"
        >
          <MonitorMetric
            icon="pulse"
            label={i18n.t("machinery.metric.activeCases")}
            value={String(monitorSummary.activeCases)}
          />
          <MonitorMetric
            icon="tick-circle"
            label={i18n.t("machinery.metric.completedCases")}
            value={String(monitorSummary.completedCases)}
          />
          <MonitorMetric
            icon="time"
            label={i18n.t("machinery.metric.medianCycle")}
            value={formatDuration(monitorSummary.medianCycleMillis)}
          />
          <MonitorMetric
            icon="path-search"
            label={i18n.t("machinery.metric.bottleneck")}
            value={monitorSummary.bottleneck
              ? `${monitorSummary.bottleneck.fromState} → ${monitorSummary.bottleneck.toState}`
              : i18n.t("machinery.none")}
          />
        </div>
      ) : null}
      <ButtonGroup
        aria-label={i18n.t("machinery.analysis.title")}
        className="machinery-analysis-view-tabs"
        fill
        role="tablist"
      >
        <Button
          active={view === "paths"}
          aria-controls="machinery-analysis-paths-panel"
          aria-selected={view === "paths"}
          disabled={!pathsAvailable}
          icon="path-search"
          id="machinery-analysis-paths-tab"
          onClick={() => setView("paths")}
          role="tab"
          title={!pathsAvailable ? i18n.t("machinery.analysis.pathsUnavailable") : undefined}
        >
          {i18n.t("machinery.analysis.pathExplorer")}
        </Button>
        <Button
          active={view === "duration"}
          aria-controls="machinery-analysis-duration-panel"
          aria-selected={view === "duration"}
          disabled={!durationAvailable}
          icon="timeline-bar-chart"
          id="machinery-analysis-duration-tab"
          onClick={() => setView("duration")}
          role="tab"
          title={!durationAvailable ? i18n.t("machinery.analysis.durationUnavailable") : undefined}
        >
          {i18n.t("machinery.analysis.duration")}
        </Button>
      </ButtonGroup>
      <div className="machinery-analysis-selection">
        <span>{analysisSelectionLabel(i18n, selection, selectedPathIds.length, selectedDurationIndexes.length)}</span>
        <Tag minimal intent="primary">{i18n.t("machinery.analysis.objects", {
          count: runtimeOutputCount ?? outputProcessIds.length,
        })}</Tag>
        {selectedPathIds.length || selectedDurationIndexes.length ? (
          <Button icon="filter-remove" minimal small onClick={clearAnalysisSelection}>{i18n.t("machinery.analysis.clear")}</Button>
        ) : null}
      </div>
      {view === "paths" ? (
        <div
          aria-labelledby="machinery-analysis-paths-tab"
          className="machinery-path-list"
          id="machinery-analysis-paths-panel"
          role="tabpanel"
        >
          {pathsAvailable ? <p>{i18n.t("machinery.analysis.pathHelp")}</p> : (
            <Callout icon="info-sign">{i18n.t("machinery.analysis.pathsUnavailable")}</Callout>
          )}
          {pathsAvailable ? paths.map((path, index) => (
            <button
              aria-pressed={selectedPathIds.includes(path.id)}
              className={selectedPathIds.includes(path.id) ? "is-selected" : ""}
              key={path.id}
              onClick={() => togglePath(path.id)}
              onMouseEnter={() => onHoverPath(path.states)}
              onMouseLeave={() => onHoverPath([])}
              type="button"
            >
              <span className="machinery-path-rank">{index + 1}</span>
              <span className="machinery-path-states">
                {path.states.map((state, stateIndex) => (
                  <span key={`${state}-${stateIndex}`}>
                    <Tag minimal>{state}</Tag>
                    {stateIndex < path.states.length - 1 ? (
                      <span aria-hidden="true" className="machinery-path-arrow">
                        <Icon icon="arrow-right" size={12} />
                      </span>
                    ) : null}
                  </span>
                ))}
              </span>
              <strong>{path.count}</strong>
              <small>{Math.round(path.percentage * 100)}%</small>
            </button>
          )) : null}
          {pathsAvailable && !paths.length ? <p className="machinery-analysis-empty">{i18n.t("machinery.analysis.noPaths")}</p> : null}
        </div>
      ) : (
        <div
          aria-labelledby="machinery-analysis-duration-tab"
          className="machinery-duration-chart"
          id="machinery-analysis-duration-panel"
          role="tabpanel"
        >
          {durationAvailable ? <p>{i18n.t("machinery.analysis.durationHelp")}</p> : (
            <Callout icon="info-sign">{i18n.t("machinery.analysis.durationUnavailable")}</Callout>
          )}
          {durationAvailable ? distribution.map((bucket, index) => (
            <DurationButton
              bucket={bucket}
              index={index}
              key={`${bucket.label}-${index}`}
              maxBucket={maxBucket}
              selected={selectedDurationIndexes.includes(index)}
              title={i18n.t("machinery.analysis.bucketTitle")}
              onToggle={toggleDuration}
            />
          )) : null}
          {durationAvailable && !distribution.length ? <p className="machinery-analysis-empty">{i18n.t("machinery.analysis.noDurations")}</p> : null}
        </div>
      )}
    </aside>
  );
}

function MonitorMetric({
  icon,
  label,
  value,
}: {
  icon: "path-search" | "pulse" | "tick-circle" | "time";
  label: string;
  value: string;
}) {
  return (
    <div className="machinery-analysis-monitor-metric">
      <span aria-hidden="true" className="machinery-analysis-monitor-metric-icon">
        <Icon icon={icon} size={13} />
      </span>
      <span>{label}</span>
      <strong title={value}>{value}</strong>
    </div>
  );
}

function formatDuration(value: number | null): string {
  if (value === null) return "—";
  const hours = Math.round(value / 3_600_000);
  return hours >= 24 ? `${Math.round(hours / 24)}d` : `${hours}h`;
}

function DurationButton({
  bucket,
  index,
  maxBucket,
  onToggle,
  selected,
  title,
}: {
  bucket: MachineryDurationBucket;
  index: number;
  maxBucket: number;
  onToggle: (index: number, extendRange: boolean) => void;
  selected: boolean;
  title: string;
}) {
  return (
    <button
      aria-pressed={selected}
      className={selected ? "is-selected" : ""}
      onClick={(event) => onToggle(index, event.shiftKey)}
      title={title}
      type="button"
    >
      <span>{bucket.label}</span>
      <i style={{ width: `${Math.max(4, bucket.count / maxBucket * 100)}%` }} />
      <strong>{bucket.count}</strong>
    </button>
  );
}

function analysisSelectionLabel(
  i18n: ReturnType<typeof useI18n>,
  selection: MachineryGraphSelection,
  pathCount: number,
  durationCount: number,
): string {
  if (pathCount) return i18n.t("machinery.analysis.pathsOverride", { count: pathCount });
  if (durationCount) return i18n.t("machinery.analysis.durationCombined", { count: durationCount });
  if (selection) return i18n.t("machinery.analysis.graphControls");
  return i18n.t("machinery.analysis.allObjects");
}
