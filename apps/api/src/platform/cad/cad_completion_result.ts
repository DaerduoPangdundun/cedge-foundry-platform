import {createHash} from "node:crypto";
import {TextDecoder} from "node:util";
import type {CadJobSummary, CadTaskResultWindow} from "./cad_contract.js";
import {cadJobRef} from "./cad_contract.js";
import {CadError, cadDigest} from "./cad_source.js";
import {CAD_PUBLIC_TABLES} from "./cad_read.js";
import {cadJobResultLimit} from './cad_job_model.js';
import {CAD_TAKEOFF_KIND,CAD_TAKEOFF_MEDIA_TYPE,type CadTakeoffFinal} from './cad_takeoff_delivery_contract.js';

export const CAD_COMPLETION_WINDOW_BYTES = 192 * 1024;
const RESULT_OPERATION = "platform.cad.jobs.result.v1";
const denied = (): never => {throw new CadError("cad_result_invalid", "CAD completion does not match its verified native artifact.", 409);};
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const exact = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every(key => keys.includes(key));
function shallowEnough(value: unknown) {
  const pending = [{value, depth: 0}]; let nodes = 0;
  while (pending.length) {
    const item = pending.pop()!; if (++nodes > 15_000 || item.depth > 30) return false;
    if (item.value && typeof item.value === "object") for (const child of Object.values(item.value)) {
      if (nodes + pending.length >= 15_000) return false;
      pending.push({value: child, depth: item.depth + 1});
    }
  }
  return true;
}
function evidence(value: unknown, source: CadJobSummary["source"]) {
  if (!record(value) || !exact(value, ["kind","source","table","snapshotId","fields","records","candidateOnly","quantityEligible","complete"])
    || value.kind !== "cad_job_evidence" || !record(value.source) || cadDigest(value.source) !== cadDigest(source)
    || typeof value.table !== "string" || !CAD_PUBLIC_TABLES.has(value.table)
    || typeof value.snapshotId !== "string" || !/^[A-Za-z0-9_.:-]{1,512}$/u.test(value.snapshotId)
    || value.candidateOnly !== true || value.quantityEligible !== false || typeof value.complete !== "boolean"
    || !Array.isArray(value.fields) || value.fields.length > 256 || !Array.isArray(value.records) || value.records.length > 10_000) return denied();
  const names = new Set<string>();
  for (const field of value.fields) {
    if (!record(field) || !exact(field, ["name","type"]) || typeof field.name !== "string" || !field.name || field.name.length > 256
      || typeof field.type !== "string" || !field.type || field.type.length > 256 || names.has(field.name)) return denied();
    names.add(field.name);
  }
  for (const row of value.records) if (!record(row) || Object.entries(row).some(([key, item]) => !names.has(key) || typeof item !== "string" || Buffer.byteLength(item) > 32768)) return denied();
  return value;
}
/** Only called with the owning service's full-EOF/SHA-verified window; this is not an authorization or blob-reading port. */
export function projectCadTaskCompletion(build: CadJobSummary, window?: CadTaskResultWindow, takeoff?:CadTakeoffFinal) {
  if (!["completed","failed","interrupted"].includes(build.status)) return denied();
  const outcome = build.status === "completed" ? "succeeded" as const : build.status === "interrupted" ? "interrupted" as const : "failed" as const;
  const base = {phase: "completed" as const, outcome, job: cadJobRef(build), action: build.action, source: structuredClone(build.source),
    candidateOnly: true as const, quantityEligible: false as const, engineStopConfirmed: build.engineStopConfirmed,
    ...(build.failure ? {failure: {...build.failure}} : {})};
  if (build.status !== "completed") {if (window||takeoff) return denied(); return base;}
  const artifact = build.result;
  if(takeoff){
    const file=takeoff.workbook;
    if(window||!build.engineStopConfirmed||!['quantity_export','table_snapshot'].includes(build.action)||
      takeoff.kind!==CAD_TAKEOFF_KIND||file.mediaType!==CAD_TAKEOFF_MEDIA_TYPE||artifact?.sha256!==file.sha256||
      artifact.sizeBytes!==file.sizeBytes||artifact.mediaType!==file.mediaType)return denied();
    return {...base,result:takeoff};
  }
  if (build.action === 'quantity_export' || !artifact || !window || !build.engineStopConfirmed || window.action !== build.action || cadDigest(window.source) !== cadDigest(build.source)
    || window.job.provider !== "platform.cad.v1" || window.job.jobId !== build.jobId || window.job.attempt !== build.attempt
    || window.job.createdAt !== build.createdAt || window.job.updatedAt !== build.updatedAt || window.job.status !== "completed"
    || cadDigest(window.artifact) !== cadDigest(artifact) || window.encoding !== "base64"
    || !/^[a-f0-9]{64}$/u.test(artifact.sha256) || !["application/json","application/gzip"].includes(artifact.mediaType)
    || !Number.isSafeInteger(artifact.sizeBytes) || artifact.sizeBytes < 1 || artifact.sizeBytes > cadJobResultLimit(build.action)
    || window.totalBytes !== artifact.sizeBytes || !Number.isSafeInteger(window.offset) || window.offset < 0 || window.offset > window.totalBytes
    || !Number.isSafeInteger(window.returnedBytes) || window.returnedBytes < 0 || window.returnedBytes > CAD_COMPLETION_WINDOW_BYTES
    || window.offset + window.returnedBytes > window.totalBytes || typeof window.content !== "string" || window.content.length > 262144) return denied();
  const bytes = Buffer.from(window.content, "base64"), eof = window.offset + window.returnedBytes === window.totalBytes;
  const nextOffset = eof ? null : window.offset + window.returnedBytes;
  if (bytes.length !== window.returnedBytes || bytes.toString("base64") !== window.content || window.eof !== eof || window.nextOffset !== nextOffset
    || !eof && !window.returnedBytes) return denied();
  if (window.offset === 0 && eof && createHash("sha256").update(bytes).digest("hex") !== artifact.sha256) return denied();
  if (artifact.mediaType === "application/json" && window.offset === 0 && eof && window.totalBytes <= CAD_COMPLETION_WINDOW_BYTES) {
    let parsed: unknown;
    try {parsed = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes));} catch {return denied();}
    if (shallowEnough(parsed)) return {...base, result: {kind: "json" as const, mediaType: "application/json" as const,
      sha256: artifact.sha256, totalBytes: window.totalBytes, value: evidence(parsed, build.source)}};
  }
  // EOF describes only artifact bytes. Gzip is not decompressed and no full-drawing coverage is inferred.
  return {...base, result: {kind: "byte_window" as const, mediaType: artifact.mediaType, encoding: "base64" as const,
    sha256: artifact.sha256, offset: window.offset, returnedBytes: window.returnedBytes, totalBytes: window.totalBytes,
    content: window.content, eof, nextOffset, continuation: nextOffset === null ? null : {
      operation: RESULT_OPERATION, arguments: {jobId: build.jobId, offset: nextOffset, length: CAD_COMPLETION_WINDOW_BYTES}}}};
}
