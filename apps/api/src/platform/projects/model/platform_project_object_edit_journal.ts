import {createHash} from "node:crypto";
import type {ActionCreatedObjectReference} from "#shared/actions";
import type {PlatformPersistenceService, PlatformPersistenceWriteOperation} from "../../../core/persistence/platform_persistence_service.js";

export interface ProjectObjectEditChange {
  objectId:string;
  before:Record<string, unknown> | null;
  after:Record<string, unknown> | null;
}
export interface ProjectObjectEditWrite {
  idempotencyKey:string;
  requestDigest:string;
  objectTypeId:string;
  actionTypeId:string;
  actionTypeVersion:string;
  historyEnabled:boolean;
  storedProperties:"all" | "changed";
  changes:ProjectObjectEditChange[];
  createdObjects:ActionCreatedObjectReference[];
  rowCount:number;
  metadataPatch:Record<string, unknown>;
}
export interface ProjectObjectEditCommit extends Omit<ProjectObjectEditWrite, "metadataPatch"> {
  version:1;
  projectId:string;
  datasetResourceId:string;
  actor:string;
  transactionId:string;
  previousTransactionId:string | null;
  committedAt:string;
}
export interface ProjectObjectEditJournalScope {
  namespace:string;
  organizationId:string;
  spaceId:string;
  projectId:string;
  resourceId:string;
}
export interface ProjectObjectEditJournalEntry {
  sequence:number;
  commit:ProjectObjectEditCommit;
}

/** Internal raw reader. Public adapters must additionally apply current Object/property authorization. */
export async function listProjectObjectEditCommits(persistence:PlatformPersistenceService, scope:ProjectObjectEditJournalScope,
  afterSequence = 0):Promise<ProjectObjectEditJournalEntry[]> {
  if (!persistence.listTransactions) throw new Error("Durable Object edit transaction reads are unavailable");
  if (!Number.isSafeInteger(afterSequence) || afterSequence < 0) throw new Error("Invalid Object journal sequence");
  const rows = await persistence.listTransactions<ProjectObjectEditCommit>({...projectObjectEditJournalQuery(scope),afterSeq:afterSequence,limit:100});
  let previous = afterSequence;
  return rows.map(row => {
    const body = row.payload, sequence = row.transactionSeq;
    if (!Number.isSafeInteger(sequence) || sequence! <= previous || row.organizationId !== scope.organizationId || row.spaceId !== scope.spaceId
      || body.version !== 1 || body.projectId !== scope.projectId || body.datasetResourceId !== scope.resourceId
      || body.transactionId !== row.transactionId || body.transactionId !== projectObjectEditTransactionId(scope,body.idempotencyKey)
      || body.objectTypeId !== row.subjectId || body.actor !== row.createdBy || body.committedAt !== row.createdAt
      || !Number.isFinite(Date.parse(body.committedAt))) throw new Error("Object journal order or commit evidence mismatch");
    previous = sequence!;
    return {sequence:sequence!,commit:body};
  });
}

const preparedWrites = new WeakSet<object>();
/** Internal capability. A JSON request cannot supply trusted journal evidence. */
export function prepareProjectObjectEditWrite(input:ProjectObjectEditWrite): ProjectObjectEditWrite {
  const result = structuredClone(input);
  for (const value of [result.idempotencyKey, result.requestDigest, result.objectTypeId, result.actionTypeId, result.actionTypeVersion])
    if (!value?.trim()) throw new Error("Object edit commit identity is required");
  if (!/^[a-f0-9]{64}$/.test(result.requestDigest) || !Number.isSafeInteger(result.rowCount) || result.rowCount < 0)
    throw new Error("Invalid Object edit commit digest or row count");
  if (!result.historyEnabled && result.changes.length) throw new Error("Object history is not enabled in the published project definition");
  if (new Set(result.changes.map(change => change.objectId)).size !== result.changes.length)
    throw new Error("An Object commit cannot contain duplicate object identities");
  freeze(result);
  preparedWrites.add(result);
  return result;
}
function freeze(value:unknown):void {
  if (!value || typeof value !== "object") return;
  Object.values(value).forEach(freeze);
  Object.freeze(value);
}
export function requirePreparedProjectObjectEditWrite(input:ProjectObjectEditWrite):void {
  if (!preparedWrites.has(input)) throw new Error("Object edit evidence must be prepared by the governed executor");
}
export function projectObjectEditDigest(input:unknown):string {
  function canonical(value:unknown):string {
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    if (value && typeof value === "object") return `{${Object.entries(value).filter(([,v]) => v !== undefined)
      .sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([k,v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
    return JSON.stringify(value);
  }
  return createHash("sha256").update(canonical(input)).digest("hex");
}
export function projectObjectEditTransactionId(scope:ProjectObjectEditJournalScope, idempotencyKey:string):string {
  if (Object.values(scope).some(value => !value?.trim()) || !idempotencyKey.trim()) throw new Error("Explicit Object journal scope is required");
  return `object-edit-${projectObjectEditDigest([scope.organizationId,scope.spaceId,scope.projectId,scope.resourceId,idempotencyKey])}`;
}
export function projectObjectEditJournalQuery(scope:ProjectObjectEditJournalScope) {
  return {namespace:scope.namespace, organizationId:scope.organizationId, spaceId:scope.spaceId,
    area:"object-edits", stream:`dataset:${encodeURIComponent(scope.projectId)}:${encodeURIComponent(scope.resourceId)}`};
}
export async function readProjectObjectEditCommit(persistence:PlatformPersistenceService, scope:ProjectObjectEditJournalScope,
  idempotencyKey:string):Promise<ProjectObjectEditCommit | null> {
  if (!persistence.listTransactions) throw new Error("Durable Object edit transaction reads are unavailable");
  const transactionId = projectObjectEditTransactionId(scope, idempotencyKey);
  const rows = await persistence.listTransactions<ProjectObjectEditCommit>({...projectObjectEditJournalQuery(scope),transactionId,limit:2});
  if (!rows.length) return null;
  const row = rows[0]!, body = row.payload;
  if (rows.length !== 1 || row.organizationId !== scope.organizationId || row.spaceId !== scope.spaceId
    || row.transactionId !== transactionId || body.version !== 1 || body.projectId !== scope.projectId
    || body.datasetResourceId !== scope.resourceId || body.idempotencyKey !== idempotencyKey || body.transactionId !== transactionId
    || body.actor !== row.createdBy || body.committedAt !== row.createdAt) throw new Error("Object edit journal scope or commit evidence mismatch");
  return body;
}
export function projectObjectEditJournalOperation(scope:ProjectObjectEditJournalScope, prepared:ProjectObjectEditWrite,
  actor:string, committedAt:string, previousTransactionId:string | null):PlatformPersistenceWriteOperation {
  requirePreparedProjectObjectEditWrite(prepared);
  const {metadataPatch:_, ...evidence} = prepared;
  const transactionId = projectObjectEditTransactionId(scope, prepared.idempotencyKey);
  const payload:ProjectObjectEditCommit = {...evidence, version:1, projectId:scope.projectId, datasetResourceId:scope.resourceId,
    actor, transactionId, previousTransactionId, committedAt};
  return {kind:"transaction.append",transaction:{...projectObjectEditJournalQuery(scope),transactionId,
    transactionType:"UPDATE",subjectId:prepared.objectTypeId,payload,createdAt:committedAt,createdBy:actor}};
}
