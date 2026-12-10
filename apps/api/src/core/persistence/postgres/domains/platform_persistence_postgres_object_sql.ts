import type pg from "pg";
import type {
  PlatformObjectIndexSqlQueryOptions,
  PlatformObjectIndexSqlQueryResult
} from "../../../../platform/objects/index/platform_object_index_persistence.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";
import { indexedObjectWhere, pushParam } from "./platform_persistence_postgres_object_index_query.js";

export async function queryPostgresObjectSql(
  pool: pg.Pool,
  namespace: string,
  options: PlatformObjectIndexSqlQueryOptions
): Promise<PlatformObjectIndexSqlQueryResult | null> {
  if (options.security.kind !== "object_security") return null;
  const objectType = options.security.objectTypes.find((type) => type.id === options.objectTypeId);
  if (!objectType) return null;
  const target = sqlFieldKey(options.plan.objectTypeId ?? "");
  if (![objectType.id, objectType.apiName, objectType.rid].some((id) => id && sqlFieldKey(id) === target)) return null;

  const tenant = platformTenantScope(options);
  const { params, where } = indexedObjectWhere(namespace, tenant, options);
  const { plan } = options;
  const star = plan.select.length === 1 && plan.select[0]?.kind === "all";
  const selections = star
    ? Array.from(new Set(["objectTypeId", "objectId", "displayName", ...objectType.properties.map((property) => property.id)]))
        .map((field) => ({ kind: "field" as const, field, alias: field }))
    : plan.select;
  if (selections.some((selection) => selection.kind === "all")) return null;
  const grouped = plan.groupBy.length > 0 || selections.some((selection) => selection.kind === "aggregate");
  const fieldSql = new Map<string, string>([
    ["objecttypeid", "to_jsonb(objects.object_type_id)"],
    ["id", "to_jsonb(objects.object_id)"],
    ["objectid", "to_jsonb(objects.object_id)"],
    ["name", "(objects.record_data -> 'displayName')"],
    ["displayname", "(objects.record_data -> 'displayName')"]
  ]);
  const propertyIds = new Map<string, string>();
  for (const property of objectType.properties) {
    for (const spelling of [property.id, property.apiName]) {
      if (spelling && !propertyIds.has(sqlFieldKey(spelling))) propertyIds.set(sqlFieldKey(spelling), property.id);
    }
  }
  const propertySql = new Map<string, string>();
  const propertyField = (id: string) => {
    const existing = propertySql.get(id);
    if (existing) return existing;
    const reference = `(objects.record_data -> 'properties' -> $${pushParam(params, id)}::text)`;
    propertySql.set(id, reference);
    return reference;
  };
  const field = (name: string) => {
    const key = sqlFieldKey(name);
    const id = propertyIds.get(key);
    return fieldSql.get(key) ?? (id ? propertyField(id) : undefined);
  };
  const groupFields = plan.groupBy.map(field);
  if (groupFields.some((sql) => !sql)) return null;
  const columns: string[] = [];
  const expressions: string[] = [];
  for (const selection of selections) {
    if (selection.kind === "all") return null;
    const source = selection.field
      ? star && objectType.properties.some((property) => property.id === selection.field)
        ? propertyField(selection.field)
        : field(selection.field)
      : undefined;
    if (selection.field && !source) return null;
    if (selection.kind === "field" && grouped && !groupFields.includes(source)) return null;
    const expression = selection.kind === "field"
      ? source!
      : sqlAggregate(selection.aggregate, source, selection.distinct);
    if (!expression) return null;
    columns.push(selection.alias);
    expressions.push(expression);
  }
  if (new Set(columns).size !== columns.length) return null;
  for (const condition of plan.where) {
    const source = field(condition.field);
    if (!source) return null;
    const value = `$${pushParam(params, String(condition.expected))}::text`;
    where.push(sqlComparison(source, condition.operator, value, condition.lower, typeof condition.expected === "number"));
  }
  const ordering: string[] = [];
  for (const order of plan.orderBy) {
    const outputIndex = columns.findIndex((column) => sqlFieldKey(column) === sqlFieldKey(order.field));
    const expression = outputIndex < 0 ? field(order.field) : expressions[outputIndex];
    if (!expression || (plan.distinct && !expressions.includes(expression))
      || (grouped && outputIndex < 0 && !groupFields.includes(expression))) return null;
    ordering.push(`${expression} ${order.direction === "desc" ? "desc nulls first" : "asc nulls last"}`);
  }
  if (!grouped && !plan.distinct) ordering.push("objects.object_id asc");
  if (groupFields.length && !ordering.length) ordering.push(...groupFields as string[]);
  // Only server-built field expressions and operators reach SQL. Values and
  // property names are parameters, and the base predicate owns row access.
  const indexedColumns = expressions.map((expression, index) => `${expression} as column_${index}`);
  const rowLimit = pushParam(params, options.limit);
  const result = await queryPostgresTenant(pool, { ...tenant, security: options.security }, `
    with authorized as (
      select objects.object_id, objects.object_type_id, objects.record_data
      from platform_active_indexed_objects_view objects
      where ${where.join(" and ")}
    ), result_page as materialized (
      select ${plan.distinct ? "distinct " : ""}${indexedColumns.join(", ")}
      from authorized objects
      ${groupFields.length ? `group by ${groupFields.join(", ")}` : ""}
      ${ordering.length ? `order by ${ordering.join(", ")}` : ""}
      limit $${rowLimit}::integer
    )
    select (
      select snapshot_id from platform_object_index_snapshots
      where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true
      order by indexed_at desc limit 1
    ) as snapshot_id,
    (select count(*) from authorized) as total,
    (select jsonb_agg(to_jsonb(result_page)) from result_page) as rows
  `, params);
  const resultRow = result.rows[0];
  if (!resultRow?.snapshot_id) return null;
  const rows = (resultRow.rows ?? []) as Array<Record<string, unknown>>;
  return {
    snapshotId: String(resultRow.snapshot_id),
    columns,
    total: Number(resultRow.total),
    rows: rows.map((row) => Object.fromEntries(columns.map((column, index) => [column, row[`column_${index}`]])))
  };
}

function sqlFieldKey(value: string): string {
  return (value.split(".").pop() ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function sqlComparison(source: string, operator: string, value: string, lower: boolean, numeric: boolean): string {
  const scalar = `(${source} #>> '{}')`;
  if (operator === "LIKE" || operator === "ILIKE") {
    return `coalesce(${scalar}, '') ${lower || operator === "ILIKE" ? "ilike" : "like"} ${value}`;
  }
  if (operator === "=" || operator === "!=" || operator === "<>") {
    return `lower(coalesce(btrim(${scalar}), '')) ${operator === "=" ? "=" : "<>"} lower(btrim(${value}))`;
  }
  const comparison = operator === ">=" || operator === ">" || operator === "<=" ? operator : "<";
  if (numeric) return `(${sqlNumber(source)} ${comparison} ${value}::numeric)`;
  return lower ? `(lower(${scalar}) ${comparison} lower(${value}))` : `(${scalar} ${comparison} ${value})`;
}

function sqlNumber(value: string): string {
  return `(case when jsonb_typeof(${value}) = 'number' then (${value} #>> '{}')::numeric end)`;
}

function sqlAggregate(
  operation: "count" | "sum" | "avg" | "min" | "max",
  source: string | undefined,
  distinct: boolean
): string | null {
  if (!source) return operation === "count" && !distinct ? "count(*)" : null;
  const modifier = distinct ? "distinct " : "";
  if (operation === "count") return `count(${modifier}nullif(${source}, 'null'::jsonb))`;
  if (operation === "sum" || operation === "avg") return `coalesce(${operation}(${modifier}${sqlNumber(source)}), 0)`;
  return `case when count(${sqlNumber(source)}) = count(nullif(${source}, 'null'::jsonb))
    then to_jsonb(coalesce(${operation}(${modifier}${sqlNumber(source)}), 0))
    else to_jsonb(${operation}(${modifier}(${source} #>> '{}'))) end`;
}
