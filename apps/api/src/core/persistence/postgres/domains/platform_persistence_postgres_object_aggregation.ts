import pg from "pg";
import { postgresMembershipSecurity, type PostgresMembershipAccess } from "./platform_persistence_postgres_membership_security.js";
import type {
  PlatformObjectAggregationBucket,
  PlatformObjectAggregationGroupBy,
  PlatformObjectAggregationMetric,
  PlatformObjectAggregationRange
} from "#shared/objects";
import type {
  PlatformObjectIndexAggregationOptions,
  PlatformObjectIndexAggregationResult,
  PlatformObjectIndexObjectListOptions,
  PlatformObjectIndexSavedSetMembershipExpression,
  PlatformObjectIndexSavedSetMembershipRetention,
  PlatformObjectIndexSavedSetMembershipScope
} from "../../../../platform/objects/index/platform_object_index_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import type { PostgresTenantSecurityScope } from "../platform_persistence_postgres_tenant.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import { postgresObjectTimeSeriesValueExpression } from "../platform_object_filter_expression_sql.js";

export async function aggregatePostgresObjects(options: {
  pool: pg.Pool;
  tenant: PostgresTenantSecurityScope;
  namespace: string;
  query: PlatformObjectIndexAggregationOptions;
  params: unknown[];
  where: string[];
  candidateSetSql?: string;
}): Promise<PlatformObjectIndexAggregationResult> {
  assertTenantScopedWhere(options.where);
  if (!options.query.groupBy) {
    return aggregatePostgresScalarObjects(options);
  }
  const definition = postgresObjectAggregationDefinition(options.params, options.query);
  const limitParam = pushParam(options.params, definition.queryLimit);
  const membership = postgresSavedSetMembershipForQuery(options.params, options.tenant, options.namespace, options.query);
  const tenantPredicateColumns = ["organization_id", "space_id", "namespace"];
  if (!tenantPredicateColumns.every((column) => options.where.some((predicate) => predicate.includes(column)))) {
    throw new Error("Object Index aggregation requires tenant predicates.");
  }
  const result = await queryPostgresTenant(
    options.pool,
    { ...options.tenant, security: options.query.security },
    `with ${postgresObjectSearchCandidateCte(options.candidateSetSql)}${membership.cteSql}filtered as materialized (
       select objects.object_type_id,
              objects.object_id,
              ${definition.groupSourceExpression} as group_source,
              ${definition.segmentSourceExpression ?? "null::jsonb"} as segment_source,
              ${definition.metricValueExpression} as metric_value
       from platform_active_indexed_objects_view objects
       ${postgresObjectSearchCandidateJoin(options.candidateSetSql)}
       ${membership.joinSql}
       where ${options.where.join(" and ")}
     ),
     total_count as (
       select count(*)::integer as total_objects
       from filtered
     ),
     expanded as (
       select filtered.object_type_id,
              filtered.object_id,
              group_values.value as group_value,
              segment_values.value as segment_value,
              filtered.metric_value
       from filtered
       cross join lateral jsonb_array_elements(
         case
           when jsonb_typeof(filtered.group_source) = 'array' then filtered.group_source
           when filtered.group_source is null then '[]'::jsonb
           else jsonb_build_array(filtered.group_source)
         end
       ) group_values(value)
       ${options.query.segmentBy
         ? `cross join lateral jsonb_array_elements(
              case
                when jsonb_typeof(filtered.segment_source) = 'array' then filtered.segment_source
                when filtered.segment_source is null then '[]'::jsonb
                else jsonb_build_array(filtered.segment_source)
              end
            ) segment_values(value)`
         : "cross join lateral (values (null::jsonb)) segment_values(value)"}
     ),
     bucketed as (
       select distinct object_type_id,
              object_id,
              ${definition.groupKeyExpression} as group_key,
              ${definition.segmentKeyExpression ?? "null::jsonb"} as segment_key,
              metric_value
       from expanded
     ),
     grouped as (
       select group_key, segment_key,
              count(*)::integer as object_count,
              ${definition.metricAggregateExpression} as metric_value
       from bucketed
       where group_key is not null
         ${options.query.segmentBy ? "and segment_key is not null" : ""}
       group by group_key, segment_key
     ),
     parent_counts as (
       select group_key,
              count(distinct (object_type_id, object_id))::integer as parent_object_count
       from bucketed
       where group_key is not null
         ${options.query.segmentBy ? "and segment_key is not null" : ""}
       group by group_key
     ),
     limited_groups as (
       select true as has_bucket,
              grouped.group_key,
              grouped.segment_key,
              grouped.object_count,
              grouped.metric_value,
              parent_counts.parent_object_count
       from grouped
       join parent_counts
         on parent_counts.group_key is not distinct from grouped.group_key
       order by grouped.object_count desc, grouped.group_key::text asc, grouped.segment_key::text asc
       limit $${limitParam}
     )
     select limited_groups.has_bucket,
            limited_groups.group_key,
            limited_groups.segment_key,
            limited_groups.object_count,
            limited_groups.metric_value,
            limited_groups.parent_object_count,
            total_count.total_objects
     from total_count
     left join limited_groups on true
     order by limited_groups.object_count desc nulls last,
              limited_groups.group_key::text asc nulls last,
              limited_groups.segment_key::text asc nulls last`,
    options.params
  );
  const returned = result.rows
    .filter((row) => row.has_bucket)
    .map((row) => ({
      key: row.group_key ?? null,
      ...(options.query.segmentBy ? { segmentKey: row.segment_key ?? null } : {}),
      objectCount: Number(row.object_count),
      ...(row.parent_object_count === null || row.parent_object_count === undefined
        ? {}
        : { parentObjectCount: Number(row.parent_object_count) }),
      metricValue: postgresAggregationMetricValue(row.metric_value, options.query.metric)
    }));
  const limit = aggregationRequestLimit(options.query.limit);
  return {
    totalObjects: Number(result.rows[0]?.total_objects ?? 0),
    buckets: options.query.segmentBy
      ? postgresSegmentedBuckets(options.query, returned, limit)
      : postgresTwoDimensionalBuckets(options.query, returned, limit)
  };
}

async function aggregatePostgresScalarObjects(options: {
  pool: pg.Pool;
  tenant: PostgresTenantSecurityScope;
  namespace: string;
  query: PlatformObjectIndexAggregationOptions;
  params: unknown[];
  where: string[];
  candidateSetSql?: string;
}): Promise<PlatformObjectIndexAggregationResult> {
  assertTenantScopedWhere(options.where);
  const metric = postgresObjectAggregationMetric(options.params, options.query);
  const membership = postgresSavedSetMembershipForQuery(options.params, options.tenant, options.namespace, options.query);
  const tenantPredicateColumns = ["organization_id", "space_id", "namespace"];
  if (!tenantPredicateColumns.every((column) => options.where.some((predicate) => predicate.includes(column)))) {
    throw new Error("Object Index aggregation requires tenant predicates.");
  }
  const result = await queryPostgresTenant(
    options.pool,
    { ...options.tenant, security: options.query.security },
    `with ${postgresObjectSearchCandidateCte(options.candidateSetSql)}${membership.cteSql}filtered as materialized (
       select ${metric.metricValueExpression} as metric_value
       from platform_active_indexed_objects_view objects
       ${postgresObjectSearchCandidateJoin(options.candidateSetSql)}
       ${membership.joinSql}
       where ${options.where.join(" and ")}
     )
     select count(*)::integer as total_objects,
            ${metric.metricAggregateExpression} as metric_value
     from filtered`,
    options.params
  );
  const row = result.rows[0];
  return {
    totalObjects: Number(row?.total_objects ?? 0),
    value: postgresAggregationMetricValue(row?.metric_value, options.query.metric),
    buckets: []
  };
}

export function postgresObjectSearchCandidateCte(candidateSetSql: string | undefined): string {
  return candidateSetSql
    ? `matched_object_keys as materialized (
         ${candidateSetSql}
       ),
       `
    : "";
}

export function postgresObjectSearchCandidateJoin(candidateSetSql: string | undefined): string {
  return candidateSetSql
    ? `join matched_object_keys search_candidates
         on search_candidates.object_key = objects.object_key`
    : "";
}

export interface PostgresSavedSetMembershipSql {
  cteSql: string;
  joinSql: string;
}

export function postgresSavedSetMembershipForQuery(
  params: unknown[],
  tenant: PlatformTenantScope,
  namespace: string,
  options: PlatformObjectIndexObjectListOptions,
): PostgresSavedSetMembershipSql {
  const expression = options.savedSetMembershipExpression;
  return expression
    ? postgresSavedSetMembershipExpression(params, tenant, namespace, expression.expression, expression.targetIdentity, options)
    : postgresSavedSetMembershipScope(params, tenant, namespace, options.savedSetMembership);
}

export function postgresSavedSetMembershipScope(
  params: unknown[],
  tenant: PlatformTenantScope,
  namespace: string,
  scope: PlatformObjectIndexSavedSetMembershipScope | undefined
): PostgresSavedSetMembershipSql {
  if (!scope) return { cteSql: "", joinSql: "" };
  const sourceObjectSetId = requiredMembershipText(scope.sourceObjectSetId, "sourceObjectSetId");
  const sourceObjectTypeId = requiredMembershipText(scope.sourceObjectTypeId, "sourceObjectTypeId");
  const organizationParam = pushParam(params, tenant.organizationId);
  const spaceParam = pushParam(params, tenant.spaceId);
  const namespaceParam = pushParam(params, namespace);
  const objectSetParam = pushParam(params, sourceObjectSetId);
  const sourceTypeParam = pushParam(params, sourceObjectTypeId);
  const ctes = [
    `saved_set_membership_0 as materialized (
       select distinct members.object_id
       from platform_object_set_members members
       where members.organization_id = $${organizationParam}
         and members.space_id = $${spaceParam}
         and members.namespace = $${namespaceParam}
         and members.collection_kind = 'saved_object_set'
         and members.object_set_id = $${objectSetParam}
         and members.object_type_id = $${sourceTypeParam}
     )`
  ];
  let currentAlias = "saved_set_membership_0";
  scope.traversal.forEach((step, index) => {
    const sourceType = requiredMembershipText(step.sourceObjectTypeId, `traversal[${index}].sourceObjectTypeId`);
    const targetType = requiredMembershipText(step.targetObjectTypeId, `traversal[${index}].targetObjectTypeId`);
    const linkType = requiredMembershipText(step.linkTypeId, `traversal[${index}].linkTypeId`);
    if (step.direction !== "outgoing" && step.direction !== "incoming") {
      throw new Error(`Saved ObjectSet membership traversal[${index}] has an invalid direction.`);
    }
    const stepOrganizationParam = pushParam(params, tenant.organizationId);
    const stepSpaceParam = pushParam(params, tenant.spaceId);
    const stepNamespaceParam = pushParam(params, namespace);
    const sourceTypeParam = pushParam(params, sourceType);
    const targetTypeParam = pushParam(params, targetType);
    const linkTypeParam = pushParam(params, linkType);
    const nextAlias = `saved_set_membership_${index + 1}`;
    const sourceObjectColumn = step.direction === "outgoing"
      ? "links.source_object_id"
      : "links.target_object_id";
    const resultObjectColumn = step.direction === "outgoing"
      ? "links.target_object_id"
      : "links.source_object_id";
    const physicalSourceTypeColumn = step.direction === "outgoing"
      ? "links.source_object_type_id"
      : "links.target_object_type_id";
    const physicalTargetTypeColumn = step.direction === "outgoing"
      ? "links.target_object_type_id"
      : "links.source_object_type_id";
    ctes.push(
      `${nextAlias} as materialized (
         select distinct ${resultObjectColumn} as object_id
         from platform_active_object_links_view links
         join ${currentAlias} source_members
           on source_members.object_id = ${sourceObjectColumn}
         where links.organization_id = $${stepOrganizationParam}
           and links.space_id = $${stepSpaceParam}
           and links.namespace = $${stepNamespaceParam}
           and ${physicalSourceTypeColumn} = $${sourceTypeParam}
           and ${physicalTargetTypeColumn} = $${targetTypeParam}
           and links.link_type_id = $${linkTypeParam}
       )`
    );
    currentAlias = nextAlias;
  });
  const targetJoinExpression = scope.targetIdentity.kind === "object_id"
    ? "objects.object_id"
    : `((objects.payload -> 'properties' -> $${pushParam(
        params,
        requiredMembershipText(scope.targetIdentity.propertyId, "targetIdentity.propertyId")
      )}) #>> '{}')`;
  return {
    cteSql: `${ctes.join(",\n     ")},\n     `,
    joinSql: `join ${currentAlias} saved_set_membership
         on ${targetJoinExpression} = saved_set_membership.object_id`
  };
}

export function postgresSavedSetMembershipExpression(
  params: unknown[],
  tenant: PlatformTenantScope,
  namespace: string,
  expression: PlatformObjectIndexSavedSetMembershipExpression,
  targetIdentity: PlatformObjectIndexSavedSetMembershipScope["targetIdentity"],
  access?: PostgresMembershipAccess,
): PostgresSavedSetMembershipSql {
  const ctes: string[] = [];
  const secured = postgresMembershipSecurity(params, tenant, namespace, access, ctes);
  let sequence = 0;
  const compile = (node: PlatformObjectIndexSavedSetMembershipExpression): string => {
    if (node.kind === "empty") {
      const alias = `saved_set_expression_${sequence++}`;
      ctes.push(`${alias} as materialized (select null::text as object_id where false)`);
      return alias;
    }
    if (node.kind === "scope") {
      return compileScope(node.scope);
    }
    if (node.kind === "difference") {
      const base = compile(node.base);
      const subtract = compile(node.subtract);
      const alias = `saved_set_expression_${sequence++}`;
      ctes.push(`${alias} as materialized (
         select object_id from ${base}
         except
         select object_id from ${subtract}
       )`);
      return alias;
    }
    if (!node.operands.length) {
      throw new Error(`Saved ObjectSet membership ${node.kind} requires at least one operand.`);
    }
    const operands = node.operands.map(compile);
    const alias = `saved_set_expression_${sequence++}`;
    const operator = node.kind === "union" ? "union" : "intersect";
    ctes.push(`${alias} as materialized (
       ${operands.map((operand) => `select object_id from ${operand}`).join(`\n       ${operator}\n       `)}
     )`);
    return alias;
  };
  const compileScope = (
    scope: Omit<PlatformObjectIndexSavedSetMembershipScope, "targetIdentity">
  ): string => {
    const scopeId = sequence++;
    const sourceObjectSetId = requiredMembershipText(scope.sourceObjectSetId, "sourceObjectSetId");
    const sourceObjectTypeId = requiredMembershipText(scope.sourceObjectTypeId, "sourceObjectTypeId");
    const aliasAt = (step: number) => `saved_set_scope_${scopeId}_${step}`;
    let currentAlias = aliasAt(0);
    if (scope.currentSourceQuery) {
      const predicates = secured.where(sourceObjectTypeId, scope.currentSourceQuery);
      ctes.push(`${currentAlias} as materialized (
        select distinct objects.object_id from platform_active_indexed_objects_view objects
        where ${predicates}
      )`);
    } else {
      const sourceRows = secured.rows(sourceObjectTypeId);
      ctes.push(`${currentAlias} as materialized (
       select distinct members.object_id
       from platform_object_set_members members
       join ${sourceRows} source_objects on source_objects.object_id = members.object_id
       where members.organization_id = $${pushParam(params, tenant.organizationId)}
         and members.space_id = $${pushParam(params, tenant.spaceId)}
         and members.namespace = $${pushParam(params, namespace)}
         and members.collection_kind = 'saved_object_set'
         and members.object_set_id = $${pushParam(params, sourceObjectSetId)}
         and members.object_type_id = $${pushParam(params, sourceObjectTypeId)}
     )`);
    }
    let outputStep = 1;
    if (scope.retention?.afterTraversal === 0) {
      currentAlias = compileRetention(scope.retention, currentAlias, aliasAt(outputStep++));
    }
    scope.traversal.forEach((step, index) => {
      const sourceType = requiredMembershipText(step.sourceObjectTypeId, `traversal[${index}].sourceObjectTypeId`);
      const targetType = requiredMembershipText(step.targetObjectTypeId, `traversal[${index}].targetObjectTypeId`);
      const linkType = requiredMembershipText(step.linkTypeId, `traversal[${index}].linkTypeId`);
      if (step.direction !== "outgoing" && step.direction !== "incoming") {
        throw new Error(`Saved ObjectSet membership traversal[${index}] has an invalid direction.`);
      }
      const nextAlias = aliasAt(outputStep++);
      const targetRows = secured.rows(targetType);
      const sourceRows = secured.rows(sourceType);
      const sourceObjectColumn = step.direction === "outgoing"
        ? "links.source_object_id"
        : "links.target_object_id";
      const resultObjectColumn = step.direction === "outgoing"
        ? "links.target_object_id"
        : "links.source_object_id";
      const physicalSourceTypeColumn = step.direction === "outgoing"
        ? "links.source_object_type_id"
        : "links.target_object_type_id";
      const physicalTargetTypeColumn = step.direction === "outgoing"
        ? "links.target_object_type_id"
        : "links.source_object_type_id";
      ctes.push(`${nextAlias} as materialized (
         select distinct ${resultObjectColumn} as object_id
         from platform_active_object_links_view links
         join ${currentAlias} source_members
           on source_members.object_id = ${sourceObjectColumn}
         join ${sourceRows} source_objects on source_objects.object_id = ${sourceObjectColumn}
         join ${targetRows} target_objects on target_objects.object_id = ${resultObjectColumn}
         where links.organization_id = $${pushParam(params, tenant.organizationId)}
           and links.space_id = $${pushParam(params, tenant.spaceId)}
           and links.namespace = $${pushParam(params, namespace)}
           and ${physicalSourceTypeColumn} = $${pushParam(params, sourceType)}
           and ${physicalTargetTypeColumn} = $${pushParam(params, targetType)}
           and links.link_type_id = $${pushParam(params, linkType)}
       )`);
      currentAlias = nextAlias;
      if (scope.retention?.afterTraversal === index + 1) {
        currentAlias = compileRetention(scope.retention, currentAlias, aliasAt(outputStep++));
      }
    });
    if (scope.retention && (
      !Number.isSafeInteger(scope.retention.afterTraversal)
      || scope.retention.afterTraversal < 0
      || scope.retention.afterTraversal > scope.traversal.length
    )) {
      throw new Error("Saved ObjectSet membership retention position is outside the traversal.");
    }
    return currentAlias;
  };
  const compileRetention = (
    retention: PlatformObjectIndexSavedSetMembershipRetention,
    inputAlias: string,
    alias: string
  ): string => {
    const retainedRows = secured.rows("objectTypeId" in retention ? retention.objectTypeId : retention.logObjectTypeId);
    if (retention.kind === "current_property") {
      if (!retention.values.length) throw new Error("Current-property membership retention requires values.");
      const valueParams = retention.values.map((value) => `$${pushParam(params, value)}`);
      const propertyParam = pushParam(params, requiredMembershipText(retention.propertyId, "retention.propertyId"));
      ctes.push(`${alias} as materialized (
         select distinct input_members.object_id
         from ${inputAlias} input_members
         join ${retainedRows} retained_objects
           on retained_objects.organization_id = $${pushParam(params, tenant.organizationId)}
          and retained_objects.space_id = $${pushParam(params, tenant.spaceId)}
          and retained_objects.namespace = $${pushParam(params, namespace)}
          and retained_objects.object_type_id = $${pushParam(params, requiredMembershipText(retention.objectTypeId, "retention.objectTypeId"))}
          and retained_objects.object_id = input_members.object_id
         where ((retained_objects.payload -> 'properties' -> $${propertyParam}) #>> '{}') in (${valueParams.join(", ")})
       )`);
      return alias;
    }
    if (retention.kind === "current_property_not_in") {
      if (!retention.values.length) throw new Error("Current-property exclusion retention requires values.");
      const valueParams = retention.values.map((value) => `$${pushParam(params, value)}`);
      const propertyParam = pushParam(params, requiredMembershipText(retention.propertyId, "retention.propertyId"));
      ctes.push(`${alias} as materialized (
         select distinct input_members.object_id
         from ${inputAlias} input_members
         join ${retainedRows} retained_objects
           on retained_objects.organization_id = $${pushParam(params, tenant.organizationId)}
          and retained_objects.space_id = $${pushParam(params, tenant.spaceId)}
          and retained_objects.namespace = $${pushParam(params, namespace)}
          and retained_objects.object_type_id = $${pushParam(params, requiredMembershipText(retention.objectTypeId, "retention.objectTypeId"))}
          and retained_objects.object_id = input_members.object_id
         where coalesce(((retained_objects.payload -> 'properties' -> $${propertyParam}) #>> '{}') not in (${valueParams.join(", ")}), true)
       )`);
      return alias;
    }
    if (retention.kind === "process_history") {
      const processParam = pushParam(params, requiredMembershipText(retention.fields.processId, "retention.fields.processId"));
      const completeParam = pushParam(params, requiredMembershipText(retention.fields.historyComplete, "retention.fields.historyComplete"));
      const segmentParam = retention.fields.historySegmentId
        ? pushParam(params, requiredMembershipText(retention.fields.historySegmentId, "retention.fields.historySegmentId")) : undefined;
      const segment = segmentParam === undefined ? undefined : `(logs.payload -> 'properties' -> $${segmentParam})`;
      ctes.push(`${alias} as materialized (
         select input_members.object_id
         from ${inputAlias} input_members
         left join ${retainedRows} logs
           on logs.organization_id = $${pushParam(params, tenant.organizationId)}
          and logs.space_id = $${pushParam(params, tenant.spaceId)}
          and logs.namespace = $${pushParam(params, namespace)}
          and logs.object_type_id = $${pushParam(params, requiredMembershipText(retention.logObjectTypeId, "retention.logObjectTypeId"))}
          and ((logs.payload -> 'properties' -> $${processParam}) #>> '{}') = input_members.object_id
         group by input_members.object_id
         having not bool_and(coalesce((logs.payload -> 'properties' -> $${completeParam}) = 'true'::jsonb, false))
           ${segment ? `or not bool_and(coalesce(jsonb_typeof(${segment}) = 'string' and nullif(btrim(${segment} #>> '{}'), '') is not null, false))
           or count(distinct ${segment}) <> 1` : ""}
       )`);
      return alias;
    }
    if (retention.kind === "process_conformance") {
      if (!retention.allowedStates.length) {
        throw new Error("Process-conformance membership retention requires allowed states.");
      }
      const processParam = pushParam(params, requiredMembershipText(retention.fields.processId, "retention.fields.processId"));
      const oldStateParam = pushParam(params, requiredMembershipText(retention.fields.oldState, "retention.fields.oldState"));
      const newStateParam = pushParam(params, requiredMembershipText(retention.fields.newState, "retention.fields.newState"));
      const actionParam = retention.fields.actionTypeRid
        ? pushParam(params, requiredMembershipText(retention.fields.actionTypeRid, "retention.fields.actionTypeRid"))
        : undefined;
      if (retention.allowedActionTypeRids?.length && actionParam === undefined) {
        throw new Error("Process-conformance Action retention requires an Action type field binding.");
      }
      const allowedStates = retention.allowedStates
        .map((value) => `$${pushParam(params, value)}`)
        .join(", ");
      const allowedTransitions = retention.allowedTransitions.map((transition) =>
        `(log_old_state = $${pushParam(params, transition.oldState)} and log_new_state = $${pushParam(params, transition.newState)})`
      );
      const allowedActions = (retention.allowedActionTypeRids ?? []).map((value) =>
        `log_action_type_rid = $${pushParam(params, value)}`
      );
      const transitionAllowed = [...allowedTransitions, ...allowedActions];
      const transitionDeviation = transitionAllowed.length
        ? `(nullif(log_old_state, '') is not null and not (${transitionAllowed.join(" or ")}))`
        : `nullif(log_old_state, '') is not null`;
      const rawAlias = `${alias}_conformance_logs`;
      ctes.push(`${rawAlias} as materialized (
         select input_members.object_id,
                ((logs.payload -> 'properties' -> $${oldStateParam}) #>> '{}') as log_old_state,
                ((logs.payload -> 'properties' -> $${newStateParam}) #>> '{}') as log_new_state,
                ${actionParam === undefined ? "null::text" : `((logs.payload -> 'properties' -> $${actionParam}) #>> '{}')`} as log_action_type_rid
         from ${inputAlias} input_members
         join ${retainedRows} logs
           on logs.organization_id = $${pushParam(params, tenant.organizationId)}
          and logs.space_id = $${pushParam(params, tenant.spaceId)}
          and logs.namespace = $${pushParam(params, namespace)}
          and logs.object_type_id = $${pushParam(params, requiredMembershipText(retention.logObjectTypeId, "retention.logObjectTypeId"))}
          and ((logs.payload -> 'properties' -> $${processParam}) #>> '{}') = input_members.object_id
       )`);
      ctes.push(`${alias} as materialized (
         select distinct object_id
         from ${rawAlias}
         where coalesce(log_new_state not in (${allowedStates}), true)
            or ${transitionDeviation}
       )`);
      return alias;
    }
    if (retention.kind === "process_path") {
      if (!retention.paths.length || retention.paths.some((path) => !path.length)) {
        throw new Error("Process-path membership retention requires non-empty paths.");
      }
      const processParam = pushParam(params, requiredMembershipText(retention.fields.processId, "retention.fields.processId"));
      const timestampParam = pushParam(params, requiredMembershipText(retention.fields.timestamp, "retention.fields.timestamp"));
      const pathParam = pushParam(params, requiredMembershipText(retention.fields.path, "retention.fields.path"));
      const completeValue = retention.fields.historyComplete
        ? `(logs.payload -> 'properties' -> $${pushParam(params, requiredMembershipText(retention.fields.historyComplete, "retention.fields.historyComplete"))}) = 'true'::jsonb`
        : "true";
      const pathValues = retention.paths.map((path, index) => `$${pushParam(
        params,
        serializedPostgresJsonbValue(path, {
          valueLabel: `Saved ObjectSet process path ${index}`
        }).json
      )}::jsonb`);
      const rankedAlias = `${alias}_ranked`;
      ctes.push(`${rankedAlias} as materialized (
         select input_members.object_id,
                case
                  when jsonb_typeof(logs.payload -> 'properties' -> $${pathParam}) = 'string'
                    then ((logs.payload -> 'properties' -> $${pathParam}) #>> '{}')::jsonb
                  else logs.payload -> 'properties' -> $${pathParam}
                end as process_path,
                ${completeValue} as history_complete,
                row_number() over (
                  partition by input_members.object_id
                  order by ((logs.payload -> 'properties' -> $${timestampParam}) #>> '{}')::timestamptz desc,
                           logs.object_id desc
                ) as log_rank
         from ${inputAlias} input_members
         join ${retainedRows} logs
           on logs.organization_id = $${pushParam(params, tenant.organizationId)}
          and logs.space_id = $${pushParam(params, tenant.spaceId)}
          and logs.namespace = $${pushParam(params, namespace)}
          and logs.object_type_id = $${pushParam(params, requiredMembershipText(retention.logObjectTypeId, "retention.logObjectTypeId"))}
          and ((logs.payload -> 'properties' -> $${processParam}) #>> '{}') = input_members.object_id
       )`);
      ctes.push(`${alias} as materialized (
         select object_id
         from ${rankedAlias}
         where log_rank = 1
           and history_complete is true
           and process_path in (${pathValues.join(", ")})
       )`);
      return alias;
    }
    if (retention.kind === "process_duration") {
      if (!retention.ranges.length || retention.ranges.some((range) =>
        !Number.isFinite(range.minInclusive)
        || (range.maxExclusive !== undefined && (
          !Number.isFinite(range.maxExclusive) || range.maxExclusive <= range.minInclusive
        ))
      )) {
        throw new Error("Process-duration membership retention requires valid ranges.");
      }
      const fields = retention.fields;
      const processParam = pushParam(params, requiredMembershipText(fields.processId, "retention.fields.processId"));
      const oldStateParam = pushParam(params, requiredMembershipText(fields.oldState, "retention.fields.oldState"));
      const newStateParam = pushParam(params, requiredMembershipText(fields.newState, "retention.fields.newState"));
      const durationParam = pushParam(params, requiredMembershipText(fields.durationMillis, "retention.fields.durationMillis"));
      const actionParam = fields.actionTypeRid
        ? pushParam(params, requiredMembershipText(fields.actionTypeRid, "retention.fields.actionTypeRid"))
        : undefined;
      const eventPredicates: string[] = [];
      if (retention.oldStates?.length) {
        eventPredicates.push(`log_old_state in (${retention.oldStates.map((value) => `$${pushParam(params, value)}`).join(", ")})`);
      }
      if (retention.newStates?.length) {
        eventPredicates.push(`log_new_state in (${retention.newStates.map((value) => `$${pushParam(params, value)}`).join(", ")})`);
      }
      for (const transition of retention.transitions ?? []) {
        eventPredicates.push(`(log_old_state = $${pushParam(params, transition.oldState)} and log_new_state = $${pushParam(params, transition.newState)})`);
      }
      if (retention.actionTypeRids?.length) {
        if (actionParam === undefined) throw new Error("Process-duration Action scope requires an Action field.");
        eventPredicates.push(`log_action_type_rid in (${retention.actionTypeRids.map((value) => `$${pushParam(params, value)}`).join(", ")})`);
      }
      const rawAlias = `${alias}_durations`;
      ctes.push(`${rawAlias} as materialized (
         select input_members.object_id,
                ((logs.payload -> 'properties' -> $${oldStateParam}) #>> '{}') as log_old_state,
                ((logs.payload -> 'properties' -> $${newStateParam}) #>> '{}') as log_new_state,
                ${actionParam === undefined ? "null::text" : `((logs.payload -> 'properties' -> $${actionParam}) #>> '{}')`} as log_action_type_rid,
                nullif((logs.payload -> 'properties' -> $${durationParam}) #>> '{}', '')::double precision as duration_millis
         from ${inputAlias} input_members
         join ${retainedRows} logs
           on logs.organization_id = $${pushParam(params, tenant.organizationId)}
          and logs.space_id = $${pushParam(params, tenant.spaceId)}
          and logs.namespace = $${pushParam(params, namespace)}
          and logs.object_type_id = $${pushParam(params, requiredMembershipText(retention.logObjectTypeId, "retention.logObjectTypeId"))}
          and ((logs.payload -> 'properties' -> $${processParam}) #>> '{}') = input_members.object_id
       )`);
      const rangePredicate = (valueExpression: string) => retention.ranges.map((range) => {
        const minimum = `$${pushParam(params, range.minInclusive)}::double precision`;
        const maximum = range.maxExclusive === undefined
          ? null
          : `$${pushParam(params, range.maxExclusive)}::double precision`;
        return `(${valueExpression} >= ${minimum}${maximum ? ` and ${valueExpression} < ${maximum}` : ""})`;
      }).join(" or ");
      const eventWhere = eventPredicates.length
        ? `and (${eventPredicates.map((predicate) => `(${predicate})`).join(" or ")})`
        : "";
      ctes.push(`${alias} as materialized (
         select distinct object_id
         from ${rawAlias}
         where duration_millis is not null
           ${eventWhere}
           and (${rangePredicate("duration_millis")})
       )`);
      return alias;
    }
    const fields = retention.fields;
    const processPropertyParam = pushParam(params, requiredMembershipText(fields.processId, "retention.fields.processId"));
    const oldStateParam = pushParam(params, requiredMembershipText(fields.oldState, "retention.fields.oldState"));
    const newStateParam = pushParam(params, requiredMembershipText(fields.newState, "retention.fields.newState"));
    const timestampParam = pushParam(params, requiredMembershipText(fields.timestamp, "retention.fields.timestamp"));
    const actionParam = fields.actionTypeRid
      ? pushParam(params, requiredMembershipText(fields.actionTypeRid, "retention.fields.actionTypeRid"))
      : undefined;
    const states = retention.states ?? [];
    const transitions = retention.transitions ?? [];
    const actionTypeRids = retention.actionTypeRids ?? [];
    if (!states.length && !transitions.length && !actionTypeRids.length) {
      throw new Error("Process-log membership retention requires a state, transition, or Action predicate.");
    }
    if (actionTypeRids.length && actionParam === undefined) {
      throw new Error("Process-log Action retention requires an Action type field binding.");
    }
    const predicates: string[] = [];
    if (states.length) {
      predicates.push(`log_new_state in (${states.map((value) => `$${pushParam(params, value)}`).join(", ")})`);
    }
    for (const transition of transitions) {
      predicates.push(`(log_old_state = $${pushParam(params, transition.oldState)} and log_new_state = $${pushParam(params, transition.newState)})`);
    }
    if (actionTypeRids.length) {
      predicates.push(`log_action_type_rid in (${actionTypeRids.map((value) => `$${pushParam(params, value)}`).join(", ")})`);
    }
    const rawAlias = `${alias}_logs`;
    ctes.push(`${rawAlias} as materialized (
       select input_members.object_id,
              ((logs.payload -> 'properties' -> $${oldStateParam}) #>> '{}') as log_old_state,
              ((logs.payload -> 'properties' -> $${newStateParam}) #>> '{}') as log_new_state,
              ${actionParam === undefined ? "null::text" : `((logs.payload -> 'properties' -> $${actionParam}) #>> '{}')`} as log_action_type_rid,
              ((logs.payload -> 'properties' -> $${timestampParam}) #>> '{}')::timestamptz as log_timestamp,
              logs.object_id as log_object_id
       from ${inputAlias} input_members
       join ${retainedRows} logs
         on logs.organization_id = $${pushParam(params, tenant.organizationId)}
        and logs.space_id = $${pushParam(params, tenant.spaceId)}
        and logs.namespace = $${pushParam(params, namespace)}
        and logs.object_type_id = $${pushParam(params, requiredMembershipText(retention.logObjectTypeId, "retention.logObjectTypeId"))}
        and ((logs.payload -> 'properties' -> $${processPropertyParam}) #>> '{}') = input_members.object_id
     )`);
    if (retention.occurrence === "ever") {
      ctes.push(`${alias} as materialized (
         select distinct object_id
         from ${rawAlias}
         where ${predicates.map((predicate) => `(${predicate})`).join(" or ")}
       )`);
      return alias;
    }
    const rankedAlias = `${alias}_ranked`;
    ctes.push(`${rankedAlias} as materialized (
       select *, row_number() over (
         partition by object_id
         order by log_timestamp desc, log_object_id desc
       ) as transition_rank
       from ${rawAlias}
       where log_old_state is not null or log_action_type_rid is not null
     )`);
    ctes.push(`${alias} as materialized (
       select object_id
       from ${rankedAlias}
       where transition_rank = 1
         and (${predicates.map((predicate) => `(${predicate})`).join(" or ")})
     )`);
    return alias;
  };

  const finalAlias = compile(expression);
  const targetJoinExpression = targetIdentity.kind === "object_id"
    ? "objects.object_id"
    : `((objects.payload -> 'properties' -> $${pushParam(
        params,
        requiredMembershipText(targetIdentity.propertyId, "targetIdentity.propertyId")
      )}) #>> '{}')`;
  return {
    cteSql: `${ctes.join(",\n     ")},\n     `,
    joinSql: `join ${finalAlias} saved_set_membership
         on ${targetJoinExpression} = saved_set_membership.object_id`
  };
}

function requiredMembershipText(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized) throw new Error(`Saved ObjectSet membership ${field} is required.`);
  return normalized;
}

function assertTenantScopedWhere(where: string[]): void {
  for (const column of ["organization_id", "space_id", "namespace"]) {
    if (!where.some((predicate) => predicate.toLowerCase().includes(column))) {
      throw new Error(`Object Index aggregation requires a tenant-scoped ${column} predicate.`);
    }
  }
}

interface PostgresObjectAggregationDefinition {
  groupSourceExpression: string;
  groupKeyExpression: string;
  segmentSourceExpression?: string;
  segmentKeyExpression?: string;
  metricValueExpression: string;
  metricAggregateExpression: string;
  queryLimit: number;
}

function postgresObjectAggregationDefinition(
  params: unknown[],
  options: PlatformObjectIndexAggregationOptions
): PostgresObjectAggregationDefinition {
  const groupBy = options.groupBy;
  if (!groupBy) throw new Error("Grouped Object Index aggregation requires groupBy.");
  const groupSourceExpression = postgresAggregationGroupSourceExpression(params, groupBy);
  const groupKeyExpression = postgresGroupingKeyExpression(params, groupBy, "group_value");
  const segmentSourceExpression = options.segmentBy
    ? postgresAggregationGroupSourceExpression(params, options.segmentBy)
    : undefined;
  const segmentKeyExpression = options.segmentBy
    ? postgresGroupingKeyExpression(params, options.segmentBy, "segment_value")
    : undefined;
  const requestedLimit = aggregationRequestLimit(options.limit);
  return {
    groupSourceExpression,
    groupKeyExpression,
    ...(segmentSourceExpression ? { segmentSourceExpression } : {}),
    ...(segmentKeyExpression ? { segmentKeyExpression } : {}),
    ...postgresObjectAggregationMetric(params, options),
    queryLimit: [groupBy, options.segmentBy].some((grouping) =>
      grouping?.kind === "fixed_width" || grouping?.kind === "temporal")
      ? 10_000
      : options.segmentBy
        ? requestedLimit
        : groupBy.kind === "ranges"
          ? groupBy.ranges.length
          : groupingBucketLimit(groupBy, requestedLimit)
  };
}

function postgresAggregationGroupSourceExpression(
  params: unknown[],
  grouping: PlatformObjectAggregationGroupBy
): string {
  if (grouping.timeSeries) {
    return postgresObjectTimeSeriesValueExpression(
      params,
      "objects",
      grouping.propertyId,
      grouping.timeSeries
    );
  }
  const propertyParam = pushParam(params, grouping.propertyId);
  return `objects.payload -> 'properties' -> $${propertyParam}`;
}

function postgresGroupingKeyExpression(
  params: unknown[],
  grouping: PlatformObjectAggregationGroupBy,
  valueColumn: "group_value" | "segment_value"
): string {
  if (grouping.kind === "values") return valueColumn;
  if (grouping.kind === "fixed_width" || grouping.kind === "temporal") {
    const kindParam = pushParam(params, grouping.kind);
    const widthParam = pushParam(params, grouping.kind === "fixed_width" ? grouping.width : null);
    const valueTypeParam = pushParam(
      params,
      grouping.kind === "temporal" ? grouping.valueType : null
    );
    const unitParam = pushParam(params, grouping.kind === "temporal" ? grouping.unit : null);
    const sizeParam = pushParam(
      params,
      grouping.kind === "temporal" ? grouping.size ?? 1 : null
    );
    return `platform_object_aggregation_bucket_key(
      ${valueColumn},
      $${kindParam}::text,
      $${widthParam}::numeric,
      $${valueTypeParam}::text,
      $${unitParam}::text,
      $${sizeParam}::integer
    )`;
  }
  const branches = grouping.ranges.map((range) => {
    const minParam = pushParam(params, range.min);
    const maxParam = pushParam(params, range.max);
    const keyParam = pushParam(params, serializedPostgresJsonbValue(
      rangeBucketKey(range),
      { valueLabel: "Object aggregation range key" }
    ).json);
    return `when jsonb_typeof(${valueColumn}) = 'number'
                and (${valueColumn} #>> '{}')::numeric >= $${minParam}::numeric
                and (${valueColumn} #>> '{}')::numeric < $${maxParam}::numeric
               then $${keyParam}::jsonb`;
  });
  return `(case ${branches.join("\n")} else null end)`;
}

function postgresObjectAggregationMetric(
  params: unknown[],
  options: PlatformObjectIndexAggregationOptions
): Pick<PostgresObjectAggregationDefinition, "metricValueExpression" | "metricAggregateExpression"> {
  if (options.metric.operation === "count") {
    return {
      metricValueExpression: "null::numeric",
      metricAggregateExpression: "count(*)::double precision"
    };
  }
  const propertyExpression = options.metric.timeSeries
    ? postgresObjectTimeSeriesValueExpression(
      params,
      "objects",
      options.metric.propertyId ?? "",
      options.metric.timeSeries
    )
    : `objects.payload -> 'properties' -> $${pushParam(params, options.metric.propertyId)}`;
  if (options.metric.operation === "cardinality") {
    return {
      metricValueExpression:
        `case when ${propertyExpression} is null or ${propertyExpression} = 'null'::jsonb
              then null else ${propertyExpression} end`,
      metricAggregateExpression: "count(distinct metric_value)::double precision"
    };
  }
  const aggregate = {
    sum: "sum",
    average: "avg",
    median: "percentile_cont(0.5) within group (order by",
    min: "min",
    max: "max"
  }[options.metric.operation];
  const valueType = options.metric.valueType ?? "number";
  const metricValueExpression = valueType === "date"
    ? `case when jsonb_typeof(${propertyExpression}) = 'string'
                  and (${propertyExpression} #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
                  and pg_input_is_valid(${propertyExpression} #>> '{}', 'date')
            then extract(epoch from (${propertyExpression} #>> '{}')::date) * 1000
            else null end`
    : valueType === "timestamp"
      ? `case when jsonb_typeof(${propertyExpression}) = 'string'
                    and (${propertyExpression} #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]{1,9})?(Z|[+-][0-9]{2}:[0-9]{2})$'
                    and pg_input_is_valid(${propertyExpression} #>> '{}', 'timestamp with time zone')
              then extract(epoch from (${propertyExpression} #>> '{}')::timestamptz) * 1000
              else null end`
      : `case
           when jsonb_typeof(${propertyExpression}) = 'number'
             then (${propertyExpression} #>> '{}')::numeric
           when jsonb_typeof(${propertyExpression}) = 'string'
                and (${propertyExpression} #>> '{}') ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$'
                and pg_input_is_valid(${propertyExpression} #>> '{}', 'numeric')
             then (${propertyExpression} #>> '{}')::numeric
           else null
         end`;
  return {
    metricValueExpression,
    metricAggregateExpression: options.metric.operation === "median"
      ? `${aggregate} metric_value)::double precision`
      : `${aggregate}(metric_value)::double precision`
  };
}

function postgresAggregationMetricValue(
  value: unknown,
  metric: PlatformObjectAggregationMetric
): number | string | null {
  if (value === null || value === undefined) return null;
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return null;
  if (!metric.valueType || metric.valueType === "number" || metric.operation === "sum") {
    return numericValue;
  }
  const epochMilliseconds = metric.valueType === "date"
    && (metric.operation === "average" || metric.operation === "median")
    ? Math.round(numericValue / 86_400_000) * 86_400_000
    : numericValue;
  const timestamp = new Date(epochMilliseconds).toISOString();
  return metric.valueType === "date" ? timestamp.slice(0, 10) : timestamp;
}

interface PostgresAggregationCombination extends PlatformObjectAggregationBucket {
  segmentKey?: unknown;
  parentObjectCount?: number;
}

function postgresTwoDimensionalBuckets(
  options: PlatformObjectIndexAggregationOptions,
  returned: PostgresAggregationCombination[],
  limit: number
): PlatformObjectAggregationBucket[] {
  const groupBy = options.groupBy;
  if (!groupBy) return [];
  if (groupBy.kind !== "ranges") {
    return sortPostgresBuckets(returned, groupBy)
      .slice(0, groupingBucketLimit(groupBy, limit));
  }
  const byKey = new Map(returned.map((bucket) => [stableBucketKey(bucket.key), bucket]));
  return groupBy.ranges.map((range) => {
    const key = rangeBucketKey(range);
    return byKey.get(stableBucketKey(key)) ?? emptyRangeBucket(key, options);
  }).slice(0, limit);
}

function postgresSegmentedBuckets(
  options: PlatformObjectIndexAggregationOptions,
  returned: PostgresAggregationCombination[],
  limit: number
): PlatformObjectAggregationBucket[] {
  if (!options.groupBy || !options.segmentBy || limit === 0) return [];
  const parents = new Map<string, { key: unknown; combinations: PostgresAggregationCombination[] }>();
  for (const combination of returned) {
    const serialized = stableBucketKey(combination.key);
    const parent = parents.get(serialized) ?? { key: combination.key, combinations: [] };
    parent.combinations.push(combination);
    parents.set(serialized, parent);
  }
  if (options.groupBy.kind === "ranges") {
    for (const range of options.groupBy.ranges) {
      const key = rangeBucketKey(range);
      const serialized = stableBucketKey(key);
      if (!parents.has(serialized)) parents.set(serialized, { key, combinations: [] });
    }
  }
  const parentBuckets = [...parents.values()].map((parent) => {
    const returnedSegments = parent.combinations.map((combination) => ({
      key: combination.segmentKey,
      objectCount: combination.objectCount,
      metricValue: combination.metricValue
    }));
    const completedSegments = options.segmentBy!.kind === "ranges"
      ? mergePostgresSegmentRanges(options, returnedSegments)
      : returnedSegments;
    const segments = sortPostgresBuckets(completedSegments, options.segmentBy!)
      .slice(0, groupingBucketLimit(options.segmentBy!, limit));
    return {
      key: parent.key,
      objectCount: parent.combinations[0]?.parentObjectCount
        ?? segments.reduce((sum, segment) => sum + segment.objectCount, 0),
      metricValue: null,
      segments
    };
  });
  const ordered = sortPostgresBuckets(parentBuckets, options.groupBy)
    .slice(0, groupingBucketLimit(options.groupBy, limit));
  let remaining = limit;
  return ordered.flatMap((bucket) => {
    if (remaining <= 0) return [];
    const segments = bucket.segments!.slice(0, remaining);
    remaining -= segments.length;
    return [{ ...bucket, segments }];
  });
}

function mergePostgresSegmentRanges(
  options: PlatformObjectIndexAggregationOptions,
  returned: PlatformObjectAggregationBucket[]
): PlatformObjectAggregationBucket[] {
  if (options.segmentBy?.kind !== "ranges") return returned;
  const byKey = new Map(returned.map((bucket) => [stableBucketKey(bucket.key), bucket]));
  return options.segmentBy.ranges.map((range) => {
    const key = rangeBucketKey(range);
    return byKey.get(stableBucketKey(key)) ?? emptyRangeBucket(key, options);
  });
}

function emptyRangeBucket(
  key: Record<string, unknown>,
  options: PlatformObjectIndexAggregationOptions
): PlatformObjectAggregationBucket {
  return {
    key,
    objectCount: 0,
    metricValue: ["count", "cardinality"].includes(options.metric.operation) ? 0 : null
  };
}

function sortPostgresBuckets(
  buckets: PlatformObjectAggregationBucket[],
  grouping: PlatformObjectAggregationGroupBy
): PlatformObjectAggregationBucket[] {
  if (grouping.kind === "ranges") {
    const order = new Map(grouping.ranges.map((range, index) => [
      stableBucketKey(rangeBucketKey(range)),
      index
    ]));
    return buckets.sort((left, right) =>
      (order.get(stableBucketKey(left.key)) ?? Number.MAX_SAFE_INTEGER)
      - (order.get(stableBucketKey(right.key)) ?? Number.MAX_SAFE_INTEGER));
  }
  if (grouping.kind === "fixed_width" || grouping.kind === "temporal") {
    return buckets.sort((left, right) =>
      compareComputedBucketKeys(left.key, right.key, grouping.kind));
  }
  return buckets.sort((left, right) =>
    right.objectCount - left.objectCount
    || stableBucketKey(left.key).localeCompare(stableBucketKey(right.key)));
}

function compareComputedBucketKeys(
  left: unknown,
  right: unknown,
  kind: "fixed_width" | "temporal"
): number {
  const leftMin = bucketMinimum(left);
  const rightMin = bucketMinimum(right);
  if (kind === "fixed_width") {
    return Number(leftMin) - Number(rightMin);
  }
  return String(leftMin).localeCompare(String(rightMin));
}

function bucketMinimum(value: unknown): unknown {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>).min
    : undefined;
}

function groupingBucketLimit(grouping: PlatformObjectAggregationGroupBy, limit: number): number {
  return grouping.kind === "values" && grouping.selection === "top"
    ? Math.min(limit, 1_000)
    : limit;
}

function aggregationRequestLimit(value: number | undefined): number {
  return Math.max(0, Math.min(10_000, value ?? 20));
}

function rangeBucketKey(range: PlatformObjectAggregationRange): Record<string, unknown> {
  return {
    min: range.min,
    max: range.max,
    ...(range.label ? { label: range.label } : {})
  };
}

function stableBucketKey(value: unknown): string {
  return JSON.stringify(canonicalAggregationKey(value)) ?? "undefined";
}

/**
 * PostgreSQL JSONB canonicalizes object-key order on the way out of a query,
 * while the request-side range keys retain their insertion order.  Bucket
 * identity must therefore be structural rather than dependent on JSON text
 * ordering; otherwise populated range buckets are mistaken for empty ones.
 */
function canonicalAggregationKey(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalAggregationKey);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, canonicalAggregationKey(nested)])
    );
  }
  return value;
}

function pushParam(params: unknown[], value: unknown): number {
  params.push(value);
  return params.length;
}
