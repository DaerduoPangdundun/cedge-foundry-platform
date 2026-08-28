import { createHash } from "node:crypto";
import type { DataConnectionSecurityMarkings } from "#shared/data-connection";
import type {
  PipelineDeploymentArtifact,
  PipelineGeotemporalSeriesSyncOutputDefinition,
  PipelineOutputRuntimeCapabilities,
  PipelineProjectBinding
} from "#shared/pipeline";
import { requireGeotemporalSeriesEnrollment } from "./output_capabilities.js";

type GeotemporalOutputError = Error & { status?: number };
type GeoJsonFeature = {
  type: "Feature";
  id: string;
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: Record<string, string | number>;
};

export interface PreparedPipelineGeotemporalSeriesOutput {
  contractDigest: string;
  datasetResourceId: string;
  definition: PipelineGeotemporalSeriesSyncOutputDefinition;
  featureCollection: { type: "FeatureCollection"; features: GeoJsonFeature[] };
  seriesCount: number;
  security: DataConnectionSecurityMarkings;
}

function outputError(message: string): GeotemporalOutputError {
  const error = new Error(message) as GeotemporalOutputError;
  error.status = 422;
  return error;
}

function physicalType(value: string): "string" | "integer" | "number" | "temporal" | "geopoint" | "other" {
  const type = value.trim().toLowerCase().replace(/[ _-]/g, "");
  if (["string", "str", "text", "varchar"].includes(type)) return "string";
  if (["integer", "int", "long", "short", "byte"].includes(type)) return "integer";
  if (["double", "float", "decimal", "number"].includes(type)) return "number";
  if (["date", "timestamp", "datetime"].includes(type)) return "temporal";
  if (["geopoint", "point"].includes(type)) return "geopoint";
  return "other";
}

function column(artifact: PipelineDeploymentArtifact, key: string, role: string) {
  const normalized = key.trim();
  const found = artifact.columns.find((candidate) => candidate.key === normalized);
  if (!found) throw outputError(`geotemporal series ${role} column ${normalized} is not in the source output schema`);
  return found;
}

function geoPoint(value: string): [number, number] | null {
  try {
    const parsed = JSON.parse(value) as { type?: unknown; coordinates?: unknown };
    if (parsed.type !== "Point" || !Array.isArray(parsed.coordinates) || parsed.coordinates.length < 2) return null;
    const [longitude, latitude] = parsed.coordinates;
    return typeof longitude === "number" && Number.isFinite(longitude)
      && typeof latitude === "number" && Number.isFinite(latitude)
      && longitude >= -180 && longitude <= 180 && latitude >= -90 && latitude <= 90
      ? [longitude, latitude]
      : null;
  } catch {
    return null;
  }
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function geotemporalSeriesOutputs(
  binding: PipelineProjectBinding,
  definitions: PipelineGeotemporalSeriesSyncOutputDefinition[],
  artifacts: PipelineDeploymentArtifact[],
  capabilities: PipelineOutputRuntimeCapabilities,
  materialize: true
): Generator<PreparedPipelineGeotemporalSeriesOutput>;
function geotemporalSeriesOutputs(
  binding: PipelineProjectBinding,
  definitions: PipelineGeotemporalSeriesSyncOutputDefinition[],
  artifacts: PipelineDeploymentArtifact[],
  capabilities: PipelineOutputRuntimeCapabilities,
  materialize: false
): Generator<void>;
function *geotemporalSeriesOutputs(
  binding: PipelineProjectBinding,
  definitions: PipelineGeotemporalSeriesSyncOutputDefinition[],
  artifacts: PipelineDeploymentArtifact[],
  capabilities: PipelineOutputRuntimeCapabilities,
  materialize: boolean
): Generator<PreparedPipelineGeotemporalSeriesOutput | void> {
  if (!definitions.length) return;
  requireGeotemporalSeriesEnrollment(capabilities);
  const ids = new Set<string>();
  for (const definition of definitions) {
    const syncId = definition.syncId.trim();
    if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(syncId)) throw outputError("geotemporal series requires an explicit valid ID");
    if (ids.has(syncId)) throw outputError(`pipeline deploy contains duplicate geotemporal series ${syncId}`);
    ids.add(syncId);
    const title = definition.title.trim();
    if (!title) throw outputError(`geotemporal series ${syncId} requires a title`);
    const source = artifacts.find((artifact) => artifact.targetId === definition.sourceOutputId);
    if (!source || !["output", "localOutput"].includes(source.nodeKind)) throw outputError(`geotemporal series ${syncId} must reference an output in pipeline ${binding.resourceId}`);
    if (!source.datasetResourceId) throw outputError(`geotemporal series ${syncId} source output has no governed Dataset resource`);
    const series = column(source, definition.seriesIdColumnKey, "Series ID");
    const timestamp = column(source, definition.timestampColumnKey, "Timestamp");
    const position = column(source, definition.positionColumnKey, "Position");
    const altitude = definition.altitudeColumnKey?.trim() ? column(source, definition.altitudeColumnKey, "Altitude") : undefined;
    if (physicalType(series.type) !== "string") throw outputError(`geotemporal series ${syncId} Series ID column must be string`);
    const timestampType = physicalType(timestamp.type);
    if (!["temporal", "integer"].includes(timestampType)) throw outputError(`geotemporal series ${syncId} Timestamp column must be timestamp or long`);
    if (timestampType === "integer" && !definition.timestampUnit) throw outputError(`geotemporal series ${syncId} long Timestamp column requires a unit`);
    if (physicalType(position.type) !== "geopoint") throw outputError(`geotemporal series ${syncId} Position column must be GeoPoint`);
    if (altitude && physicalType(altitude.type) !== "number") throw outputError(`geotemporal series ${syncId} Altitude column must be double`);
    if (definition.ttlSeconds !== undefined && (!Number.isInteger(definition.ttlSeconds) || definition.ttlSeconds <= 0)) throw outputError(`geotemporal series ${syncId} TTL must be a positive integer number of seconds`);
    const liveKeys = (definition.livePropertyColumnKeys ?? []).map((key) => column(source, key, "live property").key);
    const live = new Set(liveKeys);
    const staticKeys = (definition.staticPropertyColumnKeys ?? []).map((key) => {
      const staticKey = column(source, key, "static property").key;
      if (live.has(staticKey)) throw outputError(`geotemporal series ${syncId} property ${staticKey} cannot be both live and static`);
      return staticKey;
    });
    const requiredIndexes = [series.key, timestamp.key, position.key, ...(altitude ? [altitude.key] : [])]
      .map((key) => source.columns.findIndex((candidate) => candidate.key === key));
    const propertyIndexes = [...liveKeys, ...staticKeys].map((key) => source.columns.findIndex((candidate) => candidate.key === key));
    const pointIds = new Set<string>();
    const seriesIds = new Set<string>();
    const staticValues = new Map<string, string>();
    const features: GeoJsonFeature[] = [];
    for (const row of source.rows) {
      const [seriesId, time, pointValue, altitudeValue] = requiredIndexes.map((index) => (row[index] ?? "").trim());
      if (!seriesId || !time || !pointValue) throw outputError(`geotemporal series ${syncId} contains a blank required value`);
      if (seriesId.length > 100) throw outputError(`geotemporal series ${syncId} Series ID exceeds 100 characters`);
      if (timestampType === "temporal" && !Number.isFinite(new Date(time).getTime())) throw outputError(`geotemporal series ${syncId} contains an invalid timestamp ${time}`);
      if (timestampType === "integer" && !/^-?\d+$/.test(time)) throw outputError(`geotemporal series ${syncId} contains an invalid long timestamp ${time}`);
      const coordinates = geoPoint(pointValue);
      if (!coordinates) throw outputError(`geotemporal series ${syncId} contains an invalid GeoPoint`);
      if (altitudeValue && !Number.isFinite(Number(altitudeValue))) throw outputError(`geotemporal series ${syncId} contains an invalid Altitude`);
      const pointId = `${seriesId}\u0000${time}`;
      if (pointIds.has(pointId)) throw outputError(`geotemporal series ${syncId} contains duplicate point ${seriesId} at ${time}`);
      pointIds.add(pointId);
      seriesIds.add(seriesId);
      const values = propertyIndexes.map((index) => (row[index] ?? "").trim());
      staticKeys.forEach((key, index) => {
        const value = values[liveKeys.length + index] ?? "";
        const identity = `${seriesId}\u0000${key}`;
        if (staticValues.has(identity) && staticValues.get(identity) !== value) throw outputError(`geotemporal series ${syncId} static property ${key} changes within series ${seriesId}`);
        staticValues.set(identity, value);
      });
      if (materialize) {
        features.push({
          type: "Feature",
          id: `${seriesId}:${time}`,
          geometry: { type: "Point", coordinates },
          properties: {
            seriesId,
            timestamp: time,
            ...(altitudeValue ? { altitude: Number(altitudeValue) } : {}),
            ...Object.fromEntries([...liveKeys, ...staticKeys].map((key, index) => [key, values[index] ?? ""]))
          }
        });
      }
    }
    const normalized = { ...definition, syncId, title };
    const security = {
      ...(source.provenance.security.policyId ? { policyId: source.provenance.security.policyId } : {}),
      markings: [...new Set(source.provenance.security.markings)].sort()
    };
    if (!materialize) {
      yield;
      continue;
    }
    yield {
      contractDigest: digest({ binding, definition: normalized, datasetResourceId: source.datasetResourceId, security, features }),
      datasetResourceId: source.datasetResourceId,
      definition: normalized,
      featureCollection: { type: "FeatureCollection", features },
      seriesCount: seriesIds.size,
      security
    };
  }
}

export function iteratePipelineGeotemporalSeriesOutputs(
  binding: PipelineProjectBinding,
  definitions: PipelineGeotemporalSeriesSyncOutputDefinition[],
  artifacts: PipelineDeploymentArtifact[],
  capabilities: PipelineOutputRuntimeCapabilities
): Generator<PreparedPipelineGeotemporalSeriesOutput> {
  return geotemporalSeriesOutputs(binding, definitions, artifacts, capabilities, true);
}

export function validatePipelineGeotemporalSeriesOutputs(
  binding: PipelineProjectBinding,
  definitions: PipelineGeotemporalSeriesSyncOutputDefinition[],
  artifacts: PipelineDeploymentArtifact[],
  capabilities: PipelineOutputRuntimeCapabilities
): void {
  for (const _output of geotemporalSeriesOutputs(binding, definitions, artifacts, capabilities, false)) {
    // Exhaust the lazy validator so every output fails closed before publication.
  }
}
