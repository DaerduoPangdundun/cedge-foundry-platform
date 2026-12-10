import { createHash } from "node:crypto";
import type {
  PlatformObjectProperties,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import type { PlatformObjectService } from "../../../core/runtime/services/platform_runtime_object_services.js";
import { SimulationServiceError } from "../platform_simulation.js";

const MAX_BINDINGS = 16;
const MAX_QUERY_LIMIT = 100;
const MAX_PROJECTED_PROPERTIES = 32;

export interface SimulationObjectEvidenceBinding {
  readonly bindingId: string;
  readonly purpose: "observed_context";
  readonly interpretation: string;
  readonly query: {
    readonly objectTypeId: string;
    readonly filters: PlatformObjectProperties;
    readonly limit?: number;
  };
  readonly selection: {
    readonly kind: "latest_by_timestamp";
    readonly timestampProperty: string;
  };
  readonly projection: {
    readonly propertyIds: readonly string[];
  };
  readonly freshness: {
    readonly maxAgeMinutes: number;
  };
}

export type SimulationObjectEvidenceFreshness = "fresh" | "stale" | "future";

export interface SimulationFrozenObjectEvidence {
  readonly bindingId: string;
  readonly dataClass: "observed_context";
  readonly purpose: "observed_context";
  readonly interpretation: string;
  readonly objectTypeId: string;
  readonly objectId: string;
  readonly displayName?: string;
  readonly observedAt: string;
  readonly referenceAt: string;
  readonly ageMinutes: number;
  readonly freshness: SimulationObjectEvidenceFreshness;
  readonly maxAgeMinutes: number;
  readonly properties: Readonly<Record<string, unknown>>;
  readonly sourceRecordDigest: string;
  readonly sourceRecordUpdatedAt?: string;
  readonly query: {
    readonly filters: PlatformObjectProperties;
    readonly timestampProperty: string;
  };
}

export interface SimulationFrozenObjectEvidenceSet {
  readonly entries: readonly SimulationFrozenObjectEvidence[];
  readonly records: readonly PlatformObjectRecord[];
  readonly digest: string;
  readonly summary: {
    readonly total: number;
    readonly fresh: number;
    readonly stale: number;
    readonly future: number;
  };
}

export async function freezeSimulationObjectEvidence(input: {
  readonly bindings?: unknown;
  readonly objects: Pick<PlatformObjectService, "query">;
  readonly access: PlatformObjectSetAccessRequest;
  readonly referenceAt: string;
}): Promise<SimulationFrozenObjectEvidenceSet> {
  const bindings = parseSimulationObjectEvidenceBindings(input.bindings);
  const referenceAt = requiredTimestamp(input.referenceAt, "evidence referenceAt");
  const records: PlatformObjectRecord[] = [];
  const entries: SimulationFrozenObjectEvidence[] = [];

  for (const binding of bindings) {
    const response = await input.objects.query({
      objectTypeId: binding.query.objectTypeId,
      filters: binding.query.filters,
      limit: binding.query.limit ?? MAX_QUERY_LIMIT,
      projectId: input.access.projectId,
      scope: "project"
    }, {
      ...input.access,
      resourceId: undefined,
      resourceType: undefined,
      scope: "project",
      mode: "read"
    });
    const selected = latestRecord(response.items, binding);
    records.push(selected.record);
    const ageMinutes = Number(((Date.parse(referenceAt) - selected.observedAtMs) / 60_000).toFixed(3));
    const freshness: SimulationObjectEvidenceFreshness = ageMinutes < -5
      ? "future"
      : ageMinutes <= binding.freshness.maxAgeMinutes
        ? "fresh"
        : "stale";
    entries.push({
      bindingId: binding.bindingId,
      dataClass: "observed_context",
      purpose: binding.purpose,
      interpretation: binding.interpretation,
      objectTypeId: selected.record.objectTypeId,
      objectId: selected.record.objectId,
      ...(selected.record.displayName ? { displayName: selected.record.displayName } : {}),
      observedAt: selected.observedAt,
      referenceAt,
      ageMinutes,
      freshness,
      maxAgeMinutes: binding.freshness.maxAgeMinutes,
      properties: Object.fromEntries(binding.projection.propertyIds.map((propertyId) => [
        propertyId,
        selected.record.properties[propertyId] ?? null
      ])),
      sourceRecordDigest: recordDigest(selected.record),
      ...(selected.record.updatedAt ? { sourceRecordUpdatedAt: selected.record.updatedAt } : {}),
      query: {
        filters: binding.query.filters,
        timestampProperty: binding.selection.timestampProperty
      }
    });
  }

  const ordered = entries.sort((left, right) => left.bindingId.localeCompare(right.bindingId));
  return {
    entries: ordered,
    records,
    digest: `sha256:${createHash("sha256").update(canonicalJson(ordered)).digest("hex")}`,
    summary: {
      total: ordered.length,
      fresh: ordered.filter((entry) => entry.freshness === "fresh").length,
      stale: ordered.filter((entry) => entry.freshness === "stale").length,
      future: ordered.filter((entry) => entry.freshness === "future").length
    }
  };
}

export function parseSimulationObjectEvidenceBindings(value: unknown): readonly SimulationObjectEvidenceBinding[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_BINDINGS) {
    throw new SimulationServiceError(`simulation evidenceBindings must contain at most ${MAX_BINDINGS} bindings`, 422);
  }
  const bindingIds = new Set<string>();
  return value.map((candidate, index) => {
    if (!isRecord(candidate)) throw invalidBinding(index, "must be an object");
    const bindingId = requiredText(candidate.bindingId, `evidenceBindings[${index}].bindingId`);
    if (bindingIds.has(bindingId)) throw invalidBinding(index, `duplicates bindingId ${bindingId}`);
    bindingIds.add(bindingId);
    if (candidate.purpose !== "observed_context") throw invalidBinding(index, "purpose must be observed_context");
    const interpretation = requiredText(candidate.interpretation, `evidenceBindings[${index}].interpretation`);
    if (!isRecord(candidate.query)) throw invalidBinding(index, "query is required");
    const objectTypeId = requiredText(candidate.query.objectTypeId, `evidenceBindings[${index}].query.objectTypeId`);
    if (!isRecord(candidate.query.filters) || Object.keys(candidate.query.filters).length === 0) {
      throw invalidBinding(index, "query.filters must be a non-empty exact-match filter");
    }
    if (!Object.values(candidate.query.filters).every(isScalarFilter)) {
      throw invalidBinding(index, "query.filters only supports scalar exact-match values");
    }
    const limit = candidate.query.limit === undefined ? undefined : positiveInteger(candidate.query.limit);
    if (candidate.query.limit !== undefined && (!limit || limit > MAX_QUERY_LIMIT)) {
      throw invalidBinding(index, `query.limit must be between 1 and ${MAX_QUERY_LIMIT}`);
    }
    if (!isRecord(candidate.selection) || candidate.selection.kind !== "latest_by_timestamp") {
      throw invalidBinding(index, "selection.kind must be latest_by_timestamp");
    }
    const timestampProperty = requiredText(
      candidate.selection.timestampProperty,
      `evidenceBindings[${index}].selection.timestampProperty`
    );
    if (!isRecord(candidate.projection) || !Array.isArray(candidate.projection.propertyIds)) {
      throw invalidBinding(index, "projection.propertyIds is required");
    }
    const propertyIds = candidate.projection.propertyIds.map((propertyId, propertyIndex) => requiredText(
      propertyId,
      `evidenceBindings[${index}].projection.propertyIds[${propertyIndex}]`
    ));
    if (propertyIds.length === 0 || propertyIds.length > MAX_PROJECTED_PROPERTIES || new Set(propertyIds).size !== propertyIds.length) {
      throw invalidBinding(index, `projection.propertyIds must contain 1..${MAX_PROJECTED_PROPERTIES} unique fields`);
    }
    if (!isRecord(candidate.freshness)) throw invalidBinding(index, "freshness is required");
    const maxAgeMinutes = positiveNumber(candidate.freshness.maxAgeMinutes);
    if (!maxAgeMinutes) throw invalidBinding(index, "freshness.maxAgeMinutes must be positive");
    return {
      bindingId,
      purpose: "observed_context" as const,
      interpretation,
      query: {
        objectTypeId,
        filters: candidate.query.filters as PlatformObjectProperties,
        ...(limit ? { limit } : {})
      },
      selection: { kind: "latest_by_timestamp" as const, timestampProperty },
      projection: { propertyIds },
      freshness: { maxAgeMinutes }
    };
  });
}

function latestRecord(
  records: readonly PlatformObjectRecord[],
  binding: SimulationObjectEvidenceBinding
): { readonly record: PlatformObjectRecord; readonly observedAt: string; readonly observedAtMs: number } {
  const candidates = records.map((record) => {
    if (record.objectTypeId !== binding.query.objectTypeId) {
      throw new SimulationServiceError(`simulation evidence binding ${binding.bindingId} returned an unexpected object type`, 422);
    }
    const observedAt = requiredTimestamp(
      record.properties[binding.selection.timestampProperty],
      `simulation evidence binding ${binding.bindingId} timestamp`
    );
    return { record, observedAt, observedAtMs: Date.parse(observedAt) };
  }).sort((left, right) => right.observedAtMs - left.observedAtMs || left.record.objectId.localeCompare(right.record.objectId));
  const selected = candidates[0];
  if (!selected) throw new SimulationServiceError(`simulation evidence binding ${binding.bindingId} returned no governed objects`, 422);
  return selected;
}

function recordDigest(record: PlatformObjectRecord): string {
  return `sha256:${createHash("sha256").update(canonicalJson(record)).digest("hex")}`;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function invalidBinding(index: number, reason: string): SimulationServiceError {
  return new SimulationServiceError(`simulation evidenceBindings[${index}] ${reason}`, 422);
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new SimulationServiceError(`${field} is required`, 422);
  return value.trim();
}

function requiredTimestamp(value: unknown, field: string): string {
  const timestamp = requiredText(value, field);
  if (!Number.isFinite(Date.parse(timestamp))) throw new SimulationServiceError(`${field} must be an ISO timestamp`, 422);
  return timestamp;
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function isScalarFilter(value: unknown): boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
