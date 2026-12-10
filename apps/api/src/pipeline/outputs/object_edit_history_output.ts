import type {PipelineDeploymentArtifact,PipelineLocalOutputRecord,PipelinePreviewColumn} from "#shared/pipeline";
import type {PlatformOntologyService} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformProjectService,PlatformProjectAccessOptions} from "../../platform/projects/platform_project_contract.js";
import {parseOntologyProjectDatasetDataSourceId} from "../../ontology/registry/platform_ontology_dataset_sources.js";
import {projectObjectEditDigest,type ProjectObjectEditJournalEntry} from "../../platform/projects/model/platform_project_object_edit_journal.js";
import {projectMachineryObjectEdits} from "../../machinery/machinery_object_edit_projection.js";

type Projects=Pick<PlatformProjectService,"getResource"|"listResourceFiles"|"listResourceObjectEditCommits">;
function fail(message:string,status=422):never{throw Object.assign(new Error(message),{status});}

export function validateObjectEditHistoryOutputColumns(columns:PipelinePreviewColumn[]):void {
  const required=["logId","processId","oldState","newState","timestamp","isLatest","durationMillis","path",
    "actionTypeRid","owningRid","sourceTransactionId","sourceSequence","sourceActor","historyComplete","historySegmentId"] as const;
  if(new Set(columns.map(column=>column.key)).size!==columns.length||columns.length!==required.length
    ||required.some(key=>!columns.some(column=>column.key===key)))fail("Object history Process Log requires the canonical state, interval and coverage columns");
  const types:Record<string,string[]>={timestamp:["timestamp","datetime"],isLatest:["boolean","bool"],historyComplete:["boolean","bool"],
    durationMillis:["long","integer"],sourceSequence:["long","integer"]};
  if(columns.some(column=>!(types[column.key]??["string"]).includes(column.type?.toLowerCase())))fail("Object history Process Log column types differ from the canonical contract");
}

export function validateObjectEditHistoryArtifact(artifact:PipelineDeploymentArtifact):void {
  if(!artifact.objectEditHistoryCoverage)return;
  validateObjectEditHistoryOutputColumns(artifact.columns);
  if(artifact.ontologyOutput&&artifact.ontologyOutput.security===undefined)
    fail("Object history Ontology outputs require an explicit project-owned Object security policy");
  if(artifact.outputContract?.schemaMode==="configured")
    fail("Object history coverage and interval fields cannot be remapped by an output schema");
  if(artifact.outputContract&&artifact.outputContract.writeMode!=="default")
    fail("Object history intervals require full snapshot builds so previous latest flags and coverage are replaced");
  if(artifact.ontologyOutput?.fields?.length&&!artifact.ontologyOutput.fields.some(field=>field.columnKey==="historyComplete"))
    fail("Object history Ontology outputs must publish their historyComplete property");
}

/** Pipeline Dataset input authorization applies here. Published output access is
 * governed separately; this internal materializer is never a public Object read route. */
export async function materializeObjectEditHistoryOutput(input:{
  projectId:string;sourceResourceId:string;output:PipelineLocalOutputRecord;access:PlatformProjectAccessOptions;
  projects:Projects;ontology:Pick<PlatformOntologyService,"registry">;
}):Promise<{rows:string[][];sourceIds:string[];diagnostics:string[];objectEditHistoryCoverage:NonNullable<PipelineDeploymentArtifact["objectEditHistoryCoverage"]>}> {
  const {projectId,sourceResourceId,output,access,projects,ontology}=input;
  const contract=output.processLogOutput;
  if(contract?.kind!=="object_edit_history")fail("A native Object edit-history source contract is required");
  if(!projectId||!access.actor||!access.organizationId||!access.spaceId)fail("Object journal materialization requires verified project and tenant access",403);
  if(!projects.getResource||!projects.listResourceObjectEditCommits)fail("The native Object journal adapter is unavailable",503);
  const currentDefinition=()=>ontology.registry({projectId,scope:"project",...access}).objectTypes.find(item=>item.id===contract.objectTypeId);
  const object=currentDefinition();
  const identity=object?.properties.find(item=>item.id===object.primaryKey),state=object?.properties.find(item=>item.id===contract.statePropertyId);
  if(!object||!identity||!state||!["string","enum"].includes(state.type))fail("The published Object identity and string or enum state are required");
  if(!object.sourceBlueprint?.userEditPolicy?.historyEnabled||!object.sourceBlueprint.userEditPolicy.storeAllProperties)
    fail("The published Object must enable full-property edit history before building its Process Log");
  const binding=object.dataSources.length===1?parseOntologyProjectDatasetDataSourceId(object.dataSources[0]!):null;
  if(!binding||binding.projectId!==projectId||binding.resourceId!==sourceResourceId)fail("Pipeline input differs from the currently published Object Dataset binding",409);
  const resource=(await projects.getResource(projectId,sourceResourceId,access)).resource;
  if(resource.projectId!==projectId||resource.resourceId!==sourceResourceId||resource.resourceType!=="dataset"||resource.status!=="active")fail("An active native Dataset is required");
  const head=async()=>{
    const files=await projects.listResourceFiles(projectId,sourceResourceId,{...access,limit:1});
    const id=files.kernel?.activeView?.transactionId;
    if(!id)fail("Object journal build requires a confirmed Dataset head");return id;
  };
  const headTransactionId=await head(),definitionDigest=projectObjectEditDigest(object);
  const entries:ProjectObjectEditJournalEntry[]=[];let sequence=0,bytes=0;
  for(;;){
    const page=await projects.listResourceObjectEditCommits(projectId,sourceResourceId,{...access,afterSequence:sequence});
    if(!page.length)break;
    for(const entry of page){
      if(!Number.isSafeInteger(entry.sequence)||entry.sequence<=sequence)fail("Object journal pagination did not advance");
      sequence=entry.sequence;entries.push(entry);bytes+=Buffer.byteLength(JSON.stringify(entry));
      if(entries.length>100000||bytes>128*1024*1024)fail("Object journal source exceeds the build memory budget; no partial output was produced");
    }
  }
  const projected=projectMachineryObjectEdits({projectId,datasetResourceId:sourceResourceId,objectTypeId:object.id,
    identityPropertyId:identity.id,statePropertyId:state.id,headTransactionId,entries});
  const columns=output.preview.columns;
  validateObjectEditHistoryOutputColumns(columns);
  const rows=projected.rows.map(row=>columns.map(column=>{
    const value=row[column.key as keyof typeof row];return value===null?"":String(value);
  }));
  const latest=(await projects.getResource(projectId,sourceResourceId,access)).resource;
  const appended=await projects.listResourceObjectEditCommits(projectId,sourceResourceId,{...access,afterSequence:sequence});
  if(latest.updatedAt!==resource.updatedAt||await head()!==headTransactionId||appended.length
    ||projectObjectEditDigest(currentDefinition()??null)!==definitionDigest)fail("Object source changed during the build; retry with current evidence",409);
  return {rows,sourceIds:[sourceResourceId,headTransactionId],objectEditHistoryCoverage:{...projected.coverage,
    objectTypeId:object.id,statePropertyId:state.id,datasetResourceId:sourceResourceId,resourceUpdatedAt:resource.updatedAt},
    diagnostics:[`Built ${rows.length} state intervals from ${entries.length} native Object commits.`,
      `Coverage: ${projected.coverage.completeProcessCount} complete and ${projected.coverage.incompleteProcessCount} incomplete Object histories; ${projected.coverage.gapCount} source gaps.`,
      "Use historyComplete for full-cycle metrics. Unknown creation times and cross-gap durations are not inferred."]};
}
