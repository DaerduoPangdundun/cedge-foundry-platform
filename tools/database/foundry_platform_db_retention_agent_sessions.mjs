export const agentSessionDetailRetentionId = "agent-unused-session-detail";

export const agentSessionDetailEventSql = `{target}.area = 'agents' and {target}.event_type in (
  'agents.runtime.session.v1', 'agents.session.log'
)`;

const runId = "({target}.payload ->> 'runId')";

function agentRunKeySql(alias) {
  return `(${alias}.organization_id, ${alias}.space_id, ${alias}.namespace, ${alias}.execution_id) =
    ({target}.organization_id, {target}.space_id, {target}.namespace, 'agent/run/' || ${runId})`;
}

// Session replay needs the complete event history for runs that are still visible.
// The older session-log projection can go once its exact entry is in the run body.
export const agentUnusedSessionDetailPredicate = `(${agentSessionDetailEventSql})
  and nullif(btrim(${runId}), '') is not null
  and nullif(btrim({target}.payload ->> 'agentId'), '') is not null
  and nullif(btrim({target}.payload ->> 'projectId'), '') is not null
  and nullif(btrim({target}.payload ->> 'resourceId'), '') is not null
  and {target}.payload ->> 'resourceType' = 'runtime-agent'
  and (
    ({target}.event_type = 'agents.runtime.session.v1'
      and {target}.record_id = ${runId}
      and nullif(btrim({target}.payload ->> 'sessionId'), '') is not null
      and jsonb_typeof({target}.payload #> '{runtimeSessionEvent,seq}') = 'number'
      and {target}.payload #>> '{runtimeSessionEvent,seq}' ~ '^[1-9][0-9]*$')
    or ({target}.event_type = 'agents.session.log'
      and left({target}.record_id, length(${runId}) + 1) = ${runId} || ':'
      and substr({target}.record_id, length(${runId}) + 2) ~ '^(0|[1-9][0-9]*)$'
      and jsonb_typeof({target}.payload -> 'sessionLogEvent') = 'object')
  )
  and (
    not exists (select 1 from platform_executions stored_run where ${agentRunKeySql("stored_run")})
    or exists (
      select 1 from platform_execution_records run
      where ${agentRunKeySql("run")}
        and run.kind_id = 'platform.agent.run'
        and run.body ->> 'runId' = ${runId}
        and (run.body ->> 'agentId', run.body ->> 'projectId', run.body ->> 'resourceId', run.body ->> 'resourceType') =
            ({target}.payload ->> 'agentId', {target}.payload ->> 'projectId',
             {target}.payload ->> 'resourceId', {target}.payload ->> 'resourceType')
        and (run.body ->> 'historyStatus' = 'deleted' or (
          {target}.event_type = 'agents.session.log' and exists (
            select 1
            from jsonb_array_elements(case when jsonb_typeof(run.body -> 'sessionLogEvents') = 'array'
              then run.body -> 'sessionLogEvents' else '[]'::jsonb end) with ordinality as history(value, ordinal)
            where {target}.record_id = ${runId} || ':' || (history.ordinal - 1)::text
              and jsonb_send(history.value) = jsonb_send({target}.payload -> 'sessionLogEvent')
          )
        ))
    )
  )`;
