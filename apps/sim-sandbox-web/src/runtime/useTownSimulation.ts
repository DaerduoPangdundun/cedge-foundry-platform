import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";

import { createDraftTownSnapshot } from "./draftTownScenario";
import {
  advanceTownSimulationRun,
  bootstrapTownSimulationRun,
  fetchSimulationCapabilitiesSnapshot,
  fetchTownResidentDetailSnapshot,
  fetchTownStatusLedgerSnapshot,
  fetchSimulationWorkerEvidenceSnapshot,
  fetchTownDraftPreviewSnapshot,
  previewSimulationRunTick,
  requestTownBackgroundAdvance,
  type SimulationLedgerSnapshot,
  type TownResidentDetailSnapshot,
  type TownDraftPreviewSnapshot,
  type TownWorldSnapshot,
  type SimulationWorkerEvidenceSnapshot
} from "./simulationApiClient";
import { mapSimulationLedgerToTownSnapshot } from "./simulationApiTownAdapter";
import { resolveSimulationSandboxConfig, type SimulationSandboxConfig } from "./simulationSandboxConfig";
import { summarizeTownActionImpact } from "./townActionImpact";
import { completeTownBranchDecisionTraceSignalBatch, completeTownBranchDecisionTraceSignals, prependTownBranchHistory, repairTownBranchCommandTrace, reviewTownBranchCommandProvenance } from "./townBranchHistory";
import { projectTownLocalTick } from "./townLocalProjection";
import { listTownManualActions, previewTownManualAction } from "./townManualAction";
import { buildTownBoostServicesRequest, buildTownBufferInventoryRequest, buildTownCancelPolicyEffectsRequest, buildTownResidentReliefRequest, targetObjectIdsFromTickRequest } from "./townPolicyIntent";
import { previewTownRecommendation } from "./townRecommendationPreview";
import type { TownDecisionTraceCompletionOptions } from "./townDecisionTraceSummary";
import type { TownManualAction, TownManualActionId } from "./townManualAction";
import type {
  TownActionImpact,
  TownBranchHistoryEntry,
  TownDecisionSignal,
  TownDecisionTrace,
  TownRecommendation,
  TownRecommendationPreview,
  TownSimulationSnapshot
} from "./townSimulationTypes";
import type { SimulationTickAdvanceRequest, SimulationTickAuthority, SimulationTickPreviewResponse } from "#shared/simulation";
import type { SimulationTownSnapshotReadiness } from "#shared/simulation";
import type { SimulationCapabilitiesResponse } from "#shared/simulation";

export interface TownSimulationConnection {
  readonly mode: "api" | "draft" | "error";
  readonly label: string;
  readonly detail?: string;
  readonly runId?: string;
}

export interface TownSimulationRuntime {
  readonly snapshot: TownSimulationSnapshot;
  readonly connection: TownSimulationConnection;
  readonly capabilities?: SimulationCapabilitiesResponse;
  readonly draftPreview?: TownDraftPreviewSnapshot;
  readonly townSnapshotReadiness?: SimulationTownSnapshotReadiness;
  readonly townWorld?: TownWorldSnapshot;
  readonly selectedResidentDetail?: TownResidentDetailSnapshot;
  readonly workerEvidence?: SimulationWorkerEvidenceSnapshot;
  readonly advanceTownRun: () => Promise<void>;
  readonly bootstrapTownRun: () => Promise<void>;
  readonly boostTownServices: () => Promise<void>;
  readonly bufferTownInventory: () => Promise<void>;
  readonly executeManualAction: (action: TownManualAction, decisionTrace?: TownDecisionTrace) => Promise<void>;
  readonly executeRecommendation: (recommendation: TownRecommendation, decisionTrace?: TownDecisionTrace) => Promise<void>;
  readonly queueTownBackgroundAdvance: () => Promise<void>;
  readonly loadTownResidentDetail: (residentId: string) => Promise<void>;
  readonly completeTownDecisionTraceSignalBatch: (historyIds: readonly string[], availableSignals: readonly TownDecisionSignal[], options?: TownDecisionTraceCompletionOptions) => void;
  readonly completeTownDecisionTraceSignals: (historyId: string, availableSignals: readonly TownDecisionSignal[], options?: TownDecisionTraceCompletionOptions) => void;
  readonly repairTownCommandTrace: (historyId: string) => void;
  readonly reviewTownCommandProvenance: (historyId: string) => void;
  readonly isAdvancing: boolean;
  readonly isBootstrapping: boolean;
  readonly isQueueingBackgroundAdvance: boolean;
  readonly branchHistory: readonly TownBranchHistoryEntry[];
  readonly lastActionImpact?: TownActionImpact;
  readonly manualActionPreviews: Readonly<Partial<Record<TownManualActionId, TownRecommendationPreview>>>;
  readonly recommendationPreviews: Readonly<Record<string, TownRecommendationPreview>>;
}

export function useTownSimulation(): TownSimulationRuntime {
  const config = useRef<SimulationSandboxConfig>(resolveBrowserConfig());
  const startedAt = useRef(performance.now());
  const lastPublishedAt = useRef(0);
  const latestLedger = useRef<SimulationLedgerSnapshot | null>(null);
  const localSnapshot = useRef<TownSimulationSnapshot | null>(null);
  const capabilityRef = useRef<SimulationCapabilitiesResponse | null>(null);
  const [snapshot, setSnapshot] = useState(() => createDraftTownSnapshot(0));
  const [connection, setConnection] = useState<TownSimulationConnection>(() => initialConnection(config.current));
  const [capabilities, setCapabilities] = useState<SimulationCapabilitiesResponse | undefined>();
  const [draftPreview, setDraftPreview] = useState<TownDraftPreviewSnapshot | undefined>();
  const [townSnapshotReadiness, setTownSnapshotReadiness] = useState<SimulationTownSnapshotReadiness | undefined>();
  const [townWorld, setTownWorld] = useState<TownWorldSnapshot | undefined>();
  const [selectedResidentDetail, setSelectedResidentDetail] = useState<TownResidentDetailSnapshot | undefined>();
  const [workerEvidence, setWorkerEvidence] = useState<SimulationWorkerEvidenceSnapshot | undefined>();
  const [isAdvancing, setIsAdvancing] = useState(false);
  const [isBootstrapping, setIsBootstrapping] = useState(false);
  const [isQueueingBackgroundAdvance, setIsQueueingBackgroundAdvance] = useState(false);
  const [branchHistory, setBranchHistory] = useState<readonly TownBranchHistoryEntry[]>([]);
  const [lastActionImpact, setLastActionImpact] = useState<TownActionImpact | undefined>();
  const [manualActionPreviews, setManualActionPreviews] = useState<Readonly<Partial<Record<TownManualActionId, TownRecommendationPreview>>>>({});
  const [recommendationPreviews, setRecommendationPreviews] = useState<Readonly<Record<string, TownRecommendationPreview>>>({});

  useEffect(() => {
    let animationFrame = 0;

    const publish = (now: number) => {
      if (now - lastPublishedAt.current > 1000) {
        const elapsedSeconds = (now - startedAt.current) / 1000;
        setSnapshot(runtimeSnapshot(elapsedSeconds, latestLedger.current, connection, localSnapshot.current));
        lastPublishedAt.current = now;
      }
      animationFrame = requestAnimationFrame(publish);
    };

    animationFrame = requestAnimationFrame(publish);
    return () => cancelAnimationFrame(animationFrame);
  }, [connection]);

  useEffect(() => {
    const controller = new AbortController();
    let timeoutId = 0;
    let disposed = false;

    const poll = async () => {
      if (!config.current.runId) return;
      try {
        const ledger = await fetchTownStatusLedgerSnapshot(config.current, controller.signal);
        const [capabilitySnapshot, evidence] = await Promise.all([
          fetchCapabilities(config.current, controller.signal),
          fetchWorkerEvidence(config.current, ledger, controller.signal)
        ]);
        if (disposed) return;
        latestLedger.current = ledger;
        setTownSnapshotReadiness(ledger.townSnapshot?.readiness);
        setTownWorld(townWorldSnapshotFromLedger(ledger));
        setDraftPreview(undefined);
        const nextCapabilities = rememberCapabilities(capabilityRef, capabilitySnapshot, setCapabilities);
        setWorkerEvidence(evidence);
        setConnection({
          mode: "api",
          label: "Simulation API",
          detail: simulationLedgerConnectionDetail(ledger, undefined, nextCapabilities),
          runId: ledger.run.run.runId
        });
      } catch (error) {
        if (disposed || controller.signal.aborted) return;
        setConnection({
          mode: "error",
          label: "Draft fallback",
          detail: error instanceof Error ? error.message : String(error),
          runId: config.current.runId
        });
        setTownWorld(undefined);
      } finally {
        if (!disposed) {
          timeoutId = window.setTimeout(poll, config.current.pollIntervalMs);
        }
      }
    };

    void poll();

    return () => {
      disposed = true;
      controller.abort();
      window.clearTimeout(timeoutId);
    };
  }, []);

  useEffect(() => {
    if (config.current.runId || !config.current.savedObjectSetId) return;
    const controller = new AbortController();
    let disposed = false;

    void fetchTownDraftPreviewSnapshot(config.current, controller.signal)
      .then((preview) => {
        if (disposed) return;
        setDraftPreview(preview);
        setTownWorld(undefined);
        setSelectedResidentDetail(undefined);
        setConnection({
          mode: "draft",
          label: "Draft preview",
          detail: townDraftPreviewConnectionDetail(preview)
        });
      })
      .catch((error) => {
        if (disposed || controller.signal.aborted) return;
        setDraftPreview(undefined);
        setTownWorld(undefined);
        setSelectedResidentDetail(undefined);
        setConnection({
          mode: "error",
          label: "Draft preview failed",
          detail: error instanceof Error ? error.message : String(error)
        });
      });

    return () => {
      disposed = true;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (connection.mode !== "api" || !config.current.runId || snapshot.recommendations.length === 0) {
      setRecommendationPreviews({});
      return;
    }
    const controller = new AbortController();
    const baseSnapshot = snapshot;

    void Promise.all(snapshot.recommendations.map(async (recommendation) => {
      const preview = await previewSimulationRunTick(
        config.current,
        controller.signal,
        tickRequestForRecommendation(recommendation)
      );
      const previewSnapshot = mapSimulationLedgerToTownSnapshot(
        previewLedgerSnapshot(preview),
        (performance.now() - startedAt.current) / 1000
      );
      const impact = summarizeTownActionImpact(baseSnapshot, previewSnapshot, recommendation.title, {
        backendResidentCareEffectiveness: previewSnapshot.residentCareEffectiveness
      });
      return [recommendation.id, dryRunRecommendationPreview(baseSnapshot, recommendation, impact, preview.authority)] as const;
    })).then((entries) => {
      if (!controller.signal.aborted) {
        setRecommendationPreviews(Object.fromEntries(entries));
      }
    }).catch(() => {
      if (!controller.signal.aborted) {
        setRecommendationPreviews({});
      }
    });

    return () => controller.abort();
  }, [connection.mode, snapshot.id, snapshot.tick, snapshot.recommendations]);

  useEffect(() => {
    if (connection.mode !== "api" || !config.current.runId) {
      const actions = listTownManualActions(snapshot).filter((action) => action.request.intents?.length);
      setManualActionPreviews(Object.fromEntries(actions.map((action) => {
        const previewSnapshot = projectTownLocalTick(snapshot, action.request);
        const impact = summarizeTownActionImpact(snapshot, previewSnapshot, action.label);
        return [action.id, previewTownManualAction(action, impact, "client_projection")] as const;
      })));
      return;
    }
    const actions = listTownManualActions(snapshot).filter((action) => action.request.intents?.length);
    if (!actions.length) {
      setManualActionPreviews({});
      return;
    }

    const controller = new AbortController();
    const baseSnapshot = snapshot;

    void Promise.all(actions.map(async (action) => {
      const preview = await previewSimulationRunTick(config.current, controller.signal, action.request);
      const previewSnapshot = mapSimulationLedgerToTownSnapshot(
        previewLedgerSnapshot(preview),
        (performance.now() - startedAt.current) / 1000
      );
      const impact = summarizeTownActionImpact(baseSnapshot, previewSnapshot, action.label, {
        backendResidentCareEffectiveness: previewSnapshot.residentCareEffectiveness
      });
      return [action.id, previewTownManualAction(action, impact, preview.authority)] as const;
    })).then((entries) => {
      if (!controller.signal.aborted) {
        setManualActionPreviews(Object.fromEntries(entries));
      }
    }).catch(() => {
      if (!controller.signal.aborted) {
        setManualActionPreviews({});
      }
    });

    return () => controller.abort();
  }, [connection.mode, snapshot.id, snapshot.tick]);

  const bootstrapTownRun = async () => {
    if (isBootstrapping) return;
    const localReadinessBlock = townDraftBootstrapBlockDetail(draftPreview, config.current.requireReady === true);
    if (localReadinessBlock) {
      setConnection({
        mode: "error",
        label: "Bootstrap blocked",
        detail: localReadinessBlock,
        runId: config.current.runId
      });
      return;
    }
    const controller = new AbortController();
    setIsBootstrapping(true);
    setConnection({
      mode: "draft",
      label: "Bootstrapping",
      detail: "正在创建小镇模拟账本",
      runId: config.current.runId
    });
    try {
      const bootstrap = await bootstrapTownSimulationRun(config.current, controller.signal);
      config.current = {
        ...config.current,
        runId: bootstrap.run.run.runId
      };
      const ledger: SimulationLedgerSnapshot = {
        run: bootstrap.townSnapshot.run,
        state: bootstrap.townSnapshot.townStatus.state,
        metrics: bootstrap.townSnapshot.townStatus.metrics,
        events: bootstrap.townSnapshot.townStatus.events,
        proposalEvidence: bootstrap.townSnapshot.townStatus.proposalEvidence,
        townResidents: bootstrap.townSnapshot.townResidents,
        townSnapshot: bootstrap.townSnapshot,
        townStatus: bootstrap.townSnapshot.townStatus,
        townWorld: bootstrap.townWorld,
        loadedAt: bootstrap.townStatus.generatedAt
      };
      const [capabilitySnapshot, evidence] = await Promise.all([
        fetchCapabilities(config.current, controller.signal),
        fetchWorkerEvidence(config.current, ledger, controller.signal)
      ]);
      latestLedger.current = ledger;
      setTownSnapshotReadiness(ledger.townSnapshot?.readiness);
      setTownWorld(townWorldSnapshotFromLedger(ledger));
      setSelectedResidentDetail(undefined);
      const nextCapabilities = rememberCapabilities(capabilityRef, capabilitySnapshot, setCapabilities);
      setWorkerEvidence(evidence);
      setDraftPreview(undefined);
      localSnapshot.current = null;
      setConnection({
        mode: "api",
        label: "Simulation API",
        detail: simulationLedgerConnectionDetail(ledger, undefined, nextCapabilities),
        runId: ledger.run.run.runId
      });
      updateUrlRunId(ledger.run.run.runId);
    } catch (error) {
      setConnection({
        mode: "error",
        label: "Bootstrap fallback",
        detail: error instanceof Error ? error.message : String(error),
        runId: config.current.runId
      });
    } finally {
      setIsBootstrapping(false);
    }
  };

  const advanceTownRun = async () => {
    await advanceTownRunWithPolicy();
  };

  const queueTownBackgroundAdvance = async () => {
    if (isQueueingBackgroundAdvance || !config.current.runId) return;
    const controller = new AbortController();
    setIsQueueingBackgroundAdvance(true);
    setConnection({
      mode: "api",
      label: "Queueing",
      detail: `run ${config.current.runId}`,
      runId: config.current.runId
    });
    try {
      const queued = await requestTownBackgroundAdvance(config.current, controller.signal);
      const ledger: SimulationLedgerSnapshot = {
        run: queued.townSnapshot.run,
        state: queued.townSnapshot.townStatus.state,
        metrics: queued.townSnapshot.townStatus.metrics,
        events: queued.townSnapshot.townStatus.events,
        proposalEvidence: queued.townSnapshot.townStatus.proposalEvidence,
        townResidents: queued.townSnapshot.townResidents,
        townSnapshot: queued.townSnapshot,
        townStatus: queued.townSnapshot.townStatus,
        townWorld: queued.townWorld,
        loadedAt: queued.townStatus.generatedAt
      };
      const [capabilitySnapshot, evidence] = await Promise.all([
        fetchCapabilities(config.current, controller.signal),
        fetchWorkerEvidence(config.current, ledger, controller.signal)
      ]);
      const ledgerWithWorld = ledger;
      latestLedger.current = ledgerWithWorld;
      setTownSnapshotReadiness(ledgerWithWorld.townSnapshot?.readiness);
      setTownWorld(townWorldSnapshotFromLedger(ledgerWithWorld));
      const nextCapabilities = rememberCapabilities(capabilityRef, capabilitySnapshot, setCapabilities);
      setWorkerEvidence(evidence);
      setConnection({
        mode: "api",
        label: queued.job.created ? "Worker queued" : "Worker already queued",
        detail: `${simulationLedgerConnectionDetail(ledgerWithWorld, undefined, nextCapabilities)} / job:${queued.job.job.status}`,
        runId: queued.townStatus.run.run.runId
      });
    } catch (error) {
      setConnection({
        mode: "error",
        label: "Queue fallback",
        detail: error instanceof Error ? error.message : String(error),
        runId: config.current.runId
      });
    } finally {
      setIsQueueingBackgroundAdvance(false);
    }
  };

  const boostTownServices = async () => {
    await advanceTownRunWithPolicy("boost_services", "Boost services");
  };

  const bufferTownInventory = async () => {
    await advanceTownRunWithPolicy("buffer_inventory", "Buffer inventory");
  };

  const executeManualAction = async (action: TownManualAction, decisionTrace?: TownDecisionTrace) => {
    await advanceTownRunWithRequest(action.request, {
      actionEvidenceEventId: firstIntentEvidenceEventId(action.request),
      actionEvidenceSource: firstIntentEvidenceSource(action.request),
      actionParameters: firstIntentParameters(action.request),
      actionTypeId: firstIntentActionTypeId(action.request),
      decisionTrace,
      preview: manualActionPreviews[action.id],
      residentDossierReviewResidentIds: action.id === "resident_dossier_review" ? residentIdsFromTickRequest(action.request) : undefined,
      targetObjectIds: targetObjectIdsFromTickRequest(action.request),
      title: action.label
    });
  };

  const executeRecommendation = async (recommendation: TownRecommendation, decisionTrace?: TownDecisionTrace) => {
    await advanceTownRunWithRequest(tickRequestForRecommendation(recommendation), {
      decisionTrace,
      preview: recommendationPreviews[recommendation.id],
      recommendation,
      title: recommendation.title
    });
  };

  const completeTownDecisionTraceSignals = (historyId: string, availableSignals: readonly TownDecisionSignal[], options?: TownDecisionTraceCompletionOptions) => {
    setBranchHistory((history) => completeTownBranchDecisionTraceSignals(history, historyId, availableSignals, options));
  };

  const completeTownDecisionTraceSignalBatch = (historyIds: readonly string[], availableSignals: readonly TownDecisionSignal[], options?: TownDecisionTraceCompletionOptions) => {
    setBranchHistory((history) => completeTownBranchDecisionTraceSignalBatch(history, historyIds, availableSignals, options));
  };

  const repairTownCommandTrace = (historyId: string) => {
    setBranchHistory((history) => repairTownBranchCommandTrace(history, historyId));
  };

  const reviewTownCommandProvenance = (historyId: string) => {
    setBranchHistory((history) => reviewTownBranchCommandProvenance(history, historyId));
  };

  const advanceTownRunWithPolicy = async (policy?: TownManualActionId, actionTitle?: string) => {
    const request = tickRequestForPolicy(snapshot, policy);
    await advanceTownRunWithRequest(
      request,
      actionTitle ? {
        actionEvidenceEventId: firstIntentEvidenceEventId(request),
        actionEvidenceSource: firstIntentEvidenceSource(request),
        actionParameters: firstIntentParameters(request),
        actionTypeId: firstIntentActionTypeId(request),
        title: actionTitle,
        targetObjectIds: targetObjectIdsFromTickRequest(request)
      } : undefined
    );
  };

  const advanceTownRunWithRequest = async (
    request = {},
    action?: {
      readonly preview?: TownRecommendationPreview;
      readonly actionEvidenceEventId?: string;
      readonly actionEvidenceSource?: TownRecommendation["evidenceSource"];
      readonly actionParameters?: Record<string, unknown>;
      readonly actionTypeId?: string;
      readonly decisionTrace?: TownDecisionTrace;
      readonly recommendation?: TownRecommendation;
      readonly residentDossierReviewResidentIds?: readonly string[];
      readonly targetObjectIds?: readonly string[];
      readonly title: string;
    }
  ) => {
    if (isAdvancing || isBootstrapping) return;
    const previousSnapshot = snapshot;
    if (!config.current.runId) {
      const nextSnapshot = projectTownLocalTick(previousSnapshot, request);
      const impact = action ? summarizeTownActionImpact(previousSnapshot, nextSnapshot, action.title, {
        dossierReviewResidentIds: action.residentDossierReviewResidentIds
      }) : undefined;
      localSnapshot.current = nextSnapshot;
      setSnapshot(nextSnapshot);
      if (impact && action) {
        setLastActionImpact(impact);
        setBranchHistory((history) => prependTownBranchHistory(history, {
          impact,
          actionParameters: action.actionParameters,
          actionEvidenceEventId: action.actionEvidenceEventId,
          actionEvidenceSource: action.actionEvidenceSource,
          actionTypeId: action.actionTypeId,
          commitAuthority: "client_projection",
          decisionTrace: action.decisionTrace,
          preview: action.preview,
          recommendation: action.recommendation,
          targetObjectIds: action.targetObjectIds
        }));
      }
      setConnection({
        mode: "draft",
        label: "Draft projection",
        detail: nextSnapshot.source.detail
      });
      return;
    }
    const controller = new AbortController();
    setIsAdvancing(true);
    setConnection({
      mode: "api",
      label: "Advancing",
      detail: `run ${config.current.runId}`,
      runId: config.current.runId
    });
    try {
      const advance = await advanceTownSimulationRun(config.current, controller.signal, request);
      const tick = advance.tick;
      const ledger: SimulationLedgerSnapshot = {
        run: advance.townSnapshot.run,
        state: advance.townSnapshot.townStatus.state,
        metrics: advance.townSnapshot.townStatus.metrics,
        events: advance.townSnapshot.townStatus.events,
        proposalEvidence: advance.townSnapshot.townStatus.proposalEvidence,
        townResidents: advance.townSnapshot.townResidents,
        townSnapshot: advance.townSnapshot,
        townStatus: advance.townSnapshot.townStatus,
        townWorld: advance.townWorld,
        loadedAt: advance.townStatus.generatedAt
      };
      const [capabilitySnapshot, evidence] = await Promise.all([
        fetchCapabilities(config.current, controller.signal),
        fetchWorkerEvidence(config.current, ledger, controller.signal)
      ]);
      const ledgerWithWorld = ledger;
      latestLedger.current = ledgerWithWorld;
      setTownSnapshotReadiness(ledgerWithWorld.townSnapshot?.readiness);
      setTownWorld(townWorldSnapshotFromLedger(ledgerWithWorld));
      const nextCapabilities = rememberCapabilities(capabilityRef, capabilitySnapshot, setCapabilities);
      setWorkerEvidence(evidence);
      if (action) {
        const nextSnapshot = mapSimulationLedgerToTownSnapshot(ledgerWithWorld, (performance.now() - startedAt.current) / 1000);
        const impact = summarizeTownActionImpact(previousSnapshot, nextSnapshot, action.title, {
          backendResidentCareEffectiveness: nextSnapshot.residentCareEffectiveness,
          dossierReviewResidentIds: action.residentDossierReviewResidentIds
        });
        setLastActionImpact(impact);
        setBranchHistory((history) => prependTownBranchHistory(history, {
          impact,
          actionParameters: action.actionParameters,
          actionEvidenceEventId: action.actionEvidenceEventId,
          actionEvidenceSource: action.actionEvidenceSource,
          actionTypeId: action.actionTypeId,
          commitAuthority: tick.authority,
          decisionTrace: action.decisionTrace,
          preview: action.preview,
          recommendation: action.recommendation,
          targetObjectIds: action.targetObjectIds
        }));
      }
      setConnection({
        mode: "api",
        label: "Simulation API",
        detail: simulationLedgerConnectionDetail(ledgerWithWorld, tick.authority, nextCapabilities),
        runId: ledgerWithWorld.run.run.runId
      });
    } catch (error) {
      setConnection({
        mode: "error",
        label: "Advance fallback",
        detail: error instanceof Error ? error.message : String(error),
        runId: config.current.runId
      });
    } finally {
      setIsAdvancing(false);
    }
  };

  const loadTownResidentDetail = useCallback(async (residentId: string) => {
    if (!config.current.runId || !residentId.trim()) {
      setSelectedResidentDetail(undefined);
      return;
    }
    const controller = new AbortController();
    try {
      setSelectedResidentDetail(await fetchTownResidentDetailSnapshot(config.current, residentId, controller.signal));
    } catch {
      if (!controller.signal.aborted) {
        setSelectedResidentDetail(undefined);
      }
    }
  }, []);

  return {
    snapshot,
    connection,
    capabilities,
    draftPreview,
    townSnapshotReadiness,
    townWorld,
    selectedResidentDetail,
    workerEvidence,
    advanceTownRun,
    bootstrapTownRun,
    boostTownServices,
    bufferTownInventory,
    executeManualAction,
    executeRecommendation,
    queueTownBackgroundAdvance,
    loadTownResidentDetail,
    completeTownDecisionTraceSignalBatch,
    completeTownDecisionTraceSignals,
    repairTownCommandTrace,
    reviewTownCommandProvenance,
    isAdvancing,
    isBootstrapping,
    isQueueingBackgroundAdvance,
    branchHistory,
    lastActionImpact,
    manualActionPreviews,
    recommendationPreviews
  };
}

function rememberCapabilities(
  ref: MutableRefObject<SimulationCapabilitiesResponse | null>,
  next: SimulationCapabilitiesResponse | undefined,
  setCapabilities: (capabilities: SimulationCapabilitiesResponse) => void
): SimulationCapabilitiesResponse | null {
  if (!next) return ref.current;
  ref.current = next;
  setCapabilities(next);
  return next;
}

async function fetchWorkerEvidence(
  config: SimulationSandboxConfig,
  ledger: SimulationLedgerSnapshot,
  signal: AbortSignal
): Promise<SimulationWorkerEvidenceSnapshot | undefined> {
  const tickIndex = ledger.run.run.ledger?.lastCommittedTick ?? ledger.run.run.currentTick;
  try {
    return await fetchSimulationWorkerEvidenceSnapshot(config, signal, {
      jobsLimit: 20,
      tickIndex,
      tickResultsLimit: 20
    });
  } catch {
    return latestEmptyWorkerEvidence(config, ledger);
  }
}

async function fetchCapabilities(
  config: SimulationSandboxConfig,
  signal: AbortSignal
): Promise<SimulationCapabilitiesResponse | undefined> {
  try {
    return (await fetchSimulationCapabilitiesSnapshot(config, signal)).capabilities;
  } catch {
    return undefined;
  }
}

function townWorldSnapshotFromLedger(ledger: SimulationLedgerSnapshot): TownWorldSnapshot | undefined {
  return ledger.townWorld
    ? {
      loadedAt: ledger.loadedAt,
      world: ledger.townWorld
    }
    : undefined;
}

function latestEmptyWorkerEvidence(
  config: SimulationSandboxConfig,
  ledger: SimulationLedgerSnapshot
): SimulationWorkerEvidenceSnapshot | undefined {
  if (!config.runId) return undefined;
  return {
    jobs: {
      jobs: [],
      kind: "simulation_worker_jobs",
      limit: 0,
      runId: config.runId
    },
    loadedAt: new Date().toISOString(),
    tickResults: {
      kind: "simulation_worker_results",
      limit: 0,
      results: [],
      runId: config.runId,
      tickIndex: ledger.run.run.ledger?.lastCommittedTick ?? ledger.run.run.currentTick
    }
  };
}

function firstIntentActionTypeId(request: SimulationTickAdvanceRequest): string | undefined {
  return request.intents?.[0]?.actionTypeId;
}

function firstIntentEvidenceEventId(request: SimulationTickAdvanceRequest): string | undefined {
  return request.intents?.[0]?.evidenceEventId;
}

function firstIntentEvidenceSource(request: SimulationTickAdvanceRequest): TownRecommendation["evidenceSource"] | undefined {
  const source = request.intents?.[0]?.evidenceSource;
  return source === "policy_event" || source === "proposal_evidence" ? source : undefined;
}

function firstIntentParameters(request: SimulationTickAdvanceRequest): Record<string, unknown> | undefined {
  return request.intents?.[0]?.parameters;
}

function residentIdsFromTickRequest(request: SimulationTickAdvanceRequest): readonly string[] {
  const residentIds = request.intents?.flatMap((intent) => {
    const value = intent.parameters?.residentIds;
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  }) ?? [];
  return [...new Set(residentIds)];
}

export function tickRequestForRecommendation(recommendation: TownRecommendation): SimulationTickAdvanceRequest {
  return {
    intents: [{
      actionTypeId: recommendation.actionTypeId,
      evidenceEventId: recommendation.evidenceEventId,
      evidenceSource: recommendation.evidenceSource,
      parameters: recommendation.parameters,
      priorityScore: recommendation.priorityScore,
      targetObjectIds: [...recommendation.targetObjectIds]
    }]
  };
}

function previewLedgerSnapshot(preview: SimulationTickPreviewResponse): SimulationLedgerSnapshot {
  return {
    loadedAt: preview.generatedAt,
    run: {
      ok: true,
      kind: "simulation_run",
      generatedAt: preview.generatedAt,
      run: preview.run
    },
    state: {
      ok: true,
      kind: "simulation_state",
      generatedAt: preview.generatedAt,
      runId: preview.run.runId,
      states: preview.states
    },
    metrics: {
      ok: true,
      kind: "simulation_metrics",
      generatedAt: preview.generatedAt,
      runId: preview.run.runId,
      metrics: preview.metrics
    },
    events: {
      ok: true,
      kind: "simulation_events",
      generatedAt: preview.generatedAt,
      runId: preview.run.runId,
      events: preview.events
    }
  };
}

function dryRunRecommendationPreview(
  snapshot: TownSimulationSnapshot,
  recommendation: TownRecommendation,
  impact: TownActionImpact,
  authority: SimulationTickAuthority = "client_projection"
): TownRecommendationPreview {
  const fallback = previewTownRecommendation(snapshot, recommendation);
  return {
    ...fallback,
    score: impact.verdict === "improved" ? Math.max(fallback.score, 0.75) : fallback.score,
    source: authority === "backend_preview" ? "backend_preview" : "client_projection",
    stressDelta: impact.stressDelta,
    tickTo: impact.tickTo,
    verdict: impact.verdict === "improved" ? "strong" : impact.verdict === "mixed" ? "balanced" : fallback.verdict
  };
}

function tickRequestForPolicy(snapshot: TownSimulationSnapshot, policy: TownManualActionId | undefined): SimulationTickAdvanceRequest {
  if (policy === "buffer_inventory") return buildTownBufferInventoryRequest(snapshot);
  if (policy === "cancel_policy_effects") return buildTownCancelPolicyEffectsRequest(snapshot);
  if (policy === "resident_relief") return buildTownResidentReliefRequest(snapshot);
  if (policy !== "boost_services") return {};
  return buildTownBoostServicesRequest(snapshot);
}

export function simulationLedgerConnectionDetail(
  ledger: SimulationLedgerSnapshot,
  authority = ledger.run.run.ledger?.authority ?? "backend_ledger",
  capabilities?: SimulationCapabilitiesResponse | null
): string {
  const committedTicks = ledger.run.run.ledger?.committedTicks ?? ledger.run.run.currentTick;
  const adapterDetail = capabilities
    ? ` / ${capabilities.adapters.snapshotMaterializer} snapshots / ${capabilities.adapters.ruleEngine} rules`
    : "";
  const worldDetail = ledger.townWorld
    ? ` / world:${ledger.townWorld.summary.districtCount}d/${ledger.townWorld.summary.facilityCount}f`
    : "";
  const snapshotSummary = ledger.townSnapshot?.summary;
  if (snapshotSummary) {
    const readinessDetail = ledger.townSnapshot?.readiness
      ? ` / readiness:${ledger.townSnapshot.readiness.status}${ledger.townSnapshot.readiness.issues.length ? `(${ledger.townSnapshot.readiness.issues.length})` : ""}`
      : "";
    const queueDetail = snapshotSummary.workerQueue.mode === "active"
      ? ` / queue:${snapshotSummary.workerQueue.latestJobStatus ?? "active"}(${snapshotSummary.workerQueue.activeJobCount})`
      : snapshotSummary.workerQueue.mode === "idle"
        ? " / queue:idle"
        : "";
    const coverageDetail = ` / coverage ontology:${formatPercent(snapshotSummary.ontologyCoverage)} household:${formatPercent(snapshotSummary.householdCoverage)} traits:${formatPercent(snapshotSummary.traitCoverage)}`;
    const riskDetail = snapshotSummary.riskCount > 0 || snapshotSummary.watchCount > 0
      ? ` / residents risk:${snapshotSummary.riskCount} watch:${snapshotSummary.watchCount}`
      : "";
    return `${authority} / ${committedTicks} committed ticks / ${snapshotSummary.stateCount} states / ${snapshotSummary.metricCount} metrics / ${snapshotSummary.residentCount} residents${riskDetail}${readinessDetail}${coverageDetail}${queueDetail}${worldDetail}${adapterDetail}`;
  }
  const townSummary = ledger.townStatus?.summary;
  if (townSummary) {
    const queueDetail = townSummary.workerQueue.mode === "active"
      ? ` / queue:${townSummary.workerQueue.latestJobStatus ?? "active"}(${townSummary.workerQueue.activeJobCount})`
      : townSummary.workerQueue.mode === "idle"
        ? " / queue:idle"
        : "";
    return `${authority} / ${committedTicks} committed ticks / ${townSummary.stateCount} states / ${townSummary.metricCount} metrics / ${townSummary.residentCount} residents${queueDetail}${worldDetail}${adapterDetail}`;
  }
  return `${authority} / ${committedTicks} committed ticks / ${ledger.state.states.length} states / ${ledger.metrics.metrics.length} metrics${worldDetail}${adapterDetail}`;
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return "0%";
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
}

function townDraftPreviewConnectionDetail(preview: TownDraftPreviewSnapshot): string {
  const { lineage, readiness, summary } = preview.preview.draft;
  const residentSource = lineage.residentSource ?? lineage.source;
  const networkSource = lineage.resourceNetworkSource ?? lineage.source;
  const mapping = preview.preview.draft.mapping;
  const droppedCount = mapping
    ? mapping.residentDroppedCount + mapping.regionDroppedCount + mapping.routeDroppedCount + mapping.demandDroppedCount
    : 0;
  const droppedDetail = droppedCount > 0 ? ` / dropped:${droppedCount}` : "";
  return `${readiness.status} / ${summary.regionCount} regions / ${summary.routeCount} routes / ${summary.residentCount} residents / residents:${residentSource} / network:${networkSource}${droppedDetail}`;
}

export function townDraftBootstrapBlockDetail(
  preview: TownDraftPreviewSnapshot | undefined,
  requireReady: boolean
): string | undefined {
  if (!preview) return undefined;
  const { readiness } = preview.preview.draft;
  const blocked = !readiness.canBootstrap || (requireReady && readiness.status !== "ready");
  if (!blocked) return undefined;
  const issueCodes = readiness.issues.map((issue) => issue.code).filter(Boolean);
  return [
    `Town draft ${readiness.status}`,
    requireReady ? "strict readiness required" : "bootstrap blocked",
    ...(issueCodes.length ? [`issues=${issueCodes.join(",")}`] : [])
  ].join("; ");
}

function runtimeSnapshot(
  elapsedSeconds: number,
  ledger: SimulationLedgerSnapshot | null,
  connection: TownSimulationConnection,
  localSnapshot: TownSimulationSnapshot | null = null
): TownSimulationSnapshot {
  if (ledger && connection.mode === "api") {
    return mapSimulationLedgerToTownSnapshot(ledger, elapsedSeconds);
  }
  if (localSnapshot && connection.mode !== "api") return localSnapshot;
  return createDraftTownSnapshot(elapsedSeconds, {
    mode: connection.mode,
    label: connection.label,
    detail: connection.detail,
    runId: connection.runId
  });
}

function resolveBrowserConfig(): SimulationSandboxConfig {
  if (typeof window === "undefined") {
    return resolveSimulationSandboxConfig("", import.meta.env);
  }
  return resolveSimulationSandboxConfig(window.location.search, import.meta.env);
}

function initialConnection(config: SimulationSandboxConfig): TownSimulationConnection {
  if (!config.runId) {
    return {
      mode: "draft",
      label: "Draft",
      detail: "URL 未配置 runId，使用本地草稿运行态"
    };
  }
  return {
    mode: "draft",
    label: "Connecting",
    detail: "等待 Simulation API",
    runId: config.runId
  };
}

function updateUrlRunId(runId: string): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set("runId", runId);
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
}
