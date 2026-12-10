import type {MachineryObjectEditHistoryRequest, MachineryObjectEditHistoryResponse, MachineryObjectEditHistoryRow, MachineryObjectStateInterval} from "#shared/machinery";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {OntologyObjectTypeDefinition} from "#shared/ontology";
import type {PlatformOntologyService} from "../core/runtime/platform_runtime_services.js";
import type {PlatformProjectAccessOptions, PlatformProjectService} from "../platform/projects/platform_project_contract.js";
import {projectObjectEditDigest, type ProjectObjectEditJournalEntry} from "../platform/projects/model/platform_project_object_edit_journal.js";
import {parseOntologyProjectDatasetDataSourceId} from "../ontology/registry/platform_ontology_dataset_sources.js";
import {objectHistoryAccessGate} from "../platform/objects/access/platform_object_history_access.js";
import {readCurrentObjectDatasetEvidence} from "../platform/objects/evidence/platform_object_dataset_evidence.js";
import {projectMachineryObjectEdits} from "./machinery_object_edit_projection.js";

type Projects = Pick<PlatformProjectService,"getResource" | "listResourceFiles" | "listResourceObjectEditCommits" | "readResourceFileAtTransaction">;
type Dependencies = {projects:Projects;ontology:Pick<PlatformOntologyService,"registry">};
type Context = {projectId:string;projectAccess:PlatformProjectAccessOptions;objectAccess:PlatformObjectSetAccessRequest};
function fail(message:string,status = 422):never {throw Object.assign(new Error(message),{status});}

/** Exposes only authorized state transitions, never raw contact-property snapshots. */
export async function readMachineryObjectEditHistory(dependencies:Dependencies,
  context:Context,
  request:MachineryObjectEditHistoryRequest):Promise<MachineryObjectEditHistoryResponse> {
  return (await inspectMachineryObjectEditEvidence(dependencies,context,request)).history;
}

/** Internal callers may retain this verifier across a dependent Object query.
 * It must pass again before returning query results; HTTP responses omit it. */
export async function inspectMachineryObjectEditEvidence(dependencies:Dependencies,context:Context,
  request:MachineryObjectEditHistoryRequest):Promise<{
    history:MachineryObjectEditHistoryResponse;
    /** Only these whole-Object rows may authorize an unchanged materialized Log:
     * partial projections can differ in path/duration/completeness from its data. */
    fullyAuthorizedIntervals:MachineryObjectStateInterval[];
    currentSource: { objectType: OntologyObjectTypeDefinition; dataSourceId: string;
      records: Record<string, Record<string, unknown>> };
    assertUnchanged:()=>Promise<void>;
  }> {
  const {projects,ontology} = dependencies, {projectId,projectAccess,objectAccess} = context;
  if (!projectId || !projectAccess.actor || !projectAccess.organizationId || !projectAccess.spaceId
    || objectAccess.projectId !== projectId || objectAccess.organizationId !== projectAccess.organizationId
    || objectAccess.spaceId !== projectAccess.spaceId || objectAccess.principal?.id !== projectAccess.actor)
    fail("Object edit history requires one verified project, tenant and principal.",403);
  if (!projects.getResource || !projects.listResourceObjectEditCommits) fail("Native Object edit journal is unavailable.",503);
  const definition = () => ontology.registry({scope:"project",projectId,...projectAccess}).objectTypes.find(item => item.id === request.processObjectTypeId);
  const object = definition();
  const definitionDigest = projectObjectEditDigest(object ?? null);
  const state = object?.properties.find(item => item.id === request.statePropertyId);
  const identity = object?.properties.find(item => item.id === object.primaryKey);
  if (!object || !state || !identity || !["string","enum"].includes(state.type)) fail("Published Object identity and string or enum state are required.");
  if (!object.sourceBlueprint?.userEditPolicy?.historyEnabled) fail("Object edit history is not enabled in the published project definition.");
  if (object.dataSources.length !== 1) fail("Object edit history requires one unambiguous native Dataset source.");
  const binding = parseOntologyProjectDatasetDataSourceId(object.dataSources[0]!);
  if (!binding || binding.projectId !== projectId) fail("Object edit history requires a native Dataset in this project.");
  const resource = (await projects.getResource(projectId,binding.resourceId,projectAccess)).resource;
  if (resource.projectId !== projectId || resource.resourceId !== binding.resourceId || resource.resourceType !== "dataset" || resource.status !== "active")
    fail("An active native Dataset is required.");
  const head = async () => {
    const response = await projects.listResourceFiles(projectId,binding.resourceId,{...projectAccess,limit:1});
    const transactionId = response.kernel?.activeView?.transactionId;
    if (!transactionId) fail("A confirmed native Dataset head is required.");
    return transactionId;
  };
  const initialHead = await head();
  const current = await readCurrentObjectDatasetEvidence({projects, object, access:projectAccess, projectId,
    requiredPropertyIds:[identity.id,state.id]});
  if (current.transactionId !== initialHead || current.resourceUpdatedAt !== resource.updatedAt)
    fail("Object source changed before history inspection; retry the read.",409);
  const visible = objectHistoryAccessGate({object,currentRecords:current.records,dataSourceId:binding.dataSourceId,
    requiredPropertyIds:[identity.id,state.id],access:{...objectAccess,datasourceAccess:{source:"project_acl",dataSourceIds:[binding.dataSourceId]}}});
  const entries:ProjectObjectEditJournalEntry[] = [];
  let sequence = 0, bytes = 0;
  for (;;) {
    const page = await projects.listResourceObjectEditCommits(projectId,binding.resourceId,{...projectAccess,afterSequence:sequence});
    if (!page.length) break;
    for (const entry of page) {
      if (!Number.isSafeInteger(entry.sequence) || entry.sequence <= sequence) fail("Object edit journal pagination did not advance.");
      sequence = entry.sequence;
      if (entry.commit.projectId !== projectId || entry.commit.datasetResourceId !== binding.resourceId) fail("Object edit journal scope mismatch.",403);
      entries.push(entry); bytes += Buffer.byteLength(JSON.stringify(entry));
      if (entries.length > 500 || bytes > 32 * 1024 * 1024) fail("Object edit history exceeds the bounded evidence budget; no partial export was produced.");
    }
  }
  const rows:MachineryObjectEditHistoryRow[] = [];
  const deniedProcesses = new Set<string>();
  let gapCount = 0, accessFiltered = false, previous:string | undefined;
  for (const {sequence,commit} of entries) {
    if (previous !== undefined && commit.previousTransactionId !== previous) gapCount++;
    previous = commit.transactionId;
    if (!commit.historyEnabled || commit.storedProperties !== "all" || commit.objectTypeId !== object.id) {gapCount++; continue;}
    if (new Set(commit.changes.map(change => change.objectId)).size !== commit.changes.length) fail("Duplicate Object identities in one journal commit.");
    for (const change of commit.changes) {
      if (!visible(change.objectId,change.before) || !visible(change.objectId,change.after)) {
        accessFiltered = true; deniedProcesses.add(change.objectId); continue;
      }
      const value = (properties:Record<string,unknown> | null) => {
        if (properties === null) return null;
        if (String(properties[identity.id] ?? "") !== change.objectId || typeof properties[state.id] !== "string" || !String(properties[state.id]).trim())
          fail("Object journal lacks the currently published identity or state evidence.");
        return properties[state.id] as string;
      };
      const oldState = value(change.before), newState = value(change.after);
      if (oldState === newState) continue;
      rows.push({evidenceId:projectObjectEditDigest([projectAccess.organizationId,projectAccess.spaceId,projectId,binding.resourceId,
        object.id,state.id,commit.transactionId,change.objectId]),processId:change.objectId,
        kind:change.before === null ? "created" : change.after === null ? "deleted" : "changed",oldState,newState,
        committedAt:commit.committedAt,transactionId:commit.transactionId,previousTransactionId:commit.previousTransactionId,
        sequence,actor:commit.actor,actionTypeId:commit.actionTypeId,actionTypeVersion:commit.actionTypeVersion});
    }
  }
  if (initialHead !== (entries.at(-1)?.commit.transactionId ?? null)) gapCount++;
  const stateProjection=projectMachineryObjectEdits({projectId,datasetResourceId:binding.resourceId,objectTypeId:object.id,
    identityPropertyId:identity.id,statePropertyId:state.id,headTransactionId:initialHead,entries,
    authorizeChange:change=>visible(change.objectId,change.before)&&visible(change.objectId,change.after)});
  const assertUnchanged = async () => {
    const latest = (await projects.getResource!(projectId,binding.resourceId,projectAccess)).resource;
    await current.assertUnchanged();
    const appended = await projects.listResourceObjectEditCommits!(projectId,binding.resourceId,{...projectAccess,afterSequence:sequence});
    if (latest.updatedAt !== resource.updatedAt || await head() !== initialHead || appended.length
      || projectObjectEditDigest(definition() ?? null) !== definitionDigest) fail("Object history changed during inspection; retry the read.",409);
  };
  await assertUnchanged();
  return {assertUnchanged,fullyAuthorizedIntervals:stateProjection.rows.filter(row=>!deniedProcesses.has(row.processId)),
    currentSource: { objectType: object, dataSourceId: binding.dataSourceId,
      records: Object.fromEntries([...current.records].filter(([id, record]) => visible(id, record.properties))
        .map(([id, record]) => [id, record.properties])) },
    history:{ok:true,kind:"machinery_object_edit_history",projectId,processObjectTypeId:object.id,statePropertyId:state.id,
    datasetResourceId:binding.resourceId,generatedAt:new Date().toISOString(),
    coverage:{source:"governed_object_edits",completeProcessHistory:false,transactionCount:entries.length,
      from:entries[0]?.commit.committedAt ?? null,through:entries.at(-1)?.commit.committedAt ?? null,
      accessFiltered,gapCount,initialHistoryUnknown:true},rows,stateProjection}};
}
