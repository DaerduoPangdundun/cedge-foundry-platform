import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";

type QueryError = Error & { status?: number };
type GeoJsonFeature = {
  type: "Feature";
  id?: string;
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: Record<string, unknown>;
};

function queryError(message: string, status = 422): QueryError {
  const error = new Error(message) as QueryError;
  error.status = status;
  return error;
}

export async function queryPipelineGeotemporalSeries(input: {
  accessOptions?: PlatformProjectAccessOptions;
  pipelineResourceId: string;
  projectId: string;
  projects: PlatformProjectService;
  query: URLSearchParams;
  syncId: string;
}) {
  if (!input.projects.getResource) throw queryError("geotemporal query requires project resource lookup", 503);
  const accessOptions = input.accessOptions ?? {};
  const resource = (await input.projects.getResource(input.projectId, input.syncId, accessOptions)).resource;
  if (resource.resourceType !== "geotemporal-series-sync") throw queryError("requested resource is not a geotemporal series sync", 404);
  const owner = resource.metadata?.pipelineGeotemporalSeriesOwner;
  if (typeof owner !== "string" || !owner.startsWith(`${input.pipelineResourceId}:`)) {
    throw queryError("geotemporal series is outside the current Pipeline scope", 403);
  }
  const files = await input.projects.listResourceFiles(input.projectId, input.syncId, { ...accessOptions, limit: 10 });
  const file = files.items.find((candidate) => candidate.fileName.endsWith(".geojson"));
  if (!file) throw queryError("geotemporal series index file is unavailable", 503);
  const content = await input.projects.readResourceFile(input.projectId, input.syncId, file.fileId, accessOptions);
  const parsed = JSON.parse(content.content.toString("utf8")) as { type?: unknown; features?: unknown };
  if (parsed.type !== "FeatureCollection" || !Array.isArray(parsed.features)) throw queryError("geotemporal series index is invalid", 503);
  const bbox = parseBbox(input.query.get("bbox"));
  const from = parseTime(input.query.get("from"), "from");
  const to = parseTime(input.query.get("to"), "to");
  const seriesId = input.query.get("seriesId")?.trim() || undefined;
  const latest = input.query.get("latest") === "true";
  const limit = boundedLimit(input.query.get("limit"));
  const now = Date.now();
  const ttlSeconds = typeof resource.metadata?.ttlSeconds === "number" ? resource.metadata.ttlSeconds : undefined;
  const timestampUnit = timestampUnitFromMetadata(resource.metadata?.mapping);
  const matching = (parsed.features as GeoJsonFeature[]).filter((feature) => {
    if (feature?.type !== "Feature" || feature.geometry?.type !== "Point" || !Array.isArray(feature.geometry.coordinates)) return false;
    const [longitude, latitude] = feature.geometry.coordinates;
    const featureSeriesId = String(feature.properties?.seriesId ?? "");
    const timestamp = featureTimestampMs(feature, timestampUnit);
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || !Number.isFinite(timestamp)) return false;
    if (seriesId && featureSeriesId !== seriesId) return false;
    if (bbox && (longitude < bbox[0] || latitude < bbox[1] || longitude > bbox[2] || latitude > bbox[3])) return false;
    if (from !== undefined && timestamp < from) return false;
    if (to !== undefined && timestamp > to) return false;
    if (ttlSeconds !== undefined && input.query.get("includeExpired") !== "true" && timestamp < now - ttlSeconds * 1000) return false;
    return true;
  });
  const selected = latest ? latestPerSeries(matching, timestampUnit) : matching;
  selected.sort((left, right) => featureTimestampMs(left, timestampUnit) - featureTimestampMs(right, timestampUnit));
  const features = selected.slice(0, limit);
  return {
    ok: true,
    kind: "pipeline_geotemporal_series_query",
    generatedAt: new Date().toISOString(),
    projectId: input.projectId,
    pipelineResourceId: input.pipelineResourceId,
    syncId: input.syncId,
    matched: selected.length,
    returned: features.length,
    truncated: selected.length > features.length,
    data: { type: "FeatureCollection", features }
  };
}

function parseBbox(value: string | null): [number, number, number, number] | undefined {
  if (!value) return undefined;
  const values = value.split(",").map(Number);
  if (values.length !== 4 || values.some((entry) => !Number.isFinite(entry)) || values[0]! > values[2]! || values[1]! > values[3]!) throw queryError("bbox must be minLongitude,minLatitude,maxLongitude,maxLatitude");
  return values as [number, number, number, number];
}

function parseTime(value: string | null, name: string): number | undefined {
  if (!value) return undefined;
  const parsed = new Date(value).getTime();
  if (!Number.isFinite(parsed)) throw queryError(`${name} must be an ISO timestamp`);
  return parsed;
}

function boundedLimit(value: string | null): number {
  const parsed = Number(value ?? 10_000);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50_000) throw queryError("limit must be an integer between 1 and 50000");
  return parsed;
}

type TimestampUnit = "seconds" | "milliseconds" | "microseconds" | "nanoseconds";

function timestampUnitFromMetadata(mapping: unknown): TimestampUnit | undefined {
  if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) return undefined;
  const value = (mapping as { timestampUnit?: unknown }).timestampUnit;
  return value === "seconds" || value === "milliseconds" || value === "microseconds" || value === "nanoseconds" ? value : undefined;
}

function featureTimestampMs(feature: GeoJsonFeature, unit?: TimestampUnit): number {
  const value = String(feature.properties?.timestamp ?? "");
  if (!unit) return new Date(value).getTime();
  if (!/^-?\d+$/.test(value)) return Number.NaN;
  const integer = BigInt(value);
  const milliseconds = unit === "seconds"
    ? integer * 1_000n
    : unit === "milliseconds"
      ? integer
      : unit === "microseconds"
        ? integer / 1_000n
        : integer / 1_000_000n;
  const parsed = Number(milliseconds);
  return Number.isSafeInteger(parsed) ? parsed : Number.NaN;
}

function latestPerSeries(features: GeoJsonFeature[], unit?: TimestampUnit): GeoJsonFeature[] {
  const latest = new Map<string, GeoJsonFeature>();
  for (const feature of features) {
    const id = String(feature.properties.seriesId ?? "");
    const current = latest.get(id);
    if (!current || featureTimestampMs(current, unit) < featureTimestampMs(feature, unit)) latest.set(id, feature);
  }
  return [...latest.values()];
}
