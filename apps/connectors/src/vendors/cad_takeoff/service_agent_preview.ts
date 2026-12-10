import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { cadExecutionRequest, waitForCadExecution } from "./bridge_execution.js";
import type { CadBridgeDispatch, CadBridgeRequest, CadBridgeResponse } from "./bridge.js";
import type { CadTakeoffConnectorServiceConfig } from "./service_config.js";
import { bridgeRequest } from "./service_request.js";
import type { ParsedObjectRef } from "./service_sources.js";
import type { CadTableName } from "./service_manifest.js";
import { assertCadPreviewIdentity, CadExecutionCache, cadPreviewPendingLimit, createCadPreviewIdentity } from "./service_preview_cache.js";
import { cadProjectUnitPolicyIdentity } from "./service_project_units.js";

const AGENT_INSPECT_PREVIEW_TABLES = [
  "drawings", "layouts", "viewports", "layers", "source_object_evidence", "scene_manifest", "xrefs", "semantic_profile",
  "opening_types", "quantity_coverage", "takeoff_summary", "walls"
] as const satisfies readonly CadTableName[];
const AGENT_INSPECT_PREVIEW_TABLE_SET = new Set<CadTableName>(AGENT_INSPECT_PREVIEW_TABLES);
// Drawing/scene reads must not request topology or quantity analysis. Each
// requested family still shares one native parse and a bounded persistent bundle.
const AGENT_INSPECT_PREVIEW_GROUPS = [
  ["drawings", "source_object_evidence"],
  ["layouts", "viewports", "layers", "xrefs"],
  ["semantic_profile", "opening_types"],
  ["walls", "quantity_coverage"],
  ["scene_manifest"],
  ["takeoff_summary"]
] as const satisfies readonly (readonly CadTableName[])[];
const AGENT_INSPECT_BUNDLE_TTL_MS = 5 * 60_000;
const AGENT_INSPECT_BUNDLE_MAX_ENTRIES = 12;
// v57 retains scene scope for partial display; pre-v57 bundles lack that evidence.
const PERSISTENT_AGENT_CACHE_VERSION = "agent-preview-2026-10-26-v59-flat";
const PERSISTENT_AGENT_CACHE_MAX_BYTES = 16 * 1024 * 1024;
const PREVIEW_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const AGENT_DRAWING_FIELDS = [
  "drawingId", "fileName", "relativePath", "format", "acadVersion", "encoding",
  "unitsCode", "nativeInsUnits", "unitSource", "inferredScaleToMeters", "declaredScaleToMeters",
  "unitConflictDetected", "unitConflictReason", "modelSpaceSpan", "medianTextHeight",
  "dimensionTextScaleRatio", "scaleInferenceSampleCount", "scaleInferenceMethodVersion", "scaleInferenceEvidenceJson", "fileBytes",
  "sha256", "nativeScanStatus", "nativeEntityRecordCount", "nativeUniqueLayerCount",
  "nativeProxyEntityCount", "entityCount", "layoutCount", "layerCount", "blockCount",
  "proxyEntityCount", "extMinJson", "extMaxJson",
  "sceneKind", "sceneVersion", "sceneEncoding", "sceneData",
  "sceneModelEntityCount", "sceneReachableEntityCount", "sceneLayerCount", "sceneBlockCount",
  "sceneCompressedBytes", "sceneUncompressedBytes", "sceneComplete", "sceneError", "sceneCompletenessScope"
] as const;

export function createAgentInspectPreviewBundle(
  config: CadTakeoffConnectorServiceConfig,
  bridge: CadBridgeDispatch,
  identity = createCadPreviewIdentity(config)
): CadAgentInspectPreview {
  const cache = new CadExecutionCache<CadBridgeResponse>({ timeoutMs: config.timeoutMs,
    ttlMs: AGENT_INSPECT_BUNDLE_TTL_MS, maxEntries: AGENT_INSPECT_BUNDLE_MAX_ENTRIES,
    maxBytes: PREVIEW_CACHE_MAX_BYTES, maxPending: cadPreviewPendingLimit(config),
    sizeOf: value => Buffer.byteLength(JSON.stringify(value)), cacheable: value => value.ok });
  return async (drawing, mode) => {
    if (!AGENT_INSPECT_PREVIEW_TABLE_SET.has(drawing.table) || !config.sourceRoot) return undefined;
    const groupIndex = AGENT_INSPECT_PREVIEW_GROUPS.findIndex((tables) =>
      (tables as readonly CadTableName[]).includes(drawing.table));
    if (groupIndex < 0) return undefined;
    const tables = AGENT_INSPECT_PREVIEW_GROUPS[groupIndex]!;
    const execution = cadExecutionRequest(bridgeRequest(config, {
      operation: "preview_bundle", file: drawing.relativePath, tables: [...tables],
      tableLimits: Object.fromEntries(tables.map((table) => [table, 200])),
      tableFieldNames: (tables as readonly CadTableName[]).includes("drawings")
        ? { drawings: [...AGENT_DRAWING_FIELDS] } : undefined
    }), config.timeoutMs);
    const before = await identity(drawing.relativePath, execution);
    const { sourceSha256, runtimeSha256 } = before;
    const key = JSON.stringify([drawing.relativePath, sourceSha256, runtimeSha256, execution.sceneVersion,
      cadProjectUnitPolicyIdentity(config.projectUnitPolicy), groupIndex]);
    if (mode === "completed-only") {
      const completed = cache.peekCompleted(key, execution);
      if (!completed?.previews?.[drawing.table]?.ok) return undefined;
      assertCadPreviewIdentity(before, await identity(drawing.relativePath, execution));
      return completed;
    }
    return await cache.get(key, execution, async (shared) => {
      if (config.persistentAgentCache !== false) {
        const persisted = await waitForCadExecution(readPersistentAgentBundle(
          config, drawing.relativePath, sourceSha256, runtimeSha256, groupIndex
        ), shared);
        if (persisted) {
          assertCadPreviewIdentity(before, await identity(drawing.relativePath, shared));
          return persisted;
        }
      }
      const result = await bridge(shared);
      if (!result.ok || !result.previews) {
        throw new Error(result.error?.message ?? "CAD Agent bundled preview failed.");
      }
      const response: CadBridgeResponse = {
        ok: true,
        operation: "preview_bundle",
        drawingId: result.drawingId,
        sourceSha256: result.sourceSha256,
        schemaVersion: result.schemaVersion,
        bundleComplete: result.bundleComplete,
        unavailableTables: result.unavailableTables,
        diagnostics: result.diagnostics ?? [],
        previews: result.previews
      };
      assertCadPreviewIdentity(before, await identity(drawing.relativePath, shared));
      if (config.persistentAgentCache !== false) {
        await writePersistentAgentBundle(config, drawing.relativePath, sourceSha256, runtimeSha256, groupIndex, response)
          .catch(() => undefined);
      }
      return response;
    });
  };
}

export type CadAgentInspectPreview = (drawing: ParsedObjectRef, mode?: "completed-only") => Promise<CadBridgeResponse | undefined>;

interface PersistentAgentBundle {
  projectUnitPolicyIdentity: string;
  cacheVersion: string;
  relativePath: string;
  sourceSha256: string;
  runtimeSha256: string;
  groupIndex: number;
  groupProfile: ReturnType<typeof agentPreviewGroupProfile>;
  sceneVersion?: CadBridgeRequest["sceneVersion"];
  response: CadBridgeResponse;
}

function agentPreviewGroupProfile(groupIndex: number) {
  const tables = AGENT_INSPECT_PREVIEW_GROUPS[groupIndex]!;
  return { tables: [...tables], tableFieldNames: (tables as readonly CadTableName[]).includes("drawings")
    ? { drawings: [...AGENT_DRAWING_FIELDS] } : {} };
}

async function readPersistentAgentBundle(
  config: CadTakeoffConnectorServiceConfig,
  relativePath: string,
  sourceSha256: string,
  runtimeSha256: string,
  groupIndex: number
): Promise<CadBridgeResponse | undefined> {
  const path = persistentAgentBundlePath(config, relativePath, sourceSha256, runtimeSha256, groupIndex);
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size <= 0 || info.size > PERSISTENT_AGENT_CACHE_MAX_BYTES) return undefined;
    const parsed = JSON.parse(await readFile(path, "utf8")) as PersistentAgentBundle;
    if (parsed.cacheVersion !== PERSISTENT_AGENT_CACHE_VERSION
      || parsed.relativePath !== relativePath
      || parsed.sourceSha256 !== sourceSha256
      || parsed.runtimeSha256 !== runtimeSha256
      || parsed.groupIndex !== groupIndex
      || JSON.stringify(parsed.groupProfile) !== JSON.stringify(agentPreviewGroupProfile(groupIndex))
      || parsed.sceneVersion !== (config.sceneVersion ?? "cad-scene.v1")
      || parsed.projectUnitPolicyIdentity !== cadProjectUnitPolicyIdentity(config.projectUnitPolicy)
      || parsed.response?.ok !== true
      || parsed.response.operation !== "preview_bundle"
      || !parsed.response.previews) return undefined;
    const persistentDiagnostic = "Loaded the content-addressed Agent analysis bundle from persistent cache.";
    return {
      ...parsed.response,
      diagnostics: [
        ...(parsed.response.diagnostics ?? []),
        persistentDiagnostic
      ],
      previews: Object.fromEntries(Object.entries(parsed.response.previews).map(([table, preview]) => [
        table,
        {
          ...preview,
          diagnostics: [...(preview.diagnostics ?? []), persistentDiagnostic]
        }
      ]))
    };
  } catch {
    return undefined;
  }
}

async function writePersistentAgentBundle(
  config: CadTakeoffConnectorServiceConfig,
  relativePath: string,
  sourceSha256: string,
  runtimeSha256: string,
  groupIndex: number,
  response: CadBridgeResponse
): Promise<void> {
  const path = persistentAgentBundlePath(config, relativePath, sourceSha256, runtimeSha256, groupIndex);
  const payload = JSON.stringify({
    cacheVersion: PERSISTENT_AGENT_CACHE_VERSION,
    projectUnitPolicyIdentity: cadProjectUnitPolicyIdentity(config.projectUnitPolicy),
    relativePath,
    sourceSha256,
    runtimeSha256,
    groupIndex,
    groupProfile: agentPreviewGroupProfile(groupIndex),
    sceneVersion: config.sceneVersion ?? "cad-scene.v1",
    response
  } satisfies PersistentAgentBundle);
  if (Buffer.byteLength(payload) > PERSISTENT_AGENT_CACHE_MAX_BYTES) return;
  await mkdir(resolve(path, ".."), { recursive: true });
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, payload, { encoding: "utf8", flag: "wx" });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}

function persistentAgentBundlePath(
  config: CadTakeoffConnectorServiceConfig,
  relativePath: string,
  sourceSha256: string,
  runtimeSha256: string,
  groupIndex: number
): string {
  // Hash every prior cache-identity dimension, including group, into a flat leaf.
  // A distinct namespace refuses pre-flat paths rather than treating them as hits.
  const identity = JSON.stringify([PERSISTENT_AGENT_CACHE_VERSION,
    config.sceneVersion ?? "cad-scene.v1", cadProjectUnitPolicyIdentity(config.projectUnitPolicy),
    runtimeSha256, relativePath, sourceSha256, groupIndex]);
  const key = createHash("sha256").update(identity).digest("hex");
  return resolve(config.artifactRoot, "_agent_preview_cache", PERSISTENT_AGENT_CACHE_VERSION, `${key}.json`);
}

export function projectAgentInspectPreview(
  preview: CadBridgeResponse | undefined,
  options: {
    limit: number;
    offset?: number;
    fieldNames?: string[];
    filters?: Record<string, string | string[]>;
  }
): CadBridgeResponse | undefined {
  const offset = options.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > 1_000_000_000)
    throw new Error("CAD preview offset must be an integer between 0 and 1000000000");
  if (preview?.ok === false) {
    const fields = options.fieldNames;
    // A metadata-only request can succeed even when a broader scene projection failed.
    // Propagate the cached failure for the same/full projection; other field sets
    // use the normal independently bound native preview path.
    if (fields?.length && (!preview.failedFieldNames?.length
      || new Set(fields).size !== new Set(preview.failedFieldNames).size
      || fields.some(field => !preview.failedFieldNames!.includes(field)))) return undefined;
    return preview;
  }
  if (!preview?.ok || !preview.schema || !preview.rows) return undefined;
  const schemaNames = preview.schema.map((field) => field.name);
  const schemaIndexes = new Map(schemaNames.map((name, index) => [name, index]));
  const requestedFields = options.fieldNames?.length ? options.fieldNames : schemaNames;
  if (requestedFields.some((name) => !schemaIndexes.has(name))) return undefined;

  const filters = options.filters && Object.keys(options.filters).length ? options.filters : undefined;
  if (filters && (preview.rowCount ?? preview.rows.length) > preview.rows.length) return undefined;
  if ((preview.rowCount ?? preview.rows.length) > preview.rows.length
    && offset + options.limit > preview.rows.length) return undefined;
  const filteredRows = filters
    ? preview.rows.filter((row) => cachedRowMatches(row, schemaIndexes, filters))
    : preview.rows;
  const selectedIndexes = requestedFields.map((name) => schemaIndexes.get(name)!);
  const selectedSchema = requestedFields.map((name) => preview.schema![schemaIndexes.get(name)!]!);
  return {
    ...preview,
    schema: selectedSchema,
    rows: filteredRows.slice(offset, offset + options.limit).map((row) => selectedIndexes.map((index) => row[index] ?? "")),
    rowCount: filters ? filteredRows.length : preview.rowCount,
    diagnostics: [
      ...(preview.diagnostics ?? []),
      "Served from the content-identity Agent analysis cache without reparsing the CAD document."
    ]
  };
}

export { createCadPreviewCache } from "./service_preview_projection.js";

function cachedRowMatches(
  row: string[],
  schemaIndexes: ReadonlyMap<string, number>,
  filters: Record<string, string | string[]>
): boolean {
  for (const [key, rawExpected] of Object.entries(filters)) {
    const aliases = key === "textContains" ? ["text", "plainText", "rawText", "annotationText"] : key === "layer"
      ? ["layer", "primaryLayer"]
      : key === "evidenceId"
        ? ["evidenceId", "topologyId", "quantityId"]
        : [key];
    const expected = (Array.isArray(rawExpected) ? rawExpected : [rawExpected])
      .map((value) => value.toLowerCase());
    const matched = aliases.some((alias) => {
      const index = schemaIndexes.get(alias);
      return index !== undefined && (key === "textContains"
        ? expected.some(value => value.length > 0 && (row[index] ?? "").toLowerCase().includes(value))
        : expected.includes((row[index] ?? "").toLowerCase()));
    });
    if (!matched) return false;
  }
  return true;
}
