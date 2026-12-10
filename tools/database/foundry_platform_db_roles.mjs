const ROLE_IDENTIFIER_PATTERN = /^[a-z_][a-z0-9_]*$/;
export const FOUNDRY_SCHEMA_GRANT_ROLE = "foundry_platform_app";

export function assertSafeDatabaseRoleIdentifier(value, label = "database role") {
  if (typeof value !== "string" || !ROLE_IDENTIFIER_PATTERN.test(value)) {
    throw new Error(`${label} must match ${ROLE_IDENTIFIER_PATTERN}.`);
  }
  return value;
}

function quoteSqlLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

export function schemaGrantRoleBootstrapSql() {
  return `do $foundry_schema_grant_role$
begin
  if not exists (select 1 from pg_roles where rolname = '${FOUNDRY_SCHEMA_GRANT_ROLE}') then
    create role ${FOUNDRY_SCHEMA_GRANT_ROLE}
      nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
  end if;
end
$foundry_schema_grant_role$;`;
}

export async function ensureFoundryPlatformSchemaGrantRole(client) {
  await client.query(schemaGrantRoleBootstrapSql());
  const posture = await client.query(
    `select rolname, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
       from pg_roles
      where rolname = $1`,
    [FOUNDRY_SCHEMA_GRANT_ROLE]
  );
  const row = posture.rows[0];
  if (!row || row.rolsuper === true || row.rolcreatedb === true || row.rolcreaterole === true
    || row.rolreplication === true || row.rolbypassrls === true) {
    throw new Error(`Schema grant role ${FOUNDRY_SCHEMA_GRANT_ROLE} is missing or privileged.`);
  }
  return row;
}

export function runtimeRoleBootstrapSql({ runtimeRole, runtimePassword }) {
  const role = assertSafeDatabaseRoleIdentifier(runtimeRole, "runtime database role");
  if (typeof runtimePassword !== "string" || runtimePassword.length < 24) {
    throw new Error("Runtime database role password must contain at least 24 characters.");
  }
  const roleLiteral = quoteSqlLiteral(role);
  const passwordLiteral = quoteSqlLiteral(runtimePassword);
  return `do $foundry_runtime_role$
declare
  runtime_role text := ${roleLiteral};
  runtime_password text := ${passwordLiteral};
  runtime_relation text;
begin
  if runtime_role = current_user then
    raise exception 'runtime role must differ from the migration role';
  end if;
  if not exists (select 1 from pg_roles where rolname = runtime_role) then
    execute format(
      'create role %I login password %L nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls',
      runtime_role,
      runtime_password
    );
  else
    execute format(
      'alter role %I with login password %L nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls',
      runtime_role,
      runtime_password
    );
  end if;

  execute format('grant connect on database %I to %I', current_database(), runtime_role);
  execute format('grant usage on schema public to %I', runtime_role);
  execute format('grant select, insert, update, delete on all tables in schema public to %I', runtime_role);
  execute format('grant usage, select, update on all sequences in schema public to %I', runtime_role);
  execute format('grant execute on all functions in schema public to %I', runtime_role);
  execute format('alter default privileges in schema public grant select, insert, update, delete on tables to %I', runtime_role);
  execute format('alter default privileges in schema public grant usage, select, update on sequences to %I', runtime_role);
  execute format('alter default privileges in schema public grant execute on functions to %I', runtime_role);

  -- These ledgers are append-only for the application. Retention and repair use the migration role.
  foreach runtime_relation in array array[
    'platform_events',
    'platform_transactions',
    'platform_resource_versions',
    'platform_auth_events',
    'platform_account_usage_observations'
  ] loop
    if to_regclass('public.' || runtime_relation) is not null then
      execute format('revoke update, delete on table public.%I from %I', runtime_relation, runtime_role);
    end if;
  end loop;

  if to_regclass('public.platform_project_resource_file_contents') is not null then
    execute format('revoke update on table public.platform_project_resource_file_contents from %I', runtime_role);
  end if;

  -- Only the publication trigger may change the derived Action lookup entries.
  if to_regclass('public.platform_foundry_config_action_publications') is not null then
    execute format('revoke insert, update, delete on table public.platform_foundry_config_action_publications from %I', runtime_role);
  end if;
  if to_regprocedure('public.platform_refresh_foundry_config_action_publications()') is not null then
    execute format('revoke execute on function public.platform_refresh_foundry_config_action_publications() from %I', runtime_role);
  end if;

  if to_regclass('public.platform_tool_result_references') is not null then
    execute format('revoke insert, update, delete on table public.platform_tool_result_references from %I', runtime_role);
  end if;
  if to_regprocedure('public.platform_sync_tool_result_references()') is not null then
    execute format('revoke execute on function public.platform_sync_tool_result_references() from %I', runtime_role);
  end if;
  if to_regprocedure('public.platform_update_tool_result_references(text,text,text,text,bytea,text[],text[])') is not null then
    execute format('revoke execute on function public.platform_update_tool_result_references(text,text,text,text,bytea,text[],text[]) from %I', runtime_role);
  end if;
  if to_regprocedure('public.platform_agent_run_tool_result_matches(text,text,text,text,text,jsonb)') is not null then
    execute format('revoke execute on function public.platform_agent_run_tool_result_matches(text,text,text,text,text,jsonb) from %I', runtime_role);
    execute format('revoke execute on function public.platform_sync_agent_run_tool_result_references() from %I', runtime_role);
    execute format('revoke update on table public.platform_execution_payload_blobs from %I', runtime_role);
  end if;

  -- The public support endpoint is write-only; operational readers use a separate privileged path.
  if to_regclass('public.platform_admin_contact_requests') is not null then
    execute format(
      'revoke select, update, delete on table public.platform_admin_contact_requests from %I',
      runtime_role
    );
    execute format('grant insert on table public.platform_admin_contact_requests to %I', runtime_role);
  end if;
end
$foundry_runtime_role$;

revoke create on schema public from public;`;
}

export async function bootstrapFoundryPlatformRuntimeRole(client, options) {
  const runtimeRole = assertSafeDatabaseRoleIdentifier(options.runtimeRole, "runtime database role");
  const current = await client.query(
    `select current_user as current_user,
            rolsuper,
            rolcreaterole
     from pg_roles
     where rolname = current_user`
  );
  const migrationRole = current.rows[0];
  if (!migrationRole || (migrationRole.rolsuper !== true && migrationRole.rolcreaterole !== true)) {
    throw new Error("Database migration role must be a superuser or have CREATEROLE to bootstrap the runtime role.");
  }
  if (migrationRole.current_user === runtimeRole) {
    throw new Error("Runtime database role must differ from the migration role.");
  }

  await client.query(runtimeRoleBootstrapSql(options));
  const posture = await client.query(
    `select rolname,
            rolsuper,
            rolcreatedb,
            rolcreaterole,
            rolreplication,
            rolbypassrls,
            (select count(*)::integer
               from pg_class c
               join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public'
                and c.relname like 'platform_%'
                and c.relowner = roles.oid) as owned_platform_relations
       from pg_roles roles
      where rolname = $1`,
    [runtimeRole]
  );
  const row = posture.rows[0];
  if (!row
      || row.rolsuper === true
      || row.rolcreatedb === true
      || row.rolcreaterole === true
      || row.rolreplication === true
      || row.rolbypassrls === true
      || Number(row.owned_platform_relations) !== 0) {
    throw new Error(`Runtime database role ${runtimeRole} failed the least-privilege posture check.`);
  }
  return row;
}
