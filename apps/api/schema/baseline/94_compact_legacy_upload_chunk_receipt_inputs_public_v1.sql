-- A published upload's native journal authenticates every chunk.
-- Retain the receipt, request digest, and output seal while removing a second copy of the file bytes.
with candidate as materialized (
  select result.organization_id, result.space_id, result.namespace, result.result_id, result.project_id,
    result.xmin as row_version,
    input.value ->> 'uploadId' as upload_id,
    input.value ->> 'actor' as actor,
    input.value ->> 'sha256' as chunk_sha256,
    case when input.value ->> 'index' ~ '^(0|[1-9][0-9]{0,3})$'
         then (input.value ->> 'index')::integer end as chunk_index,
    encode(sha256(convert_to(
      '{"contentBase64":' || (input.value -> 'contentBase64')::text
      || ',"index":' || (input.value -> 'index')::text
      || ',"sha256":' || (input.value -> 'sha256')::text
      || ',"uploadId":' || (input.value -> 'uploadId')::text || '}', 'UTF8')), 'hex') as request_hash
  from public.platform_tool_results result
  cross join lateral (values (result.payload -> 'input')) input(value)
  where result.tool_name = 'platform.files.upload.chunk.v1'
    and result.toolbox_id = 'platform.files.operations'
    and jsonb_typeof(input.value -> 'contentBase64') = 'string'
    and jsonb_typeof(input.value -> 'index') = 'number'
    and input.value ->> 'uploadId' ~ '^fup_[a-f0-9]{64}$'
    and input.value ->> 'sha256' ~ '^[a-f0-9]{64}$'
    and input.value - array['actor','uploadId','index','sha256','contentBase64'] = '{}'::jsonb
    and result.payload #>> '{result,operation,apiName}' = result.tool_name
    and result.payload #> '{result,ok}' = 'true'::jsonb
    and result.payload #>> '{result,data,command,provider}' = 'platform.files.upload.v1'
    and result.payload #>> '{result,data,command,action}' = 'chunk'
    and (input.value ->> 'uploadId') || ':chunk:' || (input.value ->> 'index') =
        result.payload #>> '{result,data,command,receiptId}'
    and input.value ->> 'uploadId' = result.payload #>> '{result,data,upload,uploadId}'
), verified as materialized (
  select candidate.organization_id, candidate.space_id, candidate.namespace, candidate.result_id,
    candidate.row_version, candidate.request_hash
  from candidate
  join public.platform_executions native
    on (native.organization_id, native.space_id, native.namespace, native.execution_id) =
       (candidate.organization_id, candidate.space_id, candidate.namespace, 'files/upload/' || candidate.upload_id)
   and native.kind_id = 'project.file-upload'
   and native.project_id = candidate.project_id
   and native.status = 'completed'
  left join public.platform_execution_payload_blobs body_blob
    on (body_blob.organization_id, body_blob.space_id, body_blob.namespace, body_blob.payload_digest) =
       (native.organization_id, native.space_id, native.namespace, native.body_digest)
  cross join lateral (values (case when native.body_digest is null then native.body else body_blob.payload end)) ledger(body)
  cross join lateral (values (ledger.body #> array['chunks', candidate.chunk_index::text])) chunk(entry)
  where candidate.chunk_index between 0 and 6399
    and candidate.actor = ledger.body #>> '{state,actor}'
    and candidate.project_id = ledger.body #>> '{state,projectId}'
    and candidate.upload_id = ledger.body #>> '{state,uploadId}'
    and candidate.chunk_index::text = chunk.entry #>> '{value,index}'
    and candidate.chunk_sha256 = chunk.entry #>> '{value,sha256}'
    and candidate.request_hash = chunk.entry ->> 'requestHash'
)
update public.platform_tool_results target
set payload = jsonb_set(target.payload, '{input}', (target.payload -> 'input') - 'contentBase64'
  || jsonb_build_object('nativeUploadReceiptInputSha256', verified.request_hash))
from verified
where (target.organization_id, target.space_id, target.namespace, target.result_id) =
      (verified.organization_id, verified.space_id, verified.namespace, verified.result_id)
  and target.xmin = verified.row_version;
