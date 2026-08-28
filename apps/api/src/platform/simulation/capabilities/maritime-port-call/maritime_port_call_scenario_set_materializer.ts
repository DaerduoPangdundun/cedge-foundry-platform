import { createHash } from "node:crypto";
import type { PlatformObjectRecord, PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformObjectService } from "../../../../core/runtime/platform_runtime_services.js";
import {
  MARITIME_PORT_CALL_RESILIENCE_PROFILE,
  solveMaritimePortCallScenarioSet,
  type MaritimePortCallScenarioSetResult
} from "./maritime_port_call_scenario_set.js";
import type { SimulationScenarioSet } from "../../scenario-set/simulation_scenario_set.js";

const PAGE_SIZE = 500;
const MAX_PORT_CALLS = 5_000;

export interface MaritimeScenarioSetMaterializationRequest {
  readonly scenarioSetId: string;
  readonly savedObjectSetId: string;
  readonly horizonMinutes: number;
  readonly deterministicSeed: string;
  readonly portCalls: readonly {
    readonly portCallId: string;
    readonly berthId: string;
    readonly plannedArrivalMinute: number;
    readonly serviceDurationMinutes: number;
    readonly priority: number;
  }[];
  readonly queuePrecedence: readonly {
    readonly relationshipId: string;
    readonly beforePortCallId: string;
    readonly afterPortCallId: string;
  }[];
  readonly berths: readonly {
    readonly berthId: string;
    readonly capacity: number;
  }[];
  readonly disruptions: readonly {
    readonly disruptionId: string;
    readonly kind: "resource_capacity_loss";
    readonly startsAtMinute: number;
    readonly durationMinutes: number;
    readonly berthIds: readonly string[];
  }[];
  readonly objectiveIds: readonly string[];
}

export interface MaritimeScenarioSetMaterializationResult {
  readonly kind: "simulation_maritime_scenario_set_materialization";
  readonly source: {
    readonly savedObjectSetId: string;
    readonly membershipVersion: string;
    readonly selectedPortCallCount: number;
    readonly availableMemberCount: number;
    readonly snapshotDigest: string;
  };
  readonly scenarioSet: SimulationScenarioSet;
  readonly result: MaritimePortCallScenarioSetResult;
}

export async function materializeAndSolveMaritimePortCallScenarioSet(options: {
  readonly request: MaritimeScenarioSetMaterializationRequest;
  readonly objects: Pick<PlatformObjectService, "getSavedObjectSet">;
  readonly access: PlatformObjectSetAccessRequest;
}): Promise<MaritimeScenarioSetMaterializationResult> {
  const request = normalizeRequest(options.request);
  const saved = await loadAllSavedObjectSetRecords(options.objects, request.savedObjectSetId, options.access);
  if (saved.objectTypeId && saved.objectTypeId !== "PortCall") {
    throw new Error(`Saved ObjectSet ${request.savedObjectSetId} must contain PortCall objects`);
  }
  const recordById = new Map(saved.records.map((record) => [record.objectId, record]));
  const selectedRecords = request.portCalls.map((input) => {
    const record = recordById.get(input.portCallId);
    if (!record) throw new Error(`PortCall ${input.portCallId} is not a member of Saved ObjectSet ${request.savedObjectSetId}`);
    if (record.objectTypeId !== "PortCall") throw new Error(`${input.portCallId} is not a PortCall object`);
    if (!record.updatedAt || !Number.isFinite(Date.parse(record.updatedAt))) {
      throw new Error(`PortCall ${input.portCallId} has no version timestamp`);
    }
    return record;
  });
  const selectedIds = new Set(selectedRecords.map((record) => record.objectId));
  for (const relationship of request.queuePrecedence) {
    if (!selectedIds.has(relationship.beforePortCallId)) throw new Error(`${relationship.relationshipId} references unselected predecessor ${relationship.beforePortCallId}`);
    if (!selectedIds.has(relationship.afterPortCallId)) throw new Error(`${relationship.relationshipId} references unselected successor ${relationship.afterPortCallId}`);
  }
  const snapshotDigest = digest({
    savedObjectSetId: request.savedObjectSetId,
    membershipVersion: saved.membershipVersion,
    records: selectedRecords.map(snapshotRecord).sort((left, right) => left.objectId.localeCompare(right.objectId))
  });
  const inputById = new Map(request.portCalls.map((input) => [input.portCallId, input]));
  const scenarioSet: SimulationScenarioSet = {
    schemaVersion: "platform.simulation-scenario-set/v1",
    scenarioSetId: request.scenarioSetId,
    projectId: saved.projectId,
    profileId: MARITIME_PORT_CALL_RESILIENCE_PROFILE,
    frozenAt: saved.frozenAt,
    horizonMinutes: request.horizonMinutes,
    subjects: selectedRecords.map((record) => {
      const input = inputById.get(record.objectId)!;
      return {
        subjectId: record.objectId,
        objectTypeId: record.objectTypeId,
        objectVersion: record.updatedAt!,
        attributes: {
          berthId: input.berthId,
          plannedArrivalMinute: input.plannedArrivalMinute,
          serviceDurationMinutes: input.serviceDurationMinutes,
          priority: input.priority,
          baselineDataClass: "authoritative_fact",
          scheduleDataClass: "scenario_assumption"
        }
      };
    }),
    relationships: request.queuePrecedence.map((relationship) => ({
      relationshipId: relationship.relationshipId,
      relationshipTypeId: "queue_precedes",
      fromSubjectId: relationship.beforePortCallId,
      toSubjectId: relationship.afterPortCallId
    })),
    resources: request.berths.map((berth) => ({
      resourceId: berth.berthId,
      resourceKind: "berth",
      capacity: berth.capacity,
      attributes: { dataClass: "scenario_assumption" }
    })),
    perturbations: request.disruptions.map((disruption) => ({
      perturbationId: disruption.disruptionId,
      kind: disruption.kind,
      startsAtMinute: disruption.startsAtMinute,
      durationMinutes: disruption.durationMinutes,
      affectedSubjectIds: [],
      affectedResourceIds: disruption.berthIds,
      parameters: { dataClass: "scenario_assumption", capacityLoss: "full" }
    })),
    objectiveIds: request.objectiveIds,
    governance: {
      mode: "shadow",
      externalWrites: false,
      snapshotDigest,
      deterministicSeed: request.deterministicSeed
    }
  };

  return {
    kind: "simulation_maritime_scenario_set_materialization",
    source: {
      savedObjectSetId: request.savedObjectSetId,
      membershipVersion: saved.membershipVersion,
      selectedPortCallCount: selectedRecords.length,
      availableMemberCount: saved.records.length,
      snapshotDigest
    },
    scenarioSet,
    result: solveMaritimePortCallScenarioSet(scenarioSet)
  };
}

async function loadAllSavedObjectSetRecords(
  objects: Pick<PlatformObjectService, "getSavedObjectSet">,
  objectSetId: string,
  access: PlatformObjectSetAccessRequest
): Promise<{
  frozenAt: string;
  membershipVersion: string;
  objectTypeId?: string;
  projectId: string;
  records: PlatformObjectRecord[];
}> {
  if (!objects.getSavedObjectSet) throw new Error("ScenarioSet materialization requires getSavedObjectSet");
  const records = new Map<string, PlatformObjectRecord>();
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  let frozenAt = "";
  let membershipVersion = "";
  let objectTypeId: string | undefined;
  let projectId = "";
  for (;;) {
    const response = await objects.getSavedObjectSet(objectSetId, access, {
      objectIdsLimit: PAGE_SIZE,
      ...(cursor ? { objectIdsCursor: cursor } : {})
    });
    if (!response) throw new Error(`Saved ObjectSet ${objectSetId} was not found`);
    if (response.access && !response.access.ok) throw new Error(response.access.reason ?? `Access denied for Saved ObjectSet ${objectSetId}`);
    if (!frozenAt) {
      frozenAt = response.objectSet.updatedAt;
      membershipVersion = response.objectSet.membershipVersion;
      objectTypeId = response.objectSet.objectTypeId;
      projectId = response.objectSet.projectId ?? "";
    } else if (membershipVersion !== response.objectSet.membershipVersion) {
      throw new Error(`Saved ObjectSet ${objectSetId} membership changed during materialization`);
    }
    for (const record of response.records) {
      const key = `${record.objectTypeId}\u0000${record.objectId}`;
      if (records.has(key)) throw new Error(`Saved ObjectSet ${objectSetId} returned duplicate object ${record.objectId}`);
      records.set(key, record);
      if (records.size > MAX_PORT_CALLS) throw new Error(`Saved ObjectSet ${objectSetId} exceeds ${MAX_PORT_CALLS} materialization members`);
    }
    const next = response.objectSet.nextObjectIdsCursor;
    if (!response.objectSet.objectIdsHasMore) break;
    if (!next || seenCursors.has(next)) throw new Error(`Saved ObjectSet ${objectSetId} returned an invalid pagination cursor`);
    seenCursors.add(next);
    cursor = next;
  }
  if (!projectId) throw new Error(`Saved ObjectSet ${objectSetId} has no projectId`);
  if (!frozenAt || !Number.isFinite(Date.parse(frozenAt))) throw new Error(`Saved ObjectSet ${objectSetId} has no stable membership timestamp`);
  return { frozenAt, membershipVersion, ...(objectTypeId ? { objectTypeId } : {}), projectId, records: [...records.values()] };
}

function normalizeRequest(value: MaritimeScenarioSetMaterializationRequest): MaritimeScenarioSetMaterializationRequest {
  const record = requiredRecord(value, "request") as unknown as MaritimeScenarioSetMaterializationRequest;
  requiredText(record.scenarioSetId, "scenarioSetId");
  requiredText(record.savedObjectSetId, "savedObjectSetId");
  requiredText(record.deterministicSeed, "deterministicSeed");
  boundedInteger(record.horizonMinutes, "horizonMinutes", 1, 10_080);
  boundedArray(record.portCalls, "portCalls", 2, MAX_PORT_CALLS);
  boundedArray(record.berths, "berths", 1, 1_000);
  boundedArray(record.disruptions, "disruptions", 1, 100);
  boundedArray(record.objectiveIds, "objectiveIds", 1, 32);
  const portCallIds = record.portCalls.map((item, index) => {
    requiredRecord(item, `portCalls[${index}]`);
    requiredText(item.portCallId, `portCalls[${index}].portCallId`);
    requiredText(item.berthId, `portCalls[${index}].berthId`);
    boundedInteger(item.plannedArrivalMinute, `portCalls[${index}].plannedArrivalMinute`, 0, record.horizonMinutes);
    boundedInteger(item.serviceDurationMinutes, `portCalls[${index}].serviceDurationMinutes`, 1, record.horizonMinutes);
    if (!Number.isSafeInteger(item.priority)) throw new Error(`portCalls[${index}].priority must be an integer`);
    return item.portCallId;
  });
  unique(portCallIds, "portCallId");
  unique(record.berths.map((item, index) => {
    requiredRecord(item, `berths[${index}]`);
    requiredText(item.berthId, `berths[${index}].berthId`);
    boundedInteger(item.capacity, `berths[${index}].capacity`, 1, 100);
    return item.berthId;
  }), "berthId");
  const berthIds = new Set(record.berths.map((item) => item.berthId));
  for (const item of record.portCalls) if (!berthIds.has(item.berthId)) throw new Error(`PortCall ${item.portCallId} references unknown berth ${item.berthId}`);
  for (const [index, item] of record.disruptions.entries()) {
    requiredRecord(item, `disruptions[${index}]`);
    requiredText(item.disruptionId, `disruptions[${index}].disruptionId`);
    if (item.kind !== "resource_capacity_loss") throw new Error(`${item.disruptionId}.kind must be resource_capacity_loss`);
    boundedInteger(item.startsAtMinute, `${item.disruptionId}.startsAtMinute`, 0, record.horizonMinutes);
    boundedInteger(item.durationMinutes, `${item.disruptionId}.durationMinutes`, 1, record.horizonMinutes);
    boundedArray(item.berthIds, `${item.disruptionId}.berthIds`, 1, record.berths.length);
    for (const berthId of item.berthIds) if (!berthIds.has(berthId)) throw new Error(`${item.disruptionId} references unknown berth ${berthId}`);
  }
  return record;
}

function snapshotRecord(record: PlatformObjectRecord) {
  return {
    objectTypeId: record.objectTypeId,
    objectId: record.objectId,
    updatedAt: record.updatedAt,
    properties: record.properties,
    links: record.links ?? {}
  };
}

function digest(value: unknown): string {
  return `sha256:${createHash("sha256").update(canonicalJson(value)).digest("hex")}`;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
    .join(",")}}`;
}

function requiredRecord(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${field} must be an object`);
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} must be a non-empty string`);
  return value.trim();
}

function boundedArray(value: unknown, field: string, minimum: number, maximum: number): readonly unknown[] {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum) throw new Error(`${field} must contain between ${minimum} and ${maximum} entries`);
  return value;
}

function boundedInteger(value: unknown, field: string, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) throw new Error(`${field} must be an integer between ${minimum} and ${maximum}`);
  return value as number;
}

function unique(values: readonly string[], field: string): void {
  if (new Set(values).size !== values.length) throw new Error(`${field} values must be unique`);
}
