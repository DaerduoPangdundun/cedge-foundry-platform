import {
  Button,
  ButtonGroup,
  Callout,
  HTMLSelect,
  Icon,
  Spinner,
  Switch,
  Tag,
} from "@blueprintjs/core";
import type {
  MachineryGraphSelection,
  MachineryProcessDefinition,
  MachineryProcessLogEvent,
  MachineryProcessObservation,
  MachineryRuntimeAnalysisResponse,
  MachineryRuntimeExploreResponse,
  MachineryRuntimeProcessOutputResponse,
  MachineryWidgetSettings,
} from "#shared/machinery";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  MachineryGraphCanvas,
  metricPinKey,
} from "../../machinery/components/MachineryGraphCanvas";
import {
  MachineryGraphViewport,
  machineryShowsMetricCards,
} from "../../machinery/components/MachineryGraphViewport";
import { machineryDisplayDefinition } from "../../machinery/domain/MachineryAnalysisModel";
import {
  machineryMiningOverlayFromRuntime,
} from "../../machinery/domain/MachineryProcessModel";
import {
  machineryDataClassPresentation,
  type MachineryDataClass,
} from "../../machinery/domain/MachineryProvenance";
import {
  effectiveMachineryConformanceFiltering,
  machineryDataClassFromMetadata,
} from "../model/machineryRuntimePolicy";
import {
  analyzeMachineryRuntime,
  exploreMachineryRuntime,
  loadMachineryDefinition,
  loadMachineryProjectResource,
  queryMachineryRuntimeProcessOutput,
} from "../../machinery/services/machineryResourceClient";
import { loadMachineryStateEnumValues } from "../../machinery/services/machineryProjectClient";
import { syncMachineryStateEnumValues } from "../../machinery/domain/MachineryStateSync";
import type { PlacedWidget } from "../workshopTypes";
import { useI18n } from "../../../i18n/context";
import { useVisibilityAwarePolling } from "../../../shared/useVisibilityAwarePolling";
import "../../machinery/machinery.css";
import "./styles/WorkshopMachineryOverview.css";

type AnalysisView = "paths" | "duration";
const MACHINERY_WIDGET_REFRESH_INTERVAL_MS = 30_000;

export function WorkshopMachineryOverviewWidget({
  projectId,
  widget,
  boundOutputProcessObjectIds,
  rootObjectSetIds,
  onOutputs,
}: {
  projectId: string;
  widget: PlacedWidget;
  /** Only explicitly bound process outputs are materialized. */
  boundOutputProcessObjectIds?: readonly string[];
  rootObjectSetIds: Record<string, string>;
  onOutputs: (outputsByProcessObject: Record<string, MachineryRuntimeProcessOutputResponse>) => void;
}) {
  const i18n = useI18n();
  const [definition, setDefinition] =
    useState<MachineryProcessDefinition | null>(null);
  const [runtimeAnalysis, setRuntimeAnalysis] = useState<
    MachineryRuntimeAnalysisResponse | null
  >(null);
  const [runtimeDeviationAnalysis, setRuntimeDeviationAnalysis] = useState<
    MachineryRuntimeAnalysisResponse | null
  >(null);
  const [runtimeExplore, setRuntimeExplore] = useState<
    MachineryRuntimeExploreResponse | null
  >(null);
  const [dataClass, setDataClass] = useState<MachineryDataClass>("unknown");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingDeviationAnalysis, setLoadingDeviationAnalysis] = useState(false);
  const [selection, setSelection] = useState<MachineryGraphSelection>(null);
  const [selectedPathIds, setSelectedPathIds] = useState<string[]>([]);
  const [selectedDurationIndexes, setSelectedDurationIndexes] = useState<number[]>([]);
  const [durationAnchor, setDurationAnchor] = useState<number | null>(null);
  const [hoveredPathId, setHoveredPathId] = useState<string | null>(null);
  const [analysisView, setAnalysisView] = useState<AnalysisView>("paths");
  const [metricViewId, setMetricViewId] = useState(
    widget.machinerySettings?.activeMetricViewId ?? "historical-count",
  );
  const [pinnedMetricKeys, setPinnedMetricKeys] = useState<string[]>([]);
  const [conformanceFiltering, setConformanceFiltering] = useState(true);
  const [showTransitionNodes, setShowTransitionNodes] = useState(true);
  const [showSubprocesses, setShowSubprocesses] = useState(true);
  // Palantir keeps deviation visualization opt-in; the graph remains focused
  // on the configured process until the user enables the deviation overlay.
  const [showDeviations, setShowDeviations] = useState(false);
  const [includeDeviationsInOutput, setIncludeDeviationsInOutput] = useState(false);
  const [focusedContainerId, setFocusedContainerId] = useState<string | undefined>();
  // The canonical preview reconstructs the PlacedWidget object while runtime
  // outputs flow back into Workshop. Compare the persisted settings by value,
  // not object identity, so those parent renders do not reset a user's active
  // path/duration panel.
  const machinerySettingsKey = JSON.stringify(widget.machinerySettings ?? null);
  const runtimeRequestInFlightRef = useRef(0);
  const rootObjectSetIdsKey = JSON.stringify(rootObjectSetIds);
  const boundOutputProcessObjectIdsKey = JSON.stringify(boundOutputProcessObjectIds ?? []);
  const onOutputsRef = useRef(onOutputs);
  const analysisRequestKeyRef = useRef<string | null>(null);
  const conformanceAvailable = runtimeAnalysis?.conformance.enabled ?? true;
  const effectiveConformanceFiltering = effectiveMachineryConformanceFiltering(
    conformanceFiltering,
    runtimeAnalysis?.conformance,
  );
  const conformanceLimit = runtimeAnalysis?.conformance.logObjectLimit ?? 1_000_000;
  const provenance = machineryDataClassPresentation(dataClass);

  useEffect(() => {
    onOutputsRef.current = onOutputs;
  }, [onOutputs]);

  useEffect(() => {
    const resourceId = widget.machineryResourceId?.trim();
    if (!projectId || !resourceId || !Object.keys(rootObjectSetIds).length) {
      setDefinition(null);
      setRuntimeAnalysis(null);
      setRuntimeDeviationAnalysis(null);
      setRuntimeExplore(null);
      setLoadingDeviationAnalysis(false);
      analysisRequestKeyRef.current = null;
      setError(projectId && resourceId
        ? i18n.t("machinery.widget.missingRootObjectSets")
        : null);
      onOutputsRef.current({});
      return;
    }
    const controller = new AbortController();
    runtimeRequestInFlightRef.current += 1;
    setLoading(true);
    setError(null);
    const preparedDefinition = Promise.all([
      loadMachineryProjectResource(projectId, resourceId, controller.signal),
      loadMachineryDefinition(projectId, resourceId, controller.signal),
    ])
      .then(async ([resource, loadedDefinition]) => {
        if (!loadedDefinition)
          throw new Error(i18n.t("machinery.widget.missingDefinition"));
        const enumValuesByProcessObjectId = await loadMachineryStateEnumValues(
          projectId,
          loadedDefinition,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        analysisRequestKeyRef.current = [
          projectId,
          resourceId,
          rootObjectSetIdsKey,
          String(widget.machinerySettings?.conformanceFiltering ?? true),
        ].join("\u0000");
        setDefinition(syncMachineryStateEnumValues(
          loadedDefinition,
          enumValuesByProcessObjectId,
        ));
        // Deviation visualization is opt-in in the official widget. Keep the
        // expensive unfiltered analysis lazy until the user enables it.
        setRuntimeDeviationAnalysis(null);
        setRuntimeExplore(null);
        setDataClass(machineryDataClassFromMetadata(resource.metadata));
        setFocusedContainerId(loadedDefinition.layout.focusedContainerId);
        applyWidgetSettings(
          widget.machinerySettings ?? machineryWidgetSettingsFromDefinition(loadedDefinition),
          {
            setAnalysisView,
            setConformanceFiltering,
            setIncludeDeviationsInOutput,
            setMetricViewId,
            setShowDeviations,
            setShowSubprocesses,
            setShowTransitionNodes,
          },
        );
        setSelection(null);
        setSelectedPathIds([]);
        setSelectedDurationIndexes([]);
        setDurationAnchor(null);
        setHoveredPathId(null);
        setPinnedMetricKeys([]);
        return loadedDefinition;
      });
    const initialAnalysis = analyzeMachineryRuntime(
      projectId,
      resourceId,
      rootObjectSetIds,
      {
        conformanceFiltering: widget.machinerySettings?.conformanceFiltering ?? true,
        signal: controller.signal,
      },
    );
    void Promise.all([preparedDefinition, initialAnalysis])
      .then(([, analysis]) => {
        if (controller.signal.aborted) return;
        // The definition is painted as soon as it is available. Runtime
        // overlays arrive independently so a slow governed aggregation no
        // longer blocks the entire Workshop canvas.
        setRuntimeAnalysis(analysis);
        analysisRequestKeyRef.current = [
          projectId,
          resourceId,
          rootObjectSetIdsKey,
          String(effectiveMachineryConformanceFiltering(
            widget.machinerySettings?.conformanceFiltering ?? true,
            analysis.conformance,
          )),
        ].join("\u0000");
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setDefinition(null);
        setRuntimeAnalysis(null);
        setRuntimeDeviationAnalysis(null);
        setRuntimeExplore(null);
        setLoadingDeviationAnalysis(false);
        analysisRequestKeyRef.current = null;
        setError(
          reason instanceof Error
            ? reason.message
            : i18n.t("machinery.notice.loadFailed"),
        );
        onOutputsRef.current({});
      })
      .finally(() => {
        runtimeRequestInFlightRef.current = Math.max(0, runtimeRequestInFlightRef.current - 1);
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [i18n, projectId, rootObjectSetIdsKey, widget.machineryResourceId]);

  useEffect(() => {
    const resourceId = widget.machineryResourceId?.trim();
    if (
      loading
      || !showDeviations
      || runtimeDeviationAnalysis
      || !definition
      || !resourceId
      || !Object.keys(rootObjectSetIds).length
    ) {
      if (!showDeviations) setLoadingDeviationAnalysis(false);
      return;
    }
    const controller = new AbortController();
    runtimeRequestInFlightRef.current += 1;
    setLoadingDeviationAnalysis(true);
    void analyzeMachineryRuntime(projectId, resourceId, rootObjectSetIds, {
      conformanceFiltering: false,
      signal: controller.signal,
    })
      .then((analysis) => {
        if (!controller.signal.aborted) setRuntimeDeviationAnalysis(analysis);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : i18n.t("machinery.widget.deviationAnalysisFailed"),
          );
        }
      })
      .finally(() => {
        runtimeRequestInFlightRef.current = Math.max(0, runtimeRequestInFlightRef.current - 1);
        if (!controller.signal.aborted) setLoadingDeviationAnalysis(false);
      });
    return () => controller.abort();
  }, [
    definition?.processId,
    loading,
    projectId,
    rootObjectSetIdsKey,
    runtimeDeviationAnalysis,
    showDeviations,
    widget.machineryResourceId,
    i18n,
  ]);

  useEffect(() => {
    // Apply persisted widget settings when the configuration itself changes.
    // Do not key this effect on the loaded definition: enum synchronization
    // and runtime refreshes replace that object, and the user's transient
    // path/duration panel choice must survive those data updates.
    if (!widget.machinerySettings) return;
    applyWidgetSettings(widget.machinerySettings, {
      setAnalysisView,
      setConformanceFiltering,
      setIncludeDeviationsInOutput,
      setMetricViewId,
      setShowDeviations,
      setShowSubprocesses,
      setShowTransitionNodes,
    });
  }, [machinerySettingsKey]);

  useEffect(() => {
    const resourceId = widget.machineryResourceId?.trim();
    if (!definition || !resourceId || !Object.keys(rootObjectSetIds).length) return;
    const requestKey = [
      projectId,
      resourceId,
      rootObjectSetIdsKey,
      String(effectiveConformanceFiltering),
    ].join("\u0000");
    if (analysisRequestKeyRef.current === requestKey) return;
    analysisRequestKeyRef.current = requestKey;
    const controller = new AbortController();
    runtimeRequestInFlightRef.current += 1;
    setRuntimeAnalysis(null);
    void analyzeMachineryRuntime(projectId, resourceId, rootObjectSetIds, {
      conformanceFiltering: effectiveConformanceFiltering,
      signal: controller.signal,
    }).then((analysis) => {
      if (!controller.signal.aborted) setRuntimeAnalysis(analysis);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : i18n.t("machinery.widget.analysisFailed"));
      }
    }).finally(() => {
      runtimeRequestInFlightRef.current = Math.max(0, runtimeRequestInFlightRef.current - 1);
    });
    return () => controller.abort();
  }, [
    effectiveConformanceFiltering,
    definition?.processId,
    projectId,
    rootObjectSetIdsKey,
    widget.machineryResourceId,
    i18n,
  ]);

  const analysisDefinition = useMemo(() => {
    if (!definition) return null;
    const configured = widget.machinerySettings
      ?? machineryWidgetSettingsFromDefinition(definition);
    return {
      ...definition,
      analysis: {
        ...configured,
        activeMetricViewId: metricViewId,
        conformanceFiltering: effectiveConformanceFiltering,
        includeDeviationsInOutput,
        showTransitionNodes,
        showSubprocesses,
        showDeviations,
      },
      layout: {
        ...definition.layout,
        focusedContainerId,
      },
    };
  }, [
    effectiveConformanceFiltering,
    definition,
    focusedContainerId,
    includeDeviationsInOutput,
    metricViewId,
    showDeviations,
    showSubprocesses,
    showTransitionNodes,
    widget.machinerySettings,
  ]);
  // Workshop runtime data is intentionally server-backed. These empty arrays
  // keep the graph component's local-event fallback disabled for this path.
  const metricEvents: MachineryProcessLogEvent[] = [];
  const metricProcessObservations: MachineryProcessObservation[] = [];
  const displayDefinition = useMemo(() => {
    return analysisDefinition
      ? machineryDisplayDefinition(analysisDefinition)
      : null;
  }, [analysisDefinition]);
  const mining = useMemo(
    () =>
      displayDefinition && runtimeAnalysis
        ? machineryMiningOverlayFromRuntime(displayDefinition, runtimeAnalysis)
        : null,
    [
      displayDefinition,
      runtimeAnalysis,
    ],
  );
  const renderedMining = mining ?? {
    states: [],
    transitions: [],
    unobservedStateIds: [],
    unobservedTransitionIds: [],
  };
  const deviationMining = useMemo(
    () => displayDefinition && runtimeDeviationAnalysis
      ? machineryMiningOverlayFromRuntime(
          {
            ...displayDefinition,
            mining: {
              ...displayDefinition.mining,
              include: displayDefinition.mining.source === "process" ? "states" : "both",
              thresholdMode: "cumulative",
              threshold: 100,
              excludedElementIds: [],
            },
          },
          runtimeDeviationAnalysis,
        )
      : null,
    [
      displayDefinition,
      runtimeDeviationAnalysis,
    ],
  );
  const focusedProcessObjectId = displayDefinition?.containers.find(
    (container) => container.id === displayDefinition.layout.focusedContainerId,
  )?.processObjectId ?? displayDefinition?.containers.find(
    (container) => !container.parentContainerId,
  )?.processObjectId;
  useEffect(() => {
    const resourceId = widget.machineryResourceId?.trim();
    if (!resourceId || !focusedProcessObjectId || !Object.keys(rootObjectSetIds).length) {
      setRuntimeExplore(null);
      return;
    }
    const controller = new AbortController();
    runtimeRequestInFlightRef.current += 1;
    void exploreMachineryRuntime(
      projectId,
      resourceId,
      rootObjectSetIds,
      focusedProcessObjectId,
      {
        ...(selection ? { graphSelection: selection } : {}),
        conformanceFiltering: effectiveConformanceFiltering,
        durationBucketCount: 6,
        signal: controller.signal,
      },
    ).then((response) => {
      if (!controller.signal.aborted) setRuntimeExplore(response);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) {
        setRuntimeExplore(null);
        setError(cause instanceof Error ? cause.message : i18n.t("machinery.widget.explorationFailed"));
      }
    }).finally(() => {
      runtimeRequestInFlightRef.current = Math.max(0, runtimeRequestInFlightRef.current - 1);
    });
    return () => controller.abort();
  }, [
    effectiveConformanceFiltering,
    focusedProcessObjectId,
    projectId,
    rootObjectSetIdsKey,
    selection,
    widget.machineryResourceId,
    i18n,
  ]);
  const paths = runtimeExplore?.paths ?? [];
  const pathsAvailable = runtimeExplore?.capabilities.paths.available ?? true;
  const durationAvailable = runtimeExplore?.capabilities.duration.available ?? true;
  const duration = (runtimeExplore?.duration ?? []).map((bucket) => ({
    ...bucket,
    maxMillis: bucket.maxExclusive ?? Number.POSITIVE_INFINITY,
  }));
  const focusedTerminalStates = new Set(displayDefinition?.states.flatMap((state) => {
    const processObjectId = displayDefinition.containers.find(
      (container) => container.id === state.containerId,
    )?.processObjectId;
    return state.terminal && processObjectId === focusedProcessObjectId ? [state.value] : [];
  }) ?? []);
  const focusedCurrentMetrics = (runtimeAnalysis?.stateMetrics ?? []).filter(
    (metric) => metric.processObjectId === focusedProcessObjectId
  );
  const completedCases = focusedCurrentMetrics.reduce((total, metric) =>
    total + (focusedTerminalStates.has(metric.state) ? metric.currentCount : 0), 0
  );
  const activeCases = focusedCurrentMetrics.reduce((total, metric) =>
    total + (focusedTerminalStates.has(metric.state) ? 0 : metric.currentCount), 0
  );
  const pathIdsKey = paths.map((path) => path.id).join("\u0000");
  const durationBucketCount = duration.length;
  const maxPathCount = Math.max(1, ...paths.map((path) => path.count));

  useEffect(() => {
    const visiblePathIds = new Set(paths.map((path) => path.id));
    setSelectedPathIds((current) => {
      const next = current.filter((pathId) => visiblePathIds.has(pathId));
      return next.length === current.length ? current : next;
    });
  }, [pathIdsKey]);

  useEffect(() => {
    setSelectedDurationIndexes((current) => {
      const next = current.filter((index) => index < durationBucketCount);
      return next.length === current.length ? current : next;
    });
    setDurationAnchor((current) =>
      current !== null && current >= durationBucketCount ? null : current,
    );
  }, [durationBucketCount]);

  // Path and duration filters are scoped to the focused process. Clear the
  // previous process' transient selection before the next server query so a
  // same-index duration bucket cannot silently filter the new process.
  useEffect(() => {
    setSelection(null);
    setSelectedPathIds([]);
    setSelectedDurationIndexes([]);
    setDurationAnchor(null);
    setHoveredPathId(null);
  }, [focusedProcessObjectId]);

  useEffect(() => {
    if (!pathsAvailable) {
      setSelectedPathIds((current) => current.length ? [] : current);
      setHoveredPathId(null);
    }
    if (!durationAvailable) {
      setSelectedDurationIndexes((current) => current.length ? [] : current);
      setDurationAnchor(null);
    }
    setAnalysisView((current) => {
      if (current === "paths" && !pathsAvailable && durationAvailable) return "duration";
      if (current === "duration" && !durationAvailable && pathsAvailable) return "paths";
      return current;
    });
  }, [durationAvailable, pathsAvailable]);

  useEffect(() => {
    if (!displayDefinition) return;
    const available = new Set(
      displayDefinition.analysis.metricViews.map((view) => view.id),
    );
    const stateIds = new Set(displayDefinition.states.map((state) => state.id));
    setPinnedMetricKeys((current) => current.filter((key) => {
      const [stateId, metricViewId] = key.split("\u0000");
      return Boolean(
        stateId
        && metricViewId
        && stateIds.has(stateId)
        && available.has(metricViewId),
      );
    }));
  }, [displayDefinition?.analysis.metricViews, displayDefinition?.states]);

  const maxBucket = Math.max(1, ...duration.map((bucket) => bucket.count));
  const selectedPaths = useMemo(
    () => selectedPathIds.flatMap((pathId) => {
      const path = paths.find((candidate) => candidate.id === pathId);
      return path ? [path.states] : [];
    }),
    [paths, selectedPathIds],
  );
  const selectedDurationRanges = useMemo(
    () => selectedDurationIndexes.flatMap((index) => {
      const bucket = duration[index];
      return bucket ? [{
        minInclusive: bucket.minMillis,
        ...(Number.isFinite(bucket.maxMillis) ? { maxExclusive: bucket.maxMillis } : {}),
      }] : [];
    }),
    [duration, selectedDurationIndexes],
  );
  const runtimeOutputKey = JSON.stringify({
    conformanceFiltering: effectiveConformanceFiltering,
    edgeSelection: analysisDefinition?.analysis.edgeSelection,
    focusedProcessObjectId,
    includeDeviationsInOutput,
    nodeSelection: analysisDefinition?.analysis.nodeSelection,
    rootObjectSetIds,
    selectedDurationRanges,
    selectedPaths,
    selection,
  });
  const runtimePollingKey = `${runtimeOutputKey}\u0000${showDeviations}\u0000${boundOutputProcessObjectIdsKey}`;

  useVisibilityAwarePolling({
    enabled: Boolean(
      !loading
      && definition
      && displayDefinition
      && widget.machineryResourceId?.trim()
      && focusedProcessObjectId
      && Object.keys(rootObjectSetIds).length,
    ),
    intervalMs: MACHINERY_WIDGET_REFRESH_INTERVAL_MS,
    leading: false,
    requestKey: runtimePollingKey,
    poll: async (signal) => {
      const resourceId = widget.machineryResourceId?.trim();
      if (
        !definition
        || !displayDefinition
        || !resourceId
        || !focusedProcessObjectId
        || !Object.keys(rootObjectSetIds).length
        || runtimeRequestInFlightRef.current > 0
      ) return;
      runtimeRequestInFlightRef.current += 1;
      try {
        const boundOutputIds = new Set(boundOutputProcessObjectIds ?? []);
        const outputProcessObjects = displayDefinition.processObjects.filter((processObject) =>
          boundOutputIds.has(processObject.id),
        );
        const [analysis, explore, deviationAnalysis, outputs] = await Promise.all([
          analyzeMachineryRuntime(projectId, resourceId, rootObjectSetIds, {
            conformanceFiltering: effectiveConformanceFiltering,
            signal,
          }),
          exploreMachineryRuntime(
            projectId,
            resourceId,
            rootObjectSetIds,
            focusedProcessObjectId,
            {
              ...(selection ? { graphSelection: selection } : {}),
              conformanceFiltering: effectiveConformanceFiltering,
              durationBucketCount: 6,
              signal,
            },
          ),
          showDeviations
            ? analyzeMachineryRuntime(projectId, resourceId, rootObjectSetIds, {
                conformanceFiltering: false,
                signal,
              })
            : Promise.resolve(null),
          Promise.all(outputProcessObjects.map(async (processObject) => [
            processObject.id,
            await queryMachineryRuntimeProcessOutput(
              projectId,
              resourceId,
              rootObjectSetIds,
              processObject.id,
              {
                conformanceFiltering: effectiveConformanceFiltering,
                includeDeviationsInOutput,
                nodeSelection: displayDefinition.analysis.nodeSelection,
                edgeSelection: displayDefinition.analysis.edgeSelection,
                ...(selection ? { graphSelection: selection } : {}),
                ...(selectedPaths.length || selectedDurationRanges.length
                  ? { focusedProcessObjectId }
                  : {}),
                ...(selectedPaths.length ? { selectedPaths } : {}),
                ...(selectedDurationRanges.length ? { selectedDurationRanges } : {}),
                limit: 1_000,
                signal,
              },
            ),
          ] as const)),
        ]);
        if (signal.aborted) return;
        setRuntimeAnalysis(analysis);
        setRuntimeExplore(explore);
        if (showDeviations) setRuntimeDeviationAnalysis(deviationAnalysis);
        onOutputsRef.current(Object.fromEntries(outputs));
        setError(null);
      } catch (cause: unknown) {
        if (!signal.aborted) {
          setError(cause instanceof Error ? cause.message : i18n.t("machinery.widget.loadingRuntime"));
        }
      } finally {
        runtimeRequestInFlightRef.current = Math.max(0, runtimeRequestInFlightRef.current - 1);
      }
    },
  });
  const hoveredPath = paths.find((path) => path.id === hoveredPathId);

  useEffect(() => {
    const resourceId = widget.machineryResourceId?.trim();
    if (!displayDefinition || !resourceId || !Object.keys(rootObjectSetIds).length) return;
    const boundOutputIds = new Set(boundOutputProcessObjectIds ?? []);
    const outputProcessObjects = displayDefinition.processObjects.filter((processObject) =>
      boundOutputIds.has(processObject.id),
    );
    if (!outputProcessObjects.length) {
      onOutputsRef.current({});
      return;
    }
    const controller = new AbortController();
    runtimeRequestInFlightRef.current += 1;
    void Promise.all(outputProcessObjects.map(async (processObject) => [
      processObject.id,
      await queryMachineryRuntimeProcessOutput(
        projectId,
        resourceId,
        rootObjectSetIds,
        processObject.id,
        {
          conformanceFiltering: effectiveConformanceFiltering,
          includeDeviationsInOutput,
          nodeSelection: displayDefinition.analysis.nodeSelection,
          edgeSelection: displayDefinition.analysis.edgeSelection,
          ...(selection ? { graphSelection: selection } : {}),
          ...(selectedPaths.length || selectedDurationRanges.length
            ? { focusedProcessObjectId }
            : {}),
          ...(selectedPaths.length ? { selectedPaths } : {}),
          ...(selectedDurationRanges.length ? { selectedDurationRanges } : {}),
          limit: 1_000,
          signal: controller.signal,
        },
      ),
    ] as const)).then((outputs) => {
      if (!controller.signal.aborted) onOutputsRef.current(Object.fromEntries(outputs));
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : i18n.t("machinery.widget.outputQueryFailed"));
      }
    }).finally(() => {
      runtimeRequestInFlightRef.current = Math.max(0, runtimeRequestInFlightRef.current - 1);
    });
    return () => controller.abort();
  }, [
    boundOutputProcessObjectIdsKey,
    displayDefinition?.processId,
    projectId,
    runtimeOutputKey,
    widget.machineryResourceId,
    i18n,
  ]);

  function selectGraph(next: MachineryGraphSelection) {
    setSelection(next);
    // Duration ranges are intentionally retained: the official widget
    // intersects duration filters with node/edge selection. A graph click is
    // the explicit way to replace any path filter, however.
    setSelectedPathIds([]);
    setHoveredPathId(null);
  }

  function togglePath(pathId: string) {
    setSelection(null);
    setSelectedDurationIndexes([]);
    setDurationAnchor(null);
    setHoveredPathId(null);
    setSelectedPathIds((current) => current.includes(pathId)
      ? current.filter((candidate) => candidate !== pathId)
      : [...current, pathId]);
  }

  function toggleDuration(index: number, extendRange: boolean) {
    // Duration ranges combine with graph selection; clear paths because path
    // selection has higher precedence and would otherwise make this click
    // appear to have no effect.
    setSelectedPathIds([]);
    setHoveredPathId(null);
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
    setSelection(null);
    setSelectedPathIds([]);
    setSelectedDurationIndexes([]);
    setDurationAnchor(null);
  }

  if (!widget.machineryResourceId) {
    return (
      <Callout icon="flows" title={i18n.t("machinery.widget.configureTitle")}>
        {i18n.t("machinery.widget.configureHelp")}
      </Callout>
    );
  }
  if (loading && !definition)
    return (
      <div className="workshop-machinery-status">
        <Spinner size={24} /> {i18n.t("machinery.widget.loadingRuntime")}
      </div>
    );
  if (error)
    return (
      <Callout
        intent="danger"
        icon="error"
        title={i18n.t("machinery.widget.unavailableTitle")}
      >
        {error}
      </Callout>
    );
  if (!displayDefinition)
    return (
      <Callout icon="info-sign">
        {i18n.t("machinery.notice.noDefinition")}
      </Callout>
    );

  return (
    <section
      className={`workshop-machinery-overview ${showTransitionNodes ? "" : "hide-transition-nodes"}`}
    >
      <header className="workshop-machinery-header">
        <div>
          <Icon icon="flows" size={16} />
          <span>
            <strong>{displayDefinition.name}</strong>
            <small>
              {i18n.t("machinery.widget.governedEventsCases", {
                events: i18n.number(runtimeExplore?.conformance.logObjectCount ?? 0),
                cases: i18n.number(runtimeExplore?.processCount ?? 0),
              })}
            </small>
          </span>
        </div>
        <Tag minimal intent={provenance.intent}>
          {i18n.t(provenance.labelKey)}
        </Tag>
        {loading ? (
          <small role="status" className="workshop-machinery-deviation-loading">
            <Spinner size={12} /> {i18n.t("machinery.widget.refreshingMetrics")}
          </small>
        ) : null}
      </header>
      <div className="workshop-machinery-metrics">
        <Metric label={i18n.t("machinery.metric.activeCases")} value={activeCases} />
        <Metric label={i18n.t("machinery.metric.completedCases")} value={completedCases} />
        <Metric label={i18n.t("machinery.metric.conforming")} value={runtimeExplore?.conformingCount ?? 0} />
        <Metric label={i18n.t("machinery.metric.deviations")} value={runtimeExplore?.deviatingCount ?? 0} />
      </div>
      <div className="workshop-machinery-toolbar">
        <HTMLSelect value={focusedContainerId ?? ""} onChange={(event) => {
          setFocusedContainerId(event.currentTarget.value || undefined);
          setSelection(null);
          setSelectedPathIds([]);
          setSelectedDurationIndexes([]);
          setDurationAnchor(null);
        }}>
          <option value="">{i18n.t("machinery.fullProcess")}</option>
          {displayDefinition.containers.map((container) => (
            <option key={container.id} value={container.id}>{container.label}</option>
          ))}
        </HTMLSelect>
        <div className="workshop-machinery-switches">
          <span
            className="workshop-machinery-conformance-control"
            title={!conformanceAvailable
              ? i18n.t("machinery.widget.conformanceUnavailable", { count: i18n.number(conformanceLimit) })
              : undefined}
          >
            <Switch
              checked={effectiveConformanceFiltering}
              disabled={!conformanceAvailable}
              label={i18n.t("machinery.inspector.conformanceFiltering")}
              onChange={(event) =>
                setConformanceFiltering(event.currentTarget.checked)
              }
            />
          </span>
          <Switch
            checked={showTransitionNodes}
            label={i18n.t("machinery.inspector.showTransitionNodes")}
            onChange={(event) =>
              setShowTransitionNodes(event.currentTarget.checked)
            }
          />
          <Switch
            checked={showSubprocesses}
            label={i18n.t("machinery.inspector.showSubprocesses")}
            onChange={(event) =>
              setShowSubprocesses(event.currentTarget.checked)
            }
          />
          <Switch
            checked={showDeviations}
            label={i18n.t("machinery.inspector.showDeviations")}
            onChange={(event) => setShowDeviations(event.currentTarget.checked)}
          />
          {loadingDeviationAnalysis ? (
            <small className="workshop-machinery-deviation-loading" role="status">
              {i18n.t("machinery.widget.deviationLoading")}
            </small>
          ) : null}
        </div>
        {!conformanceAvailable ? (
          <small className="workshop-machinery-conformance-note" role="status">
            {i18n.t("machinery.widget.conformanceUnavailable", { count: i18n.number(conformanceLimit) })}
          </small>
        ) : null}
      </div>
      <div className="workshop-machinery-body">
        <div className="workshop-machinery-graph-viewport">
          <MachineryGraphViewport
            fitOnMount
            initialZoom={0.5}
            renderGraph={(zoom) => (
              <MachineryGraphCanvas
                definition={displayDefinition}
                deviationMining={deviationMining ?? undefined}
                events={metricEvents}
                highlightedPathStates={hoveredPath?.states}
                mining={renderedMining}
                mode="analyze"
                zoom={zoom}
                processObservations={metricProcessObservations}
                runtimeAnalysis={runtimeAnalysis ?? undefined}
                selection={selection}
                showMetricCards={machineryShowsMetricCards(zoom)}
                onMoveState={() => undefined}
                onSelect={selectGraph}
                onToggleMetricPin={(stateId, metricViewId) => {
                  const key = metricPinKey(stateId, metricViewId);
                  setPinnedMetricKeys((current) =>
                    current.includes(key)
                      ? current.filter((candidate) => candidate !== key)
                      : [...current, key],
                  );
                }}
                pinnedMetricKeys={pinnedMetricKeys}
              />
            )}
          />
          <div className="workshop-machinery-view-selector">
            <ButtonGroup>
              {displayDefinition.analysis.metricViews.map((view) => (
                <Button
                  active={metricViewId === view.id}
                  key={view.id}
                  onClick={() => setMetricViewId(view.id)}
                  small
                >
                  {view.label}
                </Button>
              ))}
            </ButtonGroup>
          </div>
        </div>
        {(widget.machinerySettings?.analysisPanel ?? "paths") !== "hidden" ? (
          <aside className="workshop-machinery-analysis">
            <ButtonGroup fill>
              <Button
                active={analysisView === "paths"}
                disabled={!pathsAvailable}
                icon="path-search"
                onClick={() => setAnalysisView("paths")}
                title={!pathsAvailable ? i18n.t("machinery.analysis.pathsUnavailable") : undefined}
              >
                {i18n.t("machinery.analysis.pathExplorer")}
              </Button>
              <Button
                active={analysisView === "duration"}
                disabled={!durationAvailable}
                icon="timeline-bar-chart"
                onClick={() => setAnalysisView("duration")}
                title={!durationAvailable ? i18n.t("machinery.analysis.durationUnavailable") : undefined}
              >
                {i18n.t("machinery.analysis.duration")}
              </Button>
            </ButtonGroup>
            <div className="workshop-machinery-analysis-selection">
              <span>
                {selectedPathIds.length
                  ? i18n.t("machinery.analysis.pathsOverride", { count: selectedPathIds.length })
                  : selectedDurationIndexes.length
                    ? i18n.t("machinery.analysis.durationCombined", { count: selectedDurationIndexes.length })
                    : selection
                      ? i18n.t("machinery.analysis.graphControls")
                      : i18n.t("machinery.analysis.allObjects")}
              </span>
              {(selection || selectedPathIds.length || selectedDurationIndexes.length) ? (
                <Button icon="filter-remove" minimal onClick={clearAnalysisSelection} small>
                  {i18n.t("machinery.analysis.clear")}
                </Button>
              ) : null}
            </div>
            {analysisView === "paths"
              ? pathsAvailable
                ? paths.map((path, index) => (
                  <button
                    aria-pressed={selectedPathIds.includes(path.id)}
                    className={selectedPathIds.includes(path.id) ? "is-selected" : ""}
                    key={path.id}
                    onClick={() => togglePath(path.id)}
                    onMouseEnter={() => setHoveredPathId(path.id)}
                    onMouseLeave={() => setHoveredPathId(null)}
                    type="button"
                  >
                    <span className="workshop-machinery-path-rank">{index + 1}</span>
                    <span className="workshop-machinery-path-copy">
                      <strong>{path.states.join(" → ")}</strong>
                      <small>
                        {i18n.t("machinery.analysis.pathStats", {
                          count: i18n.number(path.count),
                          percentage: i18n.number(Math.round(path.percentage * 100)),
                        })}
                      </small>
                      <i
                        aria-hidden="true"
                        style={{ width: `${Math.max(4, (path.count / maxPathCount) * 100)}%` }}
                      />
                    </span>
                  </button>
                ))
                : (
                    <Callout icon="info-sign">
                      {i18n.t("machinery.analysis.pathsUnavailable")}
                    </Callout>
                  )
              : durationAvailable
                ? duration.map((bucket, index) => (
                  <button
                    aria-pressed={selectedDurationIndexes.includes(index)}
                    className={selectedDurationIndexes.includes(index) ? "is-selected" : ""}
                    key={bucket.label}
                    onClick={(event) => toggleDuration(index, event.shiftKey)}
                    type="button"
                    title={i18n.t("machinery.analysis.bucketTitle")}
                  >
                    <span>{bucket.label}</span>
                    <i
                      style={{
                        width: `${Math.max(4, (bucket.count / maxBucket) * 100)}%`,
                      }}
                    />
                    <strong>{bucket.count}</strong>
                  </button>
                ))
                : (
                    <Callout icon="info-sign">
                      {i18n.t("machinery.analysis.durationUnavailable")}
                    </Callout>
                  )}
          </aside>
        ) : null}
      </div>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function machineryWidgetSettingsFromDefinition(
  definition: MachineryProcessDefinition,
): MachineryWidgetSettings {
  return { ...definition.analysis, analysisPanel: "paths" };
}

function applyWidgetSettings(
  settings: MachineryWidgetSettings,
  setters: {
    setAnalysisView: (value: AnalysisView) => void;
    setConformanceFiltering: (value: boolean) => void;
    setIncludeDeviationsInOutput: (value: boolean) => void;
    setMetricViewId: (value: string) => void;
    setShowDeviations: (value: boolean) => void;
    setShowSubprocesses: (value: boolean) => void;
    setShowTransitionNodes: (value: boolean) => void;
  },
): void {
  setters.setMetricViewId(settings.activeMetricViewId);
  setters.setConformanceFiltering(settings.conformanceFiltering);
  setters.setShowTransitionNodes(settings.showTransitionNodes);
  setters.setShowSubprocesses(settings.showSubprocesses);
  setters.setShowDeviations(settings.showDeviations);
  setters.setIncludeDeviationsInOutput(settings.includeDeviationsInOutput);
  if (settings.analysisPanel !== "hidden") {
    setters.setAnalysisView(settings.analysisPanel);
  }
}
