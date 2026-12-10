import {createHash} from "node:crypto";
import type {MachineryRetainedHistoryRequest, MachineryRetainedHistoryResponse, MachineryRetainedHistoryRow} from "#shared/machinery";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformProjectResourceFileTransactionRecord} from "#shared/projects";
import type {PlatformOntologyService} from "../core/runtime/platform_runtime_services.js";
import type {PlatformProjectAccessOptions, PlatformProjectService} from "../platform/projects/platform_project_contract.js";
import {parseOntologyProjectDatasetDataSourceId} from "../ontology/registry/platform_ontology_dataset_sources.js";
import {objectHistoryAccessGate} from "../platform/objects/access/platform_object_history_access.js";
import {readCurrentObjectDatasetEvidence} from "../platform/objects/evidence/platform_object_dataset_evidence.js";
import {ontologyObjectRow} from "../platform/objects/sources/platform_project_dataset_objects.js";
import {projectObjectEditDigest} from "../platform/projects/model/platform_project_object_edit_journal.js";
import {readHistoryCsv} from "./machinery_history_csv.js";

type HistoryProjects = Pick<PlatformProjectService, "getResource" | "listResourceFileTransactions" | "listResourceFiles" | "readResourceFileAtTransaction">;
type HistoryContext = {projectId: string; projectAccess: PlatformProjectAccessOptions; objectAccess: PlatformObjectSetAccessRequest};
const MAX_TRANSACTIONS = 500, MAX_BYTES = 32 * 1024 * 1024, MAX_ROWS = 100_000;
function fail(message: string, status = 422): never {throw Object.assign(new Error(message), {status});}

/**
 * Reads only immutable native snapshots under current project and Object permissions.
 * A first observation is a baseline, never a fabricated creation. No duration is inferred:
 * retained file history has no proof of ledger completeness or of the business event time.
 */
export async function readMachineryRetainedHistory(
  dependencies: {projects: HistoryProjects; ontology: Pick<PlatformOntologyService, "registry">},
  context: HistoryContext,
  request: MachineryRetainedHistoryRequest
): Promise<MachineryRetainedHistoryResponse> {
  const {projects} = dependencies;
  const {projectId, projectAccess, objectAccess} = context;
  if (!projectId || !projectAccess.actor || !projectAccess.organizationId || !projectAccess.spaceId
    || objectAccess.projectId !== projectId || objectAccess.organizationId !== projectAccess.organizationId
    || objectAccess.spaceId !== projectAccess.spaceId || objectAccess.principal?.id !== projectAccess.actor)
    fail("Retained history requires one verified project, tenant and principal.", 403);
  if (!projects.getResource || !projects.listResourceFileTransactions || !projects.readResourceFileAtTransaction)
    fail("Native Dataset transaction history is unavailable.", 503);
  const definition = () => dependencies.ontology.registry({scope:"project", projectId, ...projectAccess}).objectTypes
    .find(item => item.id === request.processObjectTypeId);
  const object = definition(), definitionDigest = projectObjectEditDigest(object ?? null);
  const state = object?.properties.find(item => item.id === request.statePropertyId);
  const identity = object?.properties.find(item => item.id === object.primaryKey);
  if (!object || !state || !identity) fail("Published process Object, identity and state properties are required.");
  if (!["string", "enum"].includes(state.type)) fail("Retained state history requires a string or enum property.");
  if (object.dataSources.length !== 1) fail("Retained history requires one unambiguous native Dataset source.");
  const binding = parseOntologyProjectDatasetDataSourceId(object.dataSources[0]!);
  if (!binding || binding.projectId !== projectId) fail("The published source must be a native Dataset in this project.");
  const resource = (await projects.getResource(projectId, binding.resourceId, projectAccess)).resource;
  if (resource.projectId !== projectId || resource.resourceId !== binding.resourceId
    || resource.resourceType !== "dataset" || resource.status !== "active") fail("An active native Dataset is required.");
  const resourceRevision = resource.updatedAt;
  const transactions = await historyTransactions(projects, context, binding.resourceId);
  const currentEvidence = await readCurrentObjectDatasetEvidence({projects, object, access:projectAccess, projectId,
    requiredPropertyIds:[identity.id,state.id]});
  if (currentEvidence.resourceUpdatedAt !== resourceRevision) fail("Dataset changed before history inspection; retry the read.",409);
  let previous: Map<string, string> | undefined, previousTransactionId: string | null = null;
  let previouslyDenied = new Set<string>();
  const rows: MachineryRetainedHistoryRow[] = [];
  let totalBytes = 0, totalRows = 0, accessFiltered = false;
  const primaryColumn = identity.sourceField ?? identity.id, stateColumn = state.sourceField ?? state.id;
  // Resource access above is the authority for this narrowly scoped datasource proof.
  const access = {...objectAccess, datasourceAccess:{source:"project_acl" as const, dataSourceIds:[binding.dataSourceId]}};
  const visible = objectHistoryAccessGate({object,currentRecords:currentEvidence.records,dataSourceId:binding.dataSourceId,
    requiredPropertyIds:[identity.id,state.id],access});
  for (const transaction of transactions) {
    const files = await projects.listResourceFiles(projectId, binding.resourceId, {
      ...projectAccess, limit:100, endTransactionId:transaction.transactionId
    });
    if (files.page.nextCursor || files.items.length !== 1 || !files.items[0]!.fileName.toLowerCase().endsWith(".csv"))
      fail("Retained history currently requires exactly one CSV file in every snapshot.");
    const file = files.items[0]!;
    if (!Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 0 || totalBytes + file.sizeBytes > MAX_BYTES)
      fail("Retained history exceeds the bounded evidence read size; no partial export was produced.");
    const historical = await projects.readResourceFileAtTransaction(projectId, binding.resourceId, transaction.transactionId, file.fileId, projectAccess);
    if (historical.file.sha256 !== file.sha256 || historical.content.length !== file.sizeBytes
      || createHash("sha256").update(historical.content).digest("hex") !== file.sha256)
      fail("Historical file integrity differs from its pinned transaction manifest.", 409);
    totalBytes += historical.content.length;
    const snapshot = readHistoryCsv(historical.content, [primaryColumn, stateColumn]);
    totalRows += snapshot.length;
    if (totalRows > MAX_ROWS) fail("Retained history exceeds the bounded row budget; no partial export was produced.");
    const current = new Map<string, string>(), ids = new Set<string>(), deniedIds = new Set<string>();
    for (const raw of snapshot) {
      const id = raw[primaryColumn], value = raw[stateColumn];
      if (!id?.trim() || typeof value !== "string" || !value.trim()) fail("A historical snapshot is missing identity or state values.");
      if (ids.has(id)) fail("Duplicate historical Object identity; no ambiguous transitions were exported.");
      ids.add(id);
      const properties = ontologyObjectRow(raw, object);
      if (!visible(id,properties)) {
        deniedIds.add(id); accessFiltered = true; continue;
      }
      current.set(id, value);
    }
    // Never bridge a hidden interval or infer disappearance from a policy exclusion.
    for (const id of deniedIds) previous?.delete(id);
    const append = (processId: string, kind: MachineryRetainedHistoryRow["kind"], oldState: string | null, newState: string | null) => {
      rows.push({evidenceId:createHash("sha256").update(JSON.stringify([projectAccess.organizationId, projectAccess.spaceId,
        projectId, binding.resourceId, object.id, state.id, transaction.transactionId, processId, kind])).digest("hex"),
        processId, kind, oldState, newState, observedAt:transaction.committedAt,
        transactionId:transaction.transactionId, previousTransactionId:kind === "baseline" ? null : previousTransactionId});
    };
    for (const [id, value] of current) {
      const before = previous?.get(id);
      if (!previous || previouslyDenied.has(id)) append(id, "baseline", null, value);
      else if (before === undefined) append(id, "appeared", null, value);
      else if (before !== value) append(id, "changed", before, value);
    }
    if (previous) for (const [id, value] of previous) if (!ids.has(id)) append(id, "disappeared", value, null);
    previous = current;
    previouslyDenied = deniedIds;
    previousTransactionId = transaction.transactionId;
  }
  const latest = (await projects.getResource(projectId, binding.resourceId, projectAccess)).resource;
  await currentEvidence.assertUnchanged();
  if (latest.updatedAt !== resourceRevision) fail("Dataset changed during history inspection; retry the read.", 409);
  if (projectObjectEditDigest(definition() ?? null) !== definitionDigest) fail("Object policy changed during history inspection; retry the read.",409);
  const check = await historyTransactions(projects, context, binding.resourceId);
  if (JSON.stringify(check) !== JSON.stringify(transactions)) fail("Retained transactions changed during inspection; retry the read.", 409);
  return {ok:true, kind:"machinery_retained_history", projectId, processObjectTypeId:object.id, statePropertyId:state.id,
    datasetResourceId:binding.resourceId, generatedAt:new Date().toISOString(),
    coverage:{source:"retained_dataset_snapshots", completeProcessHistory:false, transactionCount:transactions.length,
      from:transactions[0]?.committedAt ?? null, through:transactions.at(-1)?.committedAt ?? null, accessFiltered}, rows};
}

async function historyTransactions(projects: HistoryProjects, context: HistoryContext, resourceId: string) {
  const items: PlatformProjectResourceFileTransactionRecord[] = [], cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await projects.listResourceFileTransactions!(context.projectId, resourceId, {...context.projectAccess, limit:100, ...(cursor ? {cursor} : {})});
    for (const transaction of page.items) {
      if (transaction.projectId !== context.projectId || transaction.resourceId !== resourceId) fail("Historical transaction scope mismatch.", 403);
      if (transaction.status !== "committed" || transaction.transactionType !== "SNAPSHOT") fail("Only committed native snapshot transactions can be inspected by this source.");
      if (!Number.isFinite(Date.parse(transaction.committedAt))) fail("Historical transaction timestamp is invalid.");
      items.push(transaction);
    }
    if (items.length > MAX_TRANSACTIONS) fail("Retained history exceeds the transaction budget; no truncated result was produced.");
    cursor = page.page.nextCursor ?? undefined;
    if (cursor && cursors.has(cursor)) fail("Historical transaction pagination did not advance.");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  items.sort((a,b) => Date.parse(a.committedAt) - Date.parse(b.committedAt));
  if (new Set(items.map(item => item.transactionId)).size !== items.length) fail("Historical transaction identities are duplicated.");
  for (let i = 1; i < items.length; i++) if (Date.parse(items[i]!.committedAt) === Date.parse(items[i-1]!.committedAt))
    fail("Historical commits share a timestamp without a proven order; no transition order was invented.");
  return items;
}
