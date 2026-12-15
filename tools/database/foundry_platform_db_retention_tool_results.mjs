export const toolResultHasReference = `exists (
  select 1 from platform_tool_result_references ref
  where (ref.organization_id, ref.space_id, ref.namespace, ref.result_id) =
        ({target}.organization_id, {target}.space_id, {target}.namespace, {target}.result_id)
)`;

// A deleted execution may leave a discoverable result with a snapshot of earlier
// calls. The execution reference index intentionally stops tracking that run.
// Build the scoped key set once per enforcement statement, not once per target.
export const toolResultInPreviousCalls = `exists (
  select 1 from (
    select distinct owner.organization_id, owner.space_id, owner.namespace,
           call.value #>> '{resultRef,resultId}' as result_id
    from platform_tool_results owner
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(owner.payload #> '{input,previousToolCalls}') = 'array'
           then owner.payload #> '{input,previousToolCalls}' else '[]'::jsonb end
    ) call(value)
    where owner.resource_type = 'runtime-agent'
      and owner.result_id <> call.value #>> '{resultRef,resultId}'
  ) previous
  where (previous.organization_id, previous.space_id, previous.namespace, previous.result_id) =
        ({target}.organization_id, {target}.space_id, {target}.namespace, {target}.result_id)
)`;

export const transientMcpToolResult = `(
  {target}.payload #>> '{result,kind}' = 'platform_operation_result'
  and {target}.payload #>> '{result,operation,apiName}' = {target}.tool_name
  and {target}.payload #>> '{result,execution,surface}' = 'mcp'
  and {target}.payload #> '{result,ok}' = 'true'::jsonb
  and {target}.resource_type is distinct from 'runtime-agent'
  and not coalesce(({target}.payload -> 'input') ?| array['taskBinding', 'applicationBinding'], false)
  and ({target}.tool_name, {target}.toolbox_id) in (
    ('platform.cad.files.list.v1', 'platform.cad.operations'),
    ('platform.cad.jobs.get.v1', 'platform.cad.operations'),
    ('platform.cad.query.v1', 'platform.cad.operations'),
    ('platform.files.bytes.read.v1', 'platform.files.operations'),
    ('platform.projects.resource.files.list.v1', 'platform.projects.operations'),
    ('platform.projects.resources.list.v1', 'platform.projects.operations')
  )
)`;

export const toolResultHasMcpBinding = `exists (
  select 1 from platform_executions binding
  where (binding.organization_id, binding.space_id, binding.namespace, binding.execution_id) =
        ({target}.organization_id, {target}.space_id, {target}.namespace,
         'mcp/oauth/result-scope/' || {target}.result_id)
    and binding.kind_id = 'mcp.oauth.result-scope'
)`;

// Free Application history can list an unsaved CAD result or reopen its source inspection.
// Mirror the persisted discovery shapes in platform_persistence_postgres_free_application_history*.ts.
export const discoverableCadHistoryResult = `case when
  {target}.tool_name = 'agent.cad' and {target}.resource_type = 'runtime-agent'
  and {target}.project_id is not null and {target}.resource_id is not null
then {target}.payload #>> '{result,ok}' = 'true'
  and nullif({target}.payload #>> '{input,actor}', '') is not null
  and nullif({target}.payload #>> '{input,agentId}', '') is not null
  and (
    ({target}.payload #>> '{input,operation}' = 'inspect'
      and nullif({target}.payload #>> '{result,drawing,sourceSha256}', '') is not null)
    or (
      coalesce({target}.payload #>> '{input,offset}', '0') = '0'
      and coalesce({target}.payload #>> '{input,blockedOffset}', '0') = '0'
      and not (({target}.payload -> 'input') ? 'fieldNames')
      and (
        {target}.payload #>> '{input,operation}' in ('boq_candidates', 'measure')
        or ({target}.payload #>> '{input,operation}' = 'query_evidence' and (
          {target}.payload #>> '{input,table}' in ('spec_segments', 'annotation_specs', 'dimensions', 'texts', 'layers')
          or ({target}.payload #>> '{input,table}' = 'entities' and {target}.payload #>> '{input,entityType}' = 'MPOLYGON')
        ))
      )
      and (
        ({target}.payload #>> '{result,drawing,sourceScope}' = 'project_file'
          and nullif({target}.payload #>> '{result,drawing,sourceResourceId}', '') is not null)
        or ({target}.payload #>> '{result,drawing,sourceScope}' = 'project'
          and nullif({target}.payload #>> '{result,drawing,id}', '') is not null)
      )
    )
  )
else false end`;

// A utility output shape can also be stored by a user, SDK, or application invocation.
// Execution provenance and ownership are reported independently of the output category.
const utilityResultShape = `case when
  (target.payload #>> '{result,kind}', target.payload #>> '{result,operation,apiName}') =
    ('platform_operation_result', target.tool_name)
  and target.payload #> '{result,ok}' = 'true'::jsonb
then case
  when (target.tool_name, target.toolbox_id) = ('platform.cad.jobs.result.v1', 'platform.cad.operations')
    and target.payload #>> '{result,data,encoding}' = 'base64'
    and jsonb_typeof(target.payload #> '{result,data,content}') = 'string'
    and jsonb_typeof(target.payload #> '{result,data,offset}') = 'number'
    and jsonb_typeof(target.payload #> '{result,data,returnedBytes}') = 'number'
    and jsonb_typeof(target.payload #> '{result,data,totalBytes}') = 'number'
    then 'cad_result_byte_window'
  when (target.tool_name, target.toolbox_id) = ('platform.cad.query.v1', 'platform.cad.operations')
    and (target.payload #>> '{result,data,kind}', target.payload #>> '{result,data,action}') = ('cad_read', 'query')
    and jsonb_typeof(target.payload #> '{result,data,value}') = 'object'
    then 'cad_query_snapshot'
  when (target.tool_name, target.toolbox_id) = ('platform.projects.resource.files.list.v1', 'platform.projects.operations')
    and jsonb_typeof(target.payload #> '{result,data,items}') = 'array'
    then 'project_file_list_snapshot'
  when (target.tool_name, target.toolbox_id) = ('platform.files.upload.chunk.v1', 'platform.files.operations')
    and (target.payload #>> '{result,data,command,provider}', target.payload #>> '{result,data,command,action}') =
      ('platform.files.upload.v1', 'chunk')
    and nullif(target.payload #>> '{result,data,command,receiptId}', '') is not null
    then 'upload_chunk_receipt'
end end`;

export const toolResultRetentionReviewLimit = 100;

export const toolResultRetentionReviewSql = `with key_window as materialized (
  select result_id, created_at
  from platform_tool_results
  where (organization_id, space_id, namespace) = ($1, $2, $3)
    and created_at < $4::timestamptz
  order by created_at, result_id
  limit ($5::integer + 1)
), sample as (
  select result_id from key_window order by created_at, result_id limit $5::integer
), classified as (
  select coalesce(${utilityResultShape}, 'other') as category,
    case
      when ${toolResultHasReference.replaceAll("{target}", "target")} then 'referenced'
      when ${discoverableCadHistoryResult.replaceAll("{target}", "target")} then 'free_application_history'
      when target.resource_type = 'runtime-agent'
        or target.tool_name in ('agent.cad', 'agent.inspect_drawing_document', 'agent.ocr_drawing_page', 'agent.georeference_drawing')
        or target.payload #>> '{result,execution,surface}' in ('agent', 'workflow', 'application')
        or (target.payload -> 'input') ?| array['taskBinding', 'applicationBinding'] then 'agent_or_application'
      when target.project_id is not null or target.resource_id is not null or target.resource_type is not null
        or (target.payload #> '{result,execution}') ?| array['projectId', 'resourceId', 'resourceType'] then 'project_or_resource'
      else 'undetermined'
    end as evidence,
    pg_column_size(target.payload) as payload_bytes
  from sample
  join platform_tool_results target
    on (target.organization_id, target.space_id, target.namespace, target.result_id) = ($1, $2, $3, sample.result_id)
)
select category, evidence, count(*)::integer as rows, sum(payload_bytes) as payload_bytes,
  (select count(*) > $5::integer from key_window) as has_more
from classified
group by category, evidence
order by category, evidence`;
