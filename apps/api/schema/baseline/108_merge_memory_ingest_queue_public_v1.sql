lock table public.platform_memory_ingest_jobs in share row exclusive mode;
lock table public.platform_memory_ingest_job_queue in access exclusive mode;

do $verify_queue$
declare
  previous_row_security text := pg_catalog.current_setting('row_security');
begin
  perform pg_catalog.set_config('row_security', 'off', true);
  if exists (
    select 1
    from public.platform_memory_ingest_job_queue queue
    left join public.platform_memory_ingest_jobs job
      using (organization_id, space_id, namespace, job_id)
    where job.job_id is null or queue.status is distinct from job.status
       or (queue.status in ('queued', 'running') and (
         (queue.project_id, queue.resource_id, queue.resource_type, queue.created_at, queue.updated_at)
           is distinct from (job.project_id, job.resource_id, job.resource_type, job.created_at, job.updated_at)
         or queue.payload -> 'leaseUntil' is distinct from job.payload -> 'leaseUntil'
         or queue.payload -> 'failedAttempts' is distinct from job.payload -> 'failedAttempts'
         or queue.payload -> 'maxAttempts' is distinct from job.payload -> 'maxAttempts'
       ))
  ) then
    raise exception 'Memory ingest queue differs from its canonical jobs' using errcode = '55000';
  end if;
  perform pg_catalog.set_config('row_security', previous_row_security, true);
end
$verify_queue$;

create index platform_memory_ingest_jobs_active_worker_idx on public.platform_memory_ingest_jobs
  (namespace, updated_at desc, job_id desc, organization_id desc, space_id desc)
  where status in ('queued', 'running');

-- Background workers discover active job addresses. Job requests and credentials
-- are fetched separately under the individual job's tenant context.
create function public.platform_memory_ingest_worker_page(
  worker_namespace text, after_updated_at timestamptz, after_job_id text,
  after_organization_id text, after_space_id text, page_size integer
)
returns table (organization_id text, space_id text, updated_at timestamptz, job_id text, pointer jsonb)
language sql stable security definer
set search_path = pg_catalog, public
set row_security = off
as $worker_page$
  with active as materialized (
    select job.*
    from public.platform_memory_ingest_jobs job
    where pg_catalog.current_setting('foundry.organization_id', true) = 'platform'
      and pg_catalog.current_setting('foundry.space_id', true) = 'platform-default'
      and job.namespace = worker_namespace
      and job.status in ('queued', 'running')
      and (after_updated_at is null or (job.updated_at, job.job_id, job.organization_id, job.space_id)
        < (after_updated_at, after_job_id, after_organization_id, after_space_id))
    order by job.updated_at desc, job.job_id desc, job.organization_id desc, job.space_id desc
    limit least(greatest(coalesce(page_size, 1), 1), 501)
  )
  select active.organization_id, active.space_id, active.updated_at, active.job_id,
    jsonb_strip_nulls(jsonb_build_object(
      'organizationId', active.organization_id, 'spaceId', active.space_id,
      'jobId', active.job_id, 'status', active.status, 'projectId', active.project_id,
      'resourceId', active.resource_id, 'resourceType', active.resource_type,
      'indexId', active.payload -> 'indexId', 'createdAt', active.payload -> 'createdAt',
      'updatedAt', active.payload -> 'updatedAt', 'leaseUntil', active.payload -> 'leaseUntil',
      'failedAttempts', active.payload -> 'failedAttempts', 'maxAttempts', active.payload -> 'maxAttempts'
    ))
  from active
  order by active.updated_at desc, active.job_id desc, active.organization_id desc, active.space_id desc
$worker_page$;

revoke execute on function public.platform_memory_ingest_worker_page(text, timestamptz, text, text, text, integer) from public;
grant execute on function public.platform_memory_ingest_worker_page(text, timestamptz, text, text, text, integer) to foundry_platform_app;

drop table public.platform_memory_ingest_job_queue;
