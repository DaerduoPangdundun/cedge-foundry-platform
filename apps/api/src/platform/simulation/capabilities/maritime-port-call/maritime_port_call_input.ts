import type { SimulationProfileValidationIssue } from "../../profile-registry/simulation_profile.js";
import type { SimulationFrozenObjectEvidence } from "../../evidence/platform_simulation_object_evidence.js";

export const MARITIME_PORT_CALL_SCENARIO_PARAMETER = "maritimePortCallDecisionScenario";
export const MARITIME_PORT_CALL_INPUT_VERSION = 2;

export interface MaritimePortCallDecisionScenario {
  readonly version: typeof MARITIME_PORT_CALL_INPUT_VERSION;
  readonly dataClass: "mixed_real_baseline_synthetic_scenario";
  readonly baseline: MaritimePortCallBaseline;
  readonly observedContext?: readonly SimulationFrozenObjectEvidence[];
  readonly vesselAssumptions: MaritimeVesselScenarioAssumptions;
  readonly weather: MaritimeWeatherScenario;
  readonly berthPlan: MaritimeBerthPlan;
  readonly tideWindows: readonly MaritimeTideWindow[];
  readonly documents: MaritimeDocumentScenario;
  readonly services: MaritimeServiceScenario;
  readonly queue: MaritimeQueueScenario;
  readonly economics: MaritimeEconomics;
  readonly governance: MaritimeInputGovernance;
}

export interface MaritimePortCallBaseline {
  readonly dataClass: "licensed_current_baseline";
  readonly portCallId: string;
  readonly vesselId: string;
  readonly arrivalPortId: string;
  readonly originLocationId: string;
  readonly destinationLocationId: string;
  readonly sourceSavedObjectSetId: string;
  readonly membershipVersion: string;
  readonly frozenAt: string;
  readonly eventTime?: string;
}

export interface MaritimeVesselScenarioAssumptions {
  readonly dataClass: "scenario_assumption";
  readonly draughtMeters: number;
  readonly vesselLengthMeters: number;
}

export interface MaritimeWeatherScenario {
  readonly thunderstormProbability: number;
  readonly crosswindKnots: number;
  readonly visibilityNauticalMiles: number;
  readonly currentKnots: number;
  readonly safeAfterMinutes: number;
  readonly thresholds: {
    readonly maxThunderstormProbability: number;
    readonly maxCrosswindKnots: number;
    readonly minVisibilityNauticalMiles: number;
    readonly maxCurrentKnots: number;
  };
}

export interface MaritimeBerthCandidate {
  readonly berthId: string;
  readonly availableInMinutes: number;
  readonly maxDraughtMeters: number;
  readonly maxVesselLengthMeters: number;
  readonly compatible: boolean;
  readonly serviceRescheduleMinutes?: number;
}

export interface MaritimeBerthPlan {
  readonly plannedBerthId: string;
  readonly releaseDelayMinutes: number;
  readonly candidates: readonly MaritimeBerthCandidate[];
}

export interface MaritimeTideWindow {
  readonly windowId: string;
  readonly startMinute: number;
  readonly endMinute: number;
  readonly maxDraughtMeters: number;
  readonly safetyMarginMeters: number;
}

export interface MaritimeDocumentScenario {
  readonly missingEvidenceIds: readonly string[];
  readonly resolutionMinutes?: number;
}

export interface MaritimeServiceScenario {
  readonly pilotAvailableInMinutes: number;
  readonly tugAvailableInMinutes: number;
  readonly conflictCount: number;
  readonly rescheduleMinutes: number;
}

export interface MaritimeQueueScenario {
  readonly anchorageWaitMinutes: number;
  readonly vesselsAhead: number;
  readonly downstreamPortCallIds: readonly string[];
  readonly reorderable: boolean;
}

export interface MaritimeEconomics {
  readonly delayCostSgdPerHour: number;
  readonly fuelTonnesPerHourWaiting: number;
  readonly co2eTonnesPerFuelTonne: number;
}

export interface MaritimeInputGovernance {
  readonly licensedUseAllowed: boolean;
  readonly dataConfidenceScore: number;
  readonly minDataConfidenceScore: number;
  readonly snapshotObjectVersions: Readonly<Record<string, string>>;
  readonly observationEvidenceDigest?: string;
}

export function maritimePortCallScenarioFromParameters(
  parameters: Record<string, unknown>
): MaritimePortCallDecisionScenario | undefined {
  const value = parameters[MARITIME_PORT_CALL_SCENARIO_PARAMETER];
  return isMaritimePortCallDecisionScenario(value) ? value : undefined;
}

export function validateMaritimePortCallParameters(
  parameters: Record<string, unknown>
): readonly SimulationProfileValidationIssue[] {
  const value = parameters[MARITIME_PORT_CALL_SCENARIO_PARAMETER];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [{
      code: "maritime_input_missing",
      field: `parameters.${MARITIME_PORT_CALL_SCENARIO_PARAMETER}`,
      message: "maritime port call decision input is required"
    }];
  }
  if (!isMaritimePortCallDecisionScenario(value)) {
    return [{
      code: "maritime_input_invalid",
      field: `parameters.${MARITIME_PORT_CALL_SCENARIO_PARAMETER}`,
      message: "maritime port call decision input does not satisfy schema version 1"
    }];
  }
  const issues: SimulationProfileValidationIssue[] = [];
  if (!Object.keys(value.governance.snapshotObjectVersions).length) {
    issues.push({
      code: "maritime_snapshot_versions_missing",
      field: `parameters.${MARITIME_PORT_CALL_SCENARIO_PARAMETER}.governance.snapshotObjectVersions`,
      message: "at least one frozen object version is required"
    });
  }
  if (!value.berthPlan.candidates.some((candidate) => candidate.berthId === value.berthPlan.plannedBerthId)) {
    issues.push({
      code: "maritime_planned_berth_missing",
      field: `parameters.${MARITIME_PORT_CALL_SCENARIO_PARAMETER}.berthPlan`,
      message: "planned berth must be present in berth candidates"
    });
  }
  return issues;
}

function isMaritimePortCallDecisionScenario(value: unknown): value is MaritimePortCallDecisionScenario {
  if (!isRecord(value)) return false;
  return value.version === MARITIME_PORT_CALL_INPUT_VERSION
    && value.dataClass === "mixed_real_baseline_synthetic_scenario"
    && isBaseline(value.baseline)
    && (value.observedContext === undefined || isObservedContext(value.observedContext))
    && isVesselAssumptions(value.vesselAssumptions)
    && isWeather(value.weather)
    && isBerthPlan(value.berthPlan)
    && Array.isArray(value.tideWindows)
    && value.tideWindows.every(isTideWindow)
    && isDocuments(value.documents)
    && isServices(value.services)
    && isQueue(value.queue)
    && isEconomics(value.economics)
    && isGovernance(value.governance);
}

function isBaseline(value: unknown): value is MaritimePortCallBaseline {
  return isRecord(value)
    && value.dataClass === "licensed_current_baseline"
    && strings(value, [
      "portCallId",
      "vesselId",
      "arrivalPortId",
      "originLocationId",
      "destinationLocationId",
      "sourceSavedObjectSetId",
      "membershipVersion",
      "frozenAt"
    ])
    && (value.eventTime === undefined || timestamp(value.eventTime));
}

function isVesselAssumptions(value: unknown): value is MaritimeVesselScenarioAssumptions {
  return isRecord(value)
    && value.dataClass === "scenario_assumption"
    && positive(value.draughtMeters)
    && positive(value.vesselLengthMeters);
}

function isWeather(value: unknown): value is MaritimeWeatherScenario {
  return isRecord(value)
    && probability(value.thunderstormProbability)
    && nonNegative(value.crosswindKnots)
    && nonNegative(value.visibilityNauticalMiles)
    && nonNegative(value.currentKnots)
    && nonNegative(value.safeAfterMinutes)
    && isRecord(value.thresholds)
    && probability(value.thresholds.maxThunderstormProbability)
    && nonNegative(value.thresholds.maxCrosswindKnots)
    && nonNegative(value.thresholds.minVisibilityNauticalMiles)
    && nonNegative(value.thresholds.maxCurrentKnots);
}

function isBerthPlan(value: unknown): value is MaritimeBerthPlan {
  return isRecord(value)
    && text(value.plannedBerthId)
    && nonNegative(value.releaseDelayMinutes)
    && Array.isArray(value.candidates)
    && value.candidates.length > 0
    && value.candidates.every(isBerthCandidate);
}

function isBerthCandidate(value: unknown): value is MaritimeBerthCandidate {
  return isRecord(value)
    && text(value.berthId)
    && nonNegative(value.availableInMinutes)
    && positive(value.maxDraughtMeters)
    && positive(value.maxVesselLengthMeters)
    && typeof value.compatible === "boolean"
    && (value.serviceRescheduleMinutes === undefined || nonNegative(value.serviceRescheduleMinutes));
}

function isTideWindow(value: unknown): value is MaritimeTideWindow {
  return isRecord(value)
    && text(value.windowId)
    && nonNegative(value.startMinute)
    && nonNegative(value.endMinute)
    && value.endMinute > value.startMinute
    && positive(value.maxDraughtMeters)
    && nonNegative(value.safetyMarginMeters);
}

function isDocuments(value: unknown): value is MaritimeDocumentScenario {
  return isRecord(value)
    && stringArray(value.missingEvidenceIds)
    && (value.resolutionMinutes === undefined || nonNegative(value.resolutionMinutes));
}

function isServices(value: unknown): value is MaritimeServiceScenario {
  return isRecord(value)
    && nonNegative(value.pilotAvailableInMinutes)
    && nonNegative(value.tugAvailableInMinutes)
    && nonNegativeInteger(value.conflictCount)
    && nonNegative(value.rescheduleMinutes);
}

function isQueue(value: unknown): value is MaritimeQueueScenario {
  return isRecord(value)
    && nonNegative(value.anchorageWaitMinutes)
    && nonNegativeInteger(value.vesselsAhead)
    && stringArray(value.downstreamPortCallIds)
    && typeof value.reorderable === "boolean";
}

function isEconomics(value: unknown): value is MaritimeEconomics {
  return isRecord(value)
    && nonNegative(value.delayCostSgdPerHour)
    && nonNegative(value.fuelTonnesPerHourWaiting)
    && positive(value.co2eTonnesPerFuelTonne);
}

function isGovernance(value: unknown): value is MaritimeInputGovernance {
  return isRecord(value)
    && typeof value.licensedUseAllowed === "boolean"
    && probability(value.dataConfidenceScore)
    && probability(value.minDataConfidenceScore)
    && isStringRecord(value.snapshotObjectVersions)
    && (value.observationEvidenceDigest === undefined || /^sha256:[a-f0-9]{64}$/.test(String(value.observationEvidenceDigest)));
}

function isObservedContext(value: unknown): value is readonly SimulationFrozenObjectEvidence[] {
  return Array.isArray(value) && value.length <= 16 && value.every((entry) => (
    isRecord(entry)
    && entry.dataClass === "observed_context"
    && entry.purpose === "observed_context"
    && strings(entry, [
      "bindingId",
      "interpretation",
      "objectTypeId",
      "objectId",
      "observedAt",
      "referenceAt",
      "sourceRecordDigest"
    ])
    && timestamp(entry.observedAt)
    && timestamp(entry.referenceAt)
    && typeof entry.ageMinutes === "number"
    && Number.isFinite(entry.ageMinutes)
    && positive(entry.maxAgeMinutes)
    && ["fresh", "stale", "future"].includes(String(entry.freshness))
    && isRecord(entry.properties)
    && isRecord(entry.query)
    && isRecord(entry.query.filters)
    && text(entry.query.timestampProperty)
    && /^sha256:[a-f0-9]{64}$/.test(String(entry.sourceRecordDigest))
  ));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every(text);
}

function strings(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return keys.every((key) => text(value[key]));
}

function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(text);
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function nonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function nonNegativeInteger(value: unknown): value is number {
  return nonNegative(value) && Number.isInteger(value);
}

function probability(value: unknown): value is number {
  return nonNegative(value) && value <= 1;
}

function timestamp(value: unknown): value is string {
  return text(value) && Number.isFinite(Date.parse(value));
}
