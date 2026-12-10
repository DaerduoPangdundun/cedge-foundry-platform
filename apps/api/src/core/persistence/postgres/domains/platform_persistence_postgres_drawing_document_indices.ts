import {createHash} from "node:crypto";
import type pg from "pg";
import type {FreeApplicationDrawingDocumentIndexQuery,FreeApplicationDrawingDocumentIndexCandidates} from "../../platform_free_application_history_persistence.js";
import {platformTenantScope} from "../../../../platform/tenancy/platform_tenant_scope.js";
import {queryPostgresTenantWithTimeout} from "../platform_persistence_postgres_tenant.js";

// Exact ECMAScript String.trim white-space and line-terminator code points,
// matching the index producer without treating arbitrary non-string JSON as a resource.
export const DRAWING_DOCUMENT_INDEX_PRODUCER_TRIM_CHARACTERS = String.fromCodePoint(
  0x9,0xa,0xb,0xc,0xd,0x20,0xa0,0x1680,0x2000,0x2001,0x2002,0x2003,0x2004,0x2005,0x2006,0x2007,0x2008,0x2009,0x200a,0x2028,0x2029,0x202f,0x205f,0x3000,0xfeff);

/** One SQL snapshot, restricted to one current actor/Agent/source/page. Never returns sealed result payloads. */
export async function listFreeApplicationDrawingDocumentIndexCandidates(pool:pg.Pool,namespace:string,q:FreeApplicationDrawingDocumentIndexQuery):Promise<FreeApplicationDrawingDocumentIndexCandidates>{
  const tenant=platformTenantScope(q);
  if(!Number.isInteger(q.limit)||q.limit<1||q.limit>8||!Number.isInteger(q.pageNumber)||q.pageNumber<1||q.pageNumber>500)
    throw new Error("The drawing index catalog query exceeds its bounded policy.");
  const result=await queryPostgresTenantWithTimeout(pool,tenant,1500,`
    with scoped as materialized (
      select result_id,created_at,payload->>'sha256' as sha256
      from platform_tool_results
      where organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4
        and resource_id=$5 and resource_type='runtime-agent' and tool_name='agent.inspect_drawing_document'
        and payload #>> '{input,actor}'=$6 and payload #>> '{input,agentId}'=$7
        and (payload #>> '{input,applicationBinding,resourceId}' is null or payload #>> '{input,applicationBinding,resourceId}'=$8)
        and payload #>> '{input,operation}'='index' and payload #>> '{result,operation}'='index'
        and payload #>> '{result,kind}'='drawing_document' and payload #>> '{result,ok}'='true'
        and payload #>> '{result,source,sourceScope}'='project_file' and payload #>> '{result,source,projectId}'=$4
        and payload #>> '{result,source,resourceId}'=$9 and payload #>> '{result,source,fileId}'=$10
        and payload #>> '{result,source,sourceSha256}'=$11
        and payload #>> '{input,fileId}'=$10 and payload #>> '{input,expectedSourceSha256}'=$11
        and ((case when jsonb_typeof(payload #> '{input,sourceResourceId}')='string'
          then nullif(btrim(payload #>> '{input,sourceResourceId}',$16),'') else null end) is null
          or (case when jsonb_typeof(payload #> '{input,sourceResourceId}')='string'
          then nullif(btrim(payload #>> '{input,sourceResourceId}',$16),'') else null end)=$9)
        and ((payload #> '{input,pageNumber}' is null and $12='1')
          or (jsonb_typeof(payload #> '{input,pageNumber}')='number' and payload #>> '{input,pageNumber}'=$12))
      order by created_at desc,result_id desc limit 4097
    ), revision as (
      select count(*)::int as scoped_count,
        coalesce(string_agg(result_id||':'||coalesce(sha256,'')||':'||
          to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'|' order by created_at desc,result_id desc),'') as revision_source,
        ($13::text is null or exists(select 1 from scoped s where s.created_at=$13::timestamptz and s.result_id=$14)) as cursor_present
      from scoped
    ), page_refs as (
      select result_id,sha256,created_at from scoped
      where $13::text is null or (created_at,result_id)<($13::timestamptz,$14)
      order by created_at desc,result_id desc limit $15
    )
    select revision.*,coalesce((select jsonb_agg(jsonb_build_object('resultId',result_id,'sha256',sha256,
      'createdAt',to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) order by created_at desc,result_id desc)
      from page_refs),'[]'::jsonb) as refs from revision`,[
    tenant.organizationId,tenant.spaceId,namespace,q.projectId,q.agentResourceId,q.actor,q.agentId,q.applicationResourceId,
    q.sourceResourceId,q.fileId,q.expectedSourceSha256,String(q.pageNumber),q.cursor?.createdAt??null,q.cursor?.resultId??null,q.limit+1,
    DRAWING_DOCUMENT_INDEX_PRODUCER_TRIM_CHARACTERS
  ]);
  const row=result.rows[0];
  if(!row||!Number.isInteger(row.scoped_count)||row.scoped_count<0||row.scoped_count>4097
    ||typeof row.revision_source!=="string"||Buffer.byteLength(row.revision_source)>1024*1024
    ||typeof row.cursor_present!=="boolean"||!Array.isArray(row.refs)||row.refs.length>q.limit+1)
    throw new Error("The drawing index catalog returned invalid bounded metadata.");
  return {revisionSha256:createHash("sha256").update(row.revision_source).digest("hex"),scopedCount:row.scoped_count,
    cursorPresent:row.cursor_present,references:row.refs};
}
