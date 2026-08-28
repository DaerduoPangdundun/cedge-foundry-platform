-- Additive convergence for durable governed-write alerts and bounded Notepad AI retries.
-- This module intentionally follows the immutable 00..60 base database modules.

create table platform_governed_write_outbox_alerts (
  organization_id text not null,
  space_id text not null,
  namespace text not null,
  alert_id text not null,
  outbox_id text not null,
  proposal_id text not null,
  project_id text,
  resource_id text,
  resource_type text,
  severity text not null,
  active boolean not null,
  message text not null,
  first_opened_at timestamptz not null,
  last_changed_at timestamptz not null,
  resolved_at timestamptz,
  payload jsonb not null,
  primary key (organization_id, space_id, namespace, alert_id),
  constraint platform_governed_write_outbox_alerts_outbox_fk
    foreign key (organization_id, space_id, namespace, outbox_id)
    references platform_governed_write_execution_outbox (organization_id, space_id, namespace, outbox_id)
    on delete cascade,
  constraint platform_governed_write_outbox_alerts_severity_check
    check (severity = 'critical'),
  constraint platform_governed_write_outbox_alerts_resolution_check
    check ((active and resolved_at is null) or (not active and resolved_at is not null))
);

create unique index platform_governed_write_outbox_alerts_outbox_uidx
  on platform_governed_write_outbox_alerts (organization_id, space_id, namespace, outbox_id);

create index platform_governed_write_outbox_alerts_active_idx
  on platform_governed_write_outbox_alerts
    (organization_id, space_id, namespace, project_id, last_changed_at desc, alert_id desc)
  where active;

create policy platform_governed_write_outbox_alerts_tenant_isolation
  on platform_governed_write_outbox_alerts
  using (organization_id = platform_current_organization_id() and space_id = platform_current_space_id())
  with check (organization_id = platform_current_organization_id() and space_id = platform_current_space_id());

alter table platform_governed_write_outbox_alerts enable row level security;
alter table platform_governed_write_outbox_alerts force row level security;

grant select, insert, update, delete on platform_governed_write_outbox_alerts to foundry_platform_app;

alter table platform_notepad_ai_jobs
  add column max_attempts integer;

alter table platform_notepad_ai_jobs
  add column next_attempt_at timestamptz;

do $$
begin
  if exists (select 1 from platform_notepad_ai_jobs where attempt > 100) then
    raise exception 'Notepad AI retry convergence found an attempt count above the governed maximum';
  end if;
end
$$;

update platform_notepad_ai_jobs
set max_attempts = greatest(
      attempt,
      case
        when payload->>'maxAttempts' ~ '^[0-9]+$'
          then least(100, greatest(1, (payload->>'maxAttempts')::integer))
        else 3
      end
    ),
    payload = payload || jsonb_build_object(
      'maxAttempts', greatest(
        attempt,
        case
          when payload->>'maxAttempts' ~ '^[0-9]+$'
            then least(100, greatest(1, (payload->>'maxAttempts')::integer))
          else 3
        end
      )
    );

alter table platform_notepad_ai_jobs
  alter column max_attempts set default 3,
  alter column max_attempts set not null;

alter table platform_notepad_ai_jobs
  add constraint platform_notepad_ai_jobs_max_attempts_chk
  check (max_attempts between 1 and 100 and attempt <= max_attempts);

drop index platform_notepad_ai_jobs_claim_idx;

create index platform_notepad_ai_jobs_claim_idx
  on platform_notepad_ai_jobs
    (organization_id, space_id, namespace, next_attempt_at, requested_at, job_id)
  where status in ('queued', 'running') and cancellation_requested_at is null;
