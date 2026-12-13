import type {IncomingMessage, ServerResponse} from "node:http";
import type {DrawingDocumentNativeTextInventoryQualification} from "#drawing-document-engine";
import {join} from "node:path";
import {pipeline} from "node:stream/promises";
import {createPdfSourceStore} from "./source_store.js";
import {createPdfArtifactStore} from "./artifact_store.js";
import {createPdfJobs} from "./jobs.js";
import {createPdfSealedIndexStore} from "./sealed_index_store.js";
import {PDF_SERVICE_VERSION, PDF_SOURCE_LIMIT, PdfServiceError, publicError, type PdfEnginePort, type PdfAuthenticatedHandler} from "./types.js";

function header(request: IncomingMessage, name: string) {
  const value = request.headers[name]; return typeof value === "string" ? value : undefined;
}
async function body(request: IncomingMessage, limit: number, signal?: AbortSignal) {
  const length = header(request, "content-length");
  if (length !== undefined && (!/^\d+$/u.test(length) || Number(length) > limit)) {
    request.resume(); throw new PdfServiceError("request_too_large", 413, "The PDF request body exceeds its byte limit.");
  }
  const chunks: Buffer[] = []; let bytes = 0;
  // Events let us drain an oversized body without destroying a reusable socket.
  return new Promise<Buffer>((resolve, reject) => {
    const fail = (error: unknown) => {cleanup(); request.once("error", () => {}); request.resume(); reject(error);};
    const onData = (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > limit) fail(new PdfServiceError("request_too_large", 413, "The PDF request body exceeds its byte limit."));
      else chunks.push(chunk);
    };
    const onEnd = () => {cleanup(); resolve(Buffer.concat(chunks, bytes));};
    const onError = () => fail(new PdfServiceError("request_aborted", 400, "The PDF request body was interrupted."));
    const onAbort = () => fail(new PdfServiceError("service_closing", 503, "The PDF service is stopping."));
    const timer = setTimeout(() => fail(new PdfServiceError("request_timeout", 408, "The PDF request body timed out.")), 30_000); timer.unref();
    const cleanup = () => {clearTimeout(timer); signal?.removeEventListener("abort", onAbort); request.off("data", onData); request.off("end", onEnd); request.off("error", onError); request.off("aborted", onError);};
    request.on("data", onData); request.once("end", onEnd); request.once("error", onError); request.once("aborted", onError);
    signal?.addEventListener("abort", onAbort, {once: true}); if (signal?.aborted) onAbort();
  });
}
function json(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, {"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"});
  response.end(JSON.stringify(value));
}
/** Only this static shell is public. Every PDF data route remains authenticated. */
export function createPdfWorkbenchHandler(html: string): PdfAuthenticatedHandler {
  return async (request, response) => {
    if (request.method !== "GET") return false;
    const url = new URL(request.url ?? "/", "http://cad.invalid");
    if (url.pathname === "/") {response.writeHead(307, {Location: "/pdf/workbench", "Cache-Control": "no-store"}); response.end(); return true;}
    if (url.pathname !== "/pdf/workbench") return false;
    response.writeHead(200, {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"});
    response.end(html); return true;
  };
}
/** Compose only AFTER the host service's bearer authorization. */
export async function createPdfDocumentService(options: {directory: string; engine: PdfEnginePort;
  sourceTtlMs?: number; jobTtlMs?: number; maximumSources?: number; maximumSourceBytes?: number;
  maximumArtifactBytes?: number; maximumJobs?: number; maximumIndexBytes?: number;
  nativeTextInventoryQualifications?: readonly DrawingDocumentNativeTextInventoryQualification[]}) {
  const sources = await createPdfSourceStore(join(options.directory, "sources"), {ttlMs: options.sourceTtlMs,
    maximumSources: options.maximumSources, maximumBytes: options.maximumSourceBytes});
  const artifacts = await createPdfArtifactStore(join(options.directory, "artifacts"), options.maximumArtifactBytes);
  const indexes = await createPdfSealedIndexStore(join(options.directory, "indexes"), {maximumBytes: options.maximumIndexBytes,
    nativeTextInventoryQualifications: options.nativeTextInventoryQualifications});
  const jobs = createPdfJobs(options.engine, sources, artifacts, {ttlMs: options.jobTtlMs, maximumJobs: options.maximumJobs, indexes});
  let uploading = false, closed = false;
  const serviceAbort = new AbortController(), queryControllers = new Set<AbortController>(), pendingQueries = new Set<Promise<unknown>>();
  const timer = setInterval(() => {void jobs.sweep().catch(() => {});}, 60_000); timer.unref();
  const handle: PdfAuthenticatedHandler = async (request, response) => {
    const url = new URL(request.url ?? "/", "http://cad.invalid"), path = url.pathname;
    if (path !== "/pdf/v1" && !path.startsWith("/pdf/v1/")) return false;
    try {
      if (closed) throw new PdfServiceError("service_closing", 503, "The PDF service is stopping.");
      const method = request.method;
      if (method === "GET" && path === "/pdf/v1/capabilities") {
        json(response, 200, {version: PDF_SERVICE_VERSION, operations: ["inspect", "page", "region", "index", "compare_visual"],
          limits: {sourceBytes: PDF_SOURCE_LIMIT, combinedJobSourceBytes: PDF_SOURCE_LIMIT, uploadActive: 1, jobRequestBytes: 32 * 1024},
          ...options.engine.capabilities, sealedIndexQuery: true, nativeTextComparison: true,
          storage: "ephemeral-service-owned-copies", sourceTokenRequired: true, jobTokenRequired: true});
      } else if (method === "POST" && path === "/pdf/v1/sources") {
        if (header(request, "content-type")?.split(";")[0]?.trim() !== "application/pdf") throw new PdfServiceError("invalid_request", 415, "Use application/pdf for PDF uploads.");
        if (uploading) {request.resume(); throw new PdfServiceError("requires_capacity", 503, "A PDF upload is already active.");}
        uploading = true;
        try {json(response, 201, await sources.put(await body(request, PDF_SOURCE_LIMIT, serviceAbort.signal), header(request, "x-content-sha256")));}
        finally {uploading = false;}
      } else if (method === "POST" && path === "/pdf/v1/jobs") {
        if (header(request, "content-type")?.split(";")[0]?.trim() !== "application/json") throw new PdfServiceError("invalid_request", 415, "Use application/json for PDF job requests.");
        let value: unknown;
        try {value = JSON.parse((await body(request, 32 * 1024, serviceAbort.signal)).toString("utf8"));}
        catch (error) {if (error instanceof PdfServiceError) throw error; throw new PdfServiceError("invalid_request", 400, "The PDF job request must be valid JSON.");}
        json(response, 202, await jobs.create(value));
      } else if (method === "POST" && path === "/pdf/v1/indices/compare-native-text") {
        if (header(request, "content-type")?.split(";")[0]?.trim() !== "application/json")
          throw new PdfServiceError("invalid_request", 415, "Use application/json for native text comparison.");
        if (queryControllers.size >= 2)
          throw new PdfServiceError("requires_capacity", 503, "Two PDF index queries are already active.");
        const controller = new AbortController(); queryControllers.add(controller);
        const cancel = () => controller.abort();
        response.once("close", cancel); request.once("aborted", cancel);
        serviceAbort.signal.addEventListener("abort", cancel, {once: true});
        let pending: Promise<unknown> | undefined;
        try {
          let value: unknown;
          try {value = JSON.parse((await body(request, 32 * 1024, serviceAbort.signal)).toString("utf8"));}
          catch (error) {if (error instanceof PdfServiceError) throw error;
            throw new PdfServiceError("invalid_request", 400, "The native text comparison request must be valid JSON.");}
          if (closed) throw new PdfServiceError("service_closing", 503, "The PDF service is stopping.");
          controller.signal.throwIfAborted();
          pending = jobs.compareNativeText(value, controller.signal);
          pendingQueries.add(pending); json(response, 200, await pending);
        } finally {
          if (pending) pendingQueries.delete(pending); queryControllers.delete(controller);
          response.off("close", cancel); request.off("aborted", cancel); serviceAbort.signal.removeEventListener("abort", cancel);
        }
      } else {
        const source = /^\/pdf\/v1\/sources\/([a-f0-9-]+)$/u.exec(path);
        const job = /^\/pdf\/v1\/jobs\/([a-f0-9-]+)(?:\/(cancel|artifacts)(?:\/([a-f0-9-]+))?)?$/u.exec(path);
        const indexQuery = /^\/pdf\/v1\/jobs\/([a-f0-9-]+)\/index\/query$/u.exec(path);
        if (indexQuery && method === "POST") {
          if (header(request, "content-type")?.split(";")[0]?.trim() !== "application/json") throw new PdfServiceError("invalid_request", 415, "Use application/json for index queries.");
          if (queryControllers.size >= 2) throw new PdfServiceError("requires_capacity", 503, "Two PDF index queries are already active.");
          const controller = new AbortController(); queryControllers.add(controller);
          const cancel = () => controller.abort();
          response.once("close", cancel); request.once("aborted", cancel);
          serviceAbort.signal.addEventListener("abort", cancel, {once: true});
          let pending: Promise<unknown> | undefined;
          try {
            let value: unknown;
            try {value = JSON.parse((await body(request, 32 * 1024, serviceAbort.signal)).toString("utf8"));}
            catch (error) {if (error instanceof PdfServiceError) throw error; throw new PdfServiceError("invalid_request", 400, "The index query must be valid JSON.");}
            if (closed) throw new PdfServiceError("service_closing", 503, "The PDF service is stopping.");
            controller.signal.throwIfAborted();
            pending = jobs.queryIndex(indexQuery[1], header(request, "x-pdf-job-token"), value, controller.signal);
            pendingQueries.add(pending); json(response, 200, await pending);
          } finally {
            if (pending) pendingQueries.delete(pending); queryControllers.delete(controller);
            response.off("close", cancel); request.off("aborted", cancel); serviceAbort.signal.removeEventListener("abort", cancel);
          }
        }
        else if (source && method === "GET") json(response, 200, sources.info(source[1], header(request, "x-pdf-source-token")));
        else if (source && method === "DELETE") {await sources.remove(source[1], header(request, "x-pdf-source-token")); json(response, 200, {deleted: true});}
        else if (job && !job[2] && method === "GET") json(response, 200, jobs.get(job[1], header(request, "x-pdf-job-token")));
        else if (job?.[2] === "cancel" && !job[3] && method === "POST") json(response, 202, jobs.cancel(job[1], header(request, "x-pdf-job-token")));
        else if (job?.[2] === "artifacts" && job[3] && method === "GET") {
          const artifact = await jobs.openArtifact(job[1], header(request, "x-pdf-job-token"), job[3]);
          response.writeHead(200, {"Content-Type": artifact.info.mediaType, "Content-Length": artifact.info.sizeBytes,
            "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Content-SHA256": artifact.info.sha256});
          await pipeline(artifact.stream, response);
        } else throw new PdfServiceError("route_not_found", 404, "The PDF service route is unavailable.");
      }
    } catch (error) {
      request.resume();
      if (closed && !response.headersSent) response.setHeader("Connection", "close");
      if (!response.headersSent) json(response, error instanceof PdfServiceError ? error.status : 500, {error: publicError(error)});
      else response.destroy();
    }
    return true;
  };
  return {handle,
    async close(options?: {drain?: boolean}) {
      closed = true; clearInterval(timer); serviceAbort.abort(); for (const controller of queryControllers) controller.abort();
      const active = [...pendingQueries];
      const drained = await Promise.allSettled([jobs.close(options), ...active]);
      const stores = await Promise.allSettled([sources.close(), artifacts.close(), indexes.close()]);
      // Client cancellation is expected for active queries; genuine cleanup
      // errors from stores and jobs still reject the close operation.
      const cleanup = [drained[0], ...stores];
      const cleanupFailed = cleanup.find(r => r?.status === "rejected");
      if (cleanupFailed?.status === "rejected") throw cleanupFailed.reason;
    },
    stats() {return {uploadActive: uploading, activeIndexQueries: queryControllers.size, sources: sources.stats(), jobs: jobs.stats(), artifacts: artifacts.stats(), indexes: indexes.stats()};}
  };
}
