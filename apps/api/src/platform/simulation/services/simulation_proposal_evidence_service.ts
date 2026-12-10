import type {
  SimulationEvent,
  SimulationProposalEvidenceAction,
  SimulationProposalEvidenceQuery,
  SimulationProposalEvidenceResponse,
  SimulationProjectScope,
  SimulationRun
} from "#shared/simulation";
import { SIMULATION_DECISION_OPTION_RECOMMENDATION_EVENT_TYPE } from "#shared/simulation";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import type { SimulationStore } from "../stores/simulation_store.js";

export const DEFAULT_SIMULATION_PROPOSAL_EVIDENCE_LIMIT = 1000;
export const MAX_SIMULATION_PROPOSAL_EVIDENCE_LIMIT = 10000;

export interface SimulationProposalEvidenceServiceOptions {
  ledger: Pick<SimulationStore, "listEvents" | "listMetrics" | "listState">;
  now?: () => string;
}

type InternalSimulationProposalEvidenceQuery =
  SimulationProposalEvidenceQuery & {
    run: SimulationRun;
    scope?: SimulationProjectScope;
  };

export interface SimulationProposalEvidenceService {
  buildEvidence(query: InternalSimulationProposalEvidenceQuery): Promise<SimulationProposalEvidenceResponse>;
}

export function createSimulationProposalEvidenceService(
  options: SimulationProposalEvidenceServiceOptions
): SimulationProposalEvidenceService {
  return {
    async buildEvidence(query) {
      const normalized = normalizeQuery(query);
      const [events, metrics, states] = await Promise.all([
        options.ledger.listEvents(normalized.run.runId, {
          eventType: normalized.eventType
        }, normalized.limit, normalized.scope),
        options.ledger.listMetrics(normalized.run.runId, {
          metricKey: normalized.metricKey
        }, normalized.limit, normalized.scope),
        options.ledger.listState(normalized.run.runId, {
          objectId: normalized.objectId,
          objectTypeId: normalized.objectTypeId
        }, normalized.limit, normalized.scope)
      ]);
      const proposalActions = proposalActionsFromEvents(events);
      return {
        evidence: {
          eventIds: events.map((event) => event.eventId),
          generatedAt: options.now?.() ?? new Date().toISOString(),
          metricIds: metrics.map((metric) => metric.metricId),
          objectStateRefs: states.map((state) => ({
            objectId: state.objectId,
            objectTypeId: state.objectTypeId,
            tickIndex: state.tickIndex
          })),
          ...(normalized.run.snapshot.ontologyVersion ? { ontologyVersion: normalized.run.snapshot.ontologyVersion } : {}),
          ...(normalized.run.profileBinding ? { profileBinding: normalized.run.profileBinding } : {}),
          ...(proposalActions.length ? { proposalActions } : {}),
          runId: normalized.run.runId,
          scenarioId: normalized.run.scenarioId,
          ...(normalized.run.snapshot.snapshotId ? { snapshotId: normalized.run.snapshot.snapshotId } : {})
        },
        kind: "simulation_proposal_evidence",
        limit: normalized.limit,
        runId: normalized.run.runId
      };
    }
  };
}

function proposalActionsFromEvents(events: readonly SimulationEvent[]): SimulationProposalEvidenceAction[] {
  return events
    .filter((event) => (
      event.eventType === SIMULATION_DECISION_OPTION_RECOMMENDATION_EVENT_TYPE
      || event.eventType === "town.policy.recommendation"
    ))
    .map((event) => {
      const payload = event.payload;
      const actionTypeId = text(payload.actionTypeId);
      if (!actionTypeId) return undefined;
      return {
        actionTypeId,
        ...(numberValue(payload.confidence) !== undefined ? { confidence: numberValue(payload.confidence) } : {}),
        ...(numberValue(payload.estimatedCost) !== undefined ? { estimatedCost: numberValue(payload.estimatedCost) } : {}),
        eventId: event.eventId,
        parameters: record(payload.parameters),
        ...(numberValue(payload.priorityScore) !== undefined ? { priorityScore: numberValue(payload.priorityScore) } : {}),
        ...(text(payload.strategy) ? { strategy: text(payload.strategy) } : {}),
        ...(event.subjectObjectId ? { subjectObjectId: event.subjectObjectId } : {}),
        ...(event.subjectObjectTypeId ? { subjectObjectTypeId: event.subjectObjectTypeId } : {}),
        targetObjectIds: stringArray(payload.targetObjectIds),
        ...(text(payload.title) ? { title: text(payload.title) } : {})
      };
    })
    .filter((action): action is SimulationProposalEvidenceAction => Boolean(action));
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? { ...value } as Record<string, unknown> : {};
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

interface NormalizedProposalEvidenceQuery {
  eventType?: string;
  limit: number;
  metricKey?: string;
  objectId?: string;
  objectTypeId?: string;
  run: SimulationRun;
  scope?: SimulationProjectScope;
}

function normalizeQuery(query: InternalSimulationProposalEvidenceQuery): NormalizedProposalEvidenceQuery {
  if (requiredText(query.runId, "runId") !== query.run.runId) {
    throw new SimulationServiceError("simulation proposal evidence runId does not match scoped run", 409);
  }
  return {
    ...(optionalText(query.eventType) ? { eventType: optionalText(query.eventType) } : {}),
    limit: sourceLimitValue(query.limit),
    ...(optionalText(query.metricKey) ? { metricKey: optionalText(query.metricKey) } : {}),
    ...(optionalText(query.objectId) ? { objectId: optionalText(query.objectId) } : {}),
    ...(optionalText(query.objectTypeId) ? { objectTypeId: optionalText(query.objectTypeId) } : {}),
    run: query.run,
    ...(query.scope ? { scope: query.scope } : {})
  };
}

function sourceLimitValue(value: number | undefined): number {
  if (value === undefined) return DEFAULT_SIMULATION_PROPOSAL_EVIDENCE_LIMIT;
  return Math.min(positiveInteger(value, "limit"), MAX_SIMULATION_PROPOSAL_EVIDENCE_LIMIT);
}

function positiveInteger(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new SimulationServiceError(`simulation proposal evidence ${field} must be a positive integer`, 400);
  }
  return value;
}

function requiredText(value: string | undefined, field: string): string {
  const text = optionalText(value);
  if (!text) {
    throw new SimulationServiceError(`simulation proposal evidence ${field} is required`, 400);
  }
  return text;
}

function optionalText(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}
