-- Keep the sealed results owned by visible Agent runs in the existing retention graph.
lock table public.platform_executions in share row exclusive mode;

alter table public.platform_tool_result_references
  drop constraint platform_tool_result_references_owner_kind_check,
  add constraint platform_tool_result_references_owner_kind_check
    check (owner_kind in ('saved_task', 'analysis_queue', 'application_state', 'drawing_result', 'agent_run'));

create function public.platform_agent_run_tool_result_matches(
  scope_org text, scope_space text, scope_namespace text, scope_project text, scope_resource text,
  history jsonb
)
returns table (result_id text, tool_name text, seal text, result_bytes jsonb, matched boolean)
language sql stable
set search_path = pg_catalog, pg_temp
as $$
  select distinct receipt.result_id, receipt.tool_name, receipt.seal, receipt.result_bytes,
    result.result_id is not null
  from jsonb_array_elements(case when jsonb_typeof(history -> 'toolCalls') = 'array'
    then history -> 'toolCalls' else '[]'::jsonb end) calls(call)
  cross join lateral (values (call #>> '{resultRef,resultId}', call ->> 'name',
    call #>> '{resultRef,sha256}', call #> '{resultRef,bytes}'))
    receipt(result_id, tool_name, seal, result_bytes)
  left join public.platform_tool_results result
    on (result.organization_id, result.space_id, result.namespace, result.result_id) =
      (scope_org, scope_space, scope_namespace, receipt.result_id)
    and (result.project_id, result.resource_id, result.resource_type) is not distinct from
      (scope_project, scope_resource, history ->> 'resourceType')
    and result.tool_name = receipt.tool_name and result.sha256 = receipt.seal
    and to_jsonb(result.bytes) = receipt.result_bytes
  where history ->> 'historyStatus' is distinct from 'deleted'
    and jsonb_typeof(call #> '{resultRef,resultId}') = 'string'
    and length(receipt.result_id) between 1 and 200
    and jsonb_typeof(call -> 'name') = 'string' and receipt.tool_name <> ''
    and receipt.seal ~ '^[a-f0-9]{64}$' and jsonb_typeof(receipt.result_bytes) = 'number'
    and call #>> '{resultRef,path}' = 'platform://' || scope_namespace || '/tool-results/' || receipt.result_id
$$;

create function public.platform_sync_agent_run_tool_result_references()
returns trigger
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  owner bytea;
  history jsonb;
  previous_history jsonb;
  matched_ids text[];
  previous_ids text[];
  has_unmatched boolean;
begin
  if tg_op <> 'INSERT' and old.kind_id = 'platform.agent.run' and (
    tg_op = 'DELETE' or new.kind_id <> 'platform.agent.run' or
    (old.organization_id, old.space_id, old.namespace, old.execution_id) is distinct from
    (new.organization_id, new.space_id, new.namespace, new.execution_id)
  ) then
    delete from public.platform_tool_result_references ref
    where (ref.organization_id, ref.space_id, ref.namespace, ref.owner_kind, ref.owner_key) =
      (old.organization_id, old.space_id, old.namespace, 'agent_run', sha256(convert_to(old.execution_id, 'UTF8')));
  end if;

  if tg_op = 'DELETE' or new.kind_id <> 'platform.agent.run' then return null; end if;

  owner := sha256(convert_to(new.execution_id, 'UTF8'));
  history := coalesce(new.body, (select blob.payload from public.platform_execution_payload_blobs blob
    where (blob.organization_id, blob.space_id, blob.namespace, blob.payload_digest) =
      (new.organization_id, new.space_id, new.namespace, new.body_digest)));

  select coalesce(array_agg(distinct receipt.result_id order by receipt.result_id) filter (where receipt.matched), array[]::text[]),
    coalesce(bool_or(not receipt.matched), false)
  into matched_ids, has_unmatched
  from public.platform_agent_run_tool_result_matches(new.organization_id, new.space_id, new.namespace,
    new.project_id, new.resource_id, history) receipt;

  if has_unmatched then
    if tg_op = 'UPDATE' and old.kind_id = 'platform.agent.run'
      and (old.organization_id, old.space_id, old.namespace, old.execution_id, old.project_id, old.resource_id) is not distinct from
        (new.organization_id, new.space_id, new.namespace, new.execution_id, new.project_id, new.resource_id)
    then
      previous_history := coalesce(old.body, (select blob.payload from public.platform_execution_payload_blobs blob
        where (blob.organization_id, blob.space_id, blob.namespace, blob.payload_digest) =
          (old.organization_id, old.space_id, old.namespace, old.body_digest)));
      if previous_history ->> 'resourceType' is distinct from history ->> 'resourceType' then
        previous_history := null;
      end if;
    end if;

    -- A pre-existing receipt can remain visible after the old retention policy removed its row.
    -- A new native receipt must acquire the ordinary reference FK before the run commits.
    if exists (
      select 1 from public.platform_agent_run_tool_result_matches(new.organization_id, new.space_id, new.namespace,
        new.project_id, new.resource_id, history) wanted
      where not wanted.matched and not exists (
        select 1 from public.platform_agent_run_tool_result_matches(new.organization_id, new.space_id, new.namespace,
          new.project_id, new.resource_id, previous_history) recorded
        where (recorded.result_id, recorded.tool_name, recorded.seal, recorded.result_bytes) =
          (wanted.result_id, wanted.tool_name, wanted.seal, wanted.result_bytes)
      )
    ) then
      raise exception 'Agent run references an unavailable sealed Tool Result'
        using errcode = '23503', constraint = 'platform_agent_run_sealed_tool_result';
    end if;
  end if;

  select coalesce(array_agg(ref.result_id order by ref.result_id), array[]::text[])
    into previous_ids from public.platform_tool_result_references ref
  where (ref.organization_id, ref.space_id, ref.namespace, ref.owner_kind, ref.owner_key) =
    (new.organization_id, new.space_id, new.namespace, 'agent_run', owner);

  perform public.platform_update_tool_result_references(new.organization_id, new.space_id, new.namespace,
    'agent_run', owner, previous_ids, matched_ids);
  return null;
end
$$;

revoke execute on function public.platform_agent_run_tool_result_matches(text, text, text, text, text, jsonb)
  from public, foundry_platform_app;
revoke execute on function public.platform_sync_agent_run_tool_result_references() from public, foundry_platform_app;
-- An execution body's digest must continue to identify the bytes checked by the trigger.
revoke update on public.platform_execution_payload_blobs from public, foundry_platform_app;

create trigger platform_agent_run_result_refs_insert after insert on public.platform_executions for each row
  when (new.kind_id = 'platform.agent.run') execute function public.platform_sync_agent_run_tool_result_references();
create trigger platform_agent_run_result_refs_update
  after update of organization_id, space_id, namespace, execution_id, kind_id, project_id, resource_id, body, body_digest
  on public.platform_executions for each row
  when (old.kind_id = 'platform.agent.run' or new.kind_id = 'platform.agent.run')
  execute function public.platform_sync_agent_run_tool_result_references();
create trigger platform_agent_run_result_refs_delete after delete on public.platform_executions for each row
  when (old.kind_id = 'platform.agent.run') execute function public.platform_sync_agent_run_tool_result_references();

do $$
declare
  previous_row_security text := current_setting('row_security');
begin
  perform set_config('row_security', 'off', true);
  insert into public.platform_tool_result_references
    (organization_id, space_id, namespace, owner_kind, owner_key, result_id)
  select distinct run.organization_id, run.space_id, run.namespace, 'agent_run',
    sha256(convert_to(run.execution_id, 'UTF8')), receipt.result_id
  from public.platform_execution_records run
  cross join lateral public.platform_agent_run_tool_result_matches(run.organization_id, run.space_id,
    run.namespace, run.project_id, run.resource_id, run.body) receipt
  where run.kind_id = 'platform.agent.run' and receipt.matched
  order by run.organization_id, run.space_id, run.namespace, receipt.result_id
  on conflict do nothing;
  perform set_config('row_security', previous_row_security, true);
end
$$;
