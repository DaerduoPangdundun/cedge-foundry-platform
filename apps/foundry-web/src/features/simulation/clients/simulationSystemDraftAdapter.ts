import type {
  SimulationClockMode,
  SimulationMetricInput,
  SimulationProfile,
  SimulationScopeType
} from "#shared/simulation";
import {
  buildSimulationMinimalClosedLoopPreviewReportFromDraft,
  type SimulationMinimalClosedLoopDraft,
  type SimulationMinimalClosedLoopEvidenceDraft
} from "./simulationMinimalClosedLoopDraft";
import type {
  SimulationMinimalClosedLoopWorkerQuery,
  SimulationMinimalClosedLoopWorkerWrite
} from "./simulationMinimalClosedLoopClient";
import type { SimulationMinimalClosedLoopReport } from "./simulationMinimalClosedLoopReport";

export interface SimulationSystemDraftSource {
  draftId: string;
  systemId: string;
  label?: string;
  ownerId?: string;
  revision?: string;
}

export interface SimulationSystemDraft {
  evidence?: SimulationMinimalClosedLoopEvidenceDraft;
  events?: SimulationSystemDraftEvent[];
  metrics?: SimulationSystemDraftMetric[];
  objects?: SimulationSystemDraftObject[];
  run?: SimulationSystemDraftRun;
  scenario?: SimulationSystemDraftScenario;
  source: SimulationSystemDraftSource;
  tick?: SimulationSystemDraftTick;
  workerQuery?: SimulationMinimalClosedLoopWorkerQuery;
  workerWrite?: SimulationMinimalClosedLoopWorkerWrite;
}

export interface SimulationSystemDraftScenario {
  allowedActionTypeIds?: string[];
  createdBy?: string;
  description?: string;
  name?: string;
  parameters?: Record<string, unknown>;
  profile?: SimulationProfile;
  scenarioId?: string;
}

export interface SimulationSystemDraftRun {
  clockMode?: SimulationClockMode;
  createdBy?: string;
  parameters?: Record<string, unknown>;
  runId?: string;
  tickIntervalMs?: number;
}

export interface SimulationSystemDraftTick {
  actor?: string;
  simTime?: string;
  tickIndex?: number;
}

export interface SimulationSystemDraftEvent {
  eventId?: string;
  eventType: string;
  payload?: Record<string, unknown>;
  ruleId?: string;
  subjectObjectId?: string;
  subjectObjectTypeId?: string;
}

export interface SimulationSystemDraftMetric {
  dimensions?: Record<string, string | number | boolean>;
  metricId?: string;
  metricKey: string;
  metricValue: number;
  scopeId?: string;
  scopeType?: SimulationScopeType;
  unit?: string;
}

export interface SimulationSystemDraftObject {
  derivedMetrics?: Record<string, number>;
  eventPayload?: Record<string, unknown>;
  eventType?: string;
  metrics?: SimulationSystemDraftMetric[];
  objectId: string;
  objectTypeId: string;
  state?: Record<string, unknown>;
}

export interface SimulationSystemDraftAdapterOptions {
  defaultScenarioProfile?: SimulationProfile;
  includeProvenance?: boolean;
}

export function buildSimulationMinimalClosedLoopDraftFromSystemDraft(
  systemDraft: SimulationSystemDraft,
  options: SimulationSystemDraftAdapterOptions = {}
): SimulationMinimalClosedLoopDraft {
  const provenance = simulationSystemDraftProvenance(systemDraft.source);
  return {
    evidence: systemDraft.evidence,
    events: [
      ...eventsFromSystemDraft(systemDraft, provenance, options),
      ...objectEventsFromSystemDraft(systemDraft, provenance, options)
    ],
    metrics: [
      ...metricsFromSystemDraft(systemDraft),
      ...objectMetricsFromSystemDraft(systemDraft)
    ],
    run: {
      ...systemDraft.run,
      parameters: mergeProvenanceParameters(systemDraft.run?.parameters, provenance, options)
    },
    scenario: {
      ...systemDraft.scenario,
      name: scenarioName(systemDraft),
      parameters: mergeProvenanceParameters(systemDraft.scenario?.parameters, provenance, options),
      profile: systemDraft.scenario?.profile ?? options.defaultScenarioProfile ?? "custom",
      scenarioId: systemDraft.scenario?.scenarioId ?? systemDraft.source.draftId
    },
    statePatches: statePatchesFromSystemDraft(systemDraft, provenance, options),
    tick: systemDraft.tick,
    workerQuery: systemDraft.workerQuery,
    workerWrite: systemDraft.workerWrite
  };
}

export function buildSimulationMinimalClosedLoopPreviewReportFromSystemDraft(
  systemDraft: SimulationSystemDraft,
  options: SimulationSystemDraftAdapterOptions = {}
): SimulationMinimalClosedLoopReport {
  return buildSimulationMinimalClosedLoopPreviewReportFromDraft(
    buildSimulationMinimalClosedLoopDraftFromSystemDraft(systemDraft, options)
  );
}

export function simulationSystemDraftIssues(systemDraft: SimulationSystemDraft): string[] {
  const issues: string[] = [];
  if (!trimmed(systemDraft.source.systemId)) issues.push("simulation system draft source systemId is required");
  if (!trimmed(systemDraft.source.draftId)) issues.push("simulation system draft source draftId is required");
  for (const [index, object] of (systemDraft.objects ?? []).entries()) {
    if (!trimmed(object.objectId)) issues.push(`simulation system draft object ${index} objectId is required`);
    if (!trimmed(object.objectTypeId)) issues.push(`simulation system draft object ${index} objectTypeId is required`);
  }
  for (const [index, event] of (systemDraft.events ?? []).entries()) {
    if (!trimmed(event.eventType)) issues.push(`simulation system draft event ${index} eventType is required`);
  }
  for (const [index, metric] of [
    ...(systemDraft.metrics ?? []),
    ...(systemDraft.objects ?? []).flatMap((object) => object.metrics ?? [])
  ].entries()) {
    if (!trimmed(metric.metricKey)) issues.push(`simulation system draft metric ${index} metricKey is required`);
    if (!Number.isFinite(metric.metricValue)) {
      issues.push(`simulation system draft metric ${index} metricValue must be finite`);
    }
  }
  return issues;
}

export function simulationSystemDraftProvenance(
  source: SimulationSystemDraftSource
): Record<string, string> {
  return {
    draftId: source.draftId,
    ...(source.label ? { label: source.label } : {}),
    ...(source.ownerId ? { ownerId: source.ownerId } : {}),
    ...(source.revision ? { revision: source.revision } : {}),
    systemId: source.systemId
  };
}

function eventsFromSystemDraft(
  systemDraft: SimulationSystemDraft,
  provenance: Record<string, string>,
  options: SimulationSystemDraftAdapterOptions
) {
  return (systemDraft.events ?? []).map((event) => ({
    ...event,
    payload: withProvenance(event.payload, provenance, options)
  }));
}

function objectEventsFromSystemDraft(
  systemDraft: SimulationSystemDraft,
  provenance: Record<string, string>,
  options: SimulationSystemDraftAdapterOptions
) {
  return (systemDraft.objects ?? [])
    .filter((object) => Boolean(trimmed(object.eventType)))
    .map((object) => ({
      eventType: object.eventType ?? "object.changed",
      payload: withProvenance(object.eventPayload, provenance, options),
      subjectObjectId: object.objectId,
      subjectObjectTypeId: object.objectTypeId
    }));
}

function metricsFromSystemDraft(systemDraft: SimulationSystemDraft): SimulationMetricInput[] {
  return systemDraft.metrics ?? [];
}

function objectMetricsFromSystemDraft(systemDraft: SimulationSystemDraft): SimulationMetricInput[] {
  return (systemDraft.objects ?? []).flatMap((object) => object.metrics ?? []);
}

function statePatchesFromSystemDraft(
  systemDraft: SimulationSystemDraft,
  provenance: Record<string, string>,
  options: SimulationSystemDraftAdapterOptions
) {
  return (systemDraft.objects ?? [])
    .filter((object) => object.state || object.derivedMetrics)
    .map((object) => ({
      ...(object.derivedMetrics ? { derivedMetrics: object.derivedMetrics } : {}),
      objectId: object.objectId,
      objectTypeId: object.objectTypeId,
      state: withProvenance(object.state, provenance, options)
    }));
}

function mergeProvenanceParameters(
  parameters: Record<string, unknown> | undefined,
  provenance: Record<string, string>,
  options: SimulationSystemDraftAdapterOptions
): Record<string, unknown> {
  return options.includeProvenance === false
    ? { ...(parameters ?? {}) }
    : { ...(parameters ?? {}), simulationSystemDraft: provenance };
}

function withProvenance(
  value: Record<string, unknown> | undefined,
  provenance: Record<string, string>,
  options: SimulationSystemDraftAdapterOptions
): Record<string, unknown> {
  return options.includeProvenance === false
    ? { ...(value ?? {}) }
    : { ...(value ?? {}), simulationSystemDraft: provenance };
}

function scenarioName(systemDraft: SimulationSystemDraft): string {
  return trimmed(systemDraft.scenario?.name)
    ?? trimmed(systemDraft.source.label)
    ?? trimmed(systemDraft.source.draftId)
    ?? "";
}

function trimmed(value: string | undefined): string | undefined {
  const next = value?.trim();
  return next ? next : undefined;
}
