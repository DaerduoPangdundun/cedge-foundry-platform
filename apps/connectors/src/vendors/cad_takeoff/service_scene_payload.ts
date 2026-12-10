import { open } from "node:fs/promises";
import { resolve } from "node:path";
import type { CadBridgeDispatch, CadBridgeRequest, CadBridgeResponse } from "./bridge_contract.js";
import { cadProducerSceneVersion, normalizeCadProducerConfig, type CadTakeoffConnectorServiceConfig } from "./service_config.js";
import { bridgeRequest } from "./service_request.js";
import { cadExecutionRemainingMs, cadExecutionRequest, waitForCadExecution } from "./bridge_execution.js";
import { CadExecutionCache, cadPreviewPendingLimit, createCadPreviewIdentity } from "./service_preview_cache.js";
import { ensure, governedFile, indexScenePayload, readIndexedChunk, signature, verifyScenePayloadCapabilities, type PayloadIndex, type PayloadRow } from "./service_scene_payload_index.js";
import { cadProjectUnitPolicyIdentity } from "./service_project_units.js";
import { createHash } from "node:crypto";
import type { DataConnectionConnectorRuntime } from "../../connector_runtime.js";

export interface SourceOpacityIndexMetadata { sourceSha256: string; proofIndexSha256: string; byteSize: number }
export type SourceOpacityIndexConsumer = (metadata: SourceOpacityIndexMetadata, chunks: AsyncIterable<Uint8Array>) => Promise<void>;
export interface CadSourceOpacityIndexRuntime extends DataConnectionConnectorRuntime {
  readSourceOpacityIndex(request: { objectRef: string; sourceSha256: string; proofIndexSha256: string }, consume: SourceOpacityIndexConsumer): Promise<void>;
}
type ScenePayloadConsumer<T> = (readChunk: (index: number) => Promise<PayloadRow>) => Promise<T>;
export interface CadScenePayloadRuntime extends DataConnectionConnectorRuntime {
  readScenePayloadRows?<T>(request: { objectRef: string; sourceSha256: string }, consume: ScenePayloadConsumer<T>): Promise<T>;
}

export function createScenePayloadPreview(config: CadTakeoffConnectorServiceConfig, bridge: CadBridgeDispatch,
  identity = createCadPreviewIdentity(config)) {
  config = normalizeCadProducerConfig(config);
  const cache = new CadExecutionCache<PayloadIndex>({ timeoutMs: config.timeoutMs, ttlMs: 30 * 60_000,
    maxEntries: 8, maxBytes: 16 * 1024 * 1024, maxPending: cadPreviewPendingLimit(config),
    sizeOf: value => Buffer.byteLength(JSON.stringify(value)), cacheable: () => true });
  const load = async (relativePath: string, expectedSourceSha256?: string) => {
    ensure(config.sourceRoot, "source root required");
    ensure(!config.sourceDisplayCapabilities?.length || /\.dwg$/i.test(relativePath), "source display capabilities require DWG input");
    const execution = cadExecutionRequest(bridgeRequest(config, {
      operation: "extract", file: relativePath, tables: ["scene_payload_chunks"],
      ...(config.sourceDisplayCapabilities === undefined ? {} : { sourceDisplayCapabilities: config.sourceDisplayCapabilities })
    }), config.timeoutMs);
    const source = await waitForCadExecution(governedFile(config.sourceRoot, resolve(config.sourceRoot, relativePath)), execution);
    const before = await identity(relativePath, execution), sourceHash = before.sourceSha256;
    ensure(expectedSourceSha256 === undefined || expectedSourceSha256 === sourceHash, "payload source identity changed");
    const sceneVersion = /\.(dxf|dwg)$/i.test(relativePath) ? cadProducerSceneVersion(config.sceneVersion) : "cad-scene.v1";
    const key = JSON.stringify([source, sourceHash, before.runtimeSha256, sceneVersion,
      cadProjectUnitPolicyIdentity(config.projectUnitPolicy), "cad-scene-payload.v1",
      ...(config.sourceDisplayCapabilities?.length ? [config.sourceDisplayCapabilities] : [])]);
    const index = await cache.get(key, execution, async shared => {
      const extraction = await bridge(shared);
      const failureCode = extraction.error?.code?.slice(0, 128) || "unknown";
      const failureMessage = extraction.error?.message?.slice(0, 1024) || "no native diagnostic";
      ensure(extraction.ok, `extraction failed [${failureCode}]: ${failureMessage}`);
      ensure(extraction.sourceSha256 === sourceHash, "extraction source mismatch");
      ensure(extraction.artifacts?.length === 1, "single payload artifact required");
      const evidence = await verifyScenePayloadCapabilities(config.artifactRoot, extraction, sourceHash, shared);
      const indexed = await indexScenePayload(config.artifactRoot, extraction.artifacts[0]!, sourceHash, shared);
      if (evidence) indexed.sourceOpacityIndex = evidence;
      ensure(indexed.entries[0]?.metadata.sceneVersion === sceneVersion, "requested scene version mismatch");
      const after = await identity(relativePath, shared);
      ensure(after.sourceSha256 === sourceHash && after.runtimeSha256 === before.runtimeSha256, "source or toolchain changed during extraction");
      return indexed;
    });
    return { index, execution, source, sourceHash, before, key };
  };
  const preview = async (relativePath: string, request: Pick<CadBridgeRequest, "fieldNames" | "filters" | "limit" | "offset">): Promise<CadBridgeResponse> => {
    const offset = request.offset ?? 0;
    ensure(Number.isInteger(offset) && offset >= 0 && offset <= 1_000_000_000, "invalid chunk row offset");
    const { index, execution, source, sourceHash, before, key } = await load(relativePath);
    // Invalid user projections do not invalidate an already verified artifact.
    const fields = request.fieldNames?.length ? request.fieldNames : index.schema.map((field) => field.name);
    ensure(fields.every((field) => index.schema.some((item) => item.name === field)), "unknown projected field");
    const filters = request.filters ?? {};
    for (const [field, value] of Object.entries(filters)) {
      ensure(field !== "data" && index.schema.some((item) => item.name === field), "unsupported payload filter");
      ensure(typeof value === "string" || (Array.isArray(value) && value.every((item) => typeof item === "string")), "invalid filter value");
    }
    const matches = index.entries.filter(({ metadata }) => Object.entries(filters).every(([field, value]) =>
      (Array.isArray(value) ? value : [value]).some((expected) => expected.toLowerCase() === String(metadata[field]).toLowerCase())));
    const withData = fields.includes("data"), limit = withData ? 1 : Math.min(Math.max(request.limit ?? 25, 1), 200);
    const read = async (): Promise<CadBridgeResponse> => {
      const path = await governedFile(config.artifactRoot, index.path), handle = await open(path, "r");
      try {
        cadExecutionRemainingMs(execution);
        ensure(signature(await handle.stat()) === index.signature, "cached artifact changed");
        const rows: string[][] = [];
        for (const entry of matches.slice(offset, offset + limit)) {
          cadExecutionRemainingMs(execution);
          const row = withData ? await readIndexedChunk(handle, entry, execution) : entry.metadata;
          rows.push(fields.map((field) => String(row[field])));
        }
        ensure(signature(await handle.stat()) === index.signature, "artifact changed during read");
        const after = await identity(relativePath, execution);
        ensure(await governedFile(config.sourceRoot!, resolve(config.sourceRoot!, relativePath)) === source &&
          after.sourceSha256 === sourceHash && after.runtimeSha256 === before.runtimeSha256, "source or toolchain changed during read");
        cadExecutionRemainingMs(execution);
        return { ok: true, operation: "preview", runtimeLanguage: "C++20", table: "scene_payload_chunks",
          sourceSha256: sourceHash, drawingId: `cad-drawing:${sourceHash.slice(0, 32)}`,
          schema: fields.map((name) => index.schema.find((field) => field.name === name)!), rows, rowCount: matches.length,
          diagnostics: ["Read a verified native scene artifact by indexed offset without reparsing the drawing."] };
      } finally { await handle.close(); }
    };
    try { return await waitForCadExecution(read(), execution); }
    catch (error) {
      // A caller cancellation does not invalidate another reader's shared index.
      try { cadExecutionRemainingMs(execution); cache.invalidate(key, index); } catch { /* caller left */ }
      throw error;
    }
  };
  // A private scene response uses every row. Bind the file once while still
  // checking each row digest and rechecking the source and toolchain before delivery.
  const readScenePayloadRows = async <T>(relativePath: string, sourceSha256: string, consume: ScenePayloadConsumer<T>): Promise<T> => {
    const { index, execution, source, before, key } = await load(relativePath, sourceSha256);
    try {
      const path = await governedFile(config.artifactRoot, index.path);
      const handle = await open(path, "r");
      try {
        cadExecutionRemainingMs(execution);
        ensure(signature(await handle.stat()) === index.signature, "cached artifact changed");
        let nextRow = 0;
        const result = await consume(async position => {
          const entry = index.entries[position];
          ensure(position === nextRow && entry, "non-contiguous payload read");
          ++nextRow;
          return readIndexedChunk(handle, entry, execution);
        });
        ensure(nextRow === index.entries.length, "incomplete payload read");
        ensure(signature(await handle.stat()) === index.signature, "artifact changed during read");
        const after = await identity(relativePath, execution);
        ensure(await governedFile(config.sourceRoot!, resolve(config.sourceRoot!, relativePath)) === source &&
          after.sourceSha256 === sourceSha256 && after.runtimeSha256 === before.runtimeSha256, "source or toolchain changed during read");
        cadExecutionRemainingMs(execution);
        return result;
      } finally { await handle.close(); }
    } catch (error) {
      try { cadExecutionRemainingMs(execution); cache.invalidate(key, index); } catch { /* caller left */ }
      throw error;
    }
  };
  const readSourceOpacityIndex = async (relativePath: string, sourceSha256: string, proofIndexSha256: string, consume: SourceOpacityIndexConsumer) => {
    ensure(config.sourceDisplayCapabilities?.length, "source opacity capability is required");
    ensure(/^[a-f0-9]{64}$/u.test(sourceSha256) && /^[a-f0-9]{64}$/u.test(proofIndexSha256), "invalid source opacity index identity");
    const { index, execution, before, source } = await load(relativePath, sourceSha256);
    const reference = index.sourceOpacityIndex;
    ensure(reference, "native source opacity index is unavailable");
    ensure(reference.sha256 === proofIndexSha256, "source opacity index identity changed");
    const path = await governedFile(config.artifactRoot, reference.path), handle = await open(path, "r");
    try {
      const initial = await handle.stat();
      ensure(initial.size === reference.byteSize, "source opacity index size changed");
      let drained = false;
      const chunks = async function* () {
        const hash = createHash("sha256");
        let offset = 0;
        while (offset < reference.byteSize) {
          cadExecutionRemainingMs(execution);
          const buffer = Buffer.alloc(Math.min(64 * 1024, reference.byteSize - offset));
          const read = await handle.read(buffer, 0, buffer.length, offset);
          ensure(read.bytesRead > 0, "truncated source opacity index");
          const chunk = buffer.subarray(0, read.bytesRead);
          offset += read.bytesRead; hash.update(chunk);
          yield chunk;
        }
        ensure(hash.digest("hex") === proofIndexSha256, "source opacity index digest mismatch");
        ensure(signature(await handle.stat()) === signature(initial), "source opacity index changed during read");
        drained = true;
      };
      // Complete verification precedes any consumer response headers or bytes.
      for await (const buffer of chunks()) {
        cadExecutionRemainingMs(execution);
        ensure(buffer.length > 0, "empty source opacity index chunk");
      }
      drained = false;
      await waitForCadExecution(consume({ sourceSha256, proofIndexSha256, byteSize: reference.byteSize }, chunks()), execution);
      ensure(drained, "source opacity index consumer must drain the file");
      const after = await identity(relativePath, execution);
      ensure(await governedFile(config.sourceRoot!, resolve(config.sourceRoot!, relativePath)) === source &&
        after.sourceSha256 === sourceSha256 && after.runtimeSha256 === before.runtimeSha256, "source or toolchain changed during index read");
      cadExecutionRemainingMs(execution);
    } finally { await handle.close(); }
  };
  return Object.assign(preview, { readScenePayloadRows, readSourceOpacityIndex });
}
