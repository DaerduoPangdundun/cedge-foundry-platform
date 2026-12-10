import type { CadBridgeDispatch, CadBridgeRequest, CadBridgeResponse, CadPreviewCacheEncoding } from "./bridge_contract.js";
import { cadExecutionRequest, cadExecutionRemainingMs } from "./bridge_execution.js";
import type { CadTakeoffConnectorServiceConfig } from "./service_config.js";
import { assertCadPreviewIdentity, CadExecutionCache, cadPreviewPendingLimit, createCadPreviewIdentity } from "./service_preview_cache.js";
import { cadProjectUnitPolicyIdentity } from "./service_project_units.js";
import { bridgeRequest } from "./service_request.js";
import type { ParsedObjectRef } from "./service_sources.js";
import { allocateCadPreviewArtifact, type CadPreviewArtifactEntry } from "./service_preview_artifact_store.js";
import { CadPreviewProjectionSnapshot } from "./service_preview_artifact.js";
import { readSourceHatchDiagnostics, SOURCE_HATCH_FIELDS, validateSourceHatchRequest } from "./source_hatch_diagnostics.js";
import {createHash} from "node:crypto";
import {BuildingModelError} from "./modeling/contract.js";
import {CAD_COMPLETE_AREA_SCHEMA, CAD_ENTITY_METADATA_FIELDS} from "./service_preview_gzip_artifact.js";
import {CAD_WALL_UNIT_FIELDS} from "./service_drawing_projection.js";

const MAX_COMPLETE_ROWS = 4096;
const MAX_COMPLETE_BYTES = 4 * 1024 * 1024;
const CACHE_BYTES = 32 * 1024 * 1024;
interface Projection {
  response: CadBridgeResponse;
  offset: number;
  limit: number;
  completeRows?: string[][];
  snapshot?: CadPreviewProjectionSnapshot;
  bootstrap?: {drawings: CadBridgeResponse; quantity_coverage: CadBridgeResponse};
  metadataSelectionUnavailable?: true;
}

function acceptedCompleteRows(result: CadBridgeResponse, sourceSha256: string): string[][] | undefined {
  const rows = result.completeRows;
  if (!result.ok || result.operation !== "preview" || result.sourceSha256 !== sourceSha256 || !result.schema
    || !Array.isArray(rows) || rows.length > MAX_COMPLETE_ROWS || rows.length !== result.rowCount
    || rows.some(row => !Array.isArray(row) || row.length !== result.schema!.length || row.some(cell => typeof cell !== "string"))
    || Buffer.byteLength(JSON.stringify(rows)) > MAX_COMPLETE_BYTES) return undefined;
  return rows;
}

export interface CadPreviewProducerOptions {
  /** Supplied only by the trusted service factory, never RPC. */
  previewCacheEncoding?: CadPreviewCacheEncoding;
}

/** Exact pages and complete projections have separate keys with bounded RAM and artifact retention. */
export function createCadPreviewCachePorts(
  config: CadTakeoffConnectorServiceConfig,
  bridge: CadBridgeDispatch,
  identity = createCadPreviewIdentity(config),
  producerOptions: CadPreviewProducerOptions = {}
): CadPreviewCachePorts {
  const options = { timeoutMs: config.timeoutMs, ttlMs: 30 * 60_000, maxBytes: CACHE_BYTES,
    maxPending: cadPreviewPendingLimit(config) };
  const gzipPages = new WeakSet<CadBridgeResponse>();
  const pages = new CadExecutionCache<CadBridgeResponse>({ ...options, maxEntries: 48,
    sizeOf: value => Buffer.byteLength(JSON.stringify(value)), cacheable: value => value.ok && !gzipPages.has(value) });
  const projections = new CadExecutionCache<Projection>({ ...options, maxEntries: 12, maxBytes: 128 * 1024 * 1024,
    // Weight RAM serialization fourfold: retained logical RAM <= 32 MiB and
    // retained artifact bytes <= 128 MiB, sharing one eviction order.
    sizeOf: value => 4 * Buffer.byteLength(JSON.stringify({ ...value, snapshot: value.snapshot?.artifact })) + (value.snapshot?.artifact.byteSize ?? 0),
    cacheable: value => value.completeRows !== undefined || value.snapshot !== undefined || value.metadataSelectionUnavailable === true,
    onEvict: value => value.snapshot?.dispose() });
  const legacyRead: CadPreviewRead = async (drawing, request) => {
    const offset = request.offset ?? 0;
    if (!Number.isInteger(offset) || offset < 0 || offset > 1_000_000_000)
      throw new Error("CAD preview offset must be an integer between 0 and 1000000000");
    if (drawing.table === "source_hatch_failures") {
      validateSourceHatchRequest(request, true);
      if (offset > 1_000_000) throw new Error("Source HATCH diagnostic offset exceeds1000000");
    }
    const limit = Math.max(1, Math.min(Math.floor(request.limit ?? 25), 200));
    if (!Number.isFinite(limit)) throw new Error("CAD preview limit must be finite");
    const execution = cadExecutionRequest(bridgeRequest(config, {
      operation: "preview", file: drawing.relativePath, table: drawing.table, ...request, offset, limit
    }), config.timeoutMs);
    // The public/request object cannot opt in, even through an untyped caller.
    delete execution.previewCacheEncoding;
    const before = await identity(drawing.relativePath, execution);
    const encoding = (drawing.table === "quantity_primitives" || drawing.table === "spaces" || drawing.table === "entities")
      && producerOptions.previewCacheEncoding === "gzip-members-v2"
      ? "gzip-members-v2" as const : undefined;
    const policyPin = cadProjectUnitPolicyIdentity(config.projectUnitPolicy);
    const queryIdentity = [drawing.relativePath, before.sourceSha256, before.runtimeSha256, drawing.table,
      execution.sceneVersion, policyPin, request.fieldNames ?? [], encoding ?? null];
    const queryKey = JSON.stringify([...queryIdentity,
      Object.fromEntries(Object.entries(request.filters ?? {}).sort(([left], [right]) => left.localeCompare(right)))]);
    const pageKey = JSON.stringify([queryKey, offset, limit]);
    const result = await pages.get(pageKey, execution, async shared => {
      const eligible = /\.(?:dwg|dxf)$/iu.test(drawing.relativePath) && drawing.table !== "scene_payload_chunks";
      let response: CadBridgeResponse;
      if (eligible) {
        const produce = async (producer: CadBridgeRequest): Promise<Projection> => {
          let entry: CadPreviewArtifactEntry | undefined, accepted = false;
          try {
            if (producer.cacheProjectionArtifact !== false && /^[a-f0-9]{64}$/u.test(before.sourceSha256) && /^[a-f0-9]{64}$/u.test(before.runtimeSha256)) {
              try { entry = await allocateCadPreviewArtifact(config.artifactRoot, encoding); }
              catch (error) {
                if (!["ENOENT", "ENOSPC", "EACCES", "EPERM", "EROFS", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
              }
            }
            const result = await bridge({ ...producer, cacheCompleteRows: true,
              ...(entry ? { previewCacheToken: entry.token } : {}),
              ...(entry && encoding ? { previewCacheEncoding: encoding } : {}) });
            assertCadPreviewIdentity(before, await identity(drawing.relativePath, producer));
            const completeRows = acceptedCompleteRows(result, before.sourceSha256);
            const snapshot = entry && result.ok ? await CadPreviewProjectionSnapshot.accept(result, before.sourceSha256, entry, producer) : undefined;
            assertCadPreviewIdentity(before, await identity(drawing.relativePath, producer));
            const { completeRows: _internal, projectionArtifact: _artifact, ...response } = result;
            accepted = snapshot !== undefined;
            return { response, offset: producer.offset ?? 0, limit: producer.limit ?? 25, completeRows, snapshot };
          } finally { if (!accepted) await entry?.closed(); }
        };
        if (entityMetadataRequest(drawing.table, request, encoding)) {
          const inventoryKey = JSON.stringify(["entity-metadata.v1", drawing.relativePath,
            before.sourceSha256, before.runtimeSha256, execution.sceneVersion, policyPin, encoding]);
          const prepare = async (producer: CadBridgeRequest): Promise<Projection> => {
            assertPolicy(policyPin);
            const inventory = await produce({...producer, fieldNames: [...CAD_ENTITY_METADATA_FIELDS],
              filters: undefined, offset: 0, limit: 200});
            assertPolicy(policyPin);
            return inventory.response.ok && !inventory.completeRows && !inventory.snapshot
              ? {...inventory, metadataSelectionUnavailable: true} : inventory;
          };
          let inventory = await projections.get(inventoryKey, shared, prepare);
          if (inventory.snapshot && !inventory.snapshot.available) {
            projections.invalidate(inventoryKey, inventory);
            inventory = await projections.get(inventoryKey, shared, prepare);
          }
          if (inventory.completeRows || inventory.snapshot) {
            try {
              const schema = inventory.response.schema;
              if (schema?.length !== CAD_ENTITY_METADATA_FIELDS.length || schema.some((field, index) =>
                  field.name !== CAD_ENTITY_METADATA_FIELDS[index] || field.type !== "CHAR"))
                throw new Error("Entity metadata inventory schema changed");
              const selectors = Object.entries(request.filters ?? {}).map(([name, raw]) => ({
                column: CAD_ENTITY_METADATA_FIELDS.indexOf(name),
                values: new Set((Array.isArray(raw) ? raw : [raw]).map(asciiMetadataLower))
              }));
              const matches = (row: readonly string[]) => selectors.every(({column, values}) =>
                values.has(asciiMetadataLower(row[column]!)));
              let selection: {rows: string[][]; rowCount: number};
              if (inventory.completeRows) {
                const ids = new Set<string>();
                for (const row of inventory.completeRows) {
                  if (!row[0] || ids.has(row[0])) throw new Error("Entity metadata inventory identity changed");
                  ids.add(row[0]);
                }
                const matching = inventory.completeRows.filter(matches);
                selection = {rows: matching.slice(offset, offset + limit), rowCount: matching.length};
              } else selection = await inventory.snapshot!.selectEntityMetadata(shared, offset, limit, matches);
              const indexes = request.fieldNames!.map(name => CAD_ENTITY_METADATA_FIELDS.indexOf(name));
              assertCadPreviewIdentity(before, await identity(drawing.relativePath, shared));
              assertPolicy(policyPin);
              return {...inventory.response, schema: indexes.map(index => ({...schema![index]!})),
                rowCount: selection.rowCount, rows: selection.rows.map(row => indexes.map(index => row[index]!)),
                diagnostics: [...(inventory.response.diagnostics ?? []),
                  "Selected exact filters from a verified complete entity metadata projection."]};
            } catch (error) { projections.invalidate(inventoryKey, inventory); throw error; }
          }
        }
        const handles = quantityMetadataHandles(drawing.table, request, encoding);
        if (handles) {
          const inventoryKey = JSON.stringify(["quantity-handle-metadata.v1", ...queryIdentity]);
          const prepare = async (producer: CadBridgeRequest): Promise<Projection> => {
            assertPolicy(policyPin);
            const inventory = await produce({...producer, filters: undefined, offset: 0, limit: 200});
            assertPolicy(policyPin);
            return inventory.response.ok && !inventory.completeRows && !inventory.snapshot
              ? {...inventory, metadataSelectionUnavailable: true} : inventory;
          };
          let inventory = await projections.get(inventoryKey, shared, prepare);
          if (inventory.snapshot && !inventory.snapshot.available) {
            projections.invalidate(inventoryKey, inventory);
            inventory = await projections.get(inventoryKey, shared, prepare);
          }
          if (inventory.completeRows || inventory.snapshot) {
            const fields = request.fieldNames!;
            const schema = inventory.response.schema;
            if (schema?.length !== fields.length || schema.some((field, index) =>
                field.name !== fields[index] || !COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS.quantity_primitives.some(
                  ([name, type]) => name === field.name && type === field.type)))
              throw new Error("Quantity metadata inventory schema changed");
            const handleIndex = fields.indexOf("handle");
            const matches = (row: readonly string[]) => handles.has(row[handleIndex]!.toLowerCase());
            try {
              let selection: {rows: string[][]; rowCount: number};
              if (inventory.completeRows) {
                const matching = inventory.completeRows.filter(matches);
                selection = {rows: matching.slice(offset, offset + limit), rowCount: matching.length};
              } else {
                selection = await inventory.snapshot!.selectQuantityMetadata(shared, offset, limit, matches);
              }
              assertCadPreviewIdentity(before, await identity(drawing.relativePath, shared));
              assertPolicy(policyPin);
              return {...inventory.response, ...selection,
                diagnostics: [...(inventory.response.diagnostics ?? []), "Selected exact handles from a verified complete quantity metadata projection."]};
            } catch (error) {
              projections.invalidate(inventoryKey, inventory);
              throw error;
            }
          }
          // Oversized or unavailable complete inventories keep the ordinary
          // native filtered path and its existing input/error semantics.
        }
        // Only the fixed native source-diagnostic schema has these seven
        // exact string selectors. Other tables may require native geometry,
        // alias membership or different comparison semantics.
        const canFilterHatch = drawing.table === "source_hatch_failures" && request.fieldNames === undefined
          && Object.keys(request.filters ?? {}).length > 0;
        if (canFilterHatch) validateSourceHatchRequest({filters: request.filters}, true);
        const inventory = canFilterHatch ? projections.peekCompleted(JSON.stringify([...queryIdentity, {}]), shared) : undefined;
        if (inventory?.completeRows) {
          // Validate the full fixed-field inventory before locating selectors;
          // a partial/projection-only response cannot prove an empty selection.
          readSourceHatchDiagnostics({ ...inventory.response, rows: inventory.completeRows }, before.sourceSha256, 0, MAX_COMPLETE_ROWS);
          const selectors = Object.entries(request.filters!).map(([name, value]) => ({
            column: SOURCE_HATCH_FIELDS.findIndex(field => field === name),
            values: Array.isArray(value) ? value : [value]
          }));
          const matches = inventory.completeRows.filter(row => selectors.every(({column, values}) => values.includes(row[column]!)));
          assertCadPreviewIdentity(before, await identity(drawing.relativePath, shared));
          return { ...inventory.response, rows: matches.slice(offset, offset + limit), rowCount: matches.length,
            diagnostics: [...(inventory.response.diagnostics ?? []), "Selected exact source filters from the cached complete HATCH failure inventory."] };
        }

        let projection = await projections.get(queryKey, shared, produce);
        if (projection.snapshot && !projection.snapshot.available) {
          projections.invalidate(queryKey, projection); projection = await projections.get(queryKey, shared, produce);
        }
        if (projection.completeRows) {
          response = { ...projection.response, rows: projection.completeRows.slice(offset, offset + limit),
            diagnostics: [...(projection.response.diagnostics ?? []),
              "Served from a bounded complete native projection without reparsing the CAD document."] };
        } else if (projection.snapshot) {
          try {
            response = { ...projection.response, rows: projection.snapshot.artifact.kind !== "complete_native_preview_rows.gzip.v2" && projection.offset === offset && projection.limit === limit
              ? projection.response.rows : await projection.snapshot.read(shared, offset, limit),
              diagnostics: [...(projection.response.diagnostics ?? []), "Served from a checksummed complete native projection file."] };
            if (projection.snapshot.artifact.kind === "complete_native_preview_rows.gzip.v2") gzipPages.add(response);
          } catch (error) { projections.invalidate(queryKey, projection); throw error; }
        } else if (!projection.response.ok || (projection.offset === offset && projection.limit === limit)) {
          response = projection.response;
        } else {
          // A concurrent producer may have computed a different page of an
          // oversized table. Its partial rows cannot satisfy this subscriber.
          const { completeRows: _internal, projectionArtifact: _artifact, ...ownPage } = await bridge(shared);
          response = ownPage;
        }
      } else {
        const { completeRows: _internal, projectionArtifact: _artifact, ...ownPage } = await bridge(shared);
        response = ownPage;
      }
      assertCadPreviewIdentity(before, await identity(drawing.relativePath, shared));
      return response;
    });
    assertCadPreviewIdentity(before, await identity(drawing.relativePath, execution));
    if (drawing.table === "source_hatch_failures" && result.ok && typeof result.rowCount === "number" && offset > result.rowCount)
      throw new Error("Source HATCH diagnostic offset exceeds exact matching source count");
    // Callers never acquire references to rows retained by either cache.
    return { ...result, rows: result.rows?.map(row => [...row]), schema: result.schema?.map(field => ({ ...field })),
      diagnostics: result.diagnostics ? [...result.diagnostics] : undefined };
  };

  const bootstrapKey = (drawing: ParsedObjectRef, before: {sourceSha256: string; runtimeSha256: string}, execution: CadBridgeRequest) => JSON.stringify([
    "complete-quantity-bootstrap.v1", drawing.relativePath, before.sourceSha256, before.runtimeSha256,
    execution.sceneVersion, cadProjectUnitPolicyIdentity(config.projectUnitPolicy), COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS, {}]);
  const assertPolicy = (pin: string) => {
    if (cadProjectUnitPolicyIdentity(config.projectUnitPolicy) !== pin) throw new Error("CAD bootstrap unit policy changed");
  };
  const prepareCompleteQuantity = async (drawing: ParsedObjectRef): Promise<CadCompleteQuantityPrepared> => {
    if (drawing.table !== "quantity_primitives" || !/\.(?:dwg|dxf)$/iu.test(drawing.relativePath)
      || producerOptions.previewCacheEncoding !== "gzip-members-v2") throw new Error("CAD complete quantity preparation requires an explicit supported source");
    const policyPin = cadProjectUnitPolicyIdentity(config.projectUnitPolicy);
    const execution = cadExecutionRequest(bridgeRequest(config, {operation:"preview_bundle",file:drawing.relativePath}), config.timeoutMs);
    const before = structuredClone(await identity(drawing.relativePath, execution));
    assertPolicy(policyPin); cadExecutionRemainingMs(execution);
    const key = bootstrapKey(drawing,before,execution);
    const projection = await projections.get(key,execution,async producer => {
      let entry: CadPreviewArtifactEntry | undefined, accepted = false;
      try {
        entry = await allocateCadPreviewArtifact(config.artifactRoot,"gzip-members-v2");
        const result = await bridge({...producer,operation:"preview_bundle",file:drawing.relativePath,
          tables:["drawings","quantity_coverage","quantity_primitives"],
          tableLimits:{drawings:1,quantity_coverage:1,quantity_primitives:200},
          tableFieldNames:Object.fromEntries(Object.entries(COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS).map(([table,schema])=>[table,schema.map(([name])=>name)])),
          fieldNames:undefined,filters:undefined,offset:0,cacheCompleteRows:true,
          previewCacheToken:entry.token,previewCacheEncoding:"gzip-members-v2",completeQuantityExport:true});
        assertPolicy(policyPin); assertCadPreviewIdentity(before,await identity(drawing.relativePath,producer));
        const previews = validateCompleteQuantityBundle(result,before.sourceSha256);
        const quantities = previews.quantity_primitives;
        if(quantities.quantityExportByteLimitExceeded===true||
          quantities.projectionArtifact?.kind==="complete_native_preview_rows.gzip.v2"&&quantities.projectionArtifact.uncompressedBytes>128*1024*1024)
          throw new BuildingModelError("cad_quantity_export_limit","Complete CAD quantity evidence exceeds the export byte limit.",413);
        const completeRows = acceptedCompleteRows(quantities,before.sourceSha256);
        const snapshot = quantities.projectionArtifact
          ? await CadPreviewProjectionSnapshot.accept(quantities,before.sourceSha256,entry,producer) : undefined;
        if (quantities.projectionArtifact?.kind !== undefined && quantities.projectionArtifact.kind !== "complete_native_preview_rows.gzip.v2") throw new Error("CAD bootstrap requires negotiated gzip artifact");
        if (!completeRows && !snapshot) throw new Error("CAD bootstrap did not deliver a complete owned projection");
        const verifiedPrefix=snapshot?await snapshot.read(producer,0,200):completeRows?.slice(0,200);
        if (JSON.stringify(verifiedPrefix)!==JSON.stringify(quantities.rows)) throw new Error("CAD bootstrap first page differs from its complete projection");
        assertPolicy(policyPin); assertCadPreviewIdentity(before,await identity(drawing.relativePath,producer));
        cadExecutionRemainingMs(producer);
        const value: Projection = {response:publicPreview(quantities),offset:0,limit:200,
          ...(completeRows?{completeRows:structuredClone(completeRows)}:{}),snapshot,
          bootstrap:{drawings:publicPreview(previews.drawings),quantity_coverage:publicPreview(previews.quantity_coverage)}};
        accepted = snapshot !== undefined;
        return value;
      } finally { if (!accepted) await entry?.closed(); }
    });
    try {
      assertPolicy(policyPin); assertCadPreviewIdentity(before,await identity(drawing.relativePath,execution));cadExecutionRemainingMs(execution);
      if (projections.peekCompleted(key,execution)!==projection) { projection.snapshot?.dispose();throw new Error("CAD bootstrap could not retain its bounded projection"); }
      if (!projection.bootstrap || projection.snapshot && !projection.snapshot.available) throw new Error("CAD bootstrap projection was evicted");
      const quantityRowCount=projection.response.rowCount;
      if (typeof quantityRowCount!=="number") throw new Error("CAD bootstrap quantity count is missing");
      const artifact=projection.snapshot?.artifact;
      let sha256:string,sizeBytes:number;
      if (artifact?.kind==="complete_native_preview_rows.gzip.v2") { sha256=artifact.uncompressedSha256;sizeBytes=artifact.uncompressedBytes; }
      else if (projection.completeRows) {
        const digest=createHash("sha256");sizeBytes=0;
        for (const row of projection.completeRows) {const bytes=Buffer.from(JSON.stringify(row)+"\n");sizeBytes+=bytes.length;digest.update(bytes);}
        sha256=digest.digest("hex");
      } else throw new Error("CAD complete quantity inventory receipt is missing");
      return {prepared:true,sourceSha256:before.sourceSha256,runtimeSha256:before.runtimeSha256,
        quantityRowCount,sha256,sizeBytes,schema:structuredClone(projection.response.schema??[]),tables:["drawings","quantity_coverage","quantity_primitives"]};
    } catch(error) { projections.invalidate(key,projection); throw error; }
  };
  const readPrepared: CadPreviewPreparedRead = async (drawing,request) => {
    if (producerOptions.previewCacheEncoding!=="gzip-members-v2"||!isCompleteQuantityTable(drawing.table) || !/\.(?:dwg|dxf)$/iu.test(drawing.relativePath)
      || Object.keys(request.filters??{}).length || request.cacheProjectionArtifact===false) return undefined;
    const schema = COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS[drawing.table];
    // Unspecified ordinary drawings may include scene fields: never substitute the eight-field projection.
    if (drawing.table==="drawings" && !request.fieldNames?.length) return undefined;
    const fields=request.fieldNames?.length?[...request.fieldNames]:schema.map(([name])=>name);
    if (new Set(fields).size!==fields.length || fields.some(name=>!schema.some(([field])=>field===name))) return undefined;
    const offset=request.offset??0, limit=Math.max(1,Math.min(Math.floor(request.limit??25),200));
    if (!Number.isSafeInteger(offset)||offset<0||offset>1_000_000_000||!Number.isSafeInteger(limit)||limit<1||limit>200) throw new Error("Invalid prepared CAD page interval");
    const execution=cadExecutionRequest(bridgeRequest(config,{operation:"preview",file:drawing.relativePath,table:drawing.table,offset,limit}),config.timeoutMs);
    const policyPin=cadProjectUnitPolicyIdentity(config.projectUnitPolicy), before=await identity(drawing.relativePath,execution);
    assertPolicy(policyPin);cadExecutionRemainingMs(execution);
    const key=bootstrapKey(drawing,before,execution), projection=projections.peekCompleted(key,execution);
    if (!projection?.bootstrap) return undefined;
    try {
      if (projection.snapshot&&!projection.snapshot.available) { projections.invalidate(key,projection);return undefined; }
      const original=drawing.table==="quantity_primitives"?projection.response:projection.bootstrap[drawing.table];
      const rows=drawing.table==="quantity_primitives"
        ? projection.snapshot?await projection.snapshot.read(execution,offset,limit):projection.completeRows!.slice(offset,offset+limit)
        : original.rows!.slice(offset,offset+limit);
      const indexes=fields.map(name=>schema.findIndex(([field])=>field===name));
      const response=publicPreview({...original,rows:rows.map(row=>indexes.map(index=>row[index]!)),schema:indexes.map(index=>original.schema![index]!),
        diagnostics:[...(original.diagnostics??[]),"Served from an explicitly prepared complete quantity projection."]});
      assertPolicy(policyPin);assertCadPreviewIdentity(before,await identity(drawing.relativePath,execution));cadExecutionRemainingMs(execution);
      return response;
    } catch(error) { projections.invalidate(key,projection);throw error; }
  };
  const consumePreparedCompleteQuantity: CadPreviewCachePorts["consumePreparedCompleteQuantity"] = async (drawing,consume,signal) => {
    if (producerOptions.previewCacheEncoding!=="gzip-members-v2"||drawing.table!=="quantity_primitives"
      || !/\.(?:dwg|dxf)$/iu.test(drawing.relativePath)) return false;
    const execution=cadExecutionRequest(bridgeRequest(config,{operation:"preview",file:drawing.relativePath,table:drawing.table,signal}),config.timeoutMs);
    const policyPin=cadProjectUnitPolicyIdentity(config.projectUnitPolicy), before=await identity(drawing.relativePath,execution);
    assertPolicy(policyPin);cadExecutionRemainingMs(execution);
    const key=bootstrapKey(drawing,before,execution), projection=projections.peekCompleted(key,execution);
    // Only absence/non-gzip before any callback permits the unchanged small-row
    // fallback. Errors, cancellation, eviction or tampering never fall back.
    if (!projection?.bootstrap || !projection.snapshot
      || projection.snapshot.artifact.kind!=="complete_native_preview_rows.gzip.v2") return false;
    try {
      if (!projection.snapshot.available) throw new Error("Prepared CAD complete stream was evicted");
      await projection.snapshot.consumeRows(execution,consume);
      assertPolicy(policyPin);assertCadPreviewIdentity(before,await identity(drawing.relativePath,execution));cadExecutionRemainingMs(execution);
      if (projections.peekCompleted(key,execution)!==projection||!projection.snapshot.available)
        throw new Error("Prepared CAD complete stream was evicted during consumption");
      return true;
    } catch(error) { projections.invalidate(key,projection);throw error; }
  };
  const areaScope = async (drawing:ParsedObjectRef,signal?:AbortSignal) => {
    if (producerOptions.previewCacheEncoding!=="gzip-members-v2"||drawing.table!=="spaces"
      || !/\.(?:dwg|dxf)$/iu.test(drawing.relativePath)) throw new Error("CAD complete area preparation requires an explicit supported source");
    const fieldNames=CAD_COMPLETE_AREA_SCHEMA.map(([name])=>name);
    const execution=cadExecutionRequest(bridgeRequest(config,{operation:"preview",file:drawing.relativePath,table:"spaces",fieldNames,offset:0,limit:200,signal}),config.timeoutMs);
    const policyPin=cadProjectUnitPolicyIdentity(config.projectUnitPolicy),before=structuredClone(await identity(drawing.relativePath,execution));
    assertPolicy(policyPin);cadExecutionRemainingMs(execution);
    // Same exact full-field, unfiltered projection key as legacyRead. Never use
    // a subset, a partial page or a caller-supplied filter as complete evidence.
    const key=JSON.stringify([drawing.relativePath,before.sourceSha256,before.runtimeSha256,"spaces",
      execution.sceneVersion,policyPin,fieldNames,"gzip-members-v2",{}]);
    return {execution,policyPin,before,key,fieldNames};
  };
  const prepareCompleteArea:CadPreviewCachePorts["prepareCompleteArea"] = async drawing => {
    const scope=await areaScope(drawing),{execution,policyPin,before,key,fieldNames}=scope;
    await legacyRead(drawing,{fieldNames,offset:0,limit:200});
    const projection=projections.peekCompleted(key,execution);
    if (!projection) throw new Error("CAD complete area projection was not retained within its budget");
    try {
      const r=projection.response;
      if (!r.ok||r.operation!=="preview"||r.table!=="spaces"||r.sourceSha256!==before.sourceSha256
        ||r.schema?.length!==CAD_COMPLETE_AREA_SCHEMA.length
        ||r.schema.some((f,i)=>f.name!==CAD_COMPLETE_AREA_SCHEMA[i]![0]||f.type!==CAD_COMPLETE_AREA_SCHEMA[i]![1])
        ||!Number.isSafeInteger(r.rowCount)||typeof r.rowCount!=="number"||r.rowCount<0||r.rowCount>200000)
        throw new Error("CAD complete area schema/source/count changed");
      let sha256:string,sizeBytes:number;
      const artifact=projection.snapshot?.artifact;
      if (artifact?.kind==="complete_native_preview_rows.gzip.v2"&&projection.snapshot!.available) {
        sha256=artifact.uncompressedSha256;sizeBytes=artifact.uncompressedBytes;
      } else if (!artifact&&projection.completeRows) {
        const digest=createHash("sha256");sizeBytes=0;
        for (const row of projection.completeRows) {const bytes=Buffer.from(JSON.stringify(row)+"\n");digest.update(bytes);sizeBytes+=bytes.length;}
        sha256=digest.digest("hex");
      } else throw new Error("CAD complete area requires a complete owned projection");
      assertPolicy(policyPin);assertCadPreviewIdentity(before,await identity(drawing.relativePath,execution));cadExecutionRemainingMs(execution);
      if (projections.peekCompleted(key,execution)!==projection) throw new Error("CAD complete area projection was evicted during preparation");
      return {prepared:true,sourceSha256:before.sourceSha256,runtimeSha256:before.runtimeSha256,
        areaRowCount:r.rowCount,sha256,sizeBytes,schema:structuredClone(r.schema)};
    } catch(error) {projections.invalidate(key,projection);throw error;}
  };
  const consumePreparedCompleteArea:CadPreviewCachePorts["consumePreparedCompleteArea"] = async (drawing,consume,signal) => {
    const {execution,policyPin,before,key}=await areaScope(drawing,signal);
    const projection=projections.peekCompleted(key,execution);
    // Only absence before callbacks permits a separately authorized fallback.
    if (!projection?.snapshot||projection.snapshot.artifact.kind!=="complete_native_preview_rows.gzip.v2") return false;
    try {
      if (!projection.snapshot.available) throw new Error("CAD complete area projection was evicted");
      await projection.snapshot.consumeAreaRows(execution,consume);
      assertPolicy(policyPin);assertCadPreviewIdentity(before,await identity(drawing.relativePath,execution));cadExecutionRemainingMs(execution);
      if (projections.peekCompleted(key,execution)!==projection||!projection.snapshot.available)
        throw new Error("CAD complete area projection was evicted during consumption");
      return true;
    } catch(error) {projections.invalidate(key,projection);throw error;}
  };
  const readWallSnapshot:CadPreviewPreparedRead=async(drawing,request)=>{
    if(!/\.(?:dwg|dxf)$/iu.test(drawing.relativePath)||Object.keys(request.filters??{}).length||
      (drawing.table!=="drawings"&&drawing.table!=="walls"))return;
    const offset=request.offset??0,limit=request.limit??200;
    if(drawing.table==="drawings"
      ? offset!==0||limit!==1||request.fieldNames?.join(",")!==CAD_WALL_UNIT_FIELDS.join(",")
      : request.fieldNames!==undefined)return;
    const execution=cadExecutionRequest(bridgeRequest(config,{
      operation:"preview_bundle",file:drawing.relativePath,tables:["drawings","walls"],offset:0,
      tableLimits:{drawings:1,walls:200},tableFieldNames:{drawings:[...CAD_WALL_UNIT_FIELDS]},cacheCompleteRows:true,
    }),config.timeoutMs);
    const before=await identity(drawing.relativePath,execution);
    const key=JSON.stringify(["wall-snapshot.v1",drawing.relativePath,before.sourceSha256,before.runtimeSha256,
      execution.sceneVersion,cadProjectUnitPolicyIdentity(config.projectUnitPolicy)]);
    const bundle=await pages.get(key,execution,async shared=>{
      const result=await bridge(shared);
      assertCadPreviewIdentity(before,await identity(drawing.relativePath,shared));
      const units=result.previews?.drawings,walls=result.previews?.walls;
      if(!result.ok||result.bundleComplete!==true||result.documentParseCount!==1||result.sourceSha256!==before.sourceSha256||!units||!walls||
        units.table!=="drawings"||walls.table!=="walls"||units.rowCount!==1||
        units.schema?.map(field=>field.name).join(",")!==CAD_WALL_UNIT_FIELDS.join(",")||
        !acceptedCompleteRows(units,before.sourceSha256)||!acceptedCompleteRows(walls,before.sourceSha256))return {ok:false};
      return {ok:true,previews:{drawings:units,walls}};
    });
    assertCadPreviewIdentity(before,await identity(drawing.relativePath,execution));
    const preview=bundle.previews?.[drawing.table];
    if(!preview?.completeRows)return;
    const {completeRows,...page}=preview;
    // Keep the cached whole projection inside the connector.
    return {...page,rows:completeRows.slice(offset,offset+limit).map(row=>[...row])};
  };
  return {prepareCompleteQuantity,readPrepared,consumePreparedCompleteQuantity,prepareCompleteArea,consumePreparedCompleteArea,read:legacyRead,readWallSnapshot};

}

export type CadPreviewReadRequest = Pick<CadBridgeRequest,"fieldNames"|"filters"|"limit"|"offset"|"cacheProjectionArtifact">;
const asciiMetadataLower = (value: string): string => value.replace(/[A-Z]/gu, character => character.toLowerCase());
function entityMetadataRequest(table: string, request: CadPreviewReadRequest,
  encoding: CadPreviewCacheEncoding | undefined): boolean {
  const fields = request.fieldNames;
  if (table !== "entities" || encoding !== "gzip-members-v2" || request.cacheProjectionArtifact === false ||
      !fields?.length || new Set(fields).size !== fields.length || fields.some(name => !CAD_ENTITY_METADATA_FIELDS.includes(name))) return false;
  if (request.filters === undefined) return true;
  if (!request.filters || typeof request.filters !== "object" || Array.isArray(request.filters)) return false;
  return Object.entries(request.filters).every(([name, value]) => {
    if (!CAD_ENTITY_METADATA_FIELDS.includes(name)) return false;
    if (!Array.isArray(value)) return typeof value === "string" && !/[\uD800-\uDFFF]/u.test(value);
    const maximum = name === "entityId" ? 200 : 20;
    if (!value.length || value.length > maximum || value.some(item => typeof item !== "string" || /[\uD800-\uDFFF]/u.test(item))) return false;
    return name !== "entityId" || new Set(value).size === value.length && value.every(item => /^cad-entity:[a-f0-9]{32}$/u.test(item));
  });
}

function quantityMetadataHandles(table: string, request: CadPreviewReadRequest,
  encoding: CadPreviewCacheEncoding | undefined): ReadonlySet<string> | undefined {
  const fields = request.fieldNames;
  if (table !== "quantity_primitives" || encoding !== "gzip-members-v2" || request.cacheProjectionArtifact === false ||
      !fields?.length || fields[0] !== "quantityId" || !fields.includes("handle") || new Set(fields).size !== fields.length ||
      fields.some(field => field === "evidenceJson" || !COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS.quantity_primitives.some(([name]) => name === field)) ||
      !request.filters || typeof request.filters !== "object" || Array.isArray(request.filters) ||
      Object.keys(request.filters).length !== 1 || !Object.hasOwn(request.filters, "handle")) return undefined;
  const filter = request.filters!.handle;
  const values = Array.isArray(filter) ? filter : [filter];
  if (!values.length || values.length > 20 || Array.from(values).some(value =>
      typeof value !== "string" || !/^[a-f0-9]{1,256}$/iu.test(value))) return undefined;
  return new Set(values.map(value => value.toLowerCase()));
}
export type CadPreviewRead = (drawing:ParsedObjectRef,request:CadPreviewReadRequest)=>Promise<CadBridgeResponse>;
export type CadPreviewPreparedRead = (drawing:ParsedObjectRef,request:CadPreviewReadRequest)=>Promise<CadBridgeResponse|undefined>;
export interface CadCompleteQuantityPrepared {prepared:true;sourceSha256:string;runtimeSha256:string;quantityRowCount:number;tables:string[];sha256:string;sizeBytes:number;schema:NonNullable<CadBridgeResponse["schema"]>}
export interface CadCompleteAreaPrepared {prepared:true;sourceSha256:string;runtimeSha256:string;areaRowCount:number;sha256:string;sizeBytes:number;schema:NonNullable<CadBridgeResponse["schema"]>}
export interface CadPreviewCachePorts {read:CadPreviewRead;readPrepared:CadPreviewPreparedRead;readWallSnapshot:CadPreviewPreparedRead;prepareCompleteQuantity:(drawing:ParsedObjectRef)=>Promise<CadCompleteQuantityPrepared>;
  prepareCompleteArea:(drawing:ParsedObjectRef)=>Promise<CadCompleteAreaPrepared>;
  consumePreparedCompleteArea:(drawing:ParsedObjectRef,consume:(cells:string[],originalLine:Uint8Array)=>Promise<void>,signal?:AbortSignal)=>Promise<boolean>;
  consumePreparedCompleteQuantity:(drawing:ParsedObjectRef,consume:(cells:string[],originalLine:Uint8Array)=>Promise<void>,signal?:AbortSignal)=>Promise<boolean>}
type CompleteQuantityTable = keyof typeof COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS;
function isCompleteQuantityTable(table:string):table is CompleteQuantityTable {return Object.hasOwn(COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS,table);}
function publicPreview(value:CadBridgeResponse):CadBridgeResponse {
  return structuredClone({ok:value.ok,operation:"preview",table:value.table,sourceSha256:value.sourceSha256,
    drawingId:value.drawingId,rowCount:value.rowCount,schema:value.schema,rows:value.rows,diagnostics:value.diagnostics,schemaVersion:value.schemaVersion});
}
function validateCompleteQuantityBundle(result:CadBridgeResponse,sourceSha256:string):Record<CompleteQuantityTable,CadBridgeResponse> {
  if (!result.ok||result.operation!=="preview_bundle"||result.sourceSha256!==sourceSha256||result.bundleComplete!==true
    ||!Array.isArray(result.unavailableTables)||result.unavailableTables.length||!result.previews
    ||Object.keys(result.previews).length!==3||Object.keys(result.previews).some(table=>!isCompleteQuantityTable(table))
    ||typeof result.schemaVersion!=="string"||!result.schemaVersion.length||Buffer.byteLength(JSON.stringify(result))>32*1024*1024) throw new Error("CAD bootstrap bundle is incomplete or invalid");
  const check=(table:CompleteQuantityTable):CadBridgeResponse=>{
    const value=result.previews?.[table], expected=COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS[table];
    if (!value?.ok||value.operation!=="preview"||value.table!==table||value.sourceSha256!==sourceSha256
      ||value.schemaVersion!==undefined&&value.schemaVersion!==result.schemaVersion
      ||!Array.isArray(value.schema)||value.schema.length!==expected.length
      ||value.schema.some((field,index)=>field.name!==expected[index]?.[0]||field.type!==expected[index]?.[1])
      ||!Number.isSafeInteger(value.rowCount)||typeof value.rowCount!=="number"||value.rowCount<0||value.rowCount>200000
      ||!Array.isArray(value.rows)||value.rows.length!==Math.min(value.rowCount,table==="quantity_primitives"?200:1)
      ||value.rows.some(row=>!Array.isArray(row)||row.length!==expected.length||row.some(cell=>typeof cell!=="string"))
      ||Buffer.byteLength(JSON.stringify(value.rows))>(table==="quantity_primitives"?12:4)*1024*1024
      ||table!=="quantity_primitives"&&value.rowCount!==1) throw new Error("CAD bootstrap table schema/source/page is invalid");
    if (value.completeRows!==undefined && (!acceptedCompleteRows(value,sourceSha256)||value.projectionArtifact)) throw new Error("CAD bootstrap complete rows are invalid or ambiguous");
    return value;
  };
  const previews={drawings:check("drawings"),quantity_coverage:check("quantity_coverage"),quantity_primitives:check("quantity_primitives")};
  const cell=(value:CadBridgeResponse,name:string)=>value.rows?.[0]?.[value.schema?.findIndex(field=>field.name===name)??-1];
  const drawing=previews.drawings, coverage=previews.quantity_coverage;
  if (cell(drawing,"sha256")!==sourceSha256||cell(coverage,"drawingSourceSha256")!==sourceSha256
    ||cell(drawing,"drawingId")!==cell(coverage,"drawingId")) throw new Error("CAD bootstrap metadata source differs");
  const basis:unknown=JSON.parse(cell(coverage,"evidenceJson")??"null");
  if (!basis||typeof basis!=="object"||Array.isArray(basis)||!("unitSource"in basis)||typeof basis.unitSource!=="string"
    ||basis.unitSource!==cell(drawing,"unitSource")||!("unitScaleToMeters"in basis)
    ||basis.unitScaleToMeters!==null&&(typeof basis.unitScaleToMeters!=="number"||!Number.isFinite(basis.unitScaleToMeters)||basis.unitScaleToMeters<=0)) throw new Error("CAD bootstrap metadata unit basis differs");
  const quantities=previews.quantity_primitives, index=quantities.schema?.findIndex(field=>field.name==="evidenceJson");
  if (index===undefined||index<0) throw new Error("CAD bootstrap quantity evidence schema is missing");
  const ids=new Set<string>();
  for (const row of quantities.completeRows??quantities.rows??[]) {
    if (!row[0]||ids.has(row[0])) throw new Error("CAD bootstrap duplicate quantity identity"); ids.add(row[0]);
    const evidence:unknown=JSON.parse(row[index]??"null");
    if (!evidence||typeof evidence!=="object"||Array.isArray(evidence)||!("unitSource"in evidence)||evidence.unitSource!==basis.unitSource
      ||!("unitScaleToMeters"in evidence)||evidence.unitScaleToMeters!==basis.unitScaleToMeters
      ||!("sourceDrawingSha256"in evidence)||evidence.sourceDrawingSha256!==sourceSha256) throw new Error("CAD bootstrap quantity unit/source basis differs");
  }
  return previews;
}

/** Legacy read API stays a compatibility wrapper over the same single owner. */
export function createCadPreviewCache(config:CadTakeoffConnectorServiceConfig,bridge:CadBridgeDispatch,
  identity=createCadPreviewIdentity(config),producerOptions:CadPreviewProducerOptions={}):CadPreviewRead {
  return createCadPreviewCachePorts(config,bridge,identity,producerOptions).read;
}

export const COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS = {
  "drawings": [
    [
      "drawingId",
      "CHAR"
    ],
    [
      "sha256",
      "CHAR"
    ],
    [
      "unitsCode",
      "DOUBLE"
    ],
    [
      "unitSource",
      "CHAR"
    ],
    [
      "declaredScaleToMeters",
      "DOUBLE"
    ],
    [
      "inferredScaleToMeters",
      "DOUBLE"
    ],
    [
      "unitConflictDetected",
      "BOOLEAN"
    ],
    [
      "unitConflictReason",
      "CHAR"
    ]
  ],
  "quantity_coverage": [
    [
      "coverageId",
      "CHAR"
    ],
    [
      "drawingId",
      "CHAR"
    ],
    [
      "drawingSourceSha256",
      "CHAR"
    ],
    [
      "scope",
      "CHAR"
    ],
    [
      "methodVersion",
      "CHAR"
    ],
    [
      "placedEntityCount",
      "DOUBLE"
    ],
    [
      "directQuantityPrimitiveCount",
      "DOUBLE"
    ],
    [
      "insertInstanceCount",
      "DOUBLE"
    ],
    [
      "matchedDefinitionInstanceCount",
      "DOUBLE"
    ],
    [
      "unmatchedDefinitionInstanceCount",
      "DOUBLE"
    ],
    [
      "expandedDefinitionEntityCount",
      "DOUBLE"
    ],
    [
      "expandedQuantityPrimitiveCount",
      "DOUBLE"
    ],
    [
      "expandedSourceQuantityPrimitiveCount",
      "DOUBLE"
    ],
    [
      "expandedLengthPrimitiveCount",
      "DOUBLE"
    ],
    [
      "expandedAreaPrimitiveCount",
      "DOUBLE"
    ],
    [
      "nonuniformScaleInstanceCount",
      "DOUBLE"
    ],
    [
      "anisotropicLengthPrimitiveCount",
      "DOUBLE"
    ],
    [
      "unsupportedAnisotropicLengthEntityCount",
      "DOUBLE"
    ],
    [
      "arrayInsertInstanceCount",
      "DOUBLE"
    ],
    [
      "arrayItemMultiplicity",
      "DOUBLE"
    ],
    [
      "nestedInsertReferenceCount",
      "DOUBLE"
    ],
    [
      "nestedInsertExpandedReferenceCount",
      "DOUBLE"
    ],
    [
      "nestedInsertUnmatchedReferenceCount",
      "DOUBLE"
    ],
    [
      "nestedInsertCycleCount",
      "DOUBLE"
    ],
    [
      "nestedInsertDepthTruncatedCount",
      "DOUBLE"
    ],
    [
      "nestedInsertExpansionApplied",
      "BOOLEAN"
    ],
    [
      "maximumNestedInsertDepth",
      "DOUBLE"
    ],
    [
      "maximumNestedInsertDepthReached",
      "DOUBLE"
    ],
    [
      "nestedQuantitySourcePrimitiveCount",
      "DOUBLE"
    ],
    [
      "nestedQuantityRollupRowCount",
      "DOUBLE"
    ],
    [
      "definitionLayerZeroInheritanceApplied",
      "BOOLEAN"
    ],
    [
      "blockDefinitionTemplatesDirectlyCounted",
      "BOOLEAN"
    ],
    [
      "maximumDefinitionEntitiesPerInstance",
      "DOUBLE"
    ],
    [
      "definitionInstancesTruncated",
      "DOUBLE"
    ],
    [
      "maximumExpandedPrimitives",
      "DOUBLE"
    ],
    [
      "maximumExpandedSourcePrimitives",
      "DOUBLE"
    ],
    [
      "maximumExpandedInsertReferences",
      "DOUBLE"
    ],
    [
      "insertReferenceBudgetExhausted",
      "BOOLEAN"
    ],
    [
      "sourcePrimitiveBudgetExhausted",
      "BOOLEAN"
    ],
    [
      "primitiveBudgetExhausted",
      "BOOLEAN"
    ],
    [
      "quantityExpansionComplete",
      "BOOLEAN"
    ],
    [
      "quantityExpansionStatus",
      "CHAR"
    ],
    [
      "quantityIncompleteReasonCount",
      "DOUBLE"
    ],
    [
      "quantityIncompleteReasonsJson",
      "CHAR"
    ],
    [
      "sourceHatchFailureCount",
      "DOUBLE"
    ],
    [
      "sourceHatchFailureSamplesJson",
      "CHAR"
    ],
    [
      "sourceHatchFailureSamplesTruncated",
      "BOOLEAN"
    ],
    [
      "sourceHatchFailureSampleLimit",
      "DOUBLE"
    ],
    [
      "sourceHatchFailureSampleByteLimit",
      "DOUBLE"
    ],
    [
      "sourceHatchFailureDiagnosticsScope",
      "CHAR"
    ],
    [
      "quantityCompletenessMethodVersion",
      "CHAR"
    ],
    [
      "professionalClassificationApplied",
      "BOOLEAN"
    ],
    [
      "evidenceJson",
      "CHAR"
    ]
  ],
  "quantity_primitives": [
    [
      "quantityId",
      "CHAR"
    ],
    [
      "drawingId",
      "CHAR"
    ],
    [
      "entityId",
      "CHAR"
    ],
    [
      "sourceInstanceEntityId",
      "CHAR"
    ],
    [
      "handle",
      "CHAR"
    ],
    [
      "containerType",
      "CHAR"
    ],
    [
      "containerName",
      "CHAR"
    ],
    [
      "layer",
      "CHAR"
    ],
    [
      "entityType",
      "CHAR"
    ],
    [
      "definitionName",
      "CHAR"
    ],
    [
      "quantityScope",
      "CHAR"
    ],
    [
      "quantityKind",
      "CHAR"
    ],
    [
      "sourceValue",
      "DOUBLE"
    ],
    [
      "sourceUnitCode",
      "DOUBLE"
    ],
    [
      "normalizedValue",
      "DOUBLE"
    ],
    [
      "normalizedUnit",
      "CHAR"
    ],
    [
      "calculation",
      "CHAR"
    ],
    [
      "geometrySource",
      "CHAR"
    ],
    [
      "methodVersion",
      "CHAR"
    ],
    [
      "evidenceJson",
      "CHAR"
    ]
  ]
} as const;
