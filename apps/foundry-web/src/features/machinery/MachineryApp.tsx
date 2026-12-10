import { machineryWorkspaceRoute, machineryResourceFromSelection, machineryResourceIdFromLocation } from "./services/machineryWorkspaceRoute";
import {
  Button,
  Callout,
  Icon,
  Spinner,
  Switch,
  Tag,
} from "@blueprintjs/core";
import {
  MACHINERY_RESOURCE_TYPE,
  type MachineryChangelogEvent,
  type MachineryGraphSelection,
  type MachineryProcessContainer,
  type MachineryProcessDefinition,
  type MachineryProcessObservation,
  type MachineryRuntimeAnalysisResponse,
  type MachineryRuntimeExploreResponse,
  type MachineryRuntimeMiningResponse,
  type MachineryState,
  type MachineryTransition,
} from "#shared/machinery";
import type { PlatformSavedObjectSetRecord } from "#shared/objects";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  useProductContextActions,
  useProductContextCrumb,
} from "../../components/layout/ProductContextActions";
import { useI18n } from "../../i18n/context";
import type { I18nApi } from "../../i18n";
import type { FileExplorerRecord, SectionId, Selection } from "../../shared/types";
import { MachineryAnalysisPanel } from "./components/MachineryAnalysisPanel";
import { MachineryDataSetupDialog } from "./components/MachineryDataSetupDialog";
import {
  MachineryGraphFeatureBar,
  machineryGraphFeatureStateFromAnalysis,
  type MachineryGraphFeatureState,
} from "./components/MachineryGraphFeatureBar";
import {
  MachineryGraphCanvas,
  machineryGraphDimensions,
  metricPinKey,
} from "./components/MachineryGraphCanvas";
import {
  MachineryGraphViewport,
  machineryShowsMetricCards,
} from "./components/MachineryGraphViewport";
import { MachineryInspector } from "./components/MachineryInspector";
import {
  MACHINERY_INSPECTOR_DEFAULT_WIDTH,
  MACHINERY_INSPECTOR_MINIMUM_WIDTH,
  MachineryInspectorResizeHandle,
  machineryInspectorMaximumWidth,
} from "./components/MachineryInspectorResizeHandle";
import { MachineryLegend } from "./components/MachineryLegend";
import { MachineryNotice } from "./components/MachineryNotice";
import { MachineryMetricViewSelector } from "./components/MachineryMetricViewSelector";
import { MachineryMiningSummary } from "./components/MachineryMiningSummary";
import { MachineryRootInputDrawer } from "./components/MachineryRootInputDrawer";
import {
  MACHINERY_ELEMENT_ICONS,
  MACHINERY_PANEL_ICONS,
} from "./components/machineryIconography";
import { MachineryToolboxCreateButton } from "./components/MachineryToolboxCreateButton";
import { MachineryToolboxHeading } from "./components/MachineryToolboxHeading";
import {
  MachineryModeTabs,
  type MachineryMode,
} from "./components/MachineryModeTabs";
import {
  acceptMachineryMiningOverlay,
  autoLayoutMachineryDefinition,
  enrichMachineryChangelog,
  machineryGraphTopologyKey,
  machineryHasConfiguredData,
  manualLayoutMachineryDefinition,
  machineryMonitorSummary,
  machineryMiningOverlayFromRuntime,
  machineryMiningOverlayFromRuntimeMining,
  machineryRuntimeMonitorSummary,
  mineMachineryProcess,
  nextMachineryElementId,
  translateMachineryContainer,
  validateMachineryDefinition,
} from "./domain/MachineryProcessModel";
import {
  machineryAnalysisPopulation,
  machineryDisplayDefinition,
} from "./domain/MachineryAnalysisModel";
import {
  createBlankMachineryProcess,
} from "./domain/MachinerySampleProcess";
import {
  bindMachineryExpressObjectSets,
  buildMachineryExpressDraft,
} from "./domain/MachineryExpress";
import {
  machineryDataClassPresentation,
  type MachineryDataClass,
} from "./domain/MachineryProvenance";
import { syncMachineryStateEnumValues } from "./domain/MachineryStateSync";
import {
  createMachineryResource,
  analyzeMachineryRuntime,
  exploreMachineryRuntime,
  mineMachineryRuntime,
  listMachinerySavedObjectSets,
  loadMachineryProjectResource,
  loadMachineryRuntimeInputs,
  loadMachineryWorkspace,
  saveMachineryWorkspace,
} from "./services/machineryResourceClient";
import {
  loadMachineryProjectMetadata,
  machineryStateEnumValuesFromOntology,
  type MachineryProjectMetadata,
} from "./services/machineryProjectClient";
import {
  machineryExpressDraftId,
  saveMachineryExpressDraft,
  saveMachineryExpressObjectSet,
} from "./services/machineryExpressClient";
import { useVisibilityAwarePolling } from "../../shared/useVisibilityAwarePolling";
import "./machinery.css";

const MACHINERY_MONITOR_REFRESH_INTERVAL_MS = 30_000;

export function MachineryApp({
  projectContext,
  selection,
  onSelect,
  onNavigate,
}: {
  projectContext: FileExplorerRecord | null;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  onNavigate?: (section: SectionId) => void;
}) {
  const i18n = useI18n();
  const selectedResource = machineryResourceFromSelection(selection);
  const [resource, setResource] =
    useState<PlatformProjectResourceRecord | null>(selectedResource);
  const [definition, setDefinition] = useState<MachineryProcessDefinition>(() => ({
    ...createBlankMachineryProcess(),
    name: i18n.t("machinery.defaultProcessName"),
  }));
  const [events, setEvents] = useState<MachineryChangelogEvent[]>([]);
  const [processObservations, setProcessObservations] = useState<
    MachineryProcessObservation[]
  >([]);
  // A blank resource has no data provenance yet; do not imply synthetic data
  // until the workspace loader has observed an explicit classification.
  const [dataClass, setDataClass] = useState<MachineryDataClass>("unknown");
  const [mode, setMode] = useState<MachineryMode>("design");
  const [analysisPanelOpen, setAnalysisPanelOpen] = useState(true);
  const [toolboxOpen, setToolboxOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorWidth, setInspectorWidth] = useState(MACHINERY_INSPECTOR_DEFAULT_WIDTH);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === "undefined" ? 1920 : window.innerWidth
  );
  const [pinnedMetricKeys, setPinnedMetricKeys] = useState<string[]>([]);
  const [graphFeatures, setGraphFeatures] = useState<MachineryGraphFeatureState>(
    () => machineryGraphFeatureStateFromAnalysis(definition.analysis),
  );
  const [highlightedPathStates, setHighlightedPathStates] = useState<
    readonly string[]
  >([]);
  const [graphSelection, setGraphSelection] =
    useState<MachineryGraphSelection>(null);
  const [dataSetupContainerId, setDataSetupContainerId] = useState<string | null>(null);
  const [rootInputDrawerOpen, setRootInputDrawerOpen] = useState(false);
  const [pendingRuntimeMode, setPendingRuntimeMode] = useState<
    Extract<MachineryMode, "analyze" | "monitor"> | null
  >(null);
  const [rootObjectSets, setRootObjectSets] = useState<PlatformSavedObjectSetRecord[]>([]);
  const [rootObjectSetsLoading, setRootObjectSetsLoading] = useState(false);
  const [rootObjectSetsError, setRootObjectSetsError] = useState<string | null>(null);
  const [rootObjectSetIds, setRootObjectSetIds] = useState<Record<string, string>>({});
  const [runtimeAnalysis, setRuntimeAnalysis] = useState<MachineryRuntimeAnalysisResponse | null>(null);
  const [runtimeDeviationAnalysis, setRuntimeDeviationAnalysis] = useState<MachineryRuntimeAnalysisResponse | null>(null);
  const [runtimeAnalysisLoading, setRuntimeAnalysisLoading] = useState(false);
  const [runtimeAnalysisError, setRuntimeAnalysisError] = useState<string | null>(null);
  const [runtimeExplore, setRuntimeExplore] = useState<MachineryRuntimeExploreResponse | null>(null);
  const [runtimeExploreLoading, setRuntimeExploreLoading] = useState(false);
  const [runtimeExploreError, setRuntimeExploreError] = useState<string | null>(null);
  const [runtimeMining, setRuntimeMining] = useState<MachineryRuntimeMiningResponse | null>(null);
  const [runtimeMiningLoading, setRuntimeMiningLoading] = useState(false);
  const [runtimeMiningError, setRuntimeMiningError] = useState<string | null>(null);
  const runtimeRequestInFlightRef = useRef(0);
  const [projectMetadata, setProjectMetadata] =
    useState<MachineryProjectMetadata | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [expressCreating, setExpressCreating] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const dismissNotice = useCallback(() => setNotice(null), []);
  const analysisPanelVisible = (mode === "analyze" || mode === "monitor")
    && analysisPanelOpen;
  const inspectorMaximumWidth = machineryInspectorMaximumWidth(
    viewportWidth,
    analysisPanelVisible,
  );
  useEffect(() => {
    const syncViewportWidth = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", syncViewportWidth);
    return () => window.removeEventListener("resize", syncViewportWidth);
  }, []);
  useEffect(() => {
    setInspectorWidth((current) => clampMachineryInspectorWidth(
      current,
      inspectorMaximumWidth,
    ));
  }, [inspectorMaximumWidth]);
  const logEvents = useMemo(() => enrichMachineryChangelog(events), [events]);
  // Graph selections affect the output object set, not the population used to
  // render graph metrics or the path/duration analysis. This mirrors the
  // official standalone Machinery view and keeps a current-state selection
  // from erasing historical metrics from the rest of the graph.
  const analysisEvents = logEvents;
  const analysisObservations = processObservations;
  const mining = useMemo(
    () => runtimeMining && runtimeMining.definitionRevision === definition.revision
      ? machineryMiningOverlayFromRuntimeMining(runtimeMining)
      : mineMachineryProcess(definition, logEvents, processObservations),
    [definition, logEvents, processObservations, runtimeMining],
  );
  const miningObservationCount =
    (definition.mining.source === "process" ? 0 : logEvents.length) +
    (definition.mining.source === "log" ? 0 : processObservations.length);
  const analysisPopulation = useMemo(
    () => machineryAnalysisPopulation(definition, analysisEvents, analysisObservations),
    [analysisEvents, analysisObservations, definition],
  );
  const displayDefinition = useMemo(
    () => machineryDisplayDefinition(definition),
    [definition],
  );
  const graphDefinition = useMemo(() => {
    if (mode !== "analyze" && mode !== "monitor") return definition;
    return {
      ...definition,
      analysis: {
        ...definition.analysis,
        ...graphFeatures,
      },
    };
  }, [definition, graphFeatures, mode]);
  const graphDisplayDefinition = useMemo(
    () => {
      // Auto-layout is a derived canvas projection. Recompute it when a saved
      // resource is opened so older persisted coordinates cannot reintroduce
      // overlaps after the layout algorithm improves. Preserve the governed
      // revision because this visual projection is not an authored edit.
      const projected = graphDefinition.layout.autoLayout
        ? autoLayoutMachineryDefinition(graphDefinition)
        : graphDefinition;
      return machineryDisplayDefinition({
        ...projected,
        revision: graphDefinition.revision,
      });
    },
    [graphDefinition],
  );
  const analysisMining = useMemo(
    () => runtimeAnalysis && runtimeAnalysis.definitionRevision === definition.revision
      ? machineryMiningOverlayFromRuntime(graphDisplayDefinition, runtimeAnalysis)
      : mineMachineryProcess(
          displayDefinition,
          analysisPopulation.metricEvents,
          analysisPopulation.metricProcessObservations,
        ),
    [
      analysisPopulation.metricEvents,
      analysisPopulation.metricProcessObservations,
      displayDefinition,
      definition.revision,
      graphDisplayDefinition,
      runtimeAnalysis,
    ],
  );
  const deviationMining = useMemo(() => {
    // The official Analyze view keeps deviations opt-in. Avoid rebuilding the
    // full unfiltered overlay while the default graph is focused on the
    // configured process and conformance-filtered metrics.
    if (!graphDisplayDefinition.analysis.showDeviations) return undefined;
    const unrestrictedMining = {
      ...graphDisplayDefinition.mining,
      include: graphDisplayDefinition.mining.source === "process" ? "states" as const : "both" as const,
      thresholdMode: "cumulative" as const,
      threshold: 100,
      excludedElementIds: [],
    };
    if (
      runtimeDeviationAnalysis
      && runtimeDeviationAnalysis.definitionRevision === definition.revision
    ) {
      return machineryMiningOverlayFromRuntime(
        graphDisplayDefinition,
        runtimeDeviationAnalysis,
        { mining: unrestrictedMining },
      );
    }
    return mineMachineryProcess(
      { ...graphDisplayDefinition, mining: unrestrictedMining },
      analysisEvents,
      analysisObservations,
    );
  }, [
    analysisEvents,
    analysisObservations,
    definition.revision,
    graphDisplayDefinition,
    runtimeDeviationAnalysis,
  ]);
  const issues = useMemo(
    () => validateMachineryDefinition(definition),
    [definition],
  );
  const projectId = resource?.projectId ?? projectContext?.id ?? null;
  const dataConfigured = machineryHasConfiguredData(definition);
  const rootProcessObjects = useMemo(() => {
    const seen = new Set<string>();
    return definition.containers
      .filter((container) => !container.parentContainerId)
      .map((container) => definition.processObjects.find(
        (processObject) => processObject.id === container.processObjectId,
      ))
      .filter((processObject): processObject is MachineryProcessDefinition["processObjects"][number] => {
        if (!processObject || seen.has(processObject.id)) return false;
        seen.add(processObject.id);
        return true;
      });
  }, [definition.containers, definition.processObjects]);
  const rootObjectSetIdsKey = useMemo(
    () => JSON.stringify(
      Object.entries(rootObjectSetIds).sort(([left], [right]) => left.localeCompare(right)),
    ),
    [rootObjectSetIds],
  );
  const rootInputsReady = rootProcessObjects.length > 0
    && rootProcessObjects.every((processObject) => Boolean(rootObjectSetIds[processObject.id]?.trim()));
  const focusedProcessObjectId = useMemo(
    () => definition.containers.find(
      (container) => container.id === definition.layout.focusedContainerId,
    )?.processObjectId ?? definition.containers.find(
      (container) => !container.parentContainerId,
    )?.processObjectId ?? null,
    [definition.containers, definition.layout.focusedContainerId],
  );
  const focusedSubprocessObjectId = useMemo(() => {
    const focusedContainer = definition.containers.find(
      (container) => container.id === definition.layout.focusedContainerId,
    );
    return focusedContainer?.parentContainerId ? focusedContainer.processObjectId : undefined;
  }, [definition.containers, definition.layout.focusedContainerId]);
  const monitor = useMemo(
    () => machineryMonitorSummary(definition, analysisPopulation.metricEvents),
    [analysisPopulation.metricEvents, definition],
  );
  const runtimeMonitor = useMemo(
    () => runtimeAnalysis
      ? machineryRuntimeMonitorSummary(
          definition,
          runtimeAnalysis,
          monitor,
          focusedSubprocessObjectId,
        )
      : monitor,
    [definition, focusedSubprocessObjectId, monitor, runtimeAnalysis],
  );
  const bindingContractKey = useMemo(() => JSON.stringify({
    containers: definition.containers.map((container) => ({
      id: container.id,
      parentContainerId: container.parentContainerId,
      parentLink: container.parentLink,
      processObjectId: container.processObjectId,
    })),
    processObjects: definition.processObjects,
    logBindings: definition.logBindings,
    source: definition.mining.source,
    actionTypeRids: definition.transitions.flatMap((transition) =>
      transition.kind === "action" && transition.actionTypeRid
        ? [transition.actionTypeRid]
        : [],
    ),
  }), [
    definition.containers,
    definition.logBindings,
    definition.mining.source,
    definition.processObjects,
    definition.transitions,
  ]);
  const routeResourceId = machineryResourceIdFromLocation();
  const requestedProjectId = selectedResource?.projectId ?? projectContext?.id ?? null;
  const requestedResourceId = selectedResource?.resourceId ?? routeResourceId;

  useEffect(() => {
    if (!requestedProjectId || !requestedResourceId) {
      setResource(null);
      setRootObjectSetIds({});
      setRuntimeAnalysis(null);
      setRuntimeDeviationAnalysis(null);
      setRuntimeExplore(null);
      setRuntimeMining(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setNotice(null);
    void Promise.all([
      selectedResource
        ? Promise.resolve(selectedResource)
        : loadMachineryProjectResource(
            requestedProjectId,
            requestedResourceId,
            controller.signal,
          ),
      loadMachineryWorkspace(
        requestedProjectId,
        requestedResourceId,
        {
          signal: controller.signal,
          // Mine/Analyze/Monitor are governed runtime surfaces. Do not pull
          // the complete Process Log into the browser just to render a local
          // overlay; saved resources use the bounded runtime aggregations.
          loadLogData: false,
        },
      ),
      loadMachineryRuntimeInputs(requestedProjectId, requestedResourceId, controller.signal),
    ])
      .then(([loadedResource, loaded, savedInputs]) => {
        if (controller.signal.aborted) return;
        if (!loaded) {
          throw new Error(i18n.t("machinery.notice.noDefinition"));
        }
        setResource(loadedResource);
        if (loadedResource) {
          const url = new URL(window.location.href);
          if (url.searchParams.get("section") === "machinery") {
            window.history.replaceState(window.history.state, "", machineryWorkspaceRoute(
              url.href, loadedResource.projectId, loadedResource.resourceId,
            ));
          }
        }
        setDefinition(loaded.definition);
        setGraphFeatures(
          machineryGraphFeatureStateFromAnalysis(loaded.definition.analysis),
        );
        setEvents(loaded.events);
        setProcessObservations(loaded.processObservations);
        setDataClass(loaded.dataClass);
        setRootObjectSetIds(savedInputs);
        setRuntimeAnalysis(null);
        setRuntimeDeviationAnalysis(null);
        setRuntimeAnalysisError(null);
        setRuntimeExplore(null);
        setRuntimeExploreError(null);
        setRuntimeMining(null);
        setRuntimeMiningError(null);
        setDirty(false);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setNotice(message(error, i18n.t("machinery.notice.loadFailed")));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [requestedProjectId, requestedResourceId, selectedResource?.projectId, selectedResource?.resourceId]);

  useEffect(() => {
    if (
      mode !== "mine"
      || !projectId
      || !resource?.resourceId
      || dirty
      || !dataConfigured
    ) {
      setRuntimeMining(null);
      setRuntimeMiningLoading(false);
      if (mode !== "mine" || !dirty) setRuntimeMiningError(null);
      return;
    }
    const controller = new AbortController();
    runtimeRequestInFlightRef.current += 1;
    setRuntimeMiningLoading(true);
    setRuntimeMiningError(null);
    void mineMachineryRuntime(projectId, resource.resourceId, {
      mining: definition.mining,
      signal: controller.signal,
      })
      .then((result) => {
        if (!controller.signal.aborted) setRuntimeMining(result);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setRuntimeMining(null);
          setRuntimeMiningError(message(error, i18n.t("machinery.mining.runtimeFailed")));
        }
      })
      .finally(() => {
        runtimeRequestInFlightRef.current = Math.max(0, runtimeRequestInFlightRef.current - 1);
        if (!controller.signal.aborted) setRuntimeMiningLoading(false);
      });
    return () => controller.abort();
  }, [dataConfigured, definition.mining, dirty, i18n, mode, projectId, resource?.resourceId]);

  useEffect(() => {
    if (!projectId) {
      setRootObjectSets([]);
      setRootObjectSetsError(null);
      setRootObjectSetsLoading(false);
      return;
    }
    const controller = new AbortController();
    setRootObjectSetsLoading(true);
    setRootObjectSetsError(null);
    void listMachinerySavedObjectSets(projectId, controller.signal)
      .then((objectSets) => {
        if (!controller.signal.aborted) setRootObjectSets(objectSets);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setRootObjectSetsError(message(error, i18n.t("machinery.rootInputs.noObjectSets")));
          setRootObjectSets([]);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setRootObjectSetsLoading(false);
      });
    return () => controller.abort();
  }, [i18n, projectId]);

  useEffect(() => {
    setRootObjectSetIds((current) => {
      const next = Object.fromEntries(
        rootProcessObjects.flatMap((processObject) => {
          const objectSetId = current[processObject.id]?.trim();
          return objectSetId ? [[processObject.id, objectSetId] as const] : [];
        }),
      );
      return JSON.stringify(next) === JSON.stringify(current) ? current : next;
    });
  }, [rootProcessObjects]);

  useEffect(() => {
    const runtimeMode = mode === "analyze" || mode === "monitor";
    if (
      !runtimeMode
      || !projectId
      || !resource?.resourceId
      || !rootInputsReady
      || dirty
    ) {
      setRuntimeAnalysis(null);
      setRuntimeDeviationAnalysis(null);
      setRuntimeAnalysisLoading(false);
      if (!runtimeMode || !dirty) setRuntimeAnalysisError(null);
      return;
    }
    const controller = new AbortController();
    runtimeRequestInFlightRef.current += 1;
    setRuntimeAnalysis(null);
    setRuntimeDeviationAnalysis(null);
    setRuntimeAnalysisLoading(true);
    setRuntimeAnalysisError(null);
    const analysisPromise = analyzeMachineryRuntime(projectId, resource.resourceId, rootObjectSetIds, {
      conformanceFiltering: graphFeatures.conformanceFiltering,
      signal: controller.signal,
    });
    const deviationPromise = graphFeatures.showDeviations
      ? graphFeatures.conformanceFiltering
        ? analyzeMachineryRuntime(projectId, resource.resourceId, rootObjectSetIds, {
            conformanceFiltering: false,
            signal: controller.signal,
          })
        : analysisPromise
      : Promise.resolve(null);
    void Promise.all([analysisPromise, deviationPromise])
      .then(([analysis, deviationAnalysis]) => {
        if (!controller.signal.aborted) {
          setRuntimeAnalysis(analysis);
          setRuntimeDeviationAnalysis(deviationAnalysis);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setRuntimeAnalysis(null);
          setRuntimeDeviationAnalysis(null);
          setRuntimeAnalysisError(message(error, i18n.t("machinery.rootInputs.runtimeFailed")));
        }
      })
      .finally(() => {
        runtimeRequestInFlightRef.current = Math.max(0, runtimeRequestInFlightRef.current - 1);
        if (!controller.signal.aborted) setRuntimeAnalysisLoading(false);
      });
    return () => controller.abort();
  }, [
    definition.revision,
    dirty,
    graphFeatures.conformanceFiltering,
    graphFeatures.showDeviations,
    i18n,
    mode,
    projectId,
    resource?.resourceId,
    rootInputsReady,
    rootObjectSetIds,
    rootObjectSetIdsKey,
  ]);

  useEffect(() => {
    const runtimeMode = mode === "analyze" || mode === "monitor";
    if (
      !runtimeMode
      || !projectId
      || !resource?.resourceId
      || !rootInputsReady
      || !focusedProcessObjectId
      || dirty
    ) {
      setRuntimeExplore(null);
      setRuntimeExploreLoading(false);
      if (!runtimeMode || !dirty) setRuntimeExploreError(null);
      return;
    }
    const controller = new AbortController();
    runtimeRequestInFlightRef.current += 1;
    setRuntimeExploreLoading(true);
    setRuntimeExploreError(null);
    void exploreMachineryRuntime(
      projectId,
      resource.resourceId,
      rootObjectSetIds,
      focusedProcessObjectId,
      {
        ...(graphSelection ? { graphSelection } : {}),
        conformanceFiltering: graphFeatures.conformanceFiltering,
        durationBucketCount: 6,
        signal: controller.signal,
      },
    )
      .then((explore) => {
        if (!controller.signal.aborted) setRuntimeExplore(explore);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setRuntimeExplore(null);
          setRuntimeExploreError(message(error, i18n.t("machinery.widget.explorationFailed")));
        }
      })
      .finally(() => {
        runtimeRequestInFlightRef.current = Math.max(0, runtimeRequestInFlightRef.current - 1);
        if (!controller.signal.aborted) setRuntimeExploreLoading(false);
      });
    return () => controller.abort();
  }, [
    definition.revision,
    dirty,
    focusedProcessObjectId,
    graphFeatures.conformanceFiltering,
    graphSelection,
    i18n,
    mode,
    projectId,
    resource?.resourceId,
    rootInputsReady,
    rootObjectSetIds,
    rootObjectSetIdsKey,
  ]);

  const runtimeResourceId = resource?.resourceId;
  const runtimePollingKey = [
    mode,
    projectId ?? "",
    runtimeResourceId ?? "",
    rootObjectSetIdsKey,
    focusedProcessObjectId ?? "",
    JSON.stringify(graphSelection),
    String(graphFeatures.conformanceFiltering),
    String(graphFeatures.showDeviations),
    dirty ? "dirty" : "saved",
  ].join("\u0000");

  useVisibilityAwarePolling({
    enabled: mode === "monitor"
      && Boolean(
        projectId
        && runtimeResourceId
        && rootInputsReady
        && focusedProcessObjectId
        && !dirty,
      ),
    intervalMs: MACHINERY_MONITOR_REFRESH_INTERVAL_MS,
    leading: false,
    requestKey: runtimePollingKey,
    poll: async (signal) => {
      if (
        !projectId
        || !runtimeResourceId
        || !rootInputsReady
        || !focusedProcessObjectId
        || dirty
        || runtimeRequestInFlightRef.current > 0
      ) return;
      runtimeRequestInFlightRef.current += 1;
      setRuntimeAnalysis(null);
      setRuntimeDeviationAnalysis(null);
      setRuntimeAnalysisLoading(true);
      setRuntimeExploreLoading(true);
      setRuntimeAnalysisError(null);
      setRuntimeExploreError(null);
      try {
        const analysisPromise = analyzeMachineryRuntime(projectId, runtimeResourceId, rootObjectSetIds, {
          conformanceFiltering: graphFeatures.conformanceFiltering,
          signal,
        });
        const deviationPromise = graphFeatures.showDeviations
          ? graphFeatures.conformanceFiltering
            ? analyzeMachineryRuntime(projectId, runtimeResourceId, rootObjectSetIds, {
                conformanceFiltering: false,
                signal,
              })
            : analysisPromise
          : Promise.resolve(null);
        const [analysis, deviationAnalysis, explore] = await Promise.all([
          analysisPromise,
          deviationPromise,
          exploreMachineryRuntime(
            projectId,
            runtimeResourceId,
            rootObjectSetIds,
            focusedProcessObjectId,
            {
              ...(graphSelection ? { graphSelection } : {}),
              conformanceFiltering: graphFeatures.conformanceFiltering,
              durationBucketCount: 6,
              signal,
            },
          ),
        ]);
        if (!signal.aborted) {
          setRuntimeAnalysis(analysis);
          setRuntimeDeviationAnalysis(deviationAnalysis);
          setRuntimeExplore(explore);
        }
      } catch (error: unknown) {
        if (!signal.aborted) {
          setRuntimeAnalysisError(message(error, i18n.t("machinery.rootInputs.runtimeFailed")));
          setRuntimeDeviationAnalysis(null);
          setRuntimeExploreError(message(error, i18n.t("machinery.widget.explorationFailed")));
        }
      } finally {
        runtimeRequestInFlightRef.current = Math.max(0, runtimeRequestInFlightRef.current - 1);
        if (!signal.aborted) {
          setRuntimeAnalysisLoading(false);
          setRuntimeExploreLoading(false);
        }
      }
    },
  });

  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    setProjectMetadata(null);
    void loadMachineryProjectMetadata(
      projectId,
      definition,
      controller.signal,
    )
      .then(setProjectMetadata)
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setNotice(message(error, i18n.t("machinery.notice.bindingsFailed")));
      });
    return () => controller.abort();
  }, [bindingContractKey, projectId]);

  useEffect(() => {
    if (!projectMetadata) return;
    const enumValuesByProcessObjectId = machineryStateEnumValuesFromOntology(
      projectMetadata.catalog,
      definition,
    );
    const synced = syncMachineryStateEnumValues(
      definition,
      enumValuesByProcessObjectId,
    );
    // Ontology enum synchronization is a read-only projection of the
    // published state contract. It must not make a clean resource look like
    // a user-edited draft or block governed Analyze/Monitor metrics.
    if (synced !== definition) changeDefinition(synced, false);
  }, [definition, projectMetadata]);

  useEffect(() => {
    const available = new Set(definition.analysis.metricViews.map((view) => view.id));
    const stateIds = new Set(definition.states.map((state) => state.id));
    setPinnedMetricKeys((current) => current.filter((key) => {
      const [stateId, metricViewId] = key.split("\u0000");
      return Boolean(stateId && metricViewId && stateIds.has(stateId) && available.has(metricViewId));
    }));
  }, [definition.analysis.metricViews, definition.states]);

  useEffect(() => {
    function handleDeleteShortcut(event: KeyboardEvent) {
      if (
        mode !== "design"
        || !graphSelection
        || event.defaultPrevented
        || (event.key !== "Backspace" && event.key !== "Delete")
        || machineryEditableTarget(event.target)
      ) return;
      event.preventDefault();
      deleteSelection();
    }
    window.addEventListener("keydown", handleDeleteShortcut);
    return () => window.removeEventListener("keydown", handleDeleteShortcut);
  }, [definition, graphSelection, mode]);

  function changeDefinition(
    next: MachineryProcessDefinition,
    markDirty = true,
  ) {
    const topologyChanged = machineryGraphTopologyKey(definition)
      !== machineryGraphTopologyKey(next);
    const enablingAutoLayout = !definition.layout.autoLayout && next.layout.autoLayout;
    const laidOut = next.layout.autoLayout && (topologyChanged || enablingAutoLayout)
      ? autoLayoutMachineryDefinition(next)
      : next;
    // Project metadata/state-enum synchronization is a read-only projection
    // when markDirty is false. Preserve the persisted revision so governed
    // runtime responses still match the clean resource after that sync.
    setDefinition({
      ...laidOut,
      revision: markDirty ? definition.revision + 1 : definition.revision,
    });
    if (markDirty) setDirty(true);
  }

  async function handleSave() {
    if (!projectId)
      return setNotice(i18n.t("machinery.notice.selectProject"));
    setSaving(true);
    setNotice(null);
    try {
      let target = resource;
      if (!target) {
        const created = await createMachineryResource(
          projectId,
          definition.name,
          definition,
        );
        target = created.resource;
        if (Object.keys(rootObjectSetIds).length) {
          await saveMachineryWorkspace(target.projectId, target.resourceId, definition, rootObjectSetIds);
        }
        setResource(target);
        onSelect({
          type: "projectCreatedResource",
          id: target.resourceId,
          payload: target,
        });
      } else {
        await saveMachineryWorkspace(
          target.projectId,
          target.resourceId,
          definition,
          rootObjectSetIds,
        );
      }
      setDirty(false);
      setNotice(
        i18n.t("machinery.notice.saved"),
      );
    } catch (error) {
      setNotice(message(error, i18n.t("machinery.notice.saveFailed")));
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateMachineryExpress(): Promise<void> {
    if (!projectId) {
      setNotice(i18n.t("machinery.notice.selectProject"));
      return;
    }
    if (!resource) {
      setNotice(i18n.t("machinery.express.requiresSaved"));
      return;
    }
    if (issues.length) {
      setNotice(i18n.t("machinery.express.requiresValid"));
      return;
    }
    const rootProcessCount = definition.containers
      .filter((container) => !container.parentContainerId)
      .map((container) => definition.processObjects.find(
        (processObject) => processObject.id === container.processObjectId,
      ))
      .filter(Boolean).length;
    if (!rootProcessCount) {
      setNotice(i18n.t("machinery.notice.rootRequired"));
      return;
    }

    setExpressCreating(true);
    setNotice(null);
    try {
      const draft = buildMachineryExpressDraft(definition, resource.resourceId);
      const title = draft.name;
      const draftId = machineryExpressDraftId(definition.processId);
      const initial = await saveMachineryExpressDraft({
        draft,
        draftId,
        projectId,
        title,
      });
      const workshopResourceId = initial.draft.resourceId
        ?? initial.draft.projectBinding?.resourceId;
      if (!workshopResourceId) {
        throw new Error(i18n.t("machinery.express.missingWorkshopResource"));
      }
      const objectSetEntries = await Promise.all(
        draft.variables
          .filter((variable) => variable.definition.kind === "ontology_object_set")
          .map(async (variable) => {
            if (variable.definition.kind !== "ontology_object_set") {
              return [variable.id, ""] as const;
            }
            const objectTypeId = variable.definition.objectTypeIds[0];
            if (!objectTypeId) return [variable.id, ""] as const;
            const objectSet = await saveMachineryExpressObjectSet({
              description: `${title} root process ObjectSet.`,
              name: `${variable.name} — ${title}`,
              objectTypeId,
              projectId,
              resourceId: workshopResourceId,
            });
            return [variable.id, objectSet.objectSet.objectSetId] as const;
          }),
      );
      const boundDraft = bindMachineryExpressObjectSets(
        draft,
        Object.fromEntries(objectSetEntries.filter(([, objectSetId]) => Boolean(objectSetId))),
      );
      const saved = await saveMachineryExpressDraft({
        draft: boundDraft,
        draftId,
        projectId,
        resourceId: workshopResourceId,
        title,
      });
      onSelect({
        type: "workshopDraft",
        id: saved.draft.draftId,
        payload: saved.draft,
      });
      onNavigate?.("workshop");
      setNotice(i18n.t("machinery.express.created"));
    } catch (error: unknown) {
      setNotice(error instanceof Error
        ? error.message
        : i18n.t("machinery.express.failed"));
    } finally {
      setExpressCreating(false);
    }
  }

  function activeContainerId(): string | undefined {
    if (graphSelection?.kind === "container") return graphSelection.id;
    if (graphSelection?.kind === "state") {
      return definition.states.find((state) => state.id === graphSelection.id)
        ?.containerId;
    }
    if (graphSelection?.kind === "transition") {
      return definition.transitions.find(
        (transition) => transition.id === graphSelection.id,
      )?.containerId;
    }
    return definition.layout.focusedContainerId
      ?? (definition.containers.length === 1
        ? definition.containers[0]?.id
        : undefined);
  }

  function focusContainer(containerId?: string) {
    setDefinition((current) => ({
      ...current,
      layout: { ...current.layout, focusedContainerId: containerId },
    }));
    setGraphSelection(null);
    setToolboxOpen(false);
  }

  function selectGraphElement(nextSelection: MachineryGraphSelection) {
    setGraphSelection(nextSelection);
    setInspectorOpen(Boolean(nextSelection));
    if (nextSelection) setToolboxOpen(false);
  }

  function addState(targetContainerId?: string) {
    const containerId = targetContainerId ?? activeContainerId();
    if (!containerId) {
      setNotice(i18n.t("machinery.notice.selectContainerForState"));
      return;
    }
    const targetContainer = definition.containers.find((container) => container.id === containerId);
    const containerStates = definition.states.filter((state) => state.containerId === containerId);
    const stateIndex = containerStates.length + 1;
    const position = containerStates.length
      ? {
          x: Math.round((Math.max(...containerStates.map((state) => state.position.x)) + 220) / 20) * 20,
          y: Math.round(Math.min(...containerStates.map((state) => state.position.y)) / 20) * 20,
        }
      : targetContainer?.parentContainerId
        ? { x: 660, y: 600 }
        : { x: 160, y: 180 };
    const id = nextMachineryElementId("state", definition.states);
    const state: MachineryState = {
      id,
      containerId,
      label: i18n.t("machinery.newState", { index: stateIndex }),
      value: `state_${stateIndex}`,
      position,
    };
    changeDefinition({ ...definition, states: [...definition.states, state] });
    selectGraphElement({ kind: "state", id });
  }

  function addProcess(parentContainerId?: string) {
    const index = definition.processObjects.length + 1;
    const label = parentContainerId
      ? i18n.t("machinery.newSubprocess", { index })
      : i18n.t("machinery.newProcess", { index });
    const processObjectId = nextMachineryElementId(
      "process-object",
      definition.processObjects,
    );
    const containerId = nextMachineryElementId(
      "process-container",
      definition.containers,
    );
    const container: MachineryProcessContainer = parentContainerId
      ? {
          id: containerId,
          label,
          processObjectId,
          parentContainerId,
          parentLink: { linkTypeId: "", direction: "outgoing" },
          implicitTransition: { inputStateIds: [], outputStateIds: [] },
        }
      : { id: containerId, label, processObjectId };
    changeDefinition({
      ...definition,
      processObjects: [...definition.processObjects, {
        id: processObjectId,
        label,
        objectTypeId: "",
        statePropertyId: "",
      }],
      containers: [...definition.containers, container],
      layout: { ...definition.layout, focusedContainerId: containerId },
    });
    selectGraphElement({ kind: "container", id: containerId });
  }

  function addSubprocess(targetContainerId?: string) {
    const parentContainerId = targetContainerId ?? activeContainerId();
    if (parentContainerId) addProcess(parentContainerId);
  }

  function addTransition(
    kind: "action" | "automation",
    targetContainerId?: string,
  ) {
    const containerId = targetContainerId ?? activeContainerId();
    if (!containerId) {
      setNotice(i18n.t("machinery.notice.selectContainerForTransition", {
        kind: kind === "action" ? i18n.t("machinery.action") : i18n.t("machinery.automation"),
      }));
      return;
    }
    const input = graphSelection?.kind === "state"
      ? definition.states.find((state) => state.id === graphSelection.id)
      : undefined;
    const id = nextMachineryElementId(kind, definition.transitions);
    const transition: MachineryTransition = {
      id,
      containerId,
      label: kind === "action" ? i18n.t("machinery.newAction") : i18n.t("machinery.newAutomation"),
      kind,
      inputStateIds: input ? [input.id] : [],
      outputStateIds: [],
      position: {
        x: input?.position.x !== undefined ? input.position.x + 210 : 420,
        y: input?.position.y ?? 430,
      },
      ...(kind === "automation"
        ? { automation: { trigger: "object-change" as const } }
        : {}),
    };
    changeDefinition({
      ...definition,
      transitions: [...definition.transitions, transition],
    });
    selectGraphElement({ kind: "transition", id });
  }

  function confirmMining() {
    const result = acceptMachineryMiningOverlay(definition, mining, {
      labelForTransition: (fromState, toState) => i18n.t("machinery.transitionTo", {
        from: miningTitle(fromState),
        to: miningTitle(toState),
      }),
    });
    if (!result.addedStateIds.length && !result.addedTransitionIds.length)
      return setNotice(i18n.t("machinery.notice.noMinedElements"));
    changeDefinition(result.definition);
    setNotice(
      i18n.t("machinery.notice.confirmedElements", {
        count: result.addedStateIds.length + result.addedTransitionIds.length,
      }),
    );
  }

  function excludeMiningElement(elementId: string) {
    const normalized = elementId.trim();
    if (!normalized || definition.mining.excludedElementIds.includes(normalized)) return;
    changeDefinition({
      ...definition,
      mining: {
        ...definition.mining,
        excludedElementIds: [
          ...definition.mining.excludedElementIds,
          normalized,
        ],
      },
    });
    setNotice(i18n.t("machinery.notice.excludedElement", { id: normalized }));
  }

  function deleteSelection() {
    if (!graphSelection) return;
    if (graphSelection.kind === "state")
      changeDefinition({
        ...definition,
        states: definition.states.filter(
          (state) => state.id !== graphSelection.id,
        ),
        transitions: definition.transitions.filter(
          (transition) =>
            !transition.inputStateIds.includes(graphSelection.id) &&
            !transition.outputStateIds.includes(graphSelection.id),
        ),
      });
    else if (graphSelection.kind === "transition")
      changeDefinition({
        ...definition,
        transitions: definition.transitions.filter(
          (transition) => transition.id !== graphSelection.id,
        ),
      });
    else {
      const selected = definition.containers.find(
        (container) => container.id === graphSelection.id,
      );
      if (!selected) return;
      if (!selected.parentContainerId && definition.containers.filter(
        (container) => !container.parentContainerId,
      ).length === 1) {
        setNotice(i18n.t("machinery.notice.rootRequired"));
        return;
      }
      const removedContainerIds = new Set([selected.id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const container of definition.containers) {
          if (
            container.parentContainerId
            && removedContainerIds.has(container.parentContainerId)
            && !removedContainerIds.has(container.id)
          ) {
            removedContainerIds.add(container.id);
            changed = true;
          }
        }
      }
      const removedProcessObjectIds = new Set(
        definition.containers
          .filter((container) => removedContainerIds.has(container.id))
          .map((container) => container.processObjectId),
      );
      const removedStateIds = new Set(
        definition.states
          .filter((state) => removedContainerIds.has(state.containerId))
          .map((state) => state.id),
      );
      changeDefinition({
        ...definition,
        processObjects: definition.processObjects.filter(
          (processObject) => !removedProcessObjectIds.has(processObject.id),
        ),
        containers: definition.containers.filter(
          (container) => !removedContainerIds.has(container.id),
        ),
        states: definition.states.filter(
          (state) => !removedContainerIds.has(state.containerId),
        ),
        transitions: definition.transitions.filter(
          (transition) =>
            !removedContainerIds.has(transition.containerId)
            && !transition.inputStateIds.some((id) => removedStateIds.has(id))
            && !transition.outputStateIds.some((id) => removedStateIds.has(id)),
        ),
        logBindings: definition.logBindings.filter(
          (binding) => !removedProcessObjectIds.has(binding.processObjectId),
        ),
        layout: {
          ...definition.layout,
          focusedContainerId: selected.parentContainerId,
        },
      });
    }
    setGraphSelection(null);
  }

  function activateMode(item: MachineryMode) {
    setPendingRuntimeMode(null);
    setNotice(null);
    if (item === "analyze" || item === "monitor") {
      setGraphFeatures(machineryGraphFeatureStateFromAnalysis(definition.analysis));
    }
    setMode(item);
    if (item === "mine") setGraphSelection(null);
    setToolboxOpen(false);
    setInspectorOpen(false);
    if (item === "analyze" || item === "monitor") {
      setAnalysisPanelOpen(true);
    } else {
      setHighlightedPathStates([]);
    }
  }

  function selectMode(item: MachineryMode) {
    if ((item === "analyze" || item === "monitor") && !rootInputsReady) {
      setPendingRuntimeMode(item);
      openRootInputDrawer();
      setNotice(i18n.t("machinery.rootInputs.missingForMode"));
      return;
    }
    activateMode(item);
  }

  function openRootInputDrawer() {
    setToolboxOpen(false);
    setInspectorOpen(false);
    setRootInputDrawerOpen(true);
  }

  function openDataSetup(containerId: string) {
    setToolboxOpen(false);
    setInspectorOpen(false);
    setDataSetupContainerId(containerId);
  }

  const contextCrumb = useMemo(() => (
    <div className="machinery-context-crumb">
      <span
        aria-label={projectContext?.name ?? i18n.t("section.machinery.label")}
        className="machinery-context-project-mark"
        role="img"
        title={projectContext?.name ?? i18n.t("section.machinery.label")}
      >
        <Icon icon="folder-close" aria-hidden="true" />
      </span>
      <span
        aria-hidden="true"
        className="machinery-context-project-name"
        title={projectContext?.name ?? ""}
      >
        {projectContext?.name ?? i18n.t("section.machinery.label")}
      </span>
      <Icon
        className="machinery-context-separator"
        icon="chevron-right"
        size={12}
        aria-hidden="true"
      />
      <input
        aria-label={i18n.t("machinery.inspector.processName")}
        className="machinery-context-name-input"
        title={definition.name}
        value={definition.name}
        onChange={(event) => changeDefinition({
          ...definition,
          name: event.currentTarget.value,
        })}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </div>
  ), [definition, i18n, projectContext?.name]);

  const provenance = machineryDataClassPresentation(dataClass);
  const contextActions = useMemo(() => (
    <div className="machinery-context-actions">
      <MachineryModeTabs
        activeMode={mode}
        dataConfigured={dataConfigured}
        onSelect={selectMode}
      />
      <span
        aria-hidden="true"
        className="machinery-context-divider machinery-context-divider--after-modes"
      />
      <div className="machinery-context-status-group">
        <Tag
          className="machinery-context-status"
          icon="shield"
          intent={provenance.intent}
          minimal
          title={i18n.t(provenance.labelKey)}
        >
          {i18n.t(provenance.labelKey)}
        </Tag>
        <Tag
          className="machinery-context-status"
          icon={issues.length ? "warning-sign" : "tick-circle"}
          intent={issues.length ? "warning" : "success"}
          minimal
          title={issues.length
            ? i18n.t("machinery.validation.issues", { count: issues.length })
            : i18n.t("machinery.validation.valid")}
        >
          {issues.length
            ? i18n.t("machinery.validation.issues", { count: issues.length })
            : i18n.t("machinery.validation.valid")}
        </Tag>
      </div>
      <span
        aria-hidden="true"
        className="machinery-context-divider machinery-context-divider--before-commands"
      />
      <div className="machinery-context-command-group">
        <Button
          active={rootInputsReady}
          aria-label={i18n.t("machinery.rootInputs.title")}
          className="machinery-context-secondary-action"
          disabled={!projectId || !rootProcessObjects.length}
          icon="filter-list"
          minimal
          onClick={openRootInputDrawer}
          small
          title={i18n.t("machinery.rootInputs.title")}
        >
          {i18n.t("machinery.rootInputs.open")}
        </Button>
        <Button
          className="machinery-context-primary-action"
          icon="floppy-disk"
          intent="primary"
          loading={saving}
          onClick={() => void handleSave()}
          small
        >
          {dirty ? i18n.t("machinery.saveChanges") : i18n.t("machinery.save")}
        </Button>
        <Button
          aria-label={i18n.t("machinery.express.create")}
          className="machinery-context-secondary-action"
          disabled={!resource || Boolean(issues.length) || expressCreating}
          icon="application"
          loading={expressCreating}
          onClick={() => void handleCreateMachineryExpress()}
          small
          title={!resource
            ? i18n.t("machinery.express.requiresSaved")
            : i18n.t("machinery.express.description")}
        >
          {expressCreating
            ? i18n.t("machinery.express.creating")
            : i18n.t("machinery.express.create")}
        </Button>
      </div>
      {mode === "analyze" || mode === "monitor" ? (
        <Button
          active={analysisPanelOpen}
          aria-label={i18n.t(
            analysisPanelOpen ? "machinery.analysis.close" : "machinery.analysis.open",
          )}
          aria-pressed={analysisPanelOpen}
          className="machinery-analysis-panel-toggle"
          icon={mode === "monitor"
            ? MACHINERY_PANEL_ICONS.monitor
            : MACHINERY_PANEL_ICONS.analysis}
          minimal
          onClick={() => setAnalysisPanelOpen((current) => !current)}
          small
          title={i18n.t(
            analysisPanelOpen ? "machinery.analysis.close" : "machinery.analysis.open",
          )}
        />
      ) : null}
      <div
        aria-label={i18n.t("machinery.mobile.panelControls")}
        className={`machinery-responsive-panel-toggles ${(mode === "analyze" || mode === "monitor")
          && analysisPanelOpen
          ? "is-analysis-panel-open"
          : ""}`}
        role="group"
      >
        <Button
          active={toolboxOpen}
          aria-label={i18n.t(
            toolboxOpen
              ? "machinery.mobile.closeNavigation"
              : "machinery.mobile.openNavigation",
          )}
          aria-pressed={toolboxOpen}
          className="machinery-mobile-panel-toggle"
          icon={MACHINERY_PANEL_ICONS.navigation}
          minimal
          onClick={() => {
            setToolboxOpen((current) => !current);
            setInspectorOpen(false);
          }}
          small
          title={i18n.t(
            toolboxOpen
              ? "machinery.mobile.closeNavigation"
              : "machinery.mobile.openNavigation",
          )}
        />
        <Button
          active={inspectorOpen}
          aria-label={i18n.t(
            inspectorOpen
              ? "machinery.mobile.closeDetails"
              : "machinery.mobile.openDetails",
          )}
          aria-pressed={inspectorOpen}
          className="machinery-mobile-panel-toggle"
          icon={MACHINERY_PANEL_ICONS.inspector}
          minimal
          onClick={() => {
            setInspectorOpen((current) => !current);
            setToolboxOpen(false);
          }}
          small
          title={i18n.t(
            inspectorOpen
              ? "machinery.mobile.closeDetails"
              : "machinery.mobile.openDetails",
          )}
        />
      </div>
    </div>
  ), [
    analysisPanelOpen,
    dataClass,
    definition,
    inspectorOpen,
    dirty,
    expressCreating,
    i18n,
    issues.length,
    mode,
    onSelect,
    onNavigate,
    projectId,
    rootProcessObjects.length,
    rootInputsReady,
    resource,
    saving,
    toolboxOpen,
    provenance.intent,
    provenance.labelKey,
  ]);

  useProductContextCrumb(contextCrumb);
  useProductContextActions(contextActions);
  const graphDimensions = machineryGraphDimensions(graphDisplayDefinition);
  const discoveredStateCount = mining.states.filter(
    (item) => item.status === "discovered",
  ).length;
  const discoveredTransitionCount = mining.transitions.filter(
    (item) => item.status === "discovered",
  ).length;
  const hasDiscoveredMiningElements = discoveredStateCount > 0
    || discoveredTransitionCount > 0;

  return (
    <main className="machinery-app">
      {notice ? (
        <MachineryNotice
          autoDismissMs={notice === i18n.t("machinery.notice.saved") ? 4_000 : undefined}
          closeLabel={i18n.t("common.close")}
          intent={notice === i18n.t("machinery.notice.saved") ? "success" : "primary"}
          message={notice}
          onDismiss={dismissNotice}
        />
      ) : null}
      <div
        className={`machinery-workspace ${analysisPanelVisible ? "has-analysis" : ""} ${toolboxOpen ? "is-toolbox-open" : ""} ${inspectorOpen ? "is-inspector-open" : ""}`}
        style={{
          "--machinery-inspector-width": `${inspectorWidth}px`,
        } as CSSProperties}
      >
        <aside className="machinery-toolbox">
          <MachineryToolboxHeading
            closeLabel={i18n.t("machinery.mobile.closeNavigation")}
            label={i18n.t("machinery.navigation")}
            onClose={() => setToolboxOpen(false)}
          />
          <Button
            active={!definition.layout.focusedContainerId}
            alignText="left"
            aria-current={!definition.layout.focusedContainerId ? "page" : undefined}
            className="machinery-toolbox-navigation-action"
            data-machinery-navigation-kind="full-process"
            icon="diagram-tree"
            minimal
            onClick={() => focusContainer()}
            title={i18n.t("machinery.fullProcess")}
          >
            {i18n.t("machinery.fullProcess")}
          </Button>
          {definition.containers.map((container) => (
            <Button
              active={definition.layout.focusedContainerId === container.id}
              alignText="left"
              aria-current={definition.layout.focusedContainerId === container.id ? "page" : undefined}
              className="machinery-toolbox-navigation-action"
              data-machinery-navigation-kind={container.parentContainerId ? "subprocess" : "root-process"}
              icon={container.parentContainerId
                ? MACHINERY_ELEMENT_ICONS.subprocess
                : MACHINERY_ELEMENT_ICONS.rootProcess}
              key={container.id}
              minimal
              onClick={() => focusContainer(container.id)}
              title={container.label}
            >
              {container.label}
            </Button>
          ))}
          {mode === "design" ? (
            <>
              <div className="machinery-toolbox-title">{i18n.t("machinery.data")}</div>
              <Button
                alignText="left"
                disabled={!activeContainerId()}
                icon="database"
                minimal
                onClick={() => {
                  const containerId = activeContainerId();
                  if (containerId) openDataSetup(containerId);
                }}
              >
                {i18n.t("machinery.connectData")}
              </Button>
              <div className="machinery-toolbox-title">{i18n.t("machinery.build")}</div>
              <MachineryToolboxCreateButton
                kind="rootProcess"
                onClick={() => addProcess()}
              >
                {i18n.t("machinery.rootProcess")}
              </MachineryToolboxCreateButton>
              <MachineryToolboxCreateButton
                disabled={!activeContainerId()}
                kind="subprocess"
                onClick={() => addSubprocess()}
              >
                {i18n.t("machinery.subprocess")}
              </MachineryToolboxCreateButton>
              <MachineryToolboxCreateButton
                disabled={!activeContainerId()}
                kind="state"
                onClick={() => addState()}
              >
                {i18n.t("machinery.state")}
              </MachineryToolboxCreateButton>
              <MachineryToolboxCreateButton
                disabled={!activeContainerId()}
                kind="action"
                onClick={() => addTransition("action")}
              >
                {i18n.t("machinery.action")}
              </MachineryToolboxCreateButton>
              <MachineryToolboxCreateButton
                disabled={!activeContainerId()}
                kind="automation"
                onClick={() => addTransition("automation")}
              >
                {i18n.t("machinery.automation")}
              </MachineryToolboxCreateButton>
              <div className="machinery-toolbox-title">{i18n.t("machinery.layout")}</div>
              <div className="machinery-layout-control">
                <span aria-hidden="true" className="machinery-layout-control-icon">
                  <Icon icon="layout-auto" size={14} />
                </span>
                <Switch
                  checked={definition.layout.autoLayout}
                  label={i18n.t("machinery.autoLayout")}
                  onChange={(event) =>
                    changeDefinition({
                      ...definition,
                      layout: {
                        ...definition.layout,
                        autoLayout: event.currentTarget.checked,
                      },
                    })
                  }
                />
              </div>
              {!definition.layout.autoLayout ? (
                <Button
                  alignText="left"
                  icon="layout-auto"
                  minimal
                  onClick={() =>
                    changeDefinition(autoLayoutMachineryDefinition(definition))
                  }
                >
                  {i18n.t("machinery.layoutOnce")}
                </Button>
              ) : null}
            </>
          ) : null}
          {mode === "mine" ? (
            <>
              <div className="machinery-toolbox-title">{i18n.t("machinery.miningResult")}</div>
              <MachineryMiningSummary
                stateCount={discoveredStateCount}
                transitionCount={discoveredTransitionCount}
              />
              <Button
                disabled={runtimeMiningLoading || !hasDiscoveredMiningElements}
                icon="confirm"
                intent={hasDiscoveredMiningElements ? "warning" : "none"}
                onClick={confirmMining}
              >
                {i18n.t("machinery.confirmMinedProcess")}
              </Button>
              <div className="machinery-mining-elements" aria-label={i18n.t("machinery.miningFilters")}>
                <div className="machinery-mining-elements-heading">
                  <span aria-hidden="true" className="machinery-mining-elements-heading-icon">
                    <Icon icon="filter-list" size={14} />
                  </span>
                  <span className="machinery-mining-elements-heading-copy">
                    <strong>{i18n.t("machinery.miningFilters")}</strong>
                    <small>{i18n.t("machinery.miningFiltersHelp")}</small>
                  </span>
                </div>
                <div className="machinery-mining-elements-list">
                  {mining.states
                    .filter((item) => item.status === "discovered")
                    .map((item) => (
                      <div className="machinery-mining-element" key={item.id}>
                        <span>
                          <i className="machinery-mining-element-dot is-state" />
                          <strong>{miningTitle(item.value)}</strong>
                          <small>{i18n.number(item.count)} {i18n.t("machinery.miningOccurrences")}</small>
                        </span>
                        <Button
                          aria-label={i18n.t("machinery.miningExclude", { id: item.value })}
                          icon="cross"
                          minimal
                          onClick={() => excludeMiningElement(item.id)}
                          small
                          title={i18n.t("machinery.miningExclude", { id: item.value })}
                        />
                      </div>
                    ))}
                  {mining.transitions
                    .filter((item) => item.status === "discovered")
                    .map((item) => (
                      <div className="machinery-mining-element" key={item.id}>
                        <span>
                          <i className="machinery-mining-element-dot is-transition" />
                          <strong>{miningTitle(item.fromState)} → {miningTitle(item.toState)}</strong>
                          <small>{i18n.number(item.count)} {i18n.t("machinery.miningOccurrences")}</small>
                        </span>
                        <Button
                          aria-label={i18n.t("machinery.miningExclude", { id: `${item.fromState} → ${item.toState}` })}
                          icon="cross"
                          minimal
                          onClick={() => excludeMiningElement(item.id)}
                          small
                          title={i18n.t("machinery.miningExclude", { id: `${item.fromState} → ${item.toState}` })}
                        />
                      </div>
                    ))}
                  {!mining.states.some((item) => item.status === "discovered")
                  && !mining.transitions.some((item) => item.status === "discovered") ? (
                    <span className="machinery-mining-elements-empty">
                      {i18n.t("machinery.miningNoDiscovered")}
                    </span>
                  ) : null}
                </div>
              </div>
            </>
          ) : null}
          <MachineryLegend />
        </aside>
        <section className="machinery-stage">
          {(mode === "analyze" || mode === "monitor") ? (
            <MachineryGraphFeatureBar
              conformanceAvailable={runtimeAnalysis?.conformance.enabled ?? true}
              conformanceLimit={runtimeAnalysis?.conformance.logObjectLimit}
              onChange={(patch) =>
                setGraphFeatures((current) => ({ ...current, ...patch }))
              }
              value={graphFeatures}
            />
          ) : null}
          {(mode === "analyze" || mode === "monitor") && runtimeAnalysisLoading ? (
            <Callout className="machinery-runtime-callout" icon="cloud-download" intent="primary">
              {i18n.t("machinery.rootInputs.runtimePending")}
            </Callout>
          ) : null}
          {(mode === "analyze" || mode === "monitor") && runtimeExploreLoading ? (
            <Callout className="machinery-runtime-callout machinery-runtime-callout--secondary" icon="timeline-bar-chart" intent="primary">
              {i18n.t("machinery.widget.loadingRuntime")}
            </Callout>
          ) : null}
          {(mode === "analyze" || mode === "monitor") && runtimeAnalysisError ? (
            <Callout className="machinery-runtime-callout" icon="error" intent="warning">
              {runtimeAnalysisError}
            </Callout>
          ) : null}
          {(mode === "analyze" || mode === "monitor") && runtimeExploreError ? (
            <Callout className="machinery-runtime-callout machinery-runtime-callout--secondary" icon="error" intent="warning">
              {runtimeExploreError}
            </Callout>
          ) : null}
          {(mode === "analyze" || mode === "monitor") && dirty ? (
            <Callout className="machinery-runtime-callout" icon="floppy-disk" intent="warning">
              {i18n.t("machinery.rootInputs.runtimeRequiresSaved")}
            </Callout>
          ) : null}
          {mode === "mine" ? (
            <div className="machinery-mode-banner">
              <Icon icon="heat-grid" />
              {i18n.t("machinery.mining.banner", {
                count: runtimeMining
                  ? mining.states.reduce((total, item) => total + item.count, 0)
                  : miningObservationCount,
                source: machineryMiningSourceLabel(i18n, definition.mining.source),
              })}
            </div>
          ) : null}
          {mode === "mine" && runtimeMiningLoading ? (
            <Callout className="machinery-runtime-callout" icon="cloud-download" intent="primary">
              {i18n.t("machinery.mining.runtimePending")}
            </Callout>
          ) : null}
          {mode === "mine" && runtimeMiningError ? (
            <Callout className="machinery-runtime-callout" icon="error" intent="warning">
              {runtimeMiningError}
            </Callout>
          ) : null}
          {loading ? (
            <div className="machinery-loading">
              <Spinner size={28} />
              {i18n.t("machinery.loading")}
            </div>
          ) : (
            <MachineryGraphViewport
              canvasHeight={graphDimensions.height}
              canvasWidth={graphDimensions.width}
              fitContent={!graphDisplayDefinition.containers.length || !graphDisplayDefinition.states.length}
              fitOnMount={Boolean(graphDisplayDefinition.containers.length && graphDisplayDefinition.states.length)}
              fitOnMountMinimumZoom={0.85}
              renderGraph={(zoom) => (
                <MachineryGraphCanvas
                  definition={graphDisplayDefinition}
                  deviationMining={deviationMining}
                  events={mode === "analyze" || mode === "monitor"
                    ? analysisPopulation.metricEvents
                    : logEvents}
                  highlightedPathStates={highlightedPathStates}
                  mining={mode === "analyze" || mode === "monitor"
                    ? analysisMining
                    : mining}
                  mode={mode}
                  zoom={zoom}
                  onAddRootProcess={() => addProcess()}
                  onAddStateToContainer={addState}
                  onAddSubprocessToContainer={addSubprocess}
                  onAddTransitionToContainer={(containerId, kind) =>
                    addTransition(kind, containerId)
                  }
                  onConfigureContainer={(containerId) =>
                    selectGraphElement({ kind: "container", id: containerId })
                  }
                  onFocusContainer={focusContainer}
                  onMoveContainer={(containerId, delta) => {
                    const manualDefinition = manualLayoutMachineryDefinition(definition);
                    changeDefinition(translateMachineryContainer(
                      manualDefinition,
                      containerId,
                      delta,
                    ));
                  }}
                  processObservations={analysisPopulation.metricProcessObservations}
                  runtimeAnalysis={runtimeAnalysis ?? undefined}
                  selection={graphSelection}
                  showMetricCards={machineryShowsMetricCards(zoom)}
                  onMoveState={(stateId, position) => {
                    const manualDefinition = manualLayoutMachineryDefinition(definition);
                    changeDefinition({
                      ...manualDefinition,
                      states: manualDefinition.states.map((state) =>
                        state.id === stateId ? { ...state, position } : state,
                      ),
                    });
                  }}
                  onMoveTransition={(transitionId, position) => {
                    const manualDefinition = manualLayoutMachineryDefinition(definition);
                    changeDefinition({
                      ...manualDefinition,
                      transitions: manualDefinition.transitions.map((transition) =>
                        transition.id === transitionId
                          ? { ...transition, position }
                          : transition,
                      ),
                    });
                  }}
                  onSelect={selectGraphElement}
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
          )}
          {mode === "analyze" || mode === "monitor" ? (
            <MachineryMetricViewSelector
              activeViewId={definition.analysis.activeMetricViewId}
              onSelect={(viewId) =>
                setDefinition((current) => ({
                  ...current,
                  analysis: {
                    ...current.analysis,
                    activeMetricViewId: viewId,
                  },
                }))
              }
              views={definition.analysis.metricViews}
            />
          ) : null}
        </section>
        {analysisPanelVisible ? (
          <MachineryAnalysisPanel
            conformance={runtimeExplore?.conformingCount !== undefined && runtimeExplore.deviatingCount !== undefined
              ? {
                  conforming: runtimeExplore.conformingCount,
                  deviating: runtimeExplore.deviatingCount,
                  deviatingProcessIds: [],
                  unknown: runtimeExplore.unknownCount ?? 0,
                }
              : analysisPopulation.conformance}
            definition={graphDisplayDefinition}
            events={analysisPopulation.visibleEvents}
            monitorSummary={mode === "monitor" ? runtimeMonitor : null}
            onClose={() => {
              setAnalysisPanelOpen(false);
              setHighlightedPathStates([]);
            }}
            onClearGraphSelection={() => setGraphSelection(null)}
            onHoverPath={setHighlightedPathStates}
            outputBaselineProcessIds={analysisPopulation.outputBaselineProcessIds}
            processObservations={analysisPopulation.visibleProcessObservations}
            runtimeExplore={runtimeExplore}
            selection={graphSelection}
          />
        ) : null}
        <MachineryInspectorResizeHandle
          label={i18n.t("machinery.inspector.resize")}
          maximumWidth={inspectorMaximumWidth}
          minimumWidth={Math.min(
            MACHINERY_INSPECTOR_MINIMUM_WIDTH,
            inspectorMaximumWidth,
          )}
          onResize={setInspectorWidth}
          onReset={() => setInspectorWidth(clampMachineryInspectorWidth(
            MACHINERY_INSPECTOR_DEFAULT_WIDTH,
            inspectorMaximumWidth,
          ))}
          width={inspectorWidth}
        />
        <MachineryInspector
          definition={definition}
          issueCount={issues.length}
          mode={mode}
          projectMetadata={projectMetadata}
          selection={graphSelection}
          onChange={changeDefinition}
          onClose={() => setInspectorOpen(false)}
          onDelete={deleteSelection}
          onOpenDataSetup={openDataSetup}
        />
      </div>
      <MachineryRootInputDrawer
        error={rootObjectSetsError}
        isOpen={rootInputDrawerOpen}
        loading={rootObjectSetsLoading}
        objectSets={rootObjectSets}
        processObjects={rootProcessObjects}
        value={rootObjectSetIds}
        onApply={(next) => {
          setRootObjectSetIds(next);
          setDirty(true);
          setNotice(null);
          setRuntimeAnalysis(null);
          setRuntimeDeviationAnalysis(null);
          setRuntimeAnalysisError(null);
          setRuntimeExplore(null);
          setRuntimeExploreError(null);
          const nextInputsReady = rootProcessObjects.length > 0
            && rootProcessObjects.every((processObject) => Boolean(next[processObject.id]?.trim()));
          if (pendingRuntimeMode && nextInputsReady) {
            activateMode(pendingRuntimeMode);
          }
        }}
        onClose={() => {
          setRootInputDrawerOpen(false);
          setPendingRuntimeMode(null);
        }}
      />
      <MachineryDataSetupDialog
        containerId={dataSetupContainerId}
        definition={definition}
        isOpen={Boolean(dataSetupContainerId)}
        projectId={projectId}
        projectMetadata={projectMetadata}
        onApply={changeDefinition}
        onClose={() => setDataSetupContainerId(null)}
      />
    </main>
  );
}

function clampMachineryInspectorWidth(value: number, maximumWidth: number): number {
  return Math.max(
    Math.min(MACHINERY_INSPECTOR_MINIMUM_WIDTH, maximumWidth),
    Math.min(maximumWidth, value),
  );
}

function machineryMiningSourceLabel(
  i18n: I18nApi,
  source: MachineryProcessDefinition["mining"]["source"],
): string {
  return i18n.t(`machinery.mining.source.${source}` as
    | "machinery.mining.source.process"
    | "machinery.mining.source.log"
    | "machinery.mining.source.both");
}
function message(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function miningTitle(value: string): string {
  return value
    .split(/[_-]/u)
    .map((part) => (part ? `${part[0]!.toUpperCase()}${part.slice(1)}` : ""))
    .join(" ");
}

function machineryEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (
    target.isContentEditable
    || target.closest("input, textarea, select, [contenteditable='true']") !== null
  );
}
