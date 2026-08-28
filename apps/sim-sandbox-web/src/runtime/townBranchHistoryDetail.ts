import { summarizeTownDecisionTraceSignals, townDecisionTraceAction, townDecisionTraceCompletionPlan, type TownDecisionTraceAction, type TownDecisionTraceCompletionStep, type TownDecisionTraceSummary } from "./townDecisionTraceSummary";
import { townResidentCareOutcomeSignal } from "./townResidentCareOutcome";
import { townResidentImpactSignal } from "./townResidentImpactSignal";
import type { TownActionImpact, TownBranchHistoryEntry, TownDecisionSignal, TownExecutionCommandTrace, TownResidentImpactTrace, TownResidentLifecycleEvent, TownSimulationSnapshot } from "./townSimulationTypes";

export interface TownBranchHistoryDetailRow {
  readonly label: string;
  readonly value: string;
}

export interface TownBranchHistoryDetail {
  readonly commandSummary?: string;
  readonly previewSummary: string;
  readonly decisionSummary?: string;
  readonly decisionSignals: readonly TownDecisionSignal[];
  readonly maintenanceSummary?: string;
  readonly roadmapSummary?: string;
  readonly residentImpactSummary?: string;
  readonly residentCareOutcomeSummary?: string;
  readonly householdImpactSummary?: string;
  readonly residentLayerSummary?: string;
  readonly residentLifecycleSummary?: string;
  readonly residentLifecycleEventSummaries: readonly string[];
  readonly residentLifecycleEvents: readonly TownResidentLifecycleEvent[];
  readonly householdImpactTraceSummaries: readonly string[];
  readonly residentImpactTraceSummaries: readonly string[];
  readonly residentImpactTraces: readonly TownResidentImpactTrace[];
  readonly rows: readonly TownBranchHistoryDetailRow[];
  readonly schedulerSummary?: string;
  readonly subtitle: string;
  readonly targetLabels: readonly string[];
  readonly targetSummary: string;
  readonly title: string;
  readonly traceAction?: TownDecisionTraceAction;
  readonly traceCompletionSteps: readonly TownDecisionTraceCompletionStep[];
  readonly traceSummary?: TownDecisionTraceSummary;
  readonly verdict: TownActionImpact["verdict"];
}

export function describeTownBranchHistoryEntry(
  entry: TownBranchHistoryEntry | undefined,
  snapshot?: TownSimulationSnapshot
): TownBranchHistoryDetail | undefined {
  if (!entry) return undefined;
  const targetLabels = resolveTargetLabels(entry.targetObjectIds, snapshot);
  const traceSummary = entry.decisionTrace ? summarizeTownDecisionTraceSignals(entry.decisionTrace.signals) : undefined;
  const decisionSignals = detailDecisionSignals(entry);

  return {
    commandSummary: commandSummary(entry),
    previewSummary: previewSummary(entry),
    decisionSummary: decisionSummary(entry),
    decisionSignals,
    maintenanceSummary: maintenanceSummary(entry),
    roadmapSummary: roadmapSummary(entry),
    residentCareOutcomeSummary: residentCareOutcomeSummary(entry),
    householdImpactSummary: householdImpactSummary(entry),
    residentImpactSummary: residentImpactSummary(entry),
    residentLayerSummary: residentLayerSummary(entry),
    residentLifecycleSummary: residentLifecycleSummary(entry),
    residentLifecycleEventSummaries: residentLifecycleEventSummaries(entry),
    residentLifecycleEvents: entry.residentLifecycleEvents ?? [],
    householdImpactTraceSummaries: householdImpactTraceSummaries(entry),
    residentImpactTraceSummaries: residentImpactTraceSummaries(entry),
    residentImpactTraces: entry.residentImpactTraces ?? [],
    rows: [
      ...actionRows(entry, snapshot),
      { label: "Score", value: entry.previewScore === undefined ? "--" : String(Math.round(entry.previewScore * 100)) },
      { label: "Predicted", value: entry.previewStressDelta === undefined ? "--" : formatSignedNumber(entry.previewStressDelta) },
      { label: "Stress", value: formatSignedNumber(entry.stressDelta) },
      ...residentRows(entry),
      ...householdRows(entry),
      { label: "Error", value: forecastError(entry) },
      { label: "Resources", value: formatSignedNumber(entry.resourceDelta) },
      { label: "Watch", value: formatSignedNumber(entry.strainedDistrictDelta) },
      ...commandProvenanceRows(entry)
    ],
    schedulerSummary: schedulerSummary(entry),
    subtitle: `Tick ${entry.tickFrom} -> ${entry.tickTo}${entry.strategy ? ` / ${entry.strategy}` : ""}`,
    targetLabels,
    targetSummary: `${entry.targetObjectIds.length} target${entry.targetObjectIds.length === 1 ? "" : "s"}`,
    title: entry.actionTitle,
    traceAction: traceSummary ? townDecisionTraceAction(traceSummary) : undefined,
    traceCompletionSteps: traceSummary ? townDecisionTraceCompletionPlan(traceSummary, {
      includeMaintenance: Boolean(entry.decisionTrace && !entry.decisionTrace.signals.some((signal) => signal.label === "Maintenance")),
      includeResidentImpact: Boolean(entry.residentImpactTraces?.length)
    }) : [],
    traceSummary,
    verdict: entry.verdict
  };
}

function actionRows(entry: TownBranchHistoryEntry, snapshot: TownSimulationSnapshot | undefined): readonly TownBranchHistoryDetailRow[] {
  const rows: TownBranchHistoryDetailRow[] = [];
  if (entry.actionTypeId) {
    rows.push({ label: "Action type", value: entry.actionTypeId });
  }
  if (entry.actionEvidenceSource) {
    rows.push({ label: "Action evidence", value: actionEvidenceLabel(entry.actionEvidenceSource) });
  }
  if (entry.actionEvidenceEventId) {
    rows.push({ label: "Evidence event", value: entry.actionEvidenceEventId });
  }
  const evidenceRole = actionEvidenceRole(entry);
  if (evidenceRole) {
    rows.push({ label: "Evidence role", value: evidenceRole });
  }
  if (entry.commitAuthority) {
    rows.push({ label: "Commit authority", value: commitAuthorityLabel(entry.commitAuthority) });
  }
  const focus = typeof entry.actionParameters?.focus === "string" ? entry.actionParameters.focus : undefined;
  if (focus) {
    rows.push({ label: "Action focus", value: focus });
  }
  const residentIds = actionResidentIds(entry.actionParameters);
  if (residentIds.length) {
    rows.push({ label: "Action residents", value: resolveTargetLabels(residentIds, snapshot).join(", ") });
  }
  const policyEffectIds = actionPolicyEffectIds(entry.actionParameters);
  if (policyEffectIds.length) {
    rows.push({ label: "Policy effects", value: resolvePolicyEffectLabels(policyEffectIds, snapshot).join(", ") });
  }
  return rows;
}

function actionEvidenceLabel(source: NonNullable<TownBranchHistoryEntry["actionEvidenceSource"]>): string {
  if (source === "proposal_evidence") return "proposal evidence";
  return "policy event";
}

function commitAuthorityLabel(authority: NonNullable<TownBranchHistoryEntry["commitAuthority"]>): string {
  if (authority === "backend_ledger") return "backend ledger";
  return "client projection";
}

function actionEvidenceRole(entry: TownBranchHistoryEntry): string | undefined {
  if (entry.actionEvidenceSource !== "policy_event") return undefined;
  if (entry.actionTypeId === "town.policy.resident_relief" && actionResidentIds(entry.actionParameters).length) {
    return "resident focus selection";
  }
  return undefined;
}

function actionResidentIds(parameters: TownBranchHistoryEntry["actionParameters"]): readonly string[] {
  const value = parameters?.residentIds;
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function actionPolicyEffectIds(parameters: TownBranchHistoryEntry["actionParameters"]): readonly string[] {
  const value = parameters?.effectIds;
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function resolvePolicyEffectLabels(
  effectIds: readonly string[],
  snapshot: TownSimulationSnapshot | undefined
): readonly string[] {
  if (!snapshot) return effectIds;
  const labelsByEffectId = new Map(
    snapshot.policyLevers.flatMap((lever) => (
      (lever.activeEffectIds ?? []).map((effectId) => [effectId, `${lever.label} (${effectId})`] as const)
    ))
  );
  return effectIds.map((effectId) => labelsByEffectId.get(effectId) ?? effectId);
}

export function townBranchHistoryHighlightObjectIds(
  entry: Pick<TownBranchHistoryEntry, "householdImpactTraces" | "residentImpactTraces" | "targetObjectIds"> | undefined
): readonly string[] {
  if (!entry) return [];
  return [...new Set([
    ...entry.targetObjectIds,
    ...((entry.householdImpactTraces ?? []).map((trace) => trace.id)),
    ...((entry.residentImpactTraces ?? []).map((trace) => trace.id))
  ])];
}

function detailDecisionSignals(entry: TownBranchHistoryEntry): readonly TownDecisionSignal[] {
  const residentSignal = townResidentImpactSignal(entry);
  const careOutcomeSignal = townResidentCareOutcomeSignal(entry);
  return [
    ...entry.decisionTrace?.signals ?? [],
    ...(residentSignal ? [residentSignal] : []),
    ...(careOutcomeSignal ? [careOutcomeSignal] : [])
  ];
}

function residentRows(entry: TownBranchHistoryEntry): readonly TownBranchHistoryDetailRow[] {
  if (entry.residentStressDelta === undefined && entry.residentServiceNeedDelta === undefined && entry.strainedResidentDelta === undefined) return [];
  return [
    { label: "Resident stress", value: entry.residentStressDelta === undefined ? "--" : formatSignedNumber(entry.residentStressDelta) },
    { label: "Resident need", value: entry.residentServiceNeedDelta === undefined ? "--" : formatSignedNumber(entry.residentServiceNeedDelta) },
    { label: "Resident watch", value: entry.strainedResidentDelta === undefined ? "--" : formatSignedNumber(entry.strainedResidentDelta) }
  ];
}

function householdRows(entry: TownBranchHistoryEntry): readonly TownBranchHistoryDetailRow[] {
  if (
    entry.householdStressDelta === undefined
    && entry.householdCareNeedDelta === undefined
    && entry.householdResourceNeedDelta === undefined
    && entry.householdBudgetPressureDelta === undefined
    && entry.householdIncomeStabilityDelta === undefined
    && entry.strainedHouseholdDelta === undefined
  ) return [];
  return [
    { label: "Household stress", value: entry.householdStressDelta === undefined ? "--" : formatSignedNumber(entry.householdStressDelta) },
    { label: "Household care", value: entry.householdCareNeedDelta === undefined ? "--" : formatSignedNumber(entry.householdCareNeedDelta) },
    { label: "Household resource", value: entry.householdResourceNeedDelta === undefined ? "--" : formatSignedNumber(entry.householdResourceNeedDelta) },
    { label: "Household budget", value: entry.householdBudgetPressureDelta === undefined ? "--" : formatSignedNumber(entry.householdBudgetPressureDelta) },
    { label: "Household income", value: entry.householdIncomeStabilityDelta === undefined ? "--" : formatSignedNumber(entry.householdIncomeStabilityDelta) },
    { label: "Household watch", value: entry.strainedHouseholdDelta === undefined ? "--" : formatSignedNumber(entry.strainedHouseholdDelta) }
  ];
}

function commandProvenanceRows(entry: TownBranchHistoryEntry): readonly TownBranchHistoryDetailRow[] {
  if (!entry.decisionTrace) return [];
  const command = entry.decisionTrace.command;
  if (!command && entry.decisionTrace.actor === "autopilot") {
    return [
      { label: "Command source", value: "missing" }
    ];
  }
  if (!command) return [];
  return [
    { label: "Command source", value: commandSourceLabel(command) },
    { label: "Command review", value: command.source === "history_repair" ? commandReviewLabel(command.provenanceReviewed) : "not required" },
    { label: "Command id", value: command.actionId ?? "--" },
    { label: "Command evidence", value: command.detail }
  ];
}

function decisionSummary(entry: TownBranchHistoryEntry): string | undefined {
  if (!entry.decisionTrace) return undefined;
  return `${entry.decisionTrace.actor}: ${entry.decisionTrace.reason}`;
}

function schedulerSummary(entry: TownBranchHistoryEntry): string | undefined {
  const schedulerSignal = entry.decisionTrace?.signals.find((signal) => signal.label === "Scheduler");
  if (!schedulerSignal) return undefined;
  return `scheduler: ${schedulerSignal.value}`;
}

function roadmapSummary(entry: TownBranchHistoryEntry): string | undefined {
  const roadmapSignal = entry.decisionTrace?.signals.find((signal) => signal.label === "Roadmap");
  if (!roadmapSignal) return undefined;
  return `roadmap: ${roadmapSignal.value}`;
}

function maintenanceSummary(entry: TownBranchHistoryEntry): string | undefined {
  const maintenanceSignal = entry.decisionTrace?.signals.find((signal) => signal.label === "Maintenance");
  if (!maintenanceSignal) return undefined;
  return `maintenance: ${maintenanceSignal.value}`;
}

function residentImpactSummary(entry: TownBranchHistoryEntry): string | undefined {
  const signal = townResidentImpactSignal(entry);
  return signal ? `resident impact: ${signal.value}` : undefined;
}

function residentCareOutcomeSummary(entry: TownBranchHistoryEntry): string | undefined {
  const signal = townResidentCareOutcomeSignal(entry);
  return signal ? `care outcome: ${signal.value}` : undefined;
}

function householdImpactSummary(entry: TownBranchHistoryEntry): string | undefined {
  if (
    entry.householdStressDelta === undefined
    && entry.householdCareNeedDelta === undefined
    && entry.householdResourceNeedDelta === undefined
    && entry.householdBudgetPressureDelta === undefined
    && entry.householdIncomeStabilityDelta === undefined
    && entry.strainedHouseholdDelta === undefined
  ) return undefined;
  return `household impact: stress ${formatSignedNumber(entry.householdStressDelta ?? 0)} / care ${formatSignedNumber(entry.householdCareNeedDelta ?? 0)} / resource ${formatSignedNumber(entry.householdResourceNeedDelta ?? 0)} / budget ${formatSignedNumber(entry.householdBudgetPressureDelta ?? 0)} / income ${formatSignedNumber(entry.householdIncomeStabilityDelta ?? 0)} / watch ${formatSignedNumber(entry.strainedHouseholdDelta ?? 0)}`;
}

function residentLayerSummary(entry: TownBranchHistoryEntry): string | undefined {
  const signal = entry.decisionTrace?.signals.find((candidate) => candidate.label === "Resident layer");
  if (!signal) return undefined;
  return `resident layer: ${signal.value}`;
}

function residentLifecycleSummary(entry: TownBranchHistoryEntry): string | undefined {
  const events = entry.residentLifecycleEvents ?? [];
  if (!events.length) return undefined;
  const riskCount = events.filter((event) => event.severity === "risk").length;
  const watchCount = events.filter((event) => event.severity === "watch").length;
  return `resident lifecycle: ${events.length} event${events.length === 1 ? "" : "s"} / ${riskCount} risk / ${watchCount} watch`;
}

function residentLifecycleEventSummaries(entry: TownBranchHistoryEntry): readonly string[] {
  return (entry.residentLifecycleEvents ?? []).map((event) => (
    `${event.residentLabel}: ${event.type} / ${event.detail}`
  ));
}

function residentImpactTraceSummaries(entry: TownBranchHistoryEntry): readonly string[] {
  return (entry.residentImpactTraces ?? []).map((trace) => {
    const ontology = trace.ontologyTypeId ? ` / ${trace.ontologyTypeId}` : "";
    return `${trace.name} (${trace.kind}, ${trace.routinePhase}${ontology}): stress ${formatSignedNumber(trace.stressDelta)} / need ${formatSignedNumber(trace.serviceNeedDelta)}`;
  });
}

function householdImpactTraceSummaries(entry: TownBranchHistoryEntry): readonly string[] {
  return (entry.householdImpactTraces ?? []).map((trace) => (
    `${trace.name}: stress ${formatSignedNumber(trace.stressDelta)} / care ${formatSignedNumber(trace.careNeedDelta)} / resource ${formatSignedNumber(trace.resourceNeedDelta)} / budget ${formatSignedNumber(trace.budgetPressureDelta ?? 0)} / income ${formatSignedNumber(trace.incomeStabilityDelta ?? 0)}`
  ));
}

function commandSummary(entry: TownBranchHistoryEntry): string | undefined {
  if (!entry.decisionTrace) return undefined;
  const command = entry.decisionTrace.command;
  if (!command && entry.decisionTrace.actor === "autopilot") return "command trace missing";
  if (!command) return undefined;
  const state = command.isExecutable ? "executed" : "blocked";
  return `command ${state} (${commandSourceLabel(command)}): ${command.label}`;
}

function commandSourceLabel(command: TownExecutionCommandTrace): string {
  if (command.source === "execution_plan") return "plan";
  return command.provenanceReviewed ? "repair reviewed" : "repair pending";
}

function commandReviewLabel(isReviewed: boolean | undefined): string {
  return isReviewed ? "reviewed" : "pending";
}

function forecastError(entry: TownBranchHistoryEntry): string {
  if (entry.previewStressDelta === undefined) return "--";
  return formatSignedNumber(round(entry.stressDelta - entry.previewStressDelta));
}

function previewSummary(entry: TownBranchHistoryEntry): string {
  if (entry.previewScore === undefined) return "no preview";
  return `${previewSourceLabel(entry.previewSource)} score ${Math.round(entry.previewScore * 100)}`;
}

function previewSourceLabel(source: TownBranchHistoryEntry["previewSource"]): string {
  if (source === "backend_preview") return "backend preview";
  if (source === "client_projection") return "client projection";
  if (source === "backend_evidence") return "backend evidence";
  if (source === "dry_run") return "dry run";
  return source ?? "local";
}

function resolveTargetLabels(
  targetObjectIds: readonly string[],
  snapshot: TownSimulationSnapshot | undefined
): readonly string[] {
  if (!snapshot) return targetObjectIds;
  const districtLabels = new Map(snapshot.districts.map((district) => [district.id, district.name]));
  const facilityLabels = new Map(snapshot.facilities.map((facility) => [facility.id, facility.name]));
  const residentCohortLabels = new Map(snapshot.residentCohorts.map((cohort) => [cohort.id, cohort.name]));
  const residentHouseholdLabels = new Map((snapshot.residentHouseholds ?? []).map((household) => [household.id, household.name]));
  const residentLabels = new Map(snapshot.residentSamples.map((resident) => [resident.id, resident.name]));

  return targetObjectIds.map((targetId) => districtLabels.get(targetId) ?? facilityLabels.get(targetId) ?? residentCohortLabels.get(targetId) ?? residentHouseholdLabels.get(targetId) ?? residentLabels.get(targetId) ?? targetId);
}

function formatSignedNumber(value: number): string {
  if (Math.abs(value) < 0.001) return "0";
  return value > 0 ? `+${value}` : String(value);
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
