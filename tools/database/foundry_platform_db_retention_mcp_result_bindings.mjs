export const mcpResultBindingRetentionId = "mcp-expired-result-bindings";

export const mcpResultBindingKeyColumns = ["organization_id", "space_id", "namespace", "execution_id"];

export function mcpResultBindingKeyMatchSql(child, parent) {
  return `(${mcpResultBindingKeyColumns.map(column => `${child}.${column}`).join(", ")}) =
          (${mcpResultBindingKeyColumns.map(column => `${parent}.${column}`).join(", ")})`;
}

const credentialExpiry = "(binding.body #>> '{credential,expiresAt}')";

const retiredExecutionDependents = [
  "platform_execution_idempotency", "platform_execution_leases", "platform_execution_outbox"
];

function expiredBindingPredicate(legacy) {
  const directDependents = ["platform_execution_attempt_refs", "platform_simulation_run_cursors",
    ...legacy.filter(table => table === "platform_execution_idempotency")];
  const attemptDependents = ["platform_execution_attempts",
    ...legacy.filter(table => table !== "platform_execution_idempotency")];
  const regclasses = (tables) => tables.map(table => `'${table}'::regclass`).join(", ");
  return `{target}.kind_id = 'mcp.oauth.result-scope'
  and {target}.status = 'bound' and {target}.finished_at is not null
  and {target}.current_attempt = 1 and {target}.max_attempts = 1
  and {target}.parent_execution_id is null and {target}.project_id is null and {target}.resource_id is null
  and exists (
    select 1 from platform_execution_records binding
    where ${mcpResultBindingKeyMatchSql("binding", "{target}")}
      and binding.body -> 'version' = '1'::jsonb
      and jsonb_typeof(binding.body -> 'resultId') = 'string'
      and binding.execution_id = 'mcp/oauth/result-scope/' || (binding.body ->> 'resultId')
      and binding.body #>> '{credential,kind}' = 'mcp_oauth'
      and (binding.body #>> '{credential,organizationId}', binding.body #>> '{credential,spaceId}',
           binding.body #>> '{credential,namespace}') = (binding.organization_id, binding.space_id, binding.namespace)
      and case when ${credentialExpiry} ~ '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$'
               and pg_input_is_valid(${credentialExpiry}, 'timestamptz')
           then ${credentialExpiry}::timestamptz < $1::timestamptz else false end
      and (
        select count(*) = 1 and bool_and(attempt.attempt = 1 and attempt.kind_id = binding.kind_id
          and attempt.status = 'bound' and attempt.finished_at is not null
          and jsonb_send(attempt.body) = jsonb_send(binding.body))
        from platform_execution_attempt_records attempt
        where ${mcpResultBindingKeyMatchSql("attempt", "binding")}
      )
  )
  and (select count(*) = 1 from platform_execution_attempt_refs ref where ${mcpResultBindingKeyMatchSql("ref", "{target}")})
  and not exists (select 1 from platform_executions child
    where (child.organization_id, child.space_id, child.namespace, child.parent_execution_id) =
          ({target}.organization_id, {target}.space_id, {target}.namespace, {target}.execution_id))
  ${["platform_simulation_run_cursors", ...legacy]
    .map(table => `and not exists (select 1 from ${table} dependent where ${mcpResultBindingKeyMatchSql("dependent", "{target}")})`)
    .join("\n  ")}
  and not exists (
    select 1 from pg_catalog.pg_constraint fk
    where fk.contype = 'f' and fk.confdeltype = 'c' and fk.conparentid = 0 and (
      (fk.confrelid = 'platform_executions'::regclass and fk.conrelid not in (${regclasses(directDependents)}))
      or (fk.confrelid = 'platform_execution_attempt_refs'::regclass and fk.conrelid not in (${regclasses(attemptDependents)}))
      or fk.confrelid = 'platform_execution_attempts'::regclass
    )
  )`;
}

export const mcpExpiredResultBindingPredicate = expiredBindingPredicate([]);

export async function resolveMcpResultBindingRetentionDefinition(client, definition) {
  if (definition.id !== mcpResultBindingRetentionId) return definition;
  const { rows } = await client.query(`select table_name from unnest($1::text[]) as legacy(table_name)
    where to_regclass(format('%I.%I', current_schema(), table_name)) is not null`, [retiredExecutionDependents]);
  const legacy = retiredExecutionDependents.filter(table => rows.some(row => row.table_name === table));
  return legacy.length ? { ...definition, predicate: expiredBindingPredicate(legacy) } : definition;
}

export function mcpResultBindingArchiveJoinSql(targetAlias = "target", left = false) {
  return `${left ? "left join" : "join"} platform_execution_records mcp_binding
    on ${mcpResultBindingKeyMatchSql("mcp_binding", targetAlias)}`;
}

export function mcpResultBindingArchiveRowJsonSql(rowJson, targetAlias = "target") {
  return `(${rowJson} || jsonb_build_object('body', mcp_binding.body,
    'executionAttemptRefs', (select coalesce(jsonb_agg(to_jsonb(ref) order by ref.attempt), '[]'::jsonb)
      from platform_execution_attempt_refs ref where ${mcpResultBindingKeyMatchSql("ref", targetAlias)}),
    'executionAttempts', (select coalesce(jsonb_agg(to_jsonb(saved_attempt) order by saved_attempt.attempt, saved_attempt.started_at), '[]'::jsonb)
      from platform_execution_attempts saved_attempt where ${mcpResultBindingKeyMatchSql("saved_attempt", targetAlias)})))`;
}
