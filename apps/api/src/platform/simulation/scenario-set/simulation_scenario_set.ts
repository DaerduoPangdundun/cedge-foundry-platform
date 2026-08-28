import { createHash } from "node:crypto";

export const SIMULATION_SCENARIO_SET_SCHEMA_VERSION = "platform.simulation-scenario-set/v1" as const;
export const MAX_SCENARIO_SET_SUBJECTS = 5_000;
export const MAX_SCENARIO_SET_RELATIONSHIPS = 20_000;
export const MAX_SCENARIO_SET_RESOURCES = 1_000;
export const MAX_SCENARIO_SET_PERTURBATIONS = 100;

export interface SimulationScenarioSetSubject {
  readonly subjectId: string;
  readonly objectTypeId: string;
  readonly objectVersion: string;
  readonly attributes: Readonly<Record<string, unknown>>;
}

export interface SimulationScenarioSetRelationship {
  readonly relationshipId: string;
  readonly relationshipTypeId: string;
  readonly fromSubjectId: string;
  readonly toSubjectId: string;
}

export interface SimulationScenarioSetResource {
  readonly resourceId: string;
  readonly resourceKind: string;
  readonly capacity: number;
  readonly attributes: Readonly<Record<string, unknown>>;
}

export interface SimulationScenarioSetPerturbation {
  readonly perturbationId: string;
  readonly kind: string;
  readonly startsAtMinute: number;
  readonly durationMinutes: number;
  readonly affectedSubjectIds: readonly string[];
  readonly affectedResourceIds: readonly string[];
  readonly parameters: Readonly<Record<string, unknown>>;
}

export interface SimulationScenarioSet {
  readonly schemaVersion: typeof SIMULATION_SCENARIO_SET_SCHEMA_VERSION;
  readonly scenarioSetId: string;
  readonly projectId: string;
  readonly profileId: string;
  readonly frozenAt: string;
  readonly horizonMinutes: number;
  readonly subjects: readonly SimulationScenarioSetSubject[];
  readonly relationships: readonly SimulationScenarioSetRelationship[];
  readonly resources: readonly SimulationScenarioSetResource[];
  readonly perturbations: readonly SimulationScenarioSetPerturbation[];
  readonly objectiveIds: readonly string[];
  readonly governance: {
    readonly mode: "offline" | "shadow";
    readonly externalWrites: false;
    readonly snapshotDigest: string;
    readonly deterministicSeed: string;
  };
}

export function normalizeSimulationScenarioSet(value: unknown): SimulationScenarioSet {
  const input = requiredRecord(value, "ScenarioSet");
  const scenarioSetId = requiredText(input.scenarioSetId, "ScenarioSet.scenarioSetId");
  const projectId = requiredText(input.projectId, "ScenarioSet.projectId");
  const profileId = requiredText(input.profileId, "ScenarioSet.profileId");
  const frozenAt = requiredTimestamp(input.frozenAt, "ScenarioSet.frozenAt");
  const horizonMinutes = boundedPositiveInteger(input.horizonMinutes, "ScenarioSet.horizonMinutes", 1, 10_080);
  const subjects = normalizeSubjects(input.subjects);
  const subjectIds = new Set(subjects.map((subject) => subject.subjectId));
  const resources = normalizeResources(input.resources);
  const resourceIds = new Set(resources.map((resource) => resource.resourceId));
  const relationships = normalizeRelationships(input.relationships, subjectIds);
  const perturbations = normalizePerturbations(input.perturbations, subjectIds, resourceIds, horizonMinutes);
  const objectiveIds = uniqueSortedText(input.objectiveIds, "ScenarioSet.objectiveIds", 1, 32);
  const governanceInput = requiredRecord(input.governance, "ScenarioSet.governance");
  const mode = governanceInput.mode;
  if (mode !== "offline" && mode !== "shadow") throw new Error("ScenarioSet.governance.mode must be offline or shadow");
  if (governanceInput.externalWrites !== false) throw new Error("ScenarioSet.governance.externalWrites must be false");
  const snapshotDigest = requiredText(governanceInput.snapshotDigest, "ScenarioSet.governance.snapshotDigest");
  if (!/^sha256:[a-f0-9]{64}$/.test(snapshotDigest)) {
    throw new Error("ScenarioSet.governance.snapshotDigest must be a sha256 digest");
  }

  return {
    schemaVersion: requiredSchemaVersion(input.schemaVersion),
    scenarioSetId,
    projectId,
    profileId,
    frozenAt,
    horizonMinutes,
    subjects,
    relationships,
    resources,
    perturbations,
    objectiveIds,
    governance: {
      mode,
      externalWrites: false,
      snapshotDigest,
      deterministicSeed: requiredText(governanceInput.deterministicSeed, "ScenarioSet.governance.deterministicSeed")
    }
  };
}

export function simulationScenarioSetDigest(value: unknown): string {
  const normalized = normalizeSimulationScenarioSet(value);
  return `sha256:${createHash("sha256").update(canonicalJson(normalized)).digest("hex")}`;
}

function normalizeSubjects(value: unknown): readonly SimulationScenarioSetSubject[] {
  const rows = boundedArray(value, "ScenarioSet.subjects", 1, MAX_SCENARIO_SET_SUBJECTS);
  const subjects = rows.map((entry, index) => {
    const item = requiredRecord(entry, `ScenarioSet.subjects[${index}]`);
    return {
      subjectId: requiredText(item.subjectId, `ScenarioSet.subjects[${index}].subjectId`),
      objectTypeId: requiredText(item.objectTypeId, `ScenarioSet.subjects[${index}].objectTypeId`),
      objectVersion: requiredText(item.objectVersion, `ScenarioSet.subjects[${index}].objectVersion`),
      attributes: normalizedJsonRecord(item.attributes, `ScenarioSet.subjects[${index}].attributes`)
    };
  });
  requireUnique(subjects.map((subject) => subject.subjectId), "ScenarioSet subjectId");
  return subjects.sort((left, right) => left.subjectId.localeCompare(right.subjectId));
}

function normalizeRelationships(value: unknown, subjectIds: ReadonlySet<string>): readonly SimulationScenarioSetRelationship[] {
  const rows = boundedArray(value ?? [], "ScenarioSet.relationships", 0, MAX_SCENARIO_SET_RELATIONSHIPS);
  const relationships = rows.map((entry, index) => {
    const item = requiredRecord(entry, `ScenarioSet.relationships[${index}]`);
    const relationship = {
      relationshipId: requiredText(item.relationshipId, `ScenarioSet.relationships[${index}].relationshipId`),
      relationshipTypeId: requiredText(item.relationshipTypeId, `ScenarioSet.relationships[${index}].relationshipTypeId`),
      fromSubjectId: requiredText(item.fromSubjectId, `ScenarioSet.relationships[${index}].fromSubjectId`),
      toSubjectId: requiredText(item.toSubjectId, `ScenarioSet.relationships[${index}].toSubjectId`)
    };
    if (!subjectIds.has(relationship.fromSubjectId)) throw new Error(`${relationship.relationshipId} references unknown fromSubjectId ${relationship.fromSubjectId}`);
    if (!subjectIds.has(relationship.toSubjectId)) throw new Error(`${relationship.relationshipId} references unknown toSubjectId ${relationship.toSubjectId}`);
    if (relationship.fromSubjectId === relationship.toSubjectId) throw new Error(`${relationship.relationshipId} must not be a self relationship`);
    return relationship;
  });
  requireUnique(relationships.map((relationship) => relationship.relationshipId), "ScenarioSet relationshipId");
  return relationships.sort((left, right) => left.relationshipId.localeCompare(right.relationshipId));
}

function normalizeResources(value: unknown): readonly SimulationScenarioSetResource[] {
  const rows = boundedArray(value, "ScenarioSet.resources", 1, MAX_SCENARIO_SET_RESOURCES);
  const resources = rows.map((entry, index) => {
    const item = requiredRecord(entry, `ScenarioSet.resources[${index}]`);
    return {
      resourceId: requiredText(item.resourceId, `ScenarioSet.resources[${index}].resourceId`),
      resourceKind: requiredText(item.resourceKind, `ScenarioSet.resources[${index}].resourceKind`),
      capacity: boundedPositiveInteger(item.capacity, `ScenarioSet.resources[${index}].capacity`, 1, 100),
      attributes: normalizedJsonRecord(item.attributes ?? {}, `ScenarioSet.resources[${index}].attributes`)
    };
  });
  requireUnique(resources.map((resource) => resource.resourceId), "ScenarioSet resourceId");
  return resources.sort((left, right) => left.resourceId.localeCompare(right.resourceId));
}

function normalizePerturbations(
  value: unknown,
  subjectIds: ReadonlySet<string>,
  resourceIds: ReadonlySet<string>,
  horizonMinutes: number
): readonly SimulationScenarioSetPerturbation[] {
  const rows = boundedArray(value ?? [], "ScenarioSet.perturbations", 0, MAX_SCENARIO_SET_PERTURBATIONS);
  const perturbations = rows.map((entry, index) => {
    const item = requiredRecord(entry, `ScenarioSet.perturbations[${index}]`);
    const perturbationId = requiredText(item.perturbationId, `ScenarioSet.perturbations[${index}].perturbationId`);
    const affectedSubjectIds = uniqueSortedText(item.affectedSubjectIds ?? [], `${perturbationId}.affectedSubjectIds`, 0, MAX_SCENARIO_SET_SUBJECTS);
    const affectedResourceIds = uniqueSortedText(item.affectedResourceIds ?? [], `${perturbationId}.affectedResourceIds`, 0, MAX_SCENARIO_SET_RESOURCES);
    for (const id of affectedSubjectIds) if (!subjectIds.has(id)) throw new Error(`${perturbationId} references unknown subject ${id}`);
    for (const id of affectedResourceIds) if (!resourceIds.has(id)) throw new Error(`${perturbationId} references unknown resource ${id}`);
    if (!affectedSubjectIds.length && !affectedResourceIds.length) throw new Error(`${perturbationId} must affect a subject or resource`);
    const startsAtMinute = boundedInteger(item.startsAtMinute, `${perturbationId}.startsAtMinute`, 0, horizonMinutes);
    const durationMinutes = boundedPositiveInteger(item.durationMinutes, `${perturbationId}.durationMinutes`, 1, horizonMinutes);
    if (startsAtMinute + durationMinutes > horizonMinutes) throw new Error(`${perturbationId} extends beyond the scenario horizon`);
    return {
      perturbationId,
      kind: requiredText(item.kind, `${perturbationId}.kind`),
      startsAtMinute,
      durationMinutes,
      affectedSubjectIds,
      affectedResourceIds,
      parameters: normalizedJsonRecord(item.parameters ?? {}, `${perturbationId}.parameters`)
    };
  });
  requireUnique(perturbations.map((perturbation) => perturbation.perturbationId), "ScenarioSet perturbationId");
  return perturbations.sort((left, right) => left.perturbationId.localeCompare(right.perturbationId));
}

function requiredSchemaVersion(value: unknown): typeof SIMULATION_SCENARIO_SET_SCHEMA_VERSION {
  if (value !== SIMULATION_SCENARIO_SET_SCHEMA_VERSION) throw new Error(`Unsupported ScenarioSet schema ${String(value)}`);
  return value;
}

function boundedArray(value: unknown, field: string, minimum: number, maximum: number): unknown[] {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum) {
    throw new Error(`${field} must contain between ${minimum} and ${maximum} entries`);
  }
  return value;
}

function uniqueSortedText(value: unknown, field: string, minimum: number, maximum: number): string[] {
  const rows = boundedArray(value, field, minimum, maximum).map((item, index) => requiredText(item, `${field}[${index}]`));
  requireUnique(rows, field);
  return rows.sort((left, right) => left.localeCompare(right));
}

function requireUnique(values: readonly string[], field: string): void {
  if (new Set(values).size !== values.length) throw new Error(`${field} values must be unique`);
}

function normalizedJsonRecord(value: unknown, field: string): Readonly<Record<string, unknown>> {
  const record = requiredRecord(value, field);
  const normalized = normalizeJsonValue(record, field);
  return normalized as Readonly<Record<string, unknown>>;
}

function normalizeJsonValue(value: unknown, field: string): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`${field} contains a non-finite number`);
    return value;
  }
  if (Array.isArray(value)) return value.map((entry, index) => normalizeJsonValue(entry, `${field}[${index}]`));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, normalizeJsonValue(entry, `${field}.${key}`)]));
  }
  throw new Error(`${field} contains a non-JSON value`);
}

function requiredRecord(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${field} must be an object`);
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} must be a non-empty string`);
  return value.trim();
}

function requiredTimestamp(value: unknown, field: string): string {
  const text = requiredText(value, field);
  if (!Number.isFinite(Date.parse(text))) throw new Error(`${field} must be an ISO timestamp`);
  return new Date(text).toISOString();
}

function boundedPositiveInteger(value: unknown, field: string, minimum: number, maximum: number): number {
  return boundedInteger(value, field, minimum, maximum);
}

function boundedInteger(value: unknown, field: string, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) {
    throw new Error(`${field} must be an integer between ${minimum} and ${maximum}`);
  }
  return value as number;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
    .join(",")}}`;
}
