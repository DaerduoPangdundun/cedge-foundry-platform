import type pg from "pg";
import type {FreeApplicationLegacyQuery,PlatformFreeApplicationHistoryPersistence} from "../../platform_free_application_history_persistence.js";
import {queryPostgresTenant} from "../platform_persistence_postgres_tenant.js";
import {iso, preciseCursorTimestampSql} from "../platform_persistence_postgres_model.js";
import {platformTenantScope} from "../../../../platform/tenancy/platform_tenant_scope.js";
import {HISTORY_QUERY_INPUT_KEYS,HISTORY_QUERY_CONTEXT_KEYS} from "../../../../platform/applications/support/free_application_history_query.js";

const sqlKeys=(keys:readonly string[])=>`array[${keys.map(key=>`'${key}'`).join(",")}]`;
const objectInput=(input:string)=>`case when jsonb_typeof(${input})='object' then ${input} else '{}'::jsonb end`;
const inputMetadata=(input:string)=>`(select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) from jsonb_each(${objectInput(input)}) where key=any(${sqlKeys(HISTORY_QUERY_INPUT_KEYS)}))`;
const unknownQueryFields=(input:string)=>`exists(select 1 from jsonb_object_keys(${objectInput(input)}) as input_keys(input_key)
 where not input_key=any(${sqlKeys([...HISTORY_QUERY_INPUT_KEYS,...HISTORY_QUERY_CONTEXT_KEYS])}))`;

// The decoded result is transient per row. Only these small fields enter the CTE; rows/lines/configuration never do.
const resultMetadata=(result:string)=>`jsonb_build_object('ok',${result}->'ok','kind',${result}->'kind','operation',${result}->'operation',
 'drawing',jsonb_build_object('id',${result}#>'{drawing,id}','name',${result}#>'{drawing,name}',
 'sourceScope',${result}#>'{drawing,sourceScope}','sourceResourceId',${result}#>'{drawing,sourceResourceId}',
 'fileId',${result}#>'{drawing,fileId}','sourceSha256',${result}#>'{drawing,sourceSha256}'),
 'source',jsonb_build_object('sourceScope',${result}#>'{source,sourceScope}','projectId',${result}#>'{source,projectId}',
 'resourceId',${result}#>'{source,resourceId}','fileId',${result}#>'{source,fileId}','fileName',${result}#>'{source,fileName}',
 'sourceSha256',${result}#>'{source,sourceSha256}','sizeBytes',${result}#>'{source,sizeBytes}'),
 'page',jsonb_build_object('coordinateFrame',${result}#>'{page,coordinateFrame}','pageNumber',${result}#>'{page,pageNumber}',
 'pageFingerprint',${result}#>'{page,pageFingerprint}','width',${result}#>'{page,width}','height',${result}#>'{page,height}','rotation',${result}#>'{page,rotation}'),
 'artifacts',(select coalesce(jsonb_agg(bounded.artifact),'[]'::jsonb) from (select jsonb_build_object(
 'kind','drawing_document_page','sourceSha256',entry->'sourceSha256','pageFingerprint',entry->'pageFingerprint','pageNumber',entry->'pageNumber',
 'width',entry->'width','height',entry->'height','coordinateFrame',entry->'coordinateFrame',
 'payload',jsonb_build_object('kind',entry#>'{payload,kind}','sha256',entry#>'{payload,sha256}','sizeBytes',entry#>'{payload,sizeBytes}',
 'mediaType',entry#>'{payload,mediaType}')) artifact from jsonb_array_elements(case when jsonb_typeof(${result}->'artifacts')='array'
 then ${result}->'artifacts' else '[]'::jsonb end) entry where entry->>'kind'='drawing_document_page' limit 2) bounded))`;
const record=(r:string)=>`case when ${r}.result_id is null then null else jsonb_build_object(
 'resultId',${r}.result_id,'sha256',${r}.sha256,'createdAt',${r}.created_at,'projectId',${r}.project_id,
 'resourceId',${r}.resource_id,'resourceType',${r}.resource_type,'tool',jsonb_build_object('name',${r}.tool_name),
 'input',${r}.input_metadata,'result',${r}.result_metadata) end`;

export async function listFreeApplicationHistoryQueryCandidates(pool:pg.Pool,namespace:string,
 query:FreeApplicationLegacyQuery&{metadataCursor?:{updatedAt:string;key:string}}):Promise<Awaited<ReturnType<NonNullable<PlatformFreeApplicationHistoryPersistence["listQueryCandidates"]>>>>{
 if(!Number.isSafeInteger(query.limit)||query.limit<1||query.limit>100)throw new Error("Invalid history metadata limit");
 const tenant=platformTenantScope(query),params:unknown[]=[tenant.organizationId,tenant.spaceId,namespace,query.projectId,
 query.applicationResourceId,query.actor,query.agentId,query.agentResourceId,query.sourceResourceIds,query.projectDrawingIds];
 const savedScope=`s.organization_id=$1 and s.space_id=$2 and s.namespace=$3 and s.project_id=$4 and s.kind_id='platform.free-application.task'
 and s.status='active' and s.body#>>'{historyScope,applicationResourceId}'=$5 and s.body#>>'{historyScope,actor}'=$6
 and s.body#>>'{historyScope,agentId}'=$7 and s.body#>>'{historyScope,agentResourceId}'=$8`;
 let cursor = "";
 let savedPageScope = savedScope;
 let legacyPageRange = "";
 if (query.metadataCursor) {
   const stampParam = params.push(query.metadataCursor.updatedAt);
   const keyParam = params.push(query.metadataCursor.key);
   const boundary = `($${stampParam}::timestamptz,$${keyParam}::text)`;
   cursor = `where (stamp,key)<${boundary}`;
   savedPageScope += ` and (s.updated_at,'s:'||s.resource_id)<${boundary}`;
   legacyPageRange = `(r.created_at,'l:'||r.result_id)<${boundary}`;
 }
 const savedResult = `r.result_id in(select s.body->>'primaryResultId' from platform_resources s where ${savedPageScope})`;
 // A saved task can reference a result newer than the task's page boundary.
 const resultRange = query.savedOnly ? ` and ${savedResult}`
   : legacyPageRange ? ` and (${legacyPageRange} or ${savedResult})` : "";
 params.push(query.limit+1);
 const result=await queryPostgresTenant(pool,tenant,`with scoped_result_metadata as materialized (
 select r.result_id,r.sha256,r.created_at,r.project_id,r.resource_id,r.resource_type,r.tool_name,
 ${inputMetadata("decoded.input")} input_metadata,${resultMetadata("decoded.result")} result_metadata,
 ${unknownQueryFields("decoded.input")} unknown_query_fields
 from platform_tool_results r cross join lateral jsonb_to_record(r.payload)
 as decoded(input jsonb,result jsonb)
 where r.organization_id=$1 and r.space_id=$2 and r.namespace=$3 and r.project_id=$4 and r.resource_id=$8
 and r.resource_type='runtime-agent' and r.tool_name in ('agent.cad','agent.inspect_drawing_document')
 and decoded.input->>'actor'=$6 and decoded.input->>'agentId'=$7
 ${resultRange}
 ) select candidates.*, ${preciseCursorTimestampSql("stamp")}
 from (
 select 'saved' kind,s.updated_at stamp,'s:'||s.resource_id key,
 jsonb_build_object('taskId',s.body->'taskId','title',s.body->'title','createdAt',s.body->'createdAt','updatedAt',s.body->'updatedAt',
 'lastOpenedAt',coalesce(s.metadata->'taskOpenedAt',s.body->'lastOpenedAt'),'origin',s.body->'origin','primaryResultId',s.body->'primaryResultId','drawing',s.body->'drawing',
 'descriptor',jsonb_build_object('draft',s.body#>'{descriptor,draft}')) task,
 ${record("r")} record,
 (select ref->>'sha256' from jsonb_array_elements(case when jsonb_typeof(s.body->'resultRefs')='array' then s.body->'resultRefs' else '[]'::jsonb end) ref
 where ref->>'resultId'=s.body->>'primaryResultId' limit 1) expected_sha,r.unknown_query_fields
 from platform_resources s left join scoped_result_metadata r on r.result_id=s.body->>'primaryResultId' where ${savedPageScope}
 union all
 select 'legacy' kind,r.created_at stamp,'l:'||r.result_id key,null task,${record("r")} record,null expected_sha,r.unknown_query_fields
 from scoped_result_metadata r where ${query.savedOnly?'false':'true'} and r.tool_name='agent.cad' and r.result_metadata->>'ok'='true'
 and (r.input_metadata->>'offset' is null or r.input_metadata->>'offset'='0')
 and (r.input_metadata->>'blockedOffset' is null or r.input_metadata->>'blockedOffset'='0')
 and not (r.input_metadata ? 'fieldNames')
 and (r.input_metadata->>'operation' in ('boq_candidates','measure') or (r.input_metadata->>'operation'='query_evidence'
 and (r.input_metadata->>'table' in ('spec_segments','annotation_specs','dimensions','texts','layers')
 or (r.input_metadata->>'table'='entities' and r.input_metadata->>'entityType'='MPOLYGON'))))
 and ((r.result_metadata#>>'{drawing,sourceScope}'='project_file' and r.result_metadata#>>'{drawing,sourceResourceId}'=any($9::text[]))
 or (r.result_metadata#>>'{drawing,sourceScope}'='project' and r.result_metadata#>>'{drawing,id}'=any($10::text[])))
 and not exists(select 1 from platform_resources s where ${savedScope} and s.body->>'primaryResultId'=r.result_id)
 ) candidates ${cursor} order by stamp desc,key desc limit $${params.length}`,params);
 const rows=result.rows.slice(0,query.limit),last=rows.at(-1);
 return {candidates:rows.map(row=>({kind:row.kind,...(row.task?{task:row.task}:{}),record:row.record,...(row.expected_sha?{expectedSha:row.expected_sha}:{}),
 ...(row.unknown_query_fields?{unknownQueryFields:true}:{})})),
 ...(result.rows.length>query.limit&&last?{nextCursor:{updatedAt:last.cursor_timestamp??iso(last.stamp),key:String(last.key)}}:{})};
}
