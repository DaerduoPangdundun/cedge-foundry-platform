import { createHash } from "node:crypto";

export interface NormalizedSimulationCapabilityProfile {
  readonly profileId: string;
  readonly profileVersion: string;
  readonly aliases: readonly string[];
  readonly inputSchemaVersion: string;
  readonly executionMode: string;
  readonly rulePack: { readonly id: string; readonly version: string };
  readonly predictionModel?: { readonly id: string; readonly version: string };
  readonly solver?: { readonly id: string; readonly version: string };
  readonly supportedObjectTypeIds: readonly string[];
  readonly allowedActionTypeIds: readonly string[];
  readonly exchange?: {
    readonly requestSchemaVersions: readonly string[];
    readonly jobSchemaVersions: readonly string[];
    readonly inputSchemaVersions: readonly string[];
    readonly projectionSchemaVersions: readonly string[];
  };
}

export function normalizeSimulationCapabilityProfile(value: unknown): NormalizedSimulationCapabilityProfile {
  const profile = requiredRecord(value, "Simulation capability profile");
  return {
    profileId: requiredText(profile.profileId, "Simulation capability profileId"),
    profileVersion: requiredText(profile.profileVersion, "Simulation capability profileVersion"),
    aliases: uniqueSortedText(profile.aliases ?? [], "Simulation capability aliases", true),
    inputSchemaVersion: requiredText(profile.inputSchemaVersion, "Simulation capability inputSchemaVersion"),
    executionMode: requiredText(profile.executionMode, "Simulation capability executionMode"),
    rulePack: normalizedComponent(profile.rulePack, "Simulation capability rulePack"),
    ...(profile.predictionModel ? { predictionModel: normalizedComponent(profile.predictionModel, "Simulation capability predictionModel") } : {}),
    ...(profile.solver ? { solver: normalizedComponent(profile.solver, "Simulation capability solver") } : {}),
    supportedObjectTypeIds: uniqueSortedText(profile.supportedObjectTypeIds, "Simulation capability supportedObjectTypeIds"),
    // Evidence-only profiles are valid Simulation capabilities and must not
    // invent an ActionType merely to satisfy capability serialization.
    allowedActionTypeIds: uniqueSortedText(profile.allowedActionTypeIds, "Simulation capability allowedActionTypeIds", true),
    ...(profile.exchange ? { exchange: normalizedExchangeCompatibility(profile.exchange) } : {})
  };
}

function normalizedExchangeCompatibility(value: unknown) {
  const exchange = requiredRecord(value, "Simulation capability exchange");
  return {
    requestSchemaVersions: uniqueSortedText(exchange.requestSchemaVersions, "Simulation capability exchange requestSchemaVersions"),
    jobSchemaVersions: uniqueSortedText(exchange.jobSchemaVersions, "Simulation capability exchange jobSchemaVersions"),
    inputSchemaVersions: uniqueSortedText(exchange.inputSchemaVersions, "Simulation capability exchange inputSchemaVersions"),
    projectionSchemaVersions: uniqueSortedText(exchange.projectionSchemaVersions, "Simulation capability exchange projectionSchemaVersions")
  };
}

export function simulationCapabilityProfileDigest(value: unknown): string {
  return `sha256:${createHash("sha256").update(canonicalJson(normalizeSimulationCapabilityProfile(value))).digest("hex")}`;
}

function normalizedComponent(value: unknown, field: string) {
  const record = requiredRecord(value, field);
  return {
    id: requiredText(record.id, `${field}.id`),
    version: requiredText(record.version, `${field}.version`)
  };
}

function uniqueSortedText(value: unknown, field: string, allowEmpty = false): readonly string[] {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) {
    throw new Error(`${field} must be ${allowEmpty ? "an" : "a non-empty"} array`);
  }
  const values = value.map((item, index) => requiredText(item, `${field}[${index}]`));
  if (new Set(values).size !== values.length) throw new Error(`${field} must not contain duplicates`);
  return values.sort((left, right) => left.localeCompare(right));
}

function requiredRecord(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${field} must be an object`);
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} must be a non-empty string`);
  return value.trim();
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
