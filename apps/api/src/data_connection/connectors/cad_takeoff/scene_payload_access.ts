import type { DataConnectionRegistryResponse, DataConnectionSourcePreviewRequest } from "#shared/data-connection";
import type { DataConnectionProjectScope } from "../../scope/project_scope.js";
import { dataConnectionSourceAccessAllowed } from "../../scope/scope.js";
import type { DataConnectionConnectorAdapter } from "../adapter.js";
import { dataConnectionObjectPreviewSnapshotFromConnectors } from "../snapshots.js";

export const isCadScenePayloadObject = (objectRef: string) => objectRef.endsWith(":table:scene_payload_chunks");

/** Do not route scene bytes through the generic missing-source/default-adapter fallback. */
export async function governedCadScenePayloadPreview(options: {
  objectRef: string; sourceTypeId: string; sourceId?: string; request: DataConnectionSourcePreviewRequest;
  scope: DataConnectionProjectScope; registry: () => Promise<DataConnectionRegistryResponse>;
  resolveAdapter: (registry: DataConnectionRegistryResponse, sourceId: string) => Promise<DataConnectionConnectorAdapter | undefined>;
}) {
  const { scope, request, sourceId, sourceTypeId, objectRef } = options;
  if (!scope.projectId || !scope.organizationId || !scope.spaceId || !scope.actor || !sourceId
    || sourceTypeId !== "cad-drawing-open-source" || !/^drawing:[A-Za-z0-9_-]+:table:scene_payload_chunks$/u.test(objectRef)) return null;
  const sourceHash = request.filters?.sourceSha256;
  const chunkIndex = request.filters?.chunkIndex;
  if (typeof sourceHash !== "string" || !/^[a-f0-9]{64}$/u.test(sourceHash)
    || typeof chunkIndex !== "string" || !/^(0|[1-9][0-9]{0,2})$/u.test(chunkIndex) || Number(chunkIndex) >= 512
    || request.limit !== 1) throw new Error("CAD scene reads require one source-bound chunk");
  const registry = await options.registry();
  const source = registry.sources.find((item) => item.id === sourceId && item.kind === sourceTypeId);
  if (!source?.projectBindings?.some((binding) => binding.projectId === scope.projectId)
    || !dataConnectionSourceAccessAllowed(source.security, { ...scope, sourceAccessMode: "read" })) return null;
  const adapter = await options.resolveAdapter(registry, sourceId);
  if (!adapter || adapter.manifest.sourceTypeId !== sourceTypeId || !adapter.sourceIds?.includes(sourceId)) return null;
  const fields = request.fieldNames?.length ? request.fieldNames : undefined;
  const checkedFields = fields ? [...new Set([...fields, "sourceSha256", "chunkIndex", ...Object.keys(request.filters ?? {})])] : undefined;
  const response = await dataConnectionObjectPreviewSnapshotFromConnectors([adapter], objectRef,
    { ...request, ...(checkedFields ? { fieldNames: checkedFields } : {}) }, sourceTypeId);
  if (!response?.ok) return response;
  if (response.rows.length > 1) throw new Error("CAD scene response exceeded one chunk");
  const names = response.fields.map((field) => field.name);
  for (const values of response.rows) {
    const row = Object.fromEntries(names.map((name, index) => [name, values[index]]));
    if (row.sourceSha256 !== sourceHash || row.chunkIndex !== chunkIndex
      || Object.entries(request.filters ?? {}).some(([field, value]) => typeof value !== "string" || row[field] !== value)
      || (typeof row.data === "string" && row.data.length > 524288)) throw new Error("CAD scene response identity or size mismatch");
  }
  return fields ? { ...response, fields: fields.map((name) => response.fields.find((field) => field.name === name)!).filter(Boolean),
    rows: response.rows.map((row) => fields.map((name) => row[names.indexOf(name)]!)) } : response;
}
