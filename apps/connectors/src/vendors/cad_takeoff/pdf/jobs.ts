import {createHash, randomBytes, randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {compareDrawingDocumentNativeText} from "../../../../../../packages/drawing-document-engine/src/native_text_diff.js";
import {visualPolicySchema} from "../../../../../../packages/drawing-document-engine/src/request_contract.js";
import {PdfServiceError, object, isId, isSha, publicError, type PdfEnginePort, type PdfNativeOperation} from "./types.js";
import {tokenMatches, type PdfSourceStore, type PdfSourceLease} from "./source_store.js";
import type {PdfArtifactStore, PdfArtifactInfo} from "./artifact_store.js";
import type {PdfSealedIndexStore, PdfSealedIndexQueryRequest} from "./sealed_index_store.js";
import type {DrawingDocumentStoredIndexManifest, DrawingDocumentNativeTextInventoryDescriptor} from "#drawing-document-engine";

type Status = "queued" | "running" | "canceling" | "completed" | "failed" | "canceled";
interface Job {
  id: string; tokenDigest: string; operation: string; status: Status; createdAt: string;
  finishedAt?: string; expires?: number; sources: PdfSourceLease["info"][];
  controller: AbortController; completion: Promise<void>; metadata?: unknown;
  artifacts: PdfArtifactInfo[]; sealedIndex: boolean; error?: ReturnType<typeof publicError>;
}
const optionKeys: Record<PdfNativeOperation, readonly string[]> = {
  inspect: ["rotation", "pageStart", "pageLimit"], page: ["pageNumber", "rotation"],
  region: ["pageNumber", "rotation", "expectedFrame", "roi", "maxEdge", "maxDpi", "pixelsPerPagePoint"],
  index: ["pageNumber", "mode"],
  compare_visual: ["primary", "secondary", "matrix", "pairingConfirmed", "bounds", "excludedBounds", "pixelTolerance", "registrationTolerancePixels", "minRegionPixels", "pixelsPerPagePoint"]
};
const terminal = (s: Status) => s === "completed" || s === "failed" || s === "canceled";
function exactKeys(value: Record<string, unknown>, allowed: readonly string[]) {
  if (Object.keys(value).some(k => !allowed.includes(k))) throw new PdfServiceError("invalid_request", 400, "The PDF request contains unsupported fields.");
}
export function createPdfJobs(engine: PdfEnginePort, sources: PdfSourceStore, artifacts: PdfArtifactStore,
  options: {ttlMs?: number; maximumJobs?: number; indexes?: PdfSealedIndexStore} = {}) {
  const jobs = new Map<string, Job>(), ttlMs = options.ttlMs ?? 15 * 60_000, maximumJobs = options.maximumJobs ?? 64;
  let closed = false;
  function find(id: unknown, token: unknown) {
    const job = isId(id) ? jobs.get(id) : undefined;
    if (!job || job.expires !== undefined && job.expires <= Date.now() || !tokenMatches(token, job.tokenDigest))
      throw new PdfServiceError("job_not_found", 404, "PDF job is unavailable.");
    return job;
  }
  function view(job: Job) {
    return {jobId: job.id, operation: job.operation, status: job.status, createdAt: job.createdAt,
      ...(job.finishedAt ? {finishedAt: job.finishedAt, expiresAt: new Date(job.expires!).toISOString()} : {}),
      sources: job.sources.map(s => ({...s})),
      ...(job.metadata !== undefined ? {result: structuredClone(job.metadata)} : {}),
      artifacts: job.artifacts.map(a => ({...a})), ...(job.error ? {error: {...job.error}} : {})};
  }
  async function cleanup(job: Job) {
    const retained: PdfArtifactInfo[] = [];
    for (const artifact of job.artifacts) if (!await artifacts.remove(artifact.artifactId)) retained.push(artifact);
    job.artifacts = retained;
    const indexRemoved = await options.indexes?.remove(job.id) ?? true;
    if (indexRemoved) job.sealedIndex = false;
    return retained.length === 0 && indexRemoved;
  }
  async function sweep() {
    for (const job of jobs.values()) if (terminal(job.status) && job.expires! <= Date.now()) {
      if (await cleanup(job)) jobs.delete(job.id);
    }
    await sources.sweep();
  }
  return {
    async create(input: unknown) {
      if (closed) throw new PdfServiceError("service_closing", 503, "The PDF service is stopping.");
      await sweep();
      if (closed) throw new PdfServiceError("service_closing", 503, "The PDF service is stopping.");
      if (jobs.size >= maximumJobs) throw new PdfServiceError("requires_capacity", 503, "The PDF job store is full.");
      const request = object(input); exactKeys(request, ["operation", "sources", "options"]);
      const operation = request.operation;
      if (typeof operation !== "string") throw new PdfServiceError("invalid_request", 400, "The PDF operation is unsupported.");
      const nativeKeys = Object.hasOwn(optionKeys, operation) ? optionKeys[operation as PdfNativeOperation] : undefined;
      const registered = engine.additionalOperations;
      const extension = !nativeKeys && registered && Object.hasOwn(registered, operation) ? registered[operation] : undefined;
      const keys = nativeKeys ?? extension?.optionKeys;
      if (!keys) throw new PdfServiceError("invalid_request", 400, "The PDF operation is unsupported.");
      const requestOptions = structuredClone(object(request.options ?? {})); exactKeys(requestOptions, keys);
      extension?.validateOptions(requestOptions);
      const sealed = operation === "index" && requestOptions.mode === "sealed";
      if (operation === "index" && requestOptions.mode !== undefined && !sealed)
        throw new PdfServiceError("invalid_request", 400, "The PDF index mode is unsupported.");
      if (sealed && !options.indexes) throw new PdfServiceError("invalid_request", 400, "Sealed PDF indexing is unavailable.");
      if (!Array.isArray(request.sources) || request.sources.length !== (operation === "compare_visual" ? 2 : 1))
        throw new PdfServiceError("invalid_request", 400, "The PDF operation has an invalid source count.");
      const leases: PdfSourceLease[] = [];
      try {
        for (const item of request.sources) {
          const source = object(item); exactKeys(source, ["sourceId", "sourceToken", "sourceSha256"]);
          if (!isSha(source.sourceSha256)) throw new PdfServiceError("invalid_request", 400, "Each source requires its exact SHA256.");
          leases.push(sources.lease(source.sourceId, source.sourceToken, source.sourceSha256));
        }
        if (leases.reduce((n, l) => n + l.info.sourceBytes, 0) > 32 * 1024 * 1024)
          throw new PdfServiceError("requires_capacity", 413, "The PDF job input exceeds 32 MiB.");
      } catch (error) {for (const lease of leases) lease.release(); throw error;}
      const token = randomBytes(32).toString("hex");
      const job: Job = {id: randomUUID(), tokenDigest: createHash("sha256").update(token).digest("hex"), operation,
        status: "queued", createdAt: new Date().toISOString(), sources: leases.map(l => l.info), artifacts: [], sealedIndex: false,
        controller: new AbortController(), completion: Promise.resolve()};
      jobs.set(job.id, job);
      // Defer execution until the caller receives its job identity. Source bytes
      // remain lazy: the shared engine invokes these loaders only after admission.
      job.completion = Promise.resolve().then(async () => {
        let indexSink: Awaited<ReturnType<PdfArtifactStore["writer"]>> | undefined;
        let indexSession: Awaited<ReturnType<PdfSealedIndexStore["begin"]>> | undefined;
        try {
          const signal = job.controller.signal;
          if (sealed) {signal.throwIfAborted(); indexSession = await options.indexes!.begin(job.id);}
          const result = await engine.execute({operation, options: requestOptions}, leases.map(lease => ({...lease.source,
            async loadContent(s?: AbortSignal) {if (job.status === "queued") job.status = "running"; return lease.source.loadContent(s ?? signal);}
          })), signal, async message => {
            signal.throwIfAborted();
            if (operation !== "index") throw new Error("Unexpected PDF index event");
            indexSink ??= await artifacts.writer("page-index.jsonl", "application/x-ndjson", 512 * 1024 * 1024);
            await indexSink.append(Buffer.from(JSON.stringify(message) + "\n"));
          }, indexSession ? {sealedIndex: {blobStore: indexSession.blobStore, revalidateSource: async () => {
            signal.throwIfAborted(); await leases[0]!.source.loadContent(signal); await indexSession!.revalidate();
          }}} : undefined);
          signal.throwIfAborted();
          // Keep source ownership through every asynchronous processing phase,
          // storage write and final publication. A completed child alone does
          // not prove that its leased source copy is still unchanged.
          for (const lease of leases) {await lease.source.loadContent(signal); signal.throwIfAborted();}
          if (indexSink) job.artifacts.push(await indexSink.finish());
          for (const image of result.images ?? []) {signal.throwIfAborted(); job.artifacts.push(await artifacts.putPng(image.name, image.bytes));}
          let metadata = result.metadata;
          if (indexSession) {
            const manifest = object(object(result.metadata).manifest) as unknown as DrawingDocumentStoredIndexManifest;
            const inventory = object(result.metadata).nativeTextInventory as DrawingDocumentNativeTextInventoryDescriptor | undefined;
            const descriptor = await indexSession.commit(manifest, inventory);
            if (descriptor.sourceSha256 !== leases[0]!.info.sourceSha256 || descriptor.pageNumber !== requestOptions.pageNumber)
              throw new PdfServiceError("source_changed", 409, "The sealed PDF index source differs from its job.");
            signal.throwIfAborted();
            metadata = {...descriptor.summary, sealedIndex: descriptor, coordinateFrame: descriptor.coordinateFrame}; job.sealedIndex = true;
          }
          const encoded = JSON.stringify(metadata);
          if (encoded === undefined || Buffer.byteLength(encoded) > 4 * 1024 * 1024) throw new Error("Invalid PDF result metadata");
          for (const lease of leases) {await lease.source.loadContent(signal); signal.throwIfAborted();}
          signal.throwIfAborted(); job.metadata = JSON.parse(encoded); job.status = "completed";
        } catch (error) {
          // The engine promise settles after its child closes. A cancel request
          // alone never releases source leases or claims native execution ended.
          let cleanupFailed = false;
          for (const action of [async () => {await indexSink?.abort();}, async () => {await indexSession?.abort();}, async () => {
            if (!await cleanup(job)) cleanupFailed = true;
          }]) {try {await action();} catch {cleanupFailed = true;}}
          job.status = cleanupFailed ? "failed" : job.controller.signal.aborted ? "canceled" : "failed";
          job.error = publicError(cleanupFailed ? new Error("PDF artifact cleanup failed") : error);
        } finally {
          for (const lease of leases) lease.release();
          job.finishedAt = new Date().toISOString(); job.expires = Date.now() + ttlMs;
        }
      });
      return {...view(job), jobToken: token};
    },
    get(id: unknown, token: unknown) {return view(find(id, token));},
    cancel(id: unknown, token: unknown) {
      const job = find(id, token);
      if (!terminal(job.status)) {job.status = "canceling"; job.controller.abort();}
      return view(job);
    },
    async openArtifact(id: unknown, token: unknown, artifactId: string) {
      const job = find(id, token);
      if (job.status !== "completed" || !job.artifacts.some(a => a.artifactId === artifactId))
        throw new PdfServiceError("artifact_not_found", 404, "PDF artifact is unavailable.");
      return artifacts.open(artifactId);
    },
    async queryIndex(id: unknown, token: unknown, request: unknown, signal?: AbortSignal) {
      if (closed) throw new PdfServiceError("service_closing", 503, "The PDF service is stopping.");
      const job = find(id, token);
      if (job.status !== "completed" || !job.sealedIndex || !options.indexes)
        throw new PdfServiceError("index_unavailable", 409, "A completed sealed PDF index is required.");
      return options.indexes.query(job.id, object(request) as PdfSealedIndexQueryRequest, signal);
    },
    async compareNativeText(input: unknown, signal?: AbortSignal) {
      if (closed) throw new PdfServiceError("service_closing", 503, "The PDF service is stopping.");
      signal?.throwIfAborted();
      const request = object(input); exactKeys(request, ["primary", "secondary", "matrix", "positionTolerancePagePoints"]);
      let matrix: [number, number, number, number, number, number];
      try {matrix = visualPolicySchema.parse({pairingConfirmed: true, matrix: request.matrix}).matrix;}
      catch {throw new PdfServiceError("invalid_request", 400, "A valid explicit secondary-to-primary comparison matrix is required.");}
      const tolerance = request.positionTolerancePagePoints;
      if (typeof tolerance !== "number" || !Number.isFinite(tolerance) || tolerance < 0 || tolerance > 100)
        throw new PdfServiceError("invalid_request", 400, "The position tolerance must be between 0 and 100 PDF page points.");
      const handles = [request.primary, request.secondary].map(value => {const handle = object(value); exactKeys(handle, ["jobId", "jobToken"]); return {jobId: handle.jobId, jobToken: handle.jobToken};});
      // Authorize BOTH handles before any index is opened. Tokens, caller paths
      // and caller-supplied source/manifest seals never become index authority.
      const authorized = handles.map(handle => find(handle.jobId, handle.jobToken));
      for (const job of authorized) if (job.operation !== "index" || job.sources.length !== 1 || job.status !== "completed" || !job.sealedIndex || !options.indexes)
        throw new PdfServiceError("index_unavailable", 409, "Two completed sealed PDF indexes are required.");
      const revalidate = () => {
        signal?.throwIfAborted();
        if (closed) throw new PdfServiceError("service_closing", 503, "The PDF service is stopping.");
        handles.forEach((handle, index) => {const current = find(handle.jobId, handle.jobToken); if (current !== authorized[index] || current.status !== "completed" || !current.sealedIndex) throw new PdfServiceError("job_not_found", 404, "PDF job is unavailable.");});
      };
      const inventories: Awaited<ReturnType<PdfSealedIndexStore["readNativeText"]>>[] = [];
      for (const job of authorized) {
        revalidate(); const inventory = await options.indexes!.readNativeText(job.id, signal); revalidate();
        if (inventory.index.sourceSha256 !== job.sources[0]?.sourceSha256 || !isDeepStrictEqual(inventory.index, object(job.metadata).sealedIndex))
          throw new PdfServiceError("index_changed", 409, "The sealed index no longer matches its authorized job.");
        inventories.push(inventory);
      }
      const side = (index: number) => {const inventory = inventories[index]!; const {pageFingerprint: _fingerprint, ...frame} = inventory.index.coordinateFrame;
        return {sourceSha256: inventory.index.sourceSha256, indexManifestSha256: inventory.index.manifestSha256,
          parserProfile: inventory.index.parserProfile, frame, records: inventory.records};};
      let result: ReturnType<typeof compareDrawingDocumentNativeText>;
      try {result = compareDrawingDocumentNativeText({primary: side(0), secondary: side(1), matrix, positionTolerancePagePoints: tolerance});}
      catch (error) {if (error instanceof Error && /budget/u.test(error.message)) throw new PdfServiceError("requires_capacity", 503, "The native text comparison exceeds its fixed capacity."); throw error;}
      revalidate();
      const inventoryMode = inventories.some(inventory => inventory.coverage.mode === "sealed_native_text_inventory_v1");
      const response = {...result, serviceSchemaVersion: inventoryMode ? "cad-pdf-native-text-comparison.v2" : "cad-pdf-native-text-comparison.v1", inputSealsRevalidated: true,
        indexes: {primary: inventories[0]!.index, secondary: inventories[1]!.index},
        inventoryCoverage: {primary: inventories[0]!.coverage, secondary: inventories[1]!.coverage}};
      if (Buffer.byteLength(JSON.stringify(response)) > 512 * 1024) throw new PdfServiceError("requires_capacity", 503, "The native text comparison response exceeds its fixed capacity.");
      revalidate();
      return response;
    },
    sweep,
    async close(options?: {drain?: boolean}) {
      closed = true;
      if (!options?.drain) {
        for (const job of jobs.values()) if (!terminal(job.status)) {job.status = "canceling"; job.controller.abort();}
      }
      await Promise.allSettled([...jobs.values()].map(j => j.completion));
      for (const job of jobs.values()) await cleanup(job);
      jobs.clear();
    },
    stats() {return {jobs: jobs.size, maximumJobs, ttlMs, statuses: [...jobs.values()].reduce<Record<string, number>>((r, j) => {r[j.status] = (r[j.status] ?? 0) + 1; return r;}, {})};}
  };
}
