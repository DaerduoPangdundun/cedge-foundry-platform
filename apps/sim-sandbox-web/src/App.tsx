import { useEffect, useMemo, useRef, useState } from "react";

import { buildTownAutopilotExecutionPlan, chooseTownAutopilotDecision, townAutopilotMaintenanceAction, townAutopilotMaintenanceSignal, townAutopilotRecoverySummary } from "./runtime/townAutopilotDecision";
import { bestTownRecommendationBranch, compareTownRecommendationBranches } from "./runtime/townBranchComparison";
import { calibratedPreviewScore, calibratedPreviewVerdict, summarizeTownBranchCalibration } from "./runtime/townBranchCalibration";
import { describeTownBranchHistoryEntry, townBranchHistoryHighlightObjectIds } from "./runtime/townBranchHistoryDetail";
import { nextTownDecisionTraceCompletionFocus, nextTownDecisionTraceCoverageFocus, nextTownDecisionTraceMaintenanceCoverageFocus, summarizeTownDecisionTraceCompletionActionResult, summarizeTownDecisionTraceCompletionBatchActionResult, summarizeTownDecisionTraceCompletionBatchPlan, summarizeTownDecisionTraceCompletionPreview, summarizeTownDecisionTraceCoverage, summarizeTownDecisionTraceMaintenanceCoverage, summarizeTownDecisionTraceSignals, type TownDecisionTraceCompletionActionResult } from "./runtime/townDecisionTraceSummary";
import { summarizeTownFacilityBottlenecks, townFacilityBottleneckSignal } from "./runtime/townFacilityBottleneck";
import { buildTownLayerTopology, townLayerTopologySignal } from "./runtime/townLayerTopology";
import { buildTownManualActionOptions, listTownManualActions, type TownManualAction, type TownManualActionId } from "./runtime/townManualAction";
import { summarizeTownPolicyAffordability, townPolicyAffordabilitySignal } from "./runtime/townPolicyAffordability";
import { summarizeTownPolicyLifecycle, townPolicyLifecycleSignal } from "./runtime/townPolicyLifecycle";
import { previewTownRecommendation } from "./runtime/townRecommendationPreview";
import { summarizeTownResidentCareQueue, townResidentCareQueueSignal } from "./runtime/townResidentCareQueue";
import { summarizeTownResidentCareEffectiveness, townResidentCareEffectivenessSignal } from "./runtime/townResidentCareEffectiveness";
import { buildTownResidentBehaviorIntents, residentDossierPriorityIdsFromBehaviorIntents, residentReliefPriorityIdsFromBehaviorIntents, townResidentBehaviorIntentSignal } from "./runtime/townResidentBehaviorIntent";
import { summarizeTownResidentBehaviorCoverage, townResidentBehaviorCoverageSignal } from "./runtime/townResidentBehaviorCoverage";
import { townResidentBehaviorCoverageIntensity, townResidentBehaviorCoverageIntensitySignal } from "./runtime/townResidentBehaviorCoverageIntensity";
import { summarizeTownResidentBehaviorCoverageTrend, townResidentBehaviorCoverageTrendSignal } from "./runtime/townResidentBehaviorCoverageTrend";
import { summarizeTownResidentIdentityContinuity, townResidentIdentityContinuitySignal } from "./runtime/townResidentIdentityContinuity";
import { townResidentImpactSignal } from "./runtime/townResidentImpactSignal";
import { buildTownResidentLedger } from "./runtime/townResidentLedger";
import { townResidentServiceOutcomeSignal } from "./runtime/townResidentServiceOutcome";
import { summarizeTownResidentDossierQueue, townResidentDossierQueueSignal } from "./runtime/townResidentDossierQueue";
import { summarizeTownResidentLifecycleEvents, townResidentLifecycleSignal } from "./runtime/townResidentLifecycleEvents";
import { summarizeTownResidentHouseholdPressure, townResidentHouseholdPressureSignal } from "./runtime/townResidentHouseholdPressure";
import { summarizeTownResidentOntologyReadiness, townResidentOntologyReadinessSignal } from "./runtime/townResidentOntologyReadiness";
import { townResidentReliefPolicy } from "./runtime/townResidentReliefPolicy";
import { summarizeTownResidentRenderLayer, townResidentRenderLayerSignal } from "./runtime/townResidentRenderLayer";
import { buildTownResidentSelectionContext } from "./runtime/townResidentSelection";
import { buildTownResidentStateViews, summarizeTownResidentStateViews, townResidentStateViewSignal } from "./runtime/townResidentStateView";
import { summarizeTownRunOutcome, townRunOutcomeStep } from "./runtime/townRunOutcome";
import { buildTownRunRoadmap, townRunRoadmapSignal } from "./runtime/townRunRoadmap";
import { buildTownRunControlPlan, buildTownRunStatusInput, townRunAutopilotControlState, type TownRunReadinessCheckId, type TownRunStatusActionIntent } from "./runtime/townRunStatus";
import { buildTownRunReplayFrames, buildTownTimelineAuditEvents, buildTownTimelineAuditQueueDrainControllerSnapshot, filterTownTimelineAuditEvents, nextTownTimelineAuditFocus, nextTownTimelineAuditQueueFocus, replayIntervalMsForSpeed, replayStepHistoryId, summarizeTownRunTimeline, summarizeTownTimelineAuditEvents, summarizeTownTimelineAuditFocus, summarizeTownTimelineAuditProgressActions, summarizeTownTimelineAuditQueue, summarizeTownTimelineAuditQueueActionResult, summarizeTownTimelineRepairStatus, townTimelineAuditFocusStatus, townTimelineAuditGuidance, townTimelineAuditOutcome, townTimelineAuditOutcomeProgress, townTimelineAuditQueueActionResult, townTimelineAuditOutcomeStepStates, townTimelineAuditProgressActionAvailability, townTimelineAuditProgressActions, townTimelineAuditQueueSignal, townTimelineAutomationGuard, townTimelineGuardHoldSummary, townTimelineGuardSignal, townTimelineTraceQualitySignal, type TownReplaySpeed, type TownTimelineAuditFilter, type TownTimelineAuditProgressAction, type TownTimelineAuditQueueActionResult } from "./runtime/townRunTimeline";
import { townSchedulerIntent, townSchedulerIntentSignal } from "./runtime/townSchedulerIntent";
import { useTownSimulation } from "./runtime/useTownSimulation";
import { TownSandboxCanvas } from "./sandbox/TownSandboxCanvas";
import type { TownRecommendationPreview } from "./runtime/townSimulationTypes";

type ViewMode = "operations" | "resources" | "stress";

const VIEW_MODES: readonly { id: ViewMode; label: string }[] = [
  { id: "operations", label: "运营" },
  { id: "resources", label: "资源" },
  { id: "stress", label: "压力" }
];

const REPLAY_SPEEDS: readonly { id: TownReplaySpeed; label: string }[] = [
  { id: "slow", label: "S" },
  { id: "normal", label: "N" },
  { id: "fast", label: "F" }
];

const AUDIT_FILTERS: readonly { id: TownTimelineAuditFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "evidence", label: "Evidence" },
  { id: "quality", label: "Quality" },
  { id: "warn", label: "Warn" },
  { id: "info", label: "Info" },
  { id: "good", label: "Good" }
];

export function App(): JSX.Element {
  const {
    snapshot,
    connection,
    advanceTownRun,
    bootstrapTownRun,
    executeManualAction,
    executeRecommendation,
    queueTownBackgroundAdvance,
    completeTownDecisionTraceSignalBatch,
    completeTownDecisionTraceSignals,
    repairTownCommandTrace,
    reviewTownCommandProvenance,
    branchHistory,
    capabilities,
    workerEvidence,
    draftPreview,
    townSnapshotReadiness,
    townWorld,
    selectedResidentDetail,
    loadTownResidentDetail,
    isAdvancing,
    isBootstrapping,
    isQueueingBackgroundAdvance,
    lastActionImpact,
    manualActionPreviews,
    recommendationPreviews
  } = useTownSimulation();
  const [viewMode, setViewMode] = useState<ViewMode>("operations");
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [selectedResidentId, setSelectedResidentId] = useState<string | null>(null);
  const [isAutopilotEnabled, setIsAutopilotEnabled] = useState(false);
  const [isReplayPlaying, setIsReplayPlaying] = useState(false);
  const [auditFilter, setAuditFilter] = useState<TownTimelineAuditFilter>("all");
  const [lastAuditQueueActionResult, setLastAuditQueueActionResult] = useState<TownTimelineAuditQueueActionResult | undefined>();
  const [lastTraceCompletionActionResult, setLastTraceCompletionActionResult] = useState<TownDecisionTraceCompletionActionResult | undefined>();
  const [shouldAdvanceTraceCompletionFocus, setShouldAdvanceTraceCompletionFocus] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<TownReplaySpeed>("normal");
  const actionsPanelRef = useRef<HTMLElement | null>(null);
  const historyPanelRef = useRef<HTMLElement | null>(null);
  const layerTopologyPanelRef = useRef<HTMLElement | null>(null);
  const lastAutopilotKey = useRef<string | null>(null);
  const previousIdentitySnapshotRef = useRef<typeof snapshot | null>(null);
  const strainedDistricts = useMemo(() => snapshot.districts.filter((district) => district.stress > 0.55), [snapshot.districts]);
  const population = useMemo(() => snapshot.districts.reduce((sum, district) => sum + district.population, 0), [snapshot.districts]);
  const residentCohortPopulation = useMemo(() => snapshot.residentCohorts.reduce((sum, cohort) => sum + cohort.size, 0), [snapshot.residentCohorts]);
  const stressedResidentCohorts = useMemo(() => snapshot.residentCohorts.filter((cohort) => cohort.stress > 0.62), [snapshot.residentCohorts]);
  const stressedResidentSamples = useMemo(() => snapshot.residentSamples.filter((resident) => resident.stress > 0.66), [snapshot.residentSamples]);
  const residentLedger = useMemo(() => buildTownResidentLedger(snapshot, branchHistory), [snapshot, branchHistory]);
  const residentStateViews = useMemo(() => buildTownResidentStateViews(residentLedger, snapshot.residentHouseholds), [residentLedger, snapshot.residentHouseholds]);
  const residentStateViewSummary = useMemo(() => summarizeTownResidentStateViews(residentStateViews, snapshot.residentStateView), [residentStateViews, snapshot.residentStateView]);
  const residentBehaviorIntentSummary = useMemo(() => buildTownResidentBehaviorIntents(residentStateViews, snapshot.residentBehaviorIntent), [residentStateViews, snapshot.residentBehaviorIntent]);
  const residentBehaviorCoverage = useMemo(() => summarizeTownResidentBehaviorCoverage(residentBehaviorIntentSummary.intents, branchHistory[0], snapshot.residentBehaviorCoverage), [branchHistory, residentBehaviorIntentSummary.intents, snapshot.residentBehaviorCoverage]);
  const residentBehaviorCoverageTrend = useMemo(() => summarizeTownResidentBehaviorCoverageTrend(residentBehaviorIntentSummary.intents, branchHistory), [branchHistory, residentBehaviorIntentSummary.intents]);
  const residentBehaviorCoverageIntensity = useMemo(() => townResidentBehaviorCoverageIntensity(residentBehaviorCoverageTrend), [residentBehaviorCoverageTrend]);
  const behaviorReliefResidentIds = useMemo(() => residentReliefPriorityIdsFromBehaviorIntents(residentBehaviorIntentSummary.intents), [residentBehaviorIntentSummary.intents]);
  const behaviorDossierResidentIds = useMemo(() => residentDossierPriorityIdsFromBehaviorIntents(residentBehaviorIntentSummary.intents), [residentBehaviorIntentSummary.intents]);
  const selectedResidentContext = useMemo(
    () => buildTownResidentSelectionContext({
      behaviorIntents: residentBehaviorIntentSummary.intents,
      ledger: residentLedger,
      preferredResidentId: snapshot.residentSelection?.focusedResidentId,
      selectedResidentId,
      stateViews: residentStateViews
    }),
    [residentBehaviorIntentSummary.intents, residentLedger, residentStateViews, selectedResidentId, snapshot.residentSelection?.focusedResidentId]
  );
  const selectedResidentLedgerEntry = selectedResidentContext.selectedLedgerEntry;
  const selectedBackendResidentDetail = (() => {
    if (!selectedResidentDetail) return undefined;
    return selectedResidentDetail.detail.resident.residentId === selectedResidentLedgerEntry?.resident.id
      ? selectedResidentDetail.detail
      : undefined;
  })();
  const selectedResidentStateView = selectedResidentContext.selectedStateView;
  const selectedResidentBehaviorIntent = selectedResidentContext.selectedBehaviorIntent;
  const selectedResidentDossier = selectedResidentContext.selectedDossier;
  const selectedResidentDossierSignal = selectedResidentContext.selectedDossierSignal;
  useEffect(() => {
    if (connection.mode !== "api" || !selectedResidentLedgerEntry?.resident.id) return;
    void loadTownResidentDetail(selectedResidentLedgerEntry.resident.id);
  }, [connection.mode, loadTownResidentDetail, selectedResidentLedgerEntry?.resident.id]);
  const residentDossierQueue = useMemo(() => summarizeTownResidentDossierQueue(residentLedger, snapshot.residentDossierQueue), [residentLedger, snapshot.residentDossierQueue]);
  const residentCareQueue = useMemo(() => summarizeTownResidentCareQueue(residentLedger, snapshot.residentCareQueue), [residentLedger, snapshot.residentCareQueue]);
  const residentHouseholdPressure = useMemo(() => summarizeTownResidentHouseholdPressure(snapshot, snapshot.residentHouseholdPressure), [snapshot]);
  const residentOntologyReadiness = useMemo(() => summarizeTownResidentOntologyReadiness(snapshot, snapshot.residentOntologyReadiness), [snapshot]);
  const residentIdentityContinuity = useMemo(() => summarizeTownResidentIdentityContinuity(snapshot, previousIdentitySnapshotRef.current, snapshot.residentIdentityContinuity), [snapshot]);
  const residentLifecycle = useMemo(() => summarizeTownResidentLifecycleEvents(snapshot, previousIdentitySnapshotRef.current, snapshot.residentLifecycle), [snapshot]);
  const residentServiceOutcome = snapshot.residentServiceOutcome ?? {
    capacity: 0,
    demandCount: 0,
    evidenceEventCount: 0,
    evidenceState: "clear" as const,
    missingEvidenceCount: 0,
    servedCount: 0,
    state: "idle" as const,
    utilization: 0,
    waitingCount: 0
  };
  const residentPolicyEffects = snapshot.residentPolicyEffects ?? {
    activeCount: 0,
    householdIncomeCount: 0,
    residentReliefCount: 0,
    serviceCount: 0,
    state: "idle" as const
  };
  const branchRows = useMemo(() => compareTownRecommendationBranches(snapshot, recommendationPreviews), [snapshot, recommendationPreviews]);
  const policyAffordability = useMemo(() => summarizeTownPolicyAffordability(snapshot), [snapshot]);
  const backendRecommendationCount = snapshot.policyAffordability?.recommendationCount;
  const effectiveRecommendationCount = backendRecommendationCount ?? snapshot.recommendations.length;
  const policyLifecycle = useMemo(() => summarizeTownPolicyLifecycle(snapshot), [snapshot]);
  const residentCareEffectiveness = useMemo(
    () => summarizeTownResidentCareEffectiveness(branchHistory, snapshot.residentCareEffectiveness),
    [branchHistory, snapshot.residentCareEffectiveness]
  );
  const residentReliefPolicy = useMemo(() => townResidentReliefPolicy(residentCareEffectiveness), [residentCareEffectiveness]);
  const residentReliefMultiplier = useMemo(
    () => Math.max(residentReliefPolicy.reliefMultiplier, residentBehaviorCoverageIntensity.reliefMultiplierFloor),
    [residentBehaviorCoverageIntensity.reliefMultiplierFloor, residentReliefPolicy.reliefMultiplier]
  );
  const manualActions = useMemo(
    () => listTownManualActions(snapshot, buildTownManualActionOptions({
      behaviorDossierResidentIds,
      behaviorReliefResidentIds,
      residentBehaviorCoverageIntensity,
      residentCareQueue,
      residentDossierQueue,
      residentReliefMultiplier,
      residentSelection: snapshot.residentSelection
    })),
    [behaviorDossierResidentIds, behaviorReliefResidentIds, residentBehaviorCoverageIntensity, residentCareQueue, residentDossierQueue, residentReliefMultiplier, snapshot]
  );
  const calibrationSummary = useMemo(() => summarizeTownBranchCalibration(branchHistory), [branchHistory]);
  const timelineSummary = useMemo(() => summarizeTownRunTimeline(branchHistory), [branchHistory]);
  const decisionTraceCoverage = useMemo(() => summarizeTownDecisionTraceCoverage(branchHistory), [branchHistory]);
  const decisionTraceMaintenanceCoverage = useMemo(() => summarizeTownDecisionTraceMaintenanceCoverage(branchHistory), [branchHistory]);
  const decisionTraceCoverageFocus = useMemo(() => nextTownDecisionTraceCoverageFocus(branchHistory), [branchHistory]);
  const decisionTraceMaintenanceCoverageFocus = useMemo(() => nextTownDecisionTraceMaintenanceCoverageFocus(branchHistory), [branchHistory]);
  const decisionTraceCompletionFocus = useMemo(() => nextTownDecisionTraceCompletionFocus(branchHistory), [branchHistory]);
  const timelineGuard = useMemo(() => townTimelineAutomationGuard(timelineSummary), [timelineSummary]);
  const timelineGuardHoldSummary = useMemo(() => townTimelineGuardHoldSummary(timelineGuard, timelineSummary), [timelineGuard, timelineSummary]);
  const timelineGuardSignal = useMemo(() => townTimelineGuardSignal(timelineGuard), [timelineGuard]);
  const timelineTraceQualitySignal = useMemo(() => townTimelineTraceQualitySignal(timelineSummary), [timelineSummary]);
  const timelineAuditQueue = useMemo(() => summarizeTownTimelineAuditQueue(timelineSummary), [timelineSummary]);
  const timelineAuditQueueSignal = useMemo(() => townTimelineAuditQueueSignal(timelineAuditQueue), [timelineAuditQueue]);
  const timelineAuditQueueDrainController = useMemo(() => buildTownTimelineAuditQueueDrainControllerSnapshot(branchHistory), [branchHistory]);
  const timelineAuditQueueDrainPlan = timelineAuditQueueDrainController.plan;
  const timelineAuditQueueDrainButtonAffordance = timelineAuditQueueDrainController.button;
  const timelineAuditQueueDrainBatchReadiness = timelineAuditQueueDrainController.batchReadiness;
  const timelineAuditQueueDrainBatchScope = timelineAuditQueueDrainController.batchScope;
  const timelineAuditQueueDrainThroughput = timelineAuditQueueDrainController.throughput;
  const timelineAuditQueueDrainPhaseTransition = timelineAuditQueueDrainController.phaseTransition;
  const timelineAuditQueueDrainSchedulerGate = timelineAuditQueueDrainController.schedulerGate;
  const timelineAuditQueueDrainNextOutcome = timelineAuditQueueDrainController.nextOutcome;
  const timelineAuditQueueDrainSignal = timelineAuditQueueDrainController.signal;
  const timelineAuditQueueActionSummary = useMemo(
    () => summarizeTownTimelineAuditQueueActionResult(lastAuditQueueActionResult),
    [lastAuditQueueActionResult]
  );
  const layerTopology = useMemo(
    () => buildTownLayerTopology({
      auditQueueOpenItems: timelineAuditQueue.openItems,
      branchCount: branchHistory.length,
      connection,
      isAdvancing,
      isBootstrapping,
      recommendationCount: effectiveRecommendationCount,
      source: snapshot.source
    }),
    [branchHistory.length, connection, effectiveRecommendationCount, isAdvancing, isBootstrapping, snapshot.source, timelineAuditQueue.openItems]
  );
  const layerTopologySignal = useMemo(() => townLayerTopologySignal(layerTopology), [layerTopology]);
  const traceMaintenanceReadinessSignal = useMemo(() => ({
    label: "Maintenance",
    tone: "neutral" as const,
    value: "hold:Maintenance readiness"
  }), []);
  const traceCompletionReadinessSignals = useMemo(
    () => [timelineGuardSignal, timelineTraceQualitySignal, timelineAuditQueueSignal, timelineAuditQueueDrainSignal, layerTopologySignal, traceMaintenanceReadinessSignal],
    [layerTopologySignal, timelineAuditQueueDrainSignal, timelineAuditQueueSignal, timelineGuardSignal, timelineTraceQualitySignal, traceMaintenanceReadinessSignal]
  );
  const traceCompletionReadinessPlan = useMemo(
    () => summarizeTownDecisionTraceCompletionBatchPlan(branchHistory, traceCompletionReadinessSignals, { includeMaintenance: true }),
    [branchHistory, traceCompletionReadinessSignals]
  );
  const facilityBottleneck = useMemo(
    () => summarizeTownFacilityBottlenecks({
      facilityBottleneck: snapshot.facilityBottleneck,
      facilities: snapshot.facilities,
      resources: snapshot.resources
    }),
    [snapshot.facilities, snapshot.facilityBottleneck, snapshot.resources]
  );
  const workerEvidenceSummary = useMemo(() => {
    if (!workerEvidence) return undefined;
    return {
      jobCount: workerEvidence.jobs.jobs.length,
      latestJobStatus: workerEvidence.jobs.jobs[0]?.status,
      resultCount: workerEvidence.tickResults?.results.length,
      tickIndex: workerEvidence.tickResults?.tickIndex
    };
  }, [workerEvidence]);
  const runStatusInput = useMemo(
    () => buildTownRunStatusInput({
      auditQueue: timelineAuditQueue,
      backendCapabilities: capabilities?.adapters,
      backendTownReadiness: townSnapshotReadiness,
      backendRecommendationCount,
      branchCount: branchHistory.length,
      connection,
      facilityBottleneck,
      isAdvancing,
      isBootstrapping,
      layerTopology,
      policyAffordability,
      policyLifecycle,
      recommendationCount: snapshot.recommendations.length,
      residentBehaviorCoverage,
      residentCareEffectiveness,
      residentCareQueue,
      residentPolicyEffects,
      residentSelection: snapshot.residentSelection,
      residentServiceOutcome,
      residentStateView: residentStateViewSummary,
      runHealth: snapshot.runHealth,
      source: snapshot.source,
      timelineGuard,
      timelineSummary,
      traceCompletionBatch: traceCompletionReadinessPlan,
      traceCoverage: decisionTraceCoverage,
      traceMaintenanceCoverage: decisionTraceMaintenanceCoverage,
      workerEvidence: workerEvidenceSummary
    }),
    [backendRecommendationCount, branchHistory.length, capabilities?.adapters, connection, decisionTraceCoverage, decisionTraceMaintenanceCoverage, facilityBottleneck, isAdvancing, isBootstrapping, layerTopology, policyAffordability, policyLifecycle, residentBehaviorCoverage, residentCareEffectiveness, residentCareQueue, residentPolicyEffects, snapshot.residentSelection, residentServiceOutcome, residentStateViewSummary, snapshot.recommendations.length, snapshot.runHealth, snapshot.source, timelineAuditQueue, timelineGuard, timelineSummary, townSnapshotReadiness, traceCompletionReadinessPlan, workerEvidenceSummary]
  );
  const runControlPlan = useMemo(() => buildTownRunControlPlan(runStatusInput), [runStatusInput]);
  const runStatus = runControlPlan.status;
  const runReadinessChecks = runControlPlan.readinessChecks;
  const runReadinessSummary = runControlPlan.readinessSummary;
  const runNextActionSummary = runControlPlan.nextActionSummary;
  const primaryRunNextAction = runControlPlan.primaryAction;
  const runPresentedNextActions = runControlPlan.nextActions;
  const runAutomationGate = runControlPlan.automationGate;
  const primaryRunActionLabel = primaryRunNextAction?.label ?? runStatus.actionLabel;
  const primaryRunActionHint = runControlPlan.primaryActionHint;
  const guardRecommendedManualActionId = primaryRunNextAction?.checkId === "guard" && primaryRunNextAction.intent === "manual_action"
    ? primaryRunNextAction.manualActionId
    : undefined;
  const guardRecommendedManualAction = manualActions.find((action) => action.id === guardRecommendedManualActionId);
  const timelineAuditEvents = useMemo(() => buildTownTimelineAuditEvents(branchHistory, timelineSummary, timelineGuard), [branchHistory, timelineGuard, timelineSummary]);
  const timelineAuditSummary = useMemo(() => summarizeTownTimelineAuditEvents(timelineAuditEvents), [timelineAuditEvents]);
  const filteredTimelineAuditEvents = useMemo(() => filterTownTimelineAuditEvents(timelineAuditEvents, auditFilter), [auditFilter, timelineAuditEvents]);
  const selectedHistory = branchHistory.find((entry) => entry.id === selectedHistoryId) ?? branchHistory[0];
  const timelineRepairStatus = useMemo(
    () => summarizeTownTimelineRepairStatus(timelineSummary, selectedHistory),
    [selectedHistory, timelineSummary]
  );
  const timelineAuditGuidance = useMemo(
    () => townTimelineAuditGuidance(timelineAuditSummary, auditFilter, filteredTimelineAuditEvents),
    [auditFilter, filteredTimelineAuditEvents, timelineAuditSummary]
  );
  const nextAuditFocus = useMemo(
    () => nextTownTimelineAuditFocus(timelineAuditEvents, filteredTimelineAuditEvents, timelineAuditGuidance),
    [filteredTimelineAuditEvents, timelineAuditEvents, timelineAuditGuidance]
  );
  const nextAuditFocusSummary = useMemo(() => summarizeTownTimelineAuditFocus(nextAuditFocus), [nextAuditFocus]);
  const nextAuditFocusStatus = useMemo(
    () => townTimelineAuditFocusStatus(nextAuditFocusSummary, selectedHistory?.id),
    [nextAuditFocusSummary, selectedHistory?.id]
  );
  const timelineAuditOutcome = useMemo(
    () => townTimelineAuditOutcome(nextAuditFocus, nextAuditFocusStatus),
    [nextAuditFocus, nextAuditFocusStatus]
  );
  const timelineAuditOutcomeSteps = useMemo(
    () => townTimelineAuditOutcomeStepStates(timelineAuditOutcome, nextAuditFocusStatus),
    [nextAuditFocusStatus, timelineAuditOutcome]
  );
  const timelineAuditOutcomeProgress = useMemo(() => townTimelineAuditOutcomeProgress(timelineAuditOutcomeSteps), [timelineAuditOutcomeSteps]);
  const timelineAuditProgressActions = useMemo(() => townTimelineAuditProgressActions(timelineAuditOutcomeProgress), [timelineAuditOutcomeProgress]);
  const autopilotDecision = useMemo(
    () => chooseTownAutopilotDecision(snapshot, recommendationPreviews, calibrationSummary),
    [calibrationSummary, recommendationPreviews, snapshot]
  );
  const autopilotControlState = useMemo(
    () => townRunAutopilotControlState({
      automationGate: runAutomationGate,
      decisionState: autopilotDecision.state,
      isEnabled: isAutopilotEnabled
    }),
    [autopilotDecision.state, isAutopilotEnabled, runAutomationGate]
  );
  const autopilotExecutionPlan = useMemo(
    () => buildTownAutopilotExecutionPlan({
      auditQueueOpenItems: timelineAuditQueue.openItems,
      controlState: autopilotControlState,
      decision: autopilotDecision,
      layerTopology
    }),
    [autopilotControlState, autopilotDecision, layerTopology, timelineAuditQueue.openItems]
  );
  const autopilotExecutionPreview = autopilotExecutionPlan.preview;
  const autopilotExecutionReadiness = autopilotExecutionPlan.readiness;
  const autopilotExecutionCommand = autopilotExecutionPlan.command;
  const schedulerIntent = useMemo(
    () => townSchedulerIntent({
      automationGate: runAutomationGate,
      autopilotCommand: autopilotExecutionCommand,
      autopilotReadiness: autopilotExecutionReadiness,
      primaryAction: primaryRunNextAction,
      status: runStatus
    }),
    [autopilotExecutionCommand, autopilotExecutionReadiness, primaryRunNextAction, runAutomationGate, runStatus]
  );
  const schedulerIntentSignal = useMemo(() => townSchedulerIntentSignal(schedulerIntent), [schedulerIntent]);
  const runOutcome = useMemo(
    () => summarizeTownRunOutcome({
      auditQueue: timelineAuditQueue,
      schedulerIntent,
      snapshot,
      timeline: timelineSummary
    }),
    [schedulerIntent, snapshot, timelineAuditQueue, timelineSummary]
  );
  const runOutcomeStep = useMemo(() => townRunOutcomeStep(runOutcome, schedulerIntent), [runOutcome, schedulerIntent]);
  const runRoadmap = useMemo(
    () => buildTownRunRoadmap({
      history: branchHistory,
      outcome: runOutcome,
      outcomeStep: runOutcomeStep,
      timeline: timelineSummary
    }),
    [branchHistory, runOutcome, runOutcomeStep, timelineSummary]
  );
  const historyHighlightedObjectIds = useMemo(() => townBranchHistoryHighlightObjectIds(selectedHistory), [selectedHistory]);
  const highlightedObjectIds = useMemo(() => {
    const resident = selectedResidentLedgerEntry?.resident;
    return [...new Set([
      ...historyHighlightedObjectIds,
      ...(resident ? [resident.id, resident.householdId, resident.cohortId, resident.currentDistrictId, resident.homeDistrictId, resident.workDistrictId].filter((id): id is string => Boolean(id)) : [])
    ])];
  }, [historyHighlightedObjectIds, selectedResidentLedgerEntry]);
  const residentRenderLayer = useMemo(
    () => summarizeTownResidentRenderLayer(snapshot, highlightedObjectIds),
    [highlightedObjectIds, snapshot]
  );
  const residentRenderLayerSignal = useMemo(() => townResidentRenderLayerSignal(residentRenderLayer), [residentRenderLayer]);
  const residentCareQueueSignal = useMemo(() => townResidentCareQueueSignal(residentCareQueue), [residentCareQueue]);
  const residentHouseholdPressureSignal = useMemo(() => townResidentHouseholdPressureSignal(residentHouseholdPressure), [residentHouseholdPressure]);
  const residentOntologyReadinessSignal = useMemo(() => townResidentOntologyReadinessSignal(residentOntologyReadiness), [residentOntologyReadiness]);
  const residentIdentityContinuitySignal = useMemo(() => townResidentIdentityContinuitySignal(residentIdentityContinuity), [residentIdentityContinuity]);
  const residentLifecycleSignal = useMemo(() => townResidentLifecycleSignal(residentLifecycle), [residentLifecycle]);
  const residentDossierQueueSignal = useMemo(() => townResidentDossierQueueSignal(residentDossierQueue), [residentDossierQueue]);
  const residentStateViewSignal = useMemo(() => townResidentStateViewSignal(residentStateViewSummary), [residentStateViewSummary]);
  const residentBehaviorIntentSignal = useMemo(() => townResidentBehaviorIntentSignal(residentBehaviorIntentSummary), [residentBehaviorIntentSummary]);
  const residentBehaviorCoverageSignal = useMemo(() => townResidentBehaviorCoverageSignal(residentBehaviorCoverage), [residentBehaviorCoverage]);
  const residentBehaviorCoverageTrendSignal = useMemo(() => townResidentBehaviorCoverageTrendSignal(residentBehaviorCoverageTrend), [residentBehaviorCoverageTrend]);
  const residentBehaviorCoverageIntensitySignal = useMemo(() => townResidentBehaviorCoverageIntensitySignal(residentBehaviorCoverageIntensity), [residentBehaviorCoverageIntensity]);
  const residentCareEffectivenessSignal = useMemo(() => townResidentCareEffectivenessSignal(residentCareEffectiveness), [residentCareEffectiveness]);
  const residentServiceOutcomeSignal = useMemo(() => townResidentServiceOutcomeSignal(residentServiceOutcome), [residentServiceOutcome]);
  const facilityBottleneckSignal = useMemo(() => townFacilityBottleneckSignal(facilityBottleneck), [facilityBottleneck]);
  const policyAffordabilitySignal = useMemo(() => townPolicyAffordabilitySignal(policyAffordability), [policyAffordability]);
  const policyLifecycleSignal = useMemo(() => townPolicyLifecycleSignal(policyLifecycle), [policyLifecycle]);
  const runRoadmapSignal = useMemo(() => townRunRoadmapSignal(runRoadmap), [runRoadmap]);
  const autopilotTraceSignals = useMemo(
    () => [...autopilotDecision.signals, timelineGuardSignal, timelineTraceQualitySignal, timelineAuditQueueSignal, timelineAuditQueueDrainSignal, layerTopologySignal, schedulerIntentSignal, runOutcome.signal, runRoadmapSignal, residentRenderLayerSignal, residentCareQueueSignal, residentServiceOutcomeSignal, residentHouseholdPressureSignal, residentOntologyReadinessSignal, residentIdentityContinuitySignal, residentLifecycleSignal, residentDossierQueueSignal, residentStateViewSignal, residentBehaviorIntentSignal, residentBehaviorCoverageSignal, residentBehaviorCoverageTrendSignal, residentBehaviorCoverageIntensitySignal, residentCareEffectivenessSignal, facilityBottleneckSignal, policyAffordabilitySignal, policyLifecycleSignal],
    [autopilotDecision.signals, facilityBottleneckSignal, layerTopologySignal, policyAffordabilitySignal, policyLifecycleSignal, residentBehaviorCoverageIntensitySignal, residentBehaviorCoverageSignal, residentBehaviorCoverageTrendSignal, residentBehaviorIntentSignal, residentCareEffectivenessSignal, residentCareQueueSignal, residentDossierQueueSignal, residentHouseholdPressureSignal, residentIdentityContinuitySignal, residentLifecycleSignal, residentOntologyReadinessSignal, residentRenderLayerSignal, residentServiceOutcomeSignal, residentStateViewSignal, runOutcome.signal, runRoadmapSignal, schedulerIntentSignal, timelineAuditQueueDrainSignal, timelineAuditQueueSignal, timelineGuardSignal, timelineTraceQualitySignal]
  );
  const schedulerRunActionLabel = schedulerIntent.source === "standby" ? primaryRunActionLabel : schedulerIntent.label;
  const isSchedulerRunActionEnabled = schedulerIntent.isExecutable;
  const schedulerRunActionTitle = schedulerIntent.detail;
  const autopilotRecoverySummary = useMemo(
    () => townAutopilotRecoverySummary({
      queueActionResult: lastAuditQueueActionResult,
      readiness: autopilotExecutionReadiness,
      traceActionResult: lastTraceCompletionActionResult
    }),
    [autopilotExecutionReadiness, lastAuditQueueActionResult, lastTraceCompletionActionResult]
  );
  const bestBranch = bestTownRecommendationBranch(branchRows);
  const bestRecommendation = useMemo(
    () => snapshot.recommendations.find((recommendation) => recommendation.id === bestBranch?.actionId),
    [bestBranch?.actionId, snapshot.recommendations]
  );
  const selectedHistoryDetail = useMemo(() => describeTownBranchHistoryEntry(selectedHistory, snapshot), [selectedHistory, snapshot]);
  const traceCompletionCoreBatchPlan = useMemo(
    () => summarizeTownDecisionTraceCompletionBatchPlan(branchHistory, autopilotTraceSignals),
    [autopilotTraceSignals, branchHistory]
  );
  const maintenanceTraceHistoryIds = useMemo(
    () => branchHistory
      .filter((entry) => entry.decisionTrace && !entry.decisionTrace.signals.some((signal) => signal.label === "Maintenance"))
      .map((entry) => entry.id),
    [branchHistory]
  );
  const autopilotMaintenanceTargetHistoryIds = useMemo(
    () => [...new Set([...traceCompletionCoreBatchPlan.completableHistoryIds, ...maintenanceTraceHistoryIds])],
    [maintenanceTraceHistoryIds, traceCompletionCoreBatchPlan.completableHistoryIds]
  );
  const autopilotMaintenanceAction = useMemo(
    () => townAutopilotMaintenanceAction({
      completedKey: lastAutopilotKey.current,
      historyIds: autopilotMaintenanceTargetHistoryIds,
      isAutopilotEnabled,
      runId: snapshot.source.runId,
      schedulerIntent,
      tick: snapshot.tick
    }),
    [autopilotMaintenanceTargetHistoryIds, isAutopilotEnabled, schedulerIntent, snapshot.source.runId, snapshot.tick]
  );
  const autopilotObservedTraceSignals = useMemo(
    () => [...autopilotTraceSignals, townAutopilotMaintenanceSignal(autopilotMaintenanceAction)],
    [autopilotMaintenanceAction, autopilotTraceSignals]
  );
  const residentImpactTraceSignals = useMemo(
    () => branchHistory.map((entry) => townResidentImpactSignal(entry)).filter((signal): signal is NonNullable<typeof signal> => Boolean(signal)),
    [branchHistory]
  );
  const observedTraceSignals = useMemo(
    () => [...autopilotObservedTraceSignals, ...residentImpactTraceSignals],
    [autopilotObservedTraceSignals, residentImpactTraceSignals]
  );
  const traceCompletionBatchPlan = useMemo(
    () => summarizeTownDecisionTraceCompletionBatchPlan(branchHistory, observedTraceSignals, { includeMaintenance: true, includeResidentImpact: true }),
    [branchHistory, observedTraceSignals]
  );
  const selectedTraceCompletionPreview = useMemo(
    () => selectedHistoryDetail
      ? summarizeTownDecisionTraceCompletionPreview(selectedHistoryDetail.traceCompletionSteps, observedTraceSignals)
      : undefined,
    [observedTraceSignals, selectedHistoryDetail]
  );
  const autopilotTraceSummary = useMemo(() => summarizeTownDecisionTraceSignals(autopilotObservedTraceSignals), [autopilotObservedTraceSignals]);
  const replayFrames = useMemo(() => buildTownRunReplayFrames(branchHistory, selectedHistory?.id), [branchHistory, selectedHistory?.id]);
  const selectedReplayIndex = replayFrames.findIndex((frame) => frame.isSelected);
  const replayPosition = selectedReplayIndex < 0 ? 0 : selectedReplayIndex + 1;
  const isReplayAtEnd = replayFrames.length > 0 && replayPosition === replayFrames.length;
  const replayIntervalMs = replayIntervalMsForSpeed(replaySpeed);
  const canAdvance = !isAdvancing && !isBootstrapping && (Boolean(snapshot.source.runId) || connection.mode !== "api");
  const canQueueBackgroundAdvance = !isAdvancing && !isBootstrapping && !isQueueingBackgroundAdvance && connection.mode === "api" && Boolean(snapshot.source.runId);
  const hasSelectedCommandTraceGap = selectedHistory?.decisionTrace?.actor === "autopilot" && !selectedHistory.decisionTrace.command;
  const timelineAuditAvailableActions = useMemo(
    () => townTimelineAuditProgressActionAvailability(timelineAuditProgressActions, {
      branchCount: branchRows.length,
      canAdvance,
      completableTraceRuns: traceCompletionBatchPlan.completableRuns,
      hasSelectedCommandTraceGap,
      isReplayPlaying,
      replayFrameCount: replayFrames.length,
      untracedAutopilotRuns: timelineSummary.untracedAutopilotRuns
    }),
    [branchRows.length, canAdvance, hasSelectedCommandTraceGap, isReplayPlaying, replayFrames.length, timelineAuditProgressActions, timelineSummary.untracedAutopilotRuns, traceCompletionBatchPlan.completableRuns]
  );
  const timelineAuditActionSummary = useMemo(
    () => summarizeTownTimelineAuditProgressActions(timelineAuditAvailableActions),
    [timelineAuditAvailableActions]
  );
  function handleTraceCompletionBatchApply() {
    if (!traceCompletionBatchPlan.completableHistoryIds.length) return;
    setLastTraceCompletionActionResult(summarizeTownDecisionTraceCompletionBatchActionResult(traceCompletionBatchPlan));
    setShouldAdvanceTraceCompletionFocus(true);
    completeTownDecisionTraceSignalBatch(traceCompletionBatchPlan.completableHistoryIds, observedTraceSignals, { includeMaintenance: true, includeResidentImpact: true });
  }
  const executeManualActionWithSchedulerTrace = (action: TownManualAction) => {
    void executeManualAction(action, {
      actor: "manual",
      command: {
        actionId: action.id,
        detail: schedulerIntent.detail,
        isExecutable: schedulerIntent.isExecutable,
        label: action.label,
        source: "execution_plan"
      },
      reason: schedulerIntent.detail,
      signals: autopilotTraceSignals
    });
  };
  const focusTimelineAuditQueue = () => {
    const queueFocus = nextTownTimelineAuditQueueFocus(branchHistory);
    if (queueFocus) {
      setAuditFilter(queueFocus.filter);
      setSelectedHistoryId(queueFocus.historyId);
      setLastAuditQueueActionResult(undefined);
    }
    setIsReplayPlaying(false);
    setViewMode("stress");
    historyPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const handleRunActionIntent = (intent: TownRunStatusActionIntent, checkId?: TownRunReadinessCheckId, manualActionId?: TownManualActionId) => {
    if (intent === "bootstrap") {
      void bootstrapTownRun();
      return;
    }
    if (intent === "manual_action") {
      const action = manualActions.find((candidate) => candidate.id === manualActionId);
      if (action) executeManualActionWithSchedulerTrace(action);
      return;
    }
    if (intent === "advance") {
      void advanceTownRun();
      return;
    }
    if (intent === "compare") {
      setViewMode("operations");
      actionsPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (intent === "complete_trace") {
      handleTraceCompletionBatchApply();
      return;
    }
    if (checkId === "layers") {
      layerTopologyPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (intent === "review") {
      if (checkId === "evidence") {
        focusTimelineAuditQueue();
        return;
      }
      if (checkId === "trace") {
        if (traceCompletionBatchPlan.completableRuns) {
          handleTraceCompletionBatchApply();
          return;
        }
        setAuditFilter("all");
        if (decisionTraceCoverageFocus) {
          setSelectedHistoryId(decisionTraceCoverageFocus.historyId);
        }
        historyPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (checkId === "maintenance") {
        setAuditFilter("all");
        if (decisionTraceMaintenanceCoverageFocus) {
          setSelectedHistoryId(decisionTraceMaintenanceCoverageFocus.historyId);
        }
        historyPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      historyPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };
  const handleSchedulerIntent = () => {
    if (!schedulerIntent.isExecutable) return;
    if (schedulerIntent.kind === "execute" && schedulerIntent.actionId) {
      const recommendation = snapshot.recommendations.find((candidate) => candidate.id === schedulerIntent.actionId);
      if (recommendation) {
        lastAutopilotKey.current = `${snapshot.source.runId ?? "draft"}:${snapshot.tick}:${schedulerIntent.actionId}`;
        void executeRecommendation(recommendation, {
          actor: "autopilot",
          command: {
            actionId: autopilotExecutionCommand.actionId,
            detail: autopilotExecutionCommand.detail,
            isExecutable: autopilotExecutionCommand.isExecutable,
            label: autopilotExecutionCommand.label,
            source: "execution_plan"
          },
          reason: autopilotDecision.reason,
          signals: autopilotObservedTraceSignals
        });
      }
      return;
    }
    if (schedulerIntent.kind === "standby" || schedulerIntent.kind === "execute") return;
    handleRunActionIntent(schedulerIntent.kind, schedulerIntent.checkId, schedulerIntent.manualActionId);
  };
  const handleRunStatusAction = () => {
    handleSchedulerIntent();
  };
  const handleTimelineAuditDrainNext = () => {
    const firstStep = timelineAuditQueueDrainPlan.firstStep;
    if (!firstStep) return;
    setIsReplayPlaying(false);
    setViewMode("stress");
    setAuditFilter(firstStep.filter);
    setSelectedHistoryId(firstStep.historyId);
    const actionResult = townTimelineAuditQueueActionResult(firstStep.actionId, branchHistory, firstStep.historyId);
    if (firstStep.actionId === "repair") {
      repairTownCommandTrace(firstStep.historyId);
    } else {
      reviewTownCommandProvenance(firstStep.historyId);
    }
    setSelectedHistoryId(actionResult.historyId);
    setAuditFilter(actionResult.filter);
    setLastAuditQueueActionResult(actionResult);
    historyPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const handleRunOutcomeStep = () => {
    if (!runOutcomeStep.isExecutable) return;
    if (runOutcomeStep.intent === "bootstrap") {
      void bootstrapTownRun();
      return;
    }
    if (runOutcomeStep.intent === "drain_audit") {
      handleTimelineAuditDrainNext();
      return;
    }
    if (runOutcomeStep.intent === "compare") {
      handleRunActionIntent("compare");
      return;
    }
    if (runOutcomeStep.intent === "complete_trace") {
      handleTraceCompletionBatchApply();
      return;
    }
    if (runOutcomeStep.intent === "manual_action") {
      handleRunActionIntent("manual_action", undefined, runOutcomeStep.manualActionId);
      return;
    }
    if (runOutcomeStep.intent === "scheduler") {
      handleSchedulerIntent();
      return;
    }
    if (runOutcomeStep.intent === "hold") {
      handleSchedulerIntent();
    }
  };
  const handleTimelineAuditProgressAction = (actionId: TownTimelineAuditProgressAction["id"]) => {
    if (actionId === "replay") {
      setViewMode("stress");
      setIsReplayPlaying(true);
      return;
    }
    if (actionId === "compare") {
      setIsReplayPlaying(false);
      setViewMode("operations");
      actionsPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (actionId === "complete_trace") {
      setIsReplayPlaying(false);
      handleTraceCompletionBatchApply();
      historyPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (actionId === "repair") {
      setIsReplayPlaying(false);
      setViewMode("stress");
      if (selectedHistory?.id) {
        const actionResult = townTimelineAuditQueueActionResult("repair", branchHistory, selectedHistory.id);
        repairTownCommandTrace(selectedHistory.id);
        setSelectedHistoryId(actionResult.historyId);
        setAuditFilter(actionResult.filter);
        setLastAuditQueueActionResult(actionResult);
      }
      historyPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (actionId === "review") {
      setIsReplayPlaying(false);
      setViewMode("stress");
      if (selectedHistory?.id) {
        const actionResult = townTimelineAuditQueueActionResult("review", branchHistory, selectedHistory.id);
        reviewTownCommandProvenance(selectedHistory.id);
        setSelectedHistoryId(actionResult.historyId);
        setAuditFilter(actionResult.filter);
        setLastAuditQueueActionResult(actionResult);
      }
      historyPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setIsReplayPlaying(false);
    void advanceTownRun();
  };
  const handleTraceCompletionApply = () => {
    if (!selectedHistory?.id || !selectedTraceCompletionPreview?.availableSteps.length) return;
    setLastTraceCompletionActionResult(summarizeTownDecisionTraceCompletionActionResult(selectedTraceCompletionPreview));
    setShouldAdvanceTraceCompletionFocus(true);
    completeTownDecisionTraceSignals(selectedHistory.id, observedTraceSignals, { includeMaintenance: true, includeResidentImpact: true });
  };
  useEffect(() => {
    if (!shouldAdvanceTraceCompletionFocus) return;
    setShouldAdvanceTraceCompletionFocus(false);
    if (decisionTraceCompletionFocus) {
      setSelectedHistoryId(decisionTraceCompletionFocus.historyId);
    }
  }, [decisionTraceCompletionFocus, shouldAdvanceTraceCompletionFocus]);
  useEffect(() => {
    previousIdentitySnapshotRef.current = snapshot;
  }, [snapshot]);
  useEffect(() => {
    if (!isAutopilotEnabled || !autopilotExecutionCommand.isExecutable || !autopilotExecutionCommand.actionId) return;
    const autopilotKey = `${snapshot.source.runId ?? "draft"}:${snapshot.tick}:${autopilotExecutionCommand.actionId}`;
    if (lastAutopilotKey.current === autopilotKey) return;
    const recommendation = snapshot.recommendations.find((candidate) => candidate.id === autopilotExecutionCommand.actionId);
    if (!recommendation) return;
    lastAutopilotKey.current = autopilotKey;
    void executeRecommendation(recommendation, {
      actor: "autopilot",
      command: {
        actionId: autopilotExecutionCommand.actionId,
        detail: autopilotExecutionCommand.detail,
        isExecutable: autopilotExecutionCommand.isExecutable,
        label: autopilotExecutionCommand.label,
        source: "execution_plan"
      },
      reason: autopilotDecision.reason,
      signals: autopilotObservedTraceSignals
    });
  }, [autopilotDecision.reason, autopilotExecutionCommand, autopilotObservedTraceSignals, executeRecommendation, isAutopilotEnabled, snapshot.recommendations, snapshot.source.runId, snapshot.tick]);

  useEffect(() => {
    if (!autopilotMaintenanceAction.shouldExecute) return;
    lastAutopilotKey.current = autopilotMaintenanceAction.key;
    handleTraceCompletionBatchApply();
  }, [autopilotMaintenanceAction]);

  useEffect(() => {
    if (!isReplayPlaying || replayFrames.length < 2) return;
    if (isReplayAtEnd) {
      setIsReplayPlaying(false);
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setSelectedHistoryId(replayStepHistoryId(replayFrames, selectedHistory?.id, 1) ?? null);
    }, replayIntervalMs);
    return () => window.clearTimeout(timeoutId);
  }, [isReplayAtEnd, isReplayPlaying, replayFrames, replayIntervalMs, selectedHistory?.id]);

  useEffect(() => {
    if (isReplayPlaying) {
      setViewMode("stress");
    }
  }, [isReplayPlaying]);

  return (
    <div className="app-shell">
      <aside className="left-rail" aria-label="沙盘概要">
        <div className="brand-lockup">
          <span className="brand-mark" />
          <div>
            <strong>Sim Sandbox</strong>
            <span>{connection.label}</span>
          </div>
        </div>

        <section className="rail-section">
          <p className="section-kicker">Scenario</p>
          <h1>{snapshot.label}</h1>
          <dl className="scenario-stats">
            <div>
              <dt>人口</dt>
              <dd>{population.toLocaleString("zh-CN")}</dd>
            </div>
            <div>
              <dt>速度</dt>
              <dd>{snapshot.speed}x</dd>
            </div>
            <div>
              <dt>Tick</dt>
              <dd>{snapshot.tick}</dd>
            </div>
          </dl>
          <div className={`source-pill source-${snapshot.source.mode}`}>
            <strong>{snapshot.source.mode}</strong>
            <span>{snapshot.source.runId ?? snapshot.source.detail}</span>
          </div>
        </section>

        <section className="rail-section">
          <p className="section-kicker">Policy</p>
          <div className="lever-stack">
            {snapshot.policyLevers.map((lever) => (
              <div className="lever-row" key={lever.id}>
                <span>
                  {lever.label}
                  {lever.source === "api" ? (
                    <small>{lever.activeEffectCount ?? 0} active / {lever.remainingTicks ?? 0} ticks / {lever.activeEffectEvidenceEventIds?.length ?? 0} evidence{policyPriorityLabel(lever.activeEffectPriorityScores)}</small>
                  ) : null}
                </span>
                <strong>
                  {typeof lever.value === "number" && lever.value <= 1 ? `${Math.round(lever.value * 100)}%` : `${lever.value}${lever.unit}`}
                </strong>
              </div>
            ))}
          </div>
        </section>
      </aside>

      <main className="sandbox-main">
        <header className="topbar">
          <div>
            <p className="section-kicker">Simulation</p>
            <h2>小镇推演沙盘</h2>
            <div className={`run-status run-status-${runStatus.tone}`}>
              <span>{runStatus.state}</span>
              <strong>{runStatus.title}</strong>
              <small>{runStatus.detail}</small>
              <div className={`run-readiness-summary readiness-${runReadinessSummary.tone}`}>
                {runReadinessSummary.label}
              </div>
              <button
                className="run-status-action"
                type="button"
                onClick={handleRunStatusAction}
                disabled={!isSchedulerRunActionEnabled}
                title={schedulerRunActionTitle}
              >
                {schedulerRunActionLabel}
              </button>
              <small className={`run-primary-action-hint hint-${primaryRunActionHint.tone}`}>
                {primaryRunActionHint.label}: {primaryRunActionHint.detail}
              </small>
              <small className={`run-automation-gate gate-${runAutomationGate.tone}`}>
                {runAutomationGate.label}: {runAutomationGate.detail}
              </small>
              <small className={`run-scheduler-intent scheduler-${schedulerIntent.tone}`}>
                Scheduler {schedulerIntent.kind}: {schedulerIntent.label} / {schedulerIntent.detail}
              </small>
              <small className={`run-outcome outcome-${runOutcome.tone}`}>
                {runOutcome.label}: {runOutcome.nextAction} / {runOutcome.detail}
              </small>
              <button
                className={`run-outcome-step step-${runOutcomeStep.tone}`}
                disabled={!runOutcomeStep.isExecutable}
                onClick={handleRunOutcomeStep}
                title={runOutcomeStep.detail}
                type="button"
              >
                {runOutcomeStep.label}
              </button>
              <div className={`run-roadmap roadmap-${runRoadmap.tone}`} aria-label="Run roadmap">
                <div className="run-roadmap-heading">
                  <strong>{runRoadmap.label}</strong>
                  <small>{runRoadmap.detail}</small>
                  <small>{runRoadmap.stageSummary}</small>
                </div>
                <div className="run-roadmap-stages">
                  {runRoadmap.stages.map((stage) => (
                    <span className={`roadmap-stage stage-${stage.state}`} key={stage.id} title={stage.detail}>
                      <strong>{stage.label}</strong>
                      <small>{stage.metric}</small>
                    </span>
                  ))}
                </div>
              </div>
              <div className="run-readiness-checks" aria-label="Run readiness checks">
                {runReadinessChecks.map((check) => (
                  <span className={`readiness-check readiness-${check.severity}`} key={check.id} title={check.detail}>
                    {check.label}
                  </span>
                ))}
              </div>
              {runPresentedNextActions.length ? (
                <div className="run-next-actions" aria-label="Run next actions">
                  <small className={`run-next-actions-summary next-${runNextActionSummary.tone}`}>
                    {runNextActionSummary.label}
                  </small>
                  {runPresentedNextActions.map((action) => (
                    <button
                      className={`run-next-action next-${action.severity} ${action.isPrimary ? "is-primary" : ""}`}
                      disabled={!action.isEnabled}
                      key={action.checkId}
                      onClick={() => handleRunActionIntent(action.intent, action.checkId, action.manualActionId)}
                      title={action.disabledReason ?? action.detail}
                      type="button"
                    >
                      {action.label}
                      {action.isPrimary ? <strong>Primary</strong> : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
          <div className="topbar-actions">
            <button className="secondary-action" type="button" onClick={() => void advanceTownRun()} disabled={!canAdvance}>
              {isAdvancing ? "Advancing" : "Next tick"}
            </button>
            <button className="secondary-action" type="button" onClick={() => void queueTownBackgroundAdvance()} disabled={!canQueueBackgroundAdvance}>
              {isQueueingBackgroundAdvance ? "Queueing" : "Queue tick"}
            </button>
            <button
              className={`autopilot-toggle autopilot-${autopilotDecision.state} gate-${runAutomationGate.tone} control-${autopilotControlState.tone} ${isAutopilotEnabled ? "is-active" : ""} ${autopilotControlState.isDisabled ? "is-held" : ""}`}
              type="button"
              onClick={() => setIsAutopilotEnabled((enabled) => !enabled)}
              disabled={autopilotControlState.isDisabled}
              title={autopilotControlState.detail}
            >
              <strong>{autopilotControlState.label}</strong>
              <span>{autopilotDecision.label}</span>
              <small>{autopilotDecision.reason}</small>
              <small className={`autopilot-execution-preview preview-${autopilotExecutionPreview.tone}`}>
                {autopilotExecutionPreview.label}: {autopilotExecutionPreview.detail}
              </small>
              <small className={`autopilot-execution-readiness readiness-${autopilotExecutionReadiness.tone}`}>
                {autopilotExecutionReadiness.label}: {autopilotExecutionReadiness.detail}
              </small>
              <small className={`autopilot-recovery recovery-${autopilotRecoverySummary.tone}`}>
                {autopilotRecoverySummary.label}: {autopilotRecoverySummary.detail}
              </small>
              <small className={`autopilot-maintenance maintenance-${autopilotMaintenanceAction.tone}`}>
                {autopilotMaintenanceAction.label}: {autopilotMaintenanceAction.detail}
              </small>
              <small className={`autopilot-execution-command ${autopilotExecutionCommand.isExecutable ? "command-ready" : "command-blocked"}`}>
                Command: {autopilotExecutionCommand.label}
              </small>
              <small className={`autopilot-trace-summary trace-${autopilotTraceSummary.tone}`}>
                {autopilotTraceSummary.label}: {autopilotTraceSummary.detail}
              </small>
              <small>{runAutomationGate.label}: {runAutomationGate.detail}</small>
              {timelineGuardHoldSummary ? <small>{timelineGuardHoldSummary.reason}</small> : null}
              {timelineGuardHoldSummary ? <small>{timelineGuardHoldSummary.nextAction}</small> : null}
              <small className="autopilot-signals">{formatAutopilotSignals(autopilotObservedTraceSignals)}</small>
            </button>
            <div className="manual-action-strip" aria-label="Manual policies">
              {guardRecommendedManualAction ? (
                <button
                  className="manual-action-button is-recommended"
                  type="button"
                  onClick={() => executeManualActionWithSchedulerTrace(guardRecommendedManualAction)}
                  disabled={!canAdvance || !guardRecommendedManualAction.request.intents?.length}
                  title={timelineGuardHoldSummary?.nextAction}
                >
                  <strong>Guard recommendation</strong>
                  <span>{guardRecommendedManualAction.label}</span>
                  <small>{manualActionMeta(guardRecommendedManualAction.targetLabels, manualActionPreviews[guardRecommendedManualAction.id], calibrationSummary)}</small>
                </button>
              ) : null}
              {manualActions.map((action) => (
                <button
                  className={`manual-action-button ${action.id === guardRecommendedManualActionId ? "is-recommended" : ""}`}
                  key={action.id}
                  type="button"
                  onClick={() => void executeManualAction(action)}
                  disabled={!canAdvance || !action.request.intents?.length}
                >
                  <strong>{action.label}</strong>
                  <span>{action.meta}</span>
                  <small>{manualActionMeta(action.targetLabels, manualActionPreviews[action.id], calibrationSummary)}</small>
                </button>
              ))}
            </div>
            <button className="primary-action" type="button" onClick={() => void bootstrapTownRun()} disabled={isBootstrapping}>
              {isBootstrapping ? "创建中" : "新建小镇"}
            </button>
            <div className="segmented-control" aria-label="视图模式">
              {VIEW_MODES.map((mode) => (
                <button
                  className={mode.id === viewMode ? "is-active" : ""}
                  key={mode.id}
                  type="button"
                  onClick={() => setViewMode(mode.id)}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>
        </header>

        <section className={`canvas-shell view-${viewMode} ${isReplayPlaying ? "is-replay-playing" : ""}`} aria-label="小镇运行态">
          {isReplayPlaying ? (
            <div className="replay-canvas-badge">
              <span>Replay</span>
              <strong>{replayPosition} / {replayFrames.length}</strong>
            </div>
          ) : null}
          <TownSandboxCanvas highlightObjectIds={highlightedObjectIds} snapshot={snapshot} />
          <div className="resident-render-overlay" aria-label="Resident render layer">
            <div>
              <span>Residents</span>
              <strong>{residentRenderLayer.label}</strong>
            </div>
            <small>{residentRenderLayer.activeResidents} active / {residentRenderLayer.highlightedResidents} highlighted</small>
            <small>{residentRenderLayer.watchLabel}</small>
            <small>home {residentRenderLayer.phaseCounts.home} / work {residentRenderLayer.phaseCounts.work} / service {residentRenderLayer.phaseCounts.service} / commute {residentRenderLayer.phaseCounts.commute}</small>
            <div className="resident-kind-legend">
              {residentRenderLayer.kinds.map((kind) => (
                <span className={`resident-kind-dot kind-${kind.id}`} key={kind.id}>
                  {kind.label} {kind.count}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="event-strip" aria-label="事件流">
          {snapshot.events.map((event) => (
            <article className={`event-chip severity-${event.severity}`} key={event.id}>
              <span>{event.severity}</span>
              <strong>{event.title}</strong>
              {event.detail ? <small>{event.detail}</small> : null}
            </article>
          ))}
        </section>
      </main>

      <aside className="right-panel" aria-label="运行指标">
        <section className={`panel-section layer-topology topology-${layerTopology.tone}`} ref={layerTopologyPanelRef}>
          <div className="panel-heading">
            <p className="section-kicker">Layers</p>
            <strong>{layerTopology.label}</strong>
          </div>
          <small className="layer-topology-detail">{layerTopology.detail}</small>
          <small className={`layer-topology-next layer-${layerTopology.nextAction.tone}`}>
            {layerTopology.nextAction.label}: {layerTopology.nextAction.detail}
          </small>
          <div className="layer-topology-list" aria-label="Layer topology">
            {layerTopology.layers.map((layer) => (
              <div className={`layer-topology-row layer-${layer.tone}`} key={layer.id}>
                <span>{layer.label}</span>
                <strong>{layer.state}</strong>
                <small>{layer.contract}</small>
                <em>{layer.detail}</em>
              </div>
            ))}
          </div>
        </section>

        {snapshot.recommendations.length ? (
          <section className="panel-section" ref={actionsPanelRef}>
            <div className="panel-heading">
              <p className="section-kicker">Actions</p>
              <strong>{snapshot.recommendations.length} option</strong>
            </div>
            <div className="connection-banner">
              <strong>Policy budget: {policyAffordability.state}</strong>
              <span>{policyAffordability.affordableCount}/{policyAffordability.recommendationCount} affordable / cost {policyAffordability.totalCost} / budget {policyAffordability.budgetCurrent}</span>
            </div>
            {bestBranch ? (
              <div className="branch-comparison" aria-label="Branch comparison">
                <div className="branch-comparison-summary">
                  <div>
                    <span>Best branch</span>
                    <strong>{bestBranch.label}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => bestRecommendation ? void executeRecommendation(bestRecommendation) : undefined}
                    disabled={!canAdvance || !bestRecommendation}
                  >
                    Execute
                  </button>
                </div>
                <div className="branch-row branch-row-head">
                  <span>Rank</span>
                  <span>Plan</span>
                  <span>Score</span>
                  <span>Source</span>
                </div>
                {branchRows.map((row) => (
                  <div className={`branch-row ${row.rank === 1 ? "is-best" : ""}`} key={row.actionId}>
                    <span>#{row.rank}</span>
                    <strong>{row.strategy ?? row.verdict}</strong>
                    <span>{Math.round(row.score * 100)}</span>
                    <span>
                      {row.source}
                      {row.stressDelta === undefined ? "" : ` ${formatSigned(row.stressDelta)}`}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="recommendation-list">
              {snapshot.recommendations.map((recommendation) => (
                <article className="recommendation-card" key={recommendation.id}>
                  <div>
                    <RecommendationPreview
                      preview={recommendationPreviews[recommendation.id] ?? previewTownRecommendation(snapshot, recommendation)}
                      recommendation={recommendation}
                    />
                  </div>
                  <button type="button" onClick={() => void executeRecommendation(recommendation)} disabled={!canAdvance}>
                    {Math.round(recommendation.confidence * 100)}%
                  </button>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {lastActionImpact ? (
          <section className={`panel-section action-impact verdict-${lastActionImpact.verdict}`}>
            <div className="panel-heading">
              <p className="section-kicker">Impact</p>
              <strong>{lastActionImpact.verdict}</strong>
            </div>
            <div className="impact-summary">
              <strong>{lastActionImpact.actionTitle}</strong>
              <span>
                Tick {lastActionImpact.tickFrom}
                {" -> "}
                {lastActionImpact.tickTo}
              </span>
            </div>
            <dl className="impact-grid">
              <div>
                <dt>Stress</dt>
                <dd>{formatSigned(lastActionImpact.stressDelta)}</dd>
              </div>
              <div>
                <dt>Residents</dt>
                <dd>{formatSigned(lastActionImpact.residentStressDelta ?? 0)}</dd>
              </div>
              <div>
                <dt>Need</dt>
                <dd>{formatSigned(lastActionImpact.residentServiceNeedDelta ?? 0)}</dd>
              </div>
              <div>
                <dt>Resources</dt>
                <dd>{formatSigned(lastActionImpact.resourceDelta)}</dd>
              </div>
              <div>
                <dt>Watch</dt>
                <dd>
                  {formatSigned(lastActionImpact.strainedDistrictDelta)}
                  {" / "}
                  {formatSigned(lastActionImpact.strainedResidentDelta ?? 0)}
                </dd>
              </div>
            </dl>
            {lastActionImpact.residentLifecycleEvents?.length ? (
              <div className="branch-history-signals">
                {lastActionImpact.residentLifecycleEvents.slice(0, 4).map((event) => (
                  <span className={event.severity === "risk" ? "signal-warn" : event.severity === "watch" ? "signal-neutral" : "signal-good"} key={event.id}>
                    {event.residentLabel}: {event.type} / {event.detail}
                  </span>
                ))}
              </div>
            ) : null}
            <div className="branch-history-signals">
              <span className={residentBehaviorCoverage.state === "missed" ? "signal-warn" : residentBehaviorCoverage.state === "covered" ? "signal-good" : "signal-neutral"}>
                behavior coverage {residentBehaviorCoverage.state}: {residentBehaviorCoverage.coveredCount}/{residentBehaviorCoverage.totalIntentCount} intents / {residentBehaviorCoverage.highCoveredCount}/{residentBehaviorCoverage.highIntentCount} high
              </span>
              <span className={residentBehaviorCoverageTrend.state === "stuck" ? "signal-warn" : residentBehaviorCoverageTrend.state === "covered" ? "signal-good" : "signal-neutral"}>
                behavior trend {residentBehaviorCoverageTrend.state}: streak {residentBehaviorCoverageTrend.consecutiveMissedHigh} / high {Math.round(residentBehaviorCoverageTrend.highCoverageRate * 100)}%
              </span>
              <span className={residentBehaviorCoverageIntensity.state === "intensified" ? "signal-warn" : residentBehaviorCoverageIntensity.state === "boosted" ? "signal-neutral" : "signal-good"}>
                behavior intensity {residentBehaviorCoverageIntensity.state}: relief x{residentReliefMultiplier} / review x{residentBehaviorCoverageIntensity.dossierReviewMultiplier}
              </span>
              {residentBehaviorCoverage.items.slice(0, 4).map((item) => (
                <span className={item.covered ? "signal-good" : item.priority === "high" ? "signal-warn" : "signal-neutral"} key={item.intentId}>
                  {item.residentLabel}: {item.type} / {item.covered ? "covered" : "open"}
                </span>
              ))}
            </div>
          </section>
        ) : null}

        {branchHistory.length ? (
          <section className="panel-section branch-history" ref={historyPanelRef}>
            <div className="panel-heading">
              <p className="section-kicker">History</p>
              <strong>{branchHistory.length} runs</strong>
            </div>
            <div className={`timeline-audit-summary audit-${timelineAuditSummary.risk}`}>
              <div>
                <span>Audit</span>
                <strong>{timelineAuditSummary.title}</strong>
                <small>{timelineAuditSummary.summary}</small>
              </div>
              <dl>
                {AUDIT_FILTERS.map((filter) => (
                  <div key={filter.id}>
                    <dt>{filter.label}</dt>
                    <dd>
                      <button
                        className={auditFilter === filter.id ? "is-active" : ""}
                        type="button"
                        aria-pressed={auditFilter === filter.id}
                        onClick={() => setAuditFilter(filter.id)}
                      >
                        {auditFilterCount(timelineAuditSummary, filter.id)}
                      </button>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className={`branch-timeline timeline-${timelineSummary.status}`}>
              <div>
                <span>Timeline</span>
                <strong>{timelineSummary.status}</strong>
                <small>{timelineSummary.summary}</small>
                <small>{timelineSummary.statusReason}</small>
                <small>{timelineSummary.nextAction}</small>
                <small>{residentCareEffectiveness.label} / {residentCareEffectiveness.state} / stress {formatSigned(residentCareEffectiveness.stressDelta)} / need {formatSigned(residentCareEffectiveness.serviceNeedDelta)}</small>
              </div>
              <dl>
                <div>
                  <dt>Improved</dt>
                  <dd>{timelineSummary.improvedRuns}</dd>
                </div>
                <div>
                  <dt>Auto</dt>
                  <dd>{timelineSummary.autopilotRuns}</dd>
                </div>
                <div>
                  <dt>Trace</dt>
                  <dd>
                    <span>{timelineSummary.commandCoverageLabel}</span>
                    <small>{timelineSummary.traceSourceLabel}</small>
                    <small className={`timeline-trace-coverage trace-${decisionTraceCoverage.tone}`}>
                      {decisionTraceCoverage.label}: {decisionTraceCoverage.detail}
                    </small>
                    <small className={`timeline-trace-coverage trace-${decisionTraceMaintenanceCoverage.tone}`}>
                      {decisionTraceMaintenanceCoverage.label}: {decisionTraceMaintenanceCoverage.detail}
                    </small>
                    {decisionTraceMaintenanceCoverageFocus ? (
                      <small className={`timeline-trace-coverage trace-${decisionTraceMaintenanceCoverageFocus.tone}`}>
                        Next maintenance: {decisionTraceMaintenanceCoverageFocus.actionLabel} / {decisionTraceMaintenanceCoverageFocus.actionDetail}
                      </small>
                    ) : null}
                    <small className={`timeline-trace-coverage trace-${traceCompletionBatchPlan.tone}`}>
                      {traceCompletionBatchPlan.label}: {traceCompletionBatchPlan.detail}
                    </small>
                    {decisionTraceCoverageFocus ? (
                      <small className={`timeline-trace-coverage trace-${decisionTraceCoverageFocus.tone}`}>
                        Next focus: {decisionTraceCoverageFocus.actionLabel} / {decisionTraceCoverageFocus.actionDetail}
                      </small>
                    ) : null}
                    {lastTraceCompletionActionResult ? (
                      <small className={`timeline-trace-coverage trace-${lastTraceCompletionActionResult.tone}`}>
                        {lastTraceCompletionActionResult.label}: {lastTraceCompletionActionResult.detail}
                      </small>
                    ) : null}
                    {traceCompletionBatchPlan.completableRuns ? (
                      <button className="timeline-trace-batch-action" type="button" onClick={handleTraceCompletionBatchApply}>
                        Apply batch
                      </button>
                    ) : null}
                  </dd>
                </div>
                <div>
                  <dt>Stress</dt>
                  <dd>{formatSigned(timelineSummary.netStressDelta)}</dd>
                </div>
                <div>
                  <dt>Residents</dt>
                  <dd>{formatSigned(timelineSummary.netResidentStressDelta)}</dd>
                </div>
                <div>
                  <dt>Need</dt>
                  <dd>{formatSigned(timelineSummary.netResidentServiceNeedDelta)}</dd>
                </div>
                <div>
                  <dt>Resource</dt>
                  <dd>{formatSigned(timelineSummary.netResourceDelta)}</dd>
                </div>
                <div>
                  <dt>Impacted</dt>
                  <dd>{timelineSummary.impactedResidentSamples}</dd>
                </div>
              </dl>
            </div>
            <div className={`timeline-audit-guidance audit-${timelineAuditOutcome.severity}`}>
              <div>
                <span>Guidance</span>
                <strong>{timelineAuditGuidance.title}</strong>
                <small>{timelineAuditGuidance.detail}</small>
                <small>{nextAuditFocusSummary.title}</small>
                <small>{nextAuditFocusSummary.detail}</small>
                <small>{nextAuditFocusStatus.title}: {nextAuditFocusStatus.detail}</small>
                <small>{timelineAuditOutcome.title}: {timelineAuditOutcome.detail}</small>
                <small className={`timeline-repair-status repair-${timelineRepairStatus.tone}`}>
                  {timelineRepairStatus.title}: {timelineRepairStatus.detail}
                </small>
                <small className={`timeline-repair-status repair-${timelineAuditQueue.tone}`}>
                  {timelineAuditQueue.label}: {timelineAuditQueue.detail}
                </small>
                <small className={`timeline-repair-status repair-${timelineAuditQueueDrainPlan.tone}`}>
                  {timelineAuditQueueDrainPlan.label}: {timelineAuditQueueDrainPlan.detail}
                </small>
                <small className={`timeline-repair-status repair-${timelineAuditQueueDrainBatchReadiness.tone}`}>
                  {timelineAuditQueueDrainBatchReadiness.label}: {timelineAuditQueueDrainBatchReadiness.detail}
                </small>
                <small className={`timeline-repair-status repair-${timelineAuditQueueDrainBatchScope.tone}`}>
                  {timelineAuditQueueDrainBatchScope.label}: {timelineAuditQueueDrainBatchScope.coverageLabel} / {timelineAuditQueueDrainBatchScope.detail}
                </small>
                <small className={`timeline-repair-status repair-${timelineAuditQueueDrainThroughput.tone}`}>
                  {timelineAuditQueueDrainThroughput.label}: {timelineAuditQueueDrainThroughput.detail}
                </small>
                <small className={`timeline-repair-status repair-${timelineAuditQueueDrainPhaseTransition.tone}`}>
                  {timelineAuditQueueDrainPhaseTransition.label}: {timelineAuditQueueDrainPhaseTransition.detail}
                </small>
                <small className={`timeline-repair-status repair-${timelineAuditQueueDrainSchedulerGate.tone}`}>
                  {timelineAuditQueueDrainSchedulerGate.label}: {timelineAuditQueueDrainSchedulerGate.detail}
                </small>
                <small className={`timeline-repair-status repair-${timelineAuditQueueDrainNextOutcome.tone}`}>
                  {timelineAuditQueueDrainNextOutcome.label}: {timelineAuditQueueDrainNextOutcome.detail}
                </small>
                <small className={`timeline-repair-status repair-${timelineAuditQueueActionSummary.tone}`}>
                  {timelineAuditQueueActionSummary.label}: {timelineAuditQueueActionSummary.detail}
                </small>
                <small>SOP {timelineAuditOutcomeProgress.label}: {timelineAuditOutcomeProgress.currentLabel}</small>
                <small>{timelineAuditOutcomeProgress.doneLabel}</small>
                <div className="timeline-audit-progress" aria-label="Audit SOP progress">
                  <span style={{ width: `${Math.round(timelineAuditOutcomeProgress.ratio * 100)}%` }} />
                </div>
                <div className="timeline-audit-steps">
                  {timelineAuditOutcomeSteps.map((step) => (
                    <span className={`step-${step.state}`} key={step.id}>{step.label}</span>
                  ))}
                </div>
              </div>
              <div className="timeline-audit-guidance-actions">
                <small className={`timeline-audit-action-summary action-${timelineAuditActionSummary.tone}`}>
                  {timelineAuditActionSummary.primaryActionLabel}: {timelineAuditActionSummary.label} / {timelineAuditActionSummary.primaryActionDetail}
                </small>
                <div className={`timeline-audit-guidance-action action-${timelineAuditQueueDrainButtonAffordance.tone}`}>
                  <button
                    type="button"
                    onClick={handleTimelineAuditDrainNext}
                    disabled={!timelineAuditQueueDrainButtonAffordance.isEnabled}
                    title={timelineAuditQueueDrainButtonAffordance.title}
                  >
                    {timelineAuditQueueDrainButtonAffordance.label}
                  </button>
                  <small>{timelineAuditQueueDrainButtonAffordance.detail}</small>
                </div>
                <button
                  type="button"
                  onClick={() => setAuditFilter(timelineAuditGuidance.recommendedFilter)}
                  disabled={auditFilter === timelineAuditGuidance.recommendedFilter}
                >
                  {timelineAuditGuidance.recommendedFilter}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!nextAuditFocus?.focusHistoryId) return;
                    setAuditFilter(timelineAuditGuidance.recommendedFilter);
                    setSelectedHistoryId(nextAuditFocus.focusHistoryId);
                  }}
                  disabled={!nextAuditFocusSummary.focusHistoryId || nextAuditFocusStatus.state === "active"}
                >
                  {nextAuditFocusSummary.actionLabel}
                </button>
                {timelineAuditAvailableActions.map((action) => (
                  <div className={`timeline-audit-guidance-action action-${action.tone}`} key={action.id}>
                    <button
                      type="button"
                      onClick={() => handleTimelineAuditProgressAction(action.id)}
                      disabled={!action.isEnabled}
                      title={action.disabledReason}
                    >
                      {action.label}
                    </button>
                    <small>{action.disabledReason ?? action.effect}</small>
                  </div>
                ))}
              </div>
            </div>
            <div className="timeline-audit-feed" aria-label="Timeline audit events">
              {filteredTimelineAuditEvents.map((event) => (
                <button
                  className={`timeline-audit-event audit-${event.severity} ${event.focusHistoryId === selectedHistory?.id ? "is-selected" : ""}`}
                  disabled={!event.focusHistoryId}
                  key={event.id}
                  type="button"
                  onClick={() => {
                    if (event.focusHistoryId) setSelectedHistoryId(event.focusHistoryId);
                  }}
                >
                  <span>{event.kind}{event.tick === undefined ? "" : ` / T${event.tick}`}</span>
                  <strong>{event.title}</strong>
                  <small>{event.detail}</small>
                  <em>{event.meta}</em>
                </button>
              ))}
              {filteredTimelineAuditEvents.length ? null : (
                <p className="timeline-audit-empty">No {auditFilter} events in this audit window.</p>
              )}
            </div>
            {replayFrames.length ? (
              <>
                <div className="branch-replay-controls">
                  <button type="button" onClick={() => setSelectedHistoryId(replayStepHistoryId(replayFrames, selectedHistory?.id, -1) ?? null)}>
                    Prev
                  </button>
                  <button
                    className={isReplayPlaying ? "is-active" : ""}
                    type="button"
                    onClick={() => setIsReplayPlaying((playing) => !playing)}
                    disabled={replayFrames.length < 2}
                  >
                    {isReplayPlaying ? "Pause" : "Play"}
                  </button>
                  <div className="replay-speed-control" aria-label="Replay speed">
                    {REPLAY_SPEEDS.map((speed) => (
                      <button
                        className={speed.id === replaySpeed ? "is-active" : ""}
                        key={speed.id}
                        type="button"
                        onClick={() => setReplaySpeed(speed.id)}
                      >
                        {speed.label}
                      </button>
                    ))}
                  </div>
                  <span>{replayPosition} / {replayFrames.length}</span>
                  <button type="button" onClick={() => setSelectedHistoryId(replayStepHistoryId(replayFrames, selectedHistory?.id, 1) ?? null)}>
                    Next
                  </button>
                </div>
                <div className="branch-replay-strip" aria-label="Run replay frames">
                  {replayFrames.map((frame) => (
                    <button
                      className={`replay-frame verdict-${frame.verdict} ${frame.isSelected ? "is-selected" : ""}`}
                      key={frame.historyId}
                      type="button"
                      onClick={() => setSelectedHistoryId(frame.historyId)}
                    >
                      <span>T{frame.tick}</span>
                      <strong>{frame.label}</strong>
                      <small>{frame.actor}{frame.commandSummary ? ` / ${frame.commandSummary}` : ""} / stress {frame.stressLabel} ({frame.cumulativeStressLabel}) / res {frame.resourceLabel} ({frame.cumulativeResourceLabel})</small>
                      {frame.traceCoverageLabel ? <small className={`trace-${frame.traceCoverageTone ?? "empty"}`}>{frame.traceCoverageLabel}</small> : null}
                      {frame.decisionSummary ? <small>{frame.decisionSummary}</small> : null}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
            <div className={`branch-calibration calibration-${calibrationSummary.verdict}`}>
              <div>
                <span>Calibration</span>
                <strong>{calibrationSummary.verdict}</strong>
              </div>
              <dl>
                <div>
                  <dt>Samples</dt>
                  <dd>{calibrationSummary.sampleCount}</dd>
                </div>
                <div>
                  <dt>Avg error</dt>
                  <dd>{formatSigned(calibrationSummary.averageError)}</dd>
                </div>
                <div>
                  <dt>Worst error</dt>
                  <dd>{formatSigned(calibrationSummary.worstError)}</dd>
                </div>
                <div>
                  <dt>Bias</dt>
                  <dd>{calibrationSummary.bias}</dd>
                </div>
              </dl>
              {calibrationSummary.worstEntryId && calibrationSummary.worstEntryTitle ? (
                <button
                  className="branch-calibration-review"
                  type="button"
                  onClick={() => setSelectedHistoryId(calibrationSummary.worstEntryId ?? null)}
                >
                  Review: {calibrationSummary.worstEntryTitle}
                </button>
              ) : null}
              <small>{calibrationSummary.explanation}</small>
              <small>{calibrationSummary.nextAction}</small>
            </div>
            {selectedHistoryDetail ? (
              <div className={`branch-history-detail verdict-${selectedHistoryDetail.verdict}`}>
                <div className="branch-history-detail-heading">
                  <div>
                    <span>Selected run</span>
                    <strong>{selectedHistoryDetail.title}</strong>
                    <small>{selectedHistoryDetail.previewSummary}</small>
                    {selectedHistoryDetail.decisionSummary ? <small>{selectedHistoryDetail.decisionSummary}</small> : null}
                    {selectedHistoryDetail.traceSummary ? (
                      <small className={`history-trace-summary trace-${selectedHistoryDetail.traceSummary.tone}`}>
                        {selectedHistoryDetail.traceSummary.label}: {selectedHistoryDetail.traceSummary.detail}
                      </small>
                    ) : null}
                    {selectedHistoryDetail.traceAction ? (
                      <small className={`history-trace-summary trace-${selectedHistoryDetail.traceAction.tone}`}>
                        {selectedHistoryDetail.traceAction.label}: {selectedHistoryDetail.traceAction.detail}
                      </small>
                    ) : null}
                    {selectedTraceCompletionPreview && selectedHistoryDetail.traceCompletionSteps.length ? (
                      <small className={`history-trace-summary trace-${selectedTraceCompletionPreview.tone}`}>
                        {selectedTraceCompletionPreview.label}: {selectedTraceCompletionPreview.detail}
                      </small>
                    ) : null}
                    {selectedHistoryDetail.schedulerSummary ? <small>{selectedHistoryDetail.schedulerSummary}</small> : null}
                    {selectedHistoryDetail.maintenanceSummary ? <small>{selectedHistoryDetail.maintenanceSummary}</small> : null}
                    {selectedHistoryDetail.roadmapSummary ? <small>{selectedHistoryDetail.roadmapSummary}</small> : null}
                    {selectedHistoryDetail.residentCareOutcomeSummary ? <small>{selectedHistoryDetail.residentCareOutcomeSummary}</small> : null}
                    {selectedHistoryDetail.householdImpactSummary ? <small>{selectedHistoryDetail.householdImpactSummary}</small> : null}
                    {selectedHistoryDetail.residentLayerSummary ? <small>{selectedHistoryDetail.residentLayerSummary}</small> : null}
                    {selectedHistoryDetail.residentLifecycleSummary ? <small>{selectedHistoryDetail.residentLifecycleSummary}</small> : null}
                    {selectedHistoryDetail.residentImpactSummary ? <small>{selectedHistoryDetail.residentImpactSummary}</small> : null}
                    {selectedHistoryDetail.commandSummary ? <small>{selectedHistoryDetail.commandSummary}</small> : null}
                  </div>
                  <em>{selectedHistoryDetail.targetSummary}</em>
                </div>
                <span>{selectedHistoryDetail.subtitle}</span>
                {selectedHistoryDetail.targetLabels.length ? (
                  <div className="branch-history-targets">
                    {selectedHistoryDetail.targetLabels.map((targetLabel) => (
                      <span key={targetLabel}>{targetLabel}</span>
                    ))}
                  </div>
                ) : null}
                {selectedHistoryDetail.decisionSignals.length ? (
                  <div className="branch-history-signals">
                    {selectedHistoryDetail.decisionSignals.map((signal) => (
                      <span className={`signal-${signal.tone}`} key={`${signal.label}-${signal.value}`}>
                        {signal.label}: {signal.value}
                      </span>
                    ))}
                  </div>
                ) : null}
                {selectedHistoryDetail.residentImpactTraceSummaries.length ? (
                  <div className="branch-history-signals">
                    {selectedHistoryDetail.residentImpactTraceSummaries.map((summary, index) => (
                      <span className={selectedHistoryDetail.residentImpactTraces[index]?.stressDelta <= 0 && selectedHistoryDetail.residentImpactTraces[index]?.serviceNeedDelta <= 0 ? "signal-good" : "signal-warn"} key={selectedHistoryDetail.residentImpactTraces[index]?.id ?? summary}>
                        {summary}
                      </span>
                    ))}
                  </div>
                ) : null}
                {selectedHistoryDetail.residentLifecycleEventSummaries.length ? (
                  <div className="branch-history-signals">
                    {selectedHistoryDetail.residentLifecycleEventSummaries.map((summary, index) => (
                      <span className={selectedHistoryDetail.residentLifecycleEvents[index]?.severity === "risk" ? "signal-warn" : selectedHistoryDetail.residentLifecycleEvents[index]?.severity === "watch" ? "signal-neutral" : "signal-good"} key={selectedHistoryDetail.residentLifecycleEvents[index]?.id ?? summary}>
                        {summary}
                      </span>
                    ))}
                  </div>
                ) : null}
                {selectedHistoryDetail.householdImpactTraceSummaries.length ? (
                  <div className="branch-history-signals">
                    {selectedHistoryDetail.householdImpactTraceSummaries.map((summary) => (
                      <span className={summary.includes("stress -") || summary.includes("care -") || summary.includes("resource -") ? "signal-good" : "signal-warn"} key={summary}>
                        {summary}
                      </span>
                    ))}
                  </div>
                ) : null}
                {selectedHistoryDetail.traceCompletionSteps.length ? (
                  <div className="branch-history-trace-steps">
                    {selectedHistoryDetail.traceCompletionSteps.map((step) => (
                      <span key={step.signalLabel} title={step.detail}>
                        {step.label}
                      </span>
                    ))}
                    {selectedTraceCompletionPreview?.availableSteps.length ? (
                      <button type="button" onClick={handleTraceCompletionApply}>
                        Apply derived signals
                      </button>
                    ) : null}
                  </div>
                ) : null}
                <dl>
                  {selectedHistoryDetail.rows.map((row) => (
                    <div key={row.label}>
                      <dt>{row.label}</dt>
                      <dd>{row.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}
            <div className="branch-history-list">
              {branchHistory.map((entry) => (
                <article className={`branch-history-row verdict-${entry.verdict} ${selectedHistory?.id === entry.id ? "is-selected" : ""}`} key={entry.id}>
                  <button type="button" onClick={() => setSelectedHistoryId(entry.id)} aria-label={`Highlight ${entry.actionTitle}`} />
                  <div>
                    <strong>{entry.actionTitle}</strong>
                    <span>
                      Tick {entry.tickFrom}
                      {" -> "}
                      {entry.tickTo}
                      {entry.strategy ? ` / ${entry.strategy}` : ""}
                    </span>
                  </div>
                  <dl>
                    <div>
                      <dt>Score</dt>
                      <dd>{entry.previewScore === undefined ? "--" : Math.round(entry.previewScore * 100)}</dd>
                    </div>
                    <div>
                      <dt>Stress</dt>
                      <dd>{formatSigned(entry.stressDelta)}</dd>
                    </div>
                  </dl>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        <section className="panel-section">
          <div className="panel-heading">
            <p className="section-kicker">Resources</p>
            <strong>{snapshot.simulatedHour.toFixed(1)}h</strong>
          </div>
          <div className={`connection-banner source-${connection.mode}`}>
            <strong>{connection.label}</strong>
            <span>{connection.detail ?? connection.runId ?? "standalone"}</span>
            {draftPreview ? (
              <dl className="draft-preview-stats">
                <div>
                  <dt>Regions</dt>
                  <dd>{draftPreview.preview.draft.summary.regionCount}</dd>
                </div>
                <div>
                  <dt>Routes</dt>
                  <dd>{draftPreview.preview.draft.summary.routeCount}</dd>
                </div>
                <div>
                  <dt>Residents</dt>
                  <dd>{draftPreview.preview.draft.summary.residentCount}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>{draftPreview.preview.draft.readiness.status}</dd>
                </div>
              </dl>
            ) : null}
          </div>
          <div className="resource-grid">
            {snapshot.resources.map((resource) => {
              const ratio = resource.current / resource.capacity;
              return (
                <article className={`resource-tile resource-${resource.kind}`} key={resource.kind}>
                  <span>{resource.label}</span>
                  <strong>
                    {resource.current}
                    <small>{resource.unit}</small>
                  </strong>
                  <div className="meter-track">
                    <span style={{ width: `${Math.round(ratio * 100)}%` }} />
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section className="panel-section">
          <div className="panel-heading">
            <p className="section-kicker">Districts</p>
            <strong>{strainedDistricts.length} watch</strong>
          </div>
          <div className="district-list">
            {snapshot.districts.map((district) => (
              <article className={`district-row ${highlightedObjectIds.includes(district.id) ? "is-highlighted" : ""}`} key={district.id}>
                <div>
                  <strong>{district.name}</strong>
                  <span>{Math.round(district.population).toLocaleString("zh-CN")} people</span>
                </div>
                <meter min={0} max={1} optimum={0.25} high={0.7} value={district.stress} />
              </article>
            ))}
          </div>
        </section>

        <section className="panel-section">
          <div className="panel-heading">
            <p className="section-kicker">Facilities</p>
            <strong>{snapshot.facilities.length} active</strong>
          </div>
          <div className="district-list">
            {snapshot.facilities.map((facility) => {
              const queueState = facility.serviceQueueState ?? "clear";
              const serviceLoad = facility.serviceCapacity ? Math.min(1, (facility.serviceDemandCount ?? 0) / Math.max(1, facility.serviceCapacity)) : facility.load;
              return (
                <article className={`district-row ${highlightedObjectIds.includes(facility.id) || queueState === "critical" ? "is-highlighted" : ""}`} key={facility.id}>
                  <div>
                    <strong>{facility.name}</strong>
                    <span>{facility.kind} / load {Math.round(facility.load * 100)}%</span>
                    <small>
                      service {queueState}: {facility.serviceServedCount ?? 0}/{facility.serviceDemandCount ?? 0} served / wait {facility.serviceWaitingCount ?? 0} / cap {facility.serviceCapacity ?? "--"}
                    </small>
                  </div>
                  <meter min={0} max={1} optimum={0.25} high={0.7} value={serviceLoad} />
                </article>
              );
            })}
          </div>
        </section>

        <section className="panel-section">
          <div className="panel-heading">
            <p className="section-kicker">Residents</p>
            <strong>{residentCohortPopulation.toLocaleString("zh-CN")} sampled</strong>
          </div>
          <div className="district-list">
            {snapshot.residentCohorts.map((cohort) => (
              <article className={`district-row ${highlightedObjectIds.includes(cohort.id) || highlightedObjectIds.includes(cohort.districtId) ? "is-highlighted" : ""}`} key={cohort.id}>
                <div>
                  <strong>{cohort.name}</strong>
                  <span>{cohort.kind} / {cohort.size.toLocaleString("zh-CN")} residents / need {Math.round(cohort.serviceNeed * 100)}%</span>
                </div>
                <meter min={0} max={1} optimum={0.25} high={0.7} value={cohort.stress} />
              </article>
            ))}
          </div>
          {stressedResidentCohorts.length ? <small>{stressedResidentCohorts.length} cohort{stressedResidentCohorts.length === 1 ? "" : "s"} over stress watch.</small> : null}
        </section>

        <section className="panel-section">
          <div className="panel-heading">
            <p className="section-kicker">Households</p>
            <strong>{residentHouseholdPressure.queueState} / {residentHouseholdPressure.householdCount} tracked</strong>
          </div>
          {residentHouseholdPressure.topItems.length ? (
            <div className="branch-history-signals">
              {residentHouseholdPressure.topItems.map((item) => (
                <span className={item.status === "critical" ? "signal-warn" : "signal-neutral"} key={item.id}>
                  {item.label}: {item.reason} / score {Math.round(item.pressureScore * 100)}
                </span>
              ))}
            </div>
          ) : null}
          <div className="district-list">
            {(snapshot.residentHouseholds ?? []).slice(0, 6).map((household) => {
              const item = residentHouseholdPressure.topItems.find((candidate) => candidate.id === household.id);
              const pressureScore = item?.pressureScore ?? household.stress;
              return (
                <article className={`district-row ${highlightedObjectIds.includes(household.id) || highlightedObjectIds.includes(household.homeDistrictId) ? "is-highlighted" : ""}`} key={household.id}>
                  <div>
                    <strong>{household.name}</strong>
                    <span>{household.residentIds.length} members / care {Math.round(household.careNeed * 100)}% / resource {Math.round(household.resourceNeed * 100)}% / budget {Math.round(household.budgetPressure * 100)}%</span>
                    <small>income {Math.round(household.incomeStability * 100)}% / {item?.status ?? "stable"} / score {Math.round(pressureScore * 100)} / home {household.homeDistrictId}</small>
                  </div>
                  <meter min={0} max={1} optimum={0.25} high={0.7} value={pressureScore} />
                </article>
              );
            })}
          </div>
        </section>

        <section className="panel-section">
          <div className="panel-heading">
            <p className="section-kicker">Tracked residents</p>
            <strong>{residentCareQueue.queueState} / {snapshot.residentSamples.length} samples</strong>
          </div>
          <div className="branch-history-signals">
            {townWorld ? (
              <span className={townWorld.world.readiness.status === "blocked" ? "signal-warn" : townWorld.world.readiness.status === "watch" ? "signal-neutral" : "signal-good"}>
                backend world {townWorld.world.summary.currentTick}: {townWorld.world.summary.residentCount} residents / {townWorld.world.summary.districtCount} districts / {townWorld.world.summary.resourceCount} resources
              </span>
            ) : null}
            <span className={residentOntologyReadiness.state === "ready" ? "signal-good" : residentOntologyReadiness.state === "watch" ? "signal-neutral" : "signal-warn"}>
              ontology {residentOntologyReadiness.state}: {residentOntologyReadiness.ontologyLinkedCount}/{residentOntologyReadiness.totalResidents} typed / {residentOntologyReadiness.householdLinkedCount} households / {residentOntologyReadiness.uniqueOntologyTypeCount} types
            </span>
            <span className={residentIdentityContinuity.state === "stable" || residentIdentityContinuity.state === "baseline" ? "signal-good" : residentIdentityContinuity.state === "watch" ? "signal-neutral" : "signal-warn"}>
              identity {residentIdentityContinuity.state}: {residentIdentityContinuity.retainedCount}/{residentIdentityContinuity.totalResidents} retained / {residentIdentityContinuity.enteredCount} entered / {residentIdentityContinuity.exitedCount} exited
            </span>
            <span className={residentLifecycle.state === "risk" ? "signal-warn" : residentLifecycle.state === "active" ? "signal-neutral" : "signal-good"}>
              lifecycle {residentLifecycle.state}: {residentLifecycle.eventCount} events / {residentLifecycle.movedCount} moved / {residentLifecycle.phaseChangedCount} phase
            </span>
            <span className={residentServiceOutcome.state === "overloaded" || residentServiceOutcome.state === "queued" ? "signal-warn" : residentServiceOutcome.state === "served" ? "signal-good" : "signal-neutral"}>
              service {residentServiceOutcome.state}: {residentServiceOutcome.servedCount}/{residentServiceOutcome.demandCount} served / wait {residentServiceOutcome.waitingCount} / cap {residentServiceOutcome.capacity} / load {Math.round(residentServiceOutcome.utilization * 100)}%
            </span>
            <span className={residentPolicyEffects.state === "broad" ? "signal-good" : residentPolicyEffects.state === "active" ? "signal-neutral" : "signal-warn"}>
              policy effects {residentPolicyEffects.state}: {residentPolicyEffects.activeCount} active / service {residentPolicyEffects.serviceCount} / relief {residentPolicyEffects.residentReliefCount} / income {residentPolicyEffects.householdIncomeCount}
            </span>
            <span className={residentDossierQueue.queueState === "risk" ? "signal-warn" : residentDossierQueue.queueState === "active" ? "signal-neutral" : "signal-good"}>
              dossiers {residentDossierQueue.queueState}: {residentDossierQueue.riskCount} risk / {residentDossierQueue.unreviewedRiskCount} unreviewed / {residentDossierQueue.reviewedRiskCount} reviewed / {residentDossierQueue.activeCount} active / {residentDossierQueue.quietCount} quiet
            </span>
            <span className={residentStateViewSummary.attentionState === "risk" ? "signal-warn" : residentStateViewSummary.attentionState === "watch" ? "signal-neutral" : "signal-good"}>
              state views {residentStateViewSummary.attentionState}: {residentStateViewSummary.linkedIdentityCount}/{residentStateViewSummary.totalResidents} linked / {residentStateViewSummary.partialIdentityCount} partial / {residentStateViewSummary.unlinkedIdentityCount} unlinked
            </span>
            <span className={residentBehaviorIntentSummary.attentionState === "risk" ? "signal-warn" : residentBehaviorIntentSummary.attentionState === "watch" ? "signal-neutral" : "signal-good"}>
              intents {residentBehaviorIntentSummary.attentionState}: {residentBehaviorIntentSummary.highPriorityCount} high / {residentBehaviorIntentSummary.reviewIdentityCount} identity / {residentBehaviorIntentSummary.seekCareCount} care / {residentBehaviorIntentSummary.workOrCommuteCount} routine
            </span>
            <span className={residentBehaviorCoverage.state === "missed" ? "signal-warn" : residentBehaviorCoverage.state === "covered" ? "signal-good" : "signal-neutral"}>
              coverage {residentBehaviorCoverage.state}: {residentBehaviorCoverage.coveredCount}/{residentBehaviorCoverage.totalIntentCount} intents / {residentBehaviorCoverage.highCoveredCount}/{residentBehaviorCoverage.highIntentCount} high
            </span>
            <span className={residentBehaviorCoverageTrend.state === "stuck" ? "signal-warn" : residentBehaviorCoverageTrend.state === "covered" ? "signal-good" : "signal-neutral"}>
              trend {residentBehaviorCoverageTrend.state}: streak {residentBehaviorCoverageTrend.consecutiveMissedHigh} / high {Math.round(residentBehaviorCoverageTrend.highCoverageRate * 100)}%
            </span>
            <span className={residentBehaviorCoverageIntensity.state === "intensified" ? "signal-warn" : residentBehaviorCoverageIntensity.state === "boosted" ? "signal-neutral" : "signal-good"}>
              intensity {residentBehaviorCoverageIntensity.state}: relief x{residentReliefMultiplier} / review x{residentBehaviorCoverageIntensity.dossierReviewMultiplier}
            </span>
            {residentOntologyReadiness.missingSamples.map((item) => (
              <span className="signal-warn" key={item.id}>
                {item.label}: missing {item.missing.join(", ")}
              </span>
            ))}
            {residentIdentityContinuity.samples.map((item) => (
              <span className={residentIdentityContinuity.state === "broken" ? "signal-warn" : "signal-neutral"} key={`${item.id}-${item.reason}`}>
                {item.label}: {item.reason}
              </span>
            ))}
            {residentLifecycle.events.slice(0, 5).map((event) => (
              <span className={event.severity === "risk" ? "signal-warn" : event.severity === "watch" ? "signal-neutral" : "signal-good"} key={event.id}>
                {event.residentLabel}: {event.type} / {event.detail}
              </span>
            ))}
            {residentDossierQueue.topItems.map((item) => (
              <span className={item.state === "risk" ? "signal-warn" : "signal-neutral"} key={item.id}>
                {item.label}: {item.reason} / risk {item.unreviewedRiskCount}/{item.reviewedRiskCount} / activity {item.activityCount}
              </span>
            ))}
            {residentStateViewSummary.topViews.slice(0, 3).map((view) => (
              <span className={view.attentionState === "risk" ? "signal-warn" : view.attentionState === "watch" ? "signal-neutral" : "signal-good"} key={`state-${view.id}`}>
                {view.label}: {view.identityReadiness} / {view.ontologyTypeId ?? "ontology pending"} / {view.traitSignature}
              </span>
            ))}
            {residentBehaviorIntentSummary.intents.slice(0, 4).map((intent) => (
              <span className={intent.priority === "high" ? "signal-warn" : intent.priority === "medium" ? "signal-neutral" : "signal-good"} key={intent.id}>
                {intent.residentLabel}: {intent.type} / {intent.detail}
              </span>
            ))}
          </div>
          {residentCareQueue.topItems.length ? (
            <div className="branch-history-signals">
              {residentCareQueue.topItems.map((item) => (
                <span className={item.status === "critical" ? "signal-warn" : "signal-neutral"} key={item.id}>
                  {item.label}: {item.reason} / score {Math.round(item.pressureScore * 100)}
                </span>
              ))}
            </div>
          ) : null}
          <div className="district-list">
            {residentLedger.slice(0, 8).map((entry) => {
              const resident = entry.resident;
              return (
              <article
                className={`district-row ${resident.id === selectedResidentLedgerEntry?.resident.id || highlightedObjectIds.includes(resident.id) || highlightedObjectIds.includes(resident.cohortId) || highlightedObjectIds.includes(resident.currentDistrictId) ? "is-highlighted" : ""}`}
                key={resident.id}
                onClick={() => setSelectedResidentId(resident.id)}
              >
                <div>
                  <strong>{resident.name}</strong>
                  <span>{resident.kind} / {resident.routinePhase} / need {Math.round(resident.serviceNeed * 100)}%</span>
                  <small>{resident.ontologyTypeId ?? "ontology pending"} / household {resident.householdId ?? "pending"}</small>
                  <small>{entry.status} / score {Math.round(entry.pressureScore * 100)} / impact {entry.impactCount} / stress {formatSigned(entry.cumulativeStressDelta)} / need {formatSigned(entry.cumulativeServiceNeedDelta)}</small>
                </div>
                <meter min={0} max={1} optimum={0.25} high={0.7} value={resident.stress} />
              </article>
              );
            })}
          </div>
          {selectedResidentLedgerEntry ? (
            <div className={`branch-history-detail verdict-${selectedResidentLedgerEntry.status === "critical" ? "worse" : selectedResidentLedgerEntry.status === "watch" ? "mixed" : "neutral"}`}>
              <div className="branch-history-detail-heading">
                <div>
                  <span>Resident profile</span>
                  <strong>{selectedResidentLedgerEntry.resident.name}</strong>
                  <small>{selectedResidentLedgerEntry.resident.ontologyTypeId ?? selectedResidentLedgerEntry.resident.objectTypeId ?? "ontology pending"}</small>
                  <small>{selectedResidentLedgerEntry.resident.kind} / {selectedResidentLedgerEntry.resident.routinePhase} / {selectedResidentLedgerEntry.status}</small>
                  {selectedResidentDossier ? <small>{selectedResidentDossier.headline}</small> : null}
                </div>
                <em>{Math.round(selectedResidentLedgerEntry.pressureScore * 100)}</em>
              </div>
              <dl>
                <div>
                  <dt>Stress</dt>
                  <dd>{Math.round(selectedResidentLedgerEntry.resident.stress * 100)}%</dd>
                </div>
                <div>
                  <dt>Need</dt>
                  <dd>{Math.round(selectedResidentLedgerEntry.resident.serviceNeed * 100)}%</dd>
                </div>
                <div>
                  <dt>Health</dt>
                  <dd>{Math.round(selectedResidentLedgerEntry.resident.health * 100)}%</dd>
                </div>
                <div>
                  <dt>Mobility</dt>
                  <dd>{Math.round(selectedResidentLedgerEntry.resident.mobility * 100)}%</dd>
                </div>
                <div>
                  <dt>Impact</dt>
                  <dd>{selectedResidentLedgerEntry.impactCount}</dd>
                </div>
                <div>
                  <dt>Last tick</dt>
                  <dd>{selectedResidentLedgerEntry.lastImpactTick ?? "--"}</dd>
                </div>
                <div>
                  <dt>Life tick</dt>
                  <dd>{selectedResidentLedgerEntry.lastLifecycleTick ?? "--"}</dd>
                </div>
                <div>
                  <dt>Dossier</dt>
                  <dd>{selectedResidentDossier?.state ?? "--"}</dd>
                </div>
                <div>
                  <dt>Identity</dt>
                  <dd>{selectedResidentStateView?.identityReadiness ?? "--"}</dd>
                </div>
                <div>
                  <dt>Intent</dt>
                  <dd>{selectedResidentBehaviorIntent?.type ?? "--"}</dd>
                </div>
                <div>
                  <dt>Service</dt>
                  <dd>{selectedResidentLedgerEntry.resident.serviceOutcome ?? "--"}</dd>
                </div>
                <div>
                  <dt>Wait</dt>
                  <dd>{selectedResidentLedgerEntry.resident.serviceWaitPressure !== undefined ? `${Math.round(selectedResidentLedgerEntry.resident.serviceWaitPressure * 100)}%` : "--"}</dd>
                </div>
              </dl>
              {selectedResidentDossierSignal ? (
                <div className="branch-history-signals">
                  <span className={`signal-${selectedResidentDossierSignal.tone}`}>
                    {selectedResidentDossierSignal.label}: {selectedResidentDossierSignal.value}
                  </span>
                </div>
              ) : null}
              <div className="branch-history-targets">
                {[...new Set([selectedResidentLedgerEntry.resident.homeDistrictId, selectedResidentLedgerEntry.resident.currentDistrictId, selectedResidentLedgerEntry.resident.workDistrictId].filter((districtId): districtId is string => Boolean(districtId)))].map((districtId) => (
                  <span key={districtId}>{districtId}</span>
                ))}
                {selectedResidentLedgerEntry.resident.householdId ? <span>{selectedResidentLedgerEntry.resident.householdId}</span> : null}
                {selectedResidentLedgerEntry.resident.serviceFacilityId ? <span>{selectedResidentLedgerEntry.resident.serviceFacilityId}</span> : null}
                {selectedResidentLedgerEntry.resident.traits ? <span>{selectedResidentLedgerEntry.resident.traits.resourcePriority} priority</span> : null}
              </div>
              {selectedBackendResidentDetail ? (
                <div className="branch-history-signals">
                  <span className={selectedBackendResidentDetail.summary.status === "risk" ? "signal-warn" : selectedBackendResidentDetail.summary.status === "watch" ? "signal-neutral" : "signal-good"}>
                    backend detail {selectedBackendResidentDetail.summary.status}: events {selectedBackendResidentDetail.summary.eventCount} / policy {selectedBackendResidentDetail.summary.policyEffectCount}
                  </span>
                  <span className={selectedBackendResidentDetail.summary.householdLinked ? "signal-good" : "signal-neutral"}>
                    household {selectedBackendResidentDetail.household?.label ?? selectedBackendResidentDetail.household?.objectId ?? "pending"}
                  </span>
                  <span className={selectedBackendResidentDetail.summary.cohortLinked ? "signal-good" : "signal-neutral"}>
                    cohort {selectedBackendResidentDetail.cohort?.label ?? selectedBackendResidentDetail.cohort?.objectId ?? "pending"}
                  </span>
                  <span className="signal-neutral">
                    district {selectedBackendResidentDetail.currentDistrict?.label ?? selectedBackendResidentDetail.currentDistrict?.objectId ?? selectedBackendResidentDetail.resident.currentRegionId ?? "pending"}
                  </span>
                  {selectedBackendResidentDetail.recentEvents.slice(0, 3).map((event) => (
                    <span className={event.severity === "risk" ? "signal-warn" : event.severity === "watch" ? "signal-neutral" : "signal-good"} key={event.eventId}>
                      Tick {event.tickIndex}: {event.title ?? event.eventType}
                    </span>
                  ))}
                </div>
              ) : connection.mode === "api" ? (
                <div className="branch-history-signals">
                  <span className="signal-neutral">backend detail loading</span>
                </div>
              ) : null}
              {selectedResidentStateView ? (
                <div className="branch-history-signals">
                  <span className={selectedResidentStateView.attentionState === "risk" ? "signal-warn" : selectedResidentStateView.attentionState === "watch" ? "signal-neutral" : "signal-good"}>
                    state view {selectedResidentStateView.attentionState}: {selectedResidentStateView.identityReadiness} / review {selectedResidentStateView.reviewState} / risk {selectedResidentStateView.unreviewedRiskCount}
                  </span>
                  <span className={selectedResidentStateView.householdLinked ? "signal-good" : "signal-neutral"}>
                    household {selectedResidentStateView.householdLinked ? "linked" : "pending"} / care {selectedResidentStateView.householdCareNeed !== undefined ? Math.round(selectedResidentStateView.householdCareNeed * 100) : "--"} / budget {selectedResidentStateView.householdBudgetPressure !== undefined ? Math.round(selectedResidentStateView.householdBudgetPressure * 100) : "--"}
                  </span>
                  <span className={selectedResidentStateView.traitsLinked ? "signal-good" : "signal-neutral"}>
                    traits {selectedResidentStateView.traitsLinked ? selectedResidentStateView.traitSignature : "pending"}
                  </span>
                </div>
              ) : null}
              {selectedResidentBehaviorIntent ? (
                <div className="branch-history-signals">
                  <span className={selectedResidentBehaviorIntent.priority === "high" ? "signal-warn" : selectedResidentBehaviorIntent.priority === "medium" ? "signal-neutral" : "signal-good"}>
                    intent {selectedResidentBehaviorIntent.type}: {selectedResidentBehaviorIntent.priority} / confidence {Math.round(selectedResidentBehaviorIntent.confidence * 100)}
                  </span>
                  <span className="signal-neutral">{selectedResidentBehaviorIntent.detail}</span>
                </div>
              ) : null}
              {selectedResidentLedgerEntry.resident.traits ? (
                <div className="branch-history-signals">
                  <span className="signal-neutral">care {Math.round(selectedResidentLedgerEntry.resident.traits.carePriority * 100)} / stress {Math.round(selectedResidentLedgerEntry.resident.traits.stressSensitivity * 100)} / demand {Math.round(selectedResidentLedgerEntry.resident.traits.serviceDemandWeight * 100)}</span>
                  {selectedResidentLedgerEntry.resident.traits.tags.map((tag) => (
                    <span className="signal-neutral" key={tag}>{tag}</span>
                  ))}
                </div>
              ) : null}
              {selectedResidentLedgerEntry.recentLifecycleEvents.length ? (
                <div className="branch-history-signals">
                  {selectedResidentLedgerEntry.recentLifecycleEvents.map((event) => (
                    <span className={event.severity === "risk" ? "signal-warn" : event.severity === "watch" ? "signal-neutral" : "signal-good"} key={`${event.tick}-${event.type}-${event.detail}`}>
                      Tick {event.tick}: {event.type} / {event.detail} / {event.actionTitle}
                    </span>
                  ))}
                </div>
              ) : null}
              {selectedResidentLedgerEntry.recentImpacts.length ? (
                <div className="branch-history-signals">
                  {selectedResidentLedgerEntry.recentImpacts.map((impact) => (
                    <span className={impact.stressDelta <= 0 && impact.serviceNeedDelta <= 0 ? "signal-good" : "signal-warn"} key={`${impact.tickTo}-${impact.actionTitle}`}>
                      Tick {impact.tickTo}: {impact.actionTitle} / stress {formatSigned(impact.stressDelta)} / need {formatSigned(impact.serviceNeedDelta)}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {stressedResidentSamples.length ? <small>{stressedResidentSamples.length} resident sample{stressedResidentSamples.length === 1 ? "" : "s"} over stress watch.</small> : null}
        </section>
      </aside>
    </div>
  );
}

function RecommendationPreview({
  preview,
  recommendation
}: {
  readonly preview: ReturnType<typeof previewTownRecommendation>;
  readonly recommendation: Parameters<typeof previewTownRecommendation>[1];
}): JSX.Element {
  return (
    <>
                    <div className="recommendation-title-row">
                      <strong>{recommendation.title}</strong>
                      {recommendation.strategy ? <em>{recommendation.strategy}</em> : null}
                    </div>
                    <span>{recommendation.rationale}</span>
                    <small>{formatRecommendationMeta(recommendation)}</small>
                    <div className={`recommendation-preview preview-${preview.verdict}`}>
                      <strong>{preview.verdict}</strong>
                      <span>
                        {preview.source ?? "local"} / score {Math.round(preview.score * 100)} / relief {preview.projectedRelief} / cost {preview.cost}
                        {preview.stressDelta === undefined ? "" : ` / stress ${formatSigned(preview.stressDelta)}`}
                      </span>
                    </div>
    </>
  );
}

function formatRecommendationMeta(recommendation: {
  readonly estimatedCost?: number;
  readonly expectedUnmetDemandAfter?: number;
  readonly expectedUnmetDemandReduction?: number;
}): string {
  const parts: string[] = [];
  if (recommendation.expectedUnmetDemandReduction !== undefined) {
    parts.push(`reduce ${recommendation.expectedUnmetDemandReduction}`);
  }
  if (recommendation.expectedUnmetDemandAfter !== undefined) {
    parts.push(`after ${recommendation.expectedUnmetDemandAfter}`);
  }
  if (recommendation.estimatedCost !== undefined) {
    parts.push(`cost ${recommendation.estimatedCost}`);
  }
  return parts.length ? parts.join(" / ") : "estimate pending";
}

function manualActionMeta(
  targetLabels: readonly string[],
  preview: TownRecommendationPreview | undefined,
  calibration: ReturnType<typeof summarizeTownBranchCalibration>
): string {
  const targetText = targetLabels.join(" / ") || "No target";
  if (!preview) return targetText;
  const adjustedScore = calibratedPreviewScore(preview, calibration);
  const adjustedVerdict = calibratedPreviewVerdict(preview, calibration);
  const stressText = preview.stressDelta === undefined ? "" : ` / stress ${formatSigned(preview.stressDelta)}`;
  const calibratedText = adjustedScore === preview.score ? "" : ` / calibrated ${Math.round(adjustedScore * 100)} ${adjustedVerdict}`;
  return `${targetText} / score ${Math.round(preview.score * 100)}${calibratedText}${stressText}`;
}

function formatAutopilotSignals(signals: readonly { readonly label: string; readonly value: string }[]): string {
  return signals.map((signal) => `${signal.label}: ${signal.value}`).join(" / ");
}

function auditFilterCount(
  summary: ReturnType<typeof summarizeTownTimelineAuditEvents>,
  filter: TownTimelineAuditFilter
): number {
  if (filter === "evidence") return summary.evidenceWarnEvents;
  if (filter === "quality") return summary.qualityWarnEvents;
  if (filter === "warn") return summary.warnEvents;
  if (filter === "info") return summary.infoEvents;
  if (filter === "good") return summary.goodEvents;
  return summary.totalEvents;
}

function formatSigned(value: number): string {
  if (Math.abs(value) < 0.001) return "0";
  return value > 0 ? `+${value}` : String(value);
}

function policyPriorityLabel(scores: readonly number[] | undefined): string {
  if (!scores?.length) return "";
  const average = scores.reduce((sum, score) => sum + score, 0) / scores.length;
  return ` / priority ${Math.round(average * 100)}`;
}
