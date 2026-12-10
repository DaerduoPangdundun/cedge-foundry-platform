import {Worker} from "node:worker_threads";
import {z} from "zod";
import {documentContentDenied} from "./document_content_source.js";
import type {DocumentContentText} from "./document_content_contract.js";
const selection = z.object({byteOffset: z.literal(0), byteLength: z.number().int().min(0).max(49152), truncated: z.boolean(),
  pageStart: z.number().int().min(1).max(200).optional(), pageCount: z.number().int().min(1).max(25).optional(), totalPages: z.number().int().min(1).max(200).optional()}).strict();
const output = z.object({format: z.enum(["pdf", "docx", "pptx", "odt", "rtf", "xlsx"]), parser: z.string().min(1).max(100),
  text: z.string().max(49152), selection}).strict().refine(value => Buffer.byteLength(value.text) === value.selection.byteLength);
const message = z.discriminatedUnion("ok", [z.object({ok: z.literal(true), value: output}).strict(),
  z.object({ok: z.literal(false), status: z.number().int().min(400).max(599)}).strict()]);
const workerSource = `const {parentPort,workerData}=require("node:worker_threads");
(async()=>{try {
 const module=workerData.sourceMode ? await (await import(workerData.tsxUrl)).tsImport(workerData.moduleUrl,workerData.parentUrl) : await import(workerData.moduleUrl);
 const value=await module.extractBoundedDocument(Buffer.from(workerData.bytes),workerData.file,workerData.selection);
 parentPort.postMessage({ok:true,value});
} catch(error) {parentPort.postMessage({ok:false,status:Number.isInteger(error?.status)&&error.status>=400&&error.status<=599?error.status:422});}})();`;
let active = 0;
/** Static server task. Heap limits do not claim to cap native/external process memory; bytes, decompression, output and wall time have separate budgets. */
export async function runDocumentParserWorker(bytes: Buffer, file: {fileName: string; mimeType?: string}, request: {pageStart?: number; pageLimit?: number; byteLength: number},
  signal?: AbortSignal, options: {timeoutMs?: number} = {}): Promise<Omit<DocumentContentText, "file">> {
  signal?.throwIfAborted();
  if (active >= 2) return documentContentDenied("Document parser capacity is busy.", 503);
  if (bytes.length > 16 * 1024 * 1024) return documentContentDenied("Document input exceeds the parser budget.", 413);
  active++;
  try {
    const sourceMode = import.meta.url.endsWith(".ts"), moduleUrl = new URL(`./document_content_structured.${sourceMode ? "ts" : "js"}`, import.meta.url).href;
    const worker = new Worker(workerSource, {eval: true, execArgv: [], resourceLimits: {maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16, stackSizeMb: 4},
      workerData: {sourceMode, moduleUrl, parentUrl: import.meta.url, ...(sourceMode ? {tsxUrl: import.meta.resolve("tsx/esm/api")} : {}), bytes, file, selection: request}});
    return await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error?: unknown, value?: Omit<DocumentContentText, "file">) => {
        if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener("abort", abort);
        void worker.terminate().then(() => {if (error) reject(error); else resolve(value!);}, reject);
      };
      const fail = (status: number) => {try {documentContentDenied(status === 422
        ? "Document representation is unsupported or unreadable by the current bounded provider; a dedicated content/OCR provider is required."
        : "Document parser rejected input, exceeded its budget or was stopped.", status);} catch (error) {finish(error);}};
      const abort = () => finish(signal?.reason ?? new Error("Document parsing aborted"));
      const timer = setTimeout(() => fail(503), Math.max(1, Math.min(10000, options.timeoutMs ?? 10000)));
      signal?.addEventListener("abort", abort, {once: true}); if (signal?.aborted) return abort();
      worker.once("message", raw => {const result = message.safeParse(raw); if (!result.success) return fail(502);
        if (!result.data.ok) return fail(result.data.status); finish(undefined, result.data.value);});
      worker.once("error", () => fail(413)); worker.once("exit", () => {if (!settled) fail(503);});
    });
  } finally {active--;}
}
