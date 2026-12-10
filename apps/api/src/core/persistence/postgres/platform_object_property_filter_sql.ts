import { normalizePlatformObjectPropertyFilters } from "#shared/objects";

export function postgresObjectPropertyFilterPredicates(
  filters: Record<string, unknown> | undefined,
  params: unknown[],
  column = "(record_data -> 'properties')"
): string[] {
  return normalizePlatformObjectPropertyFilters(filters).map((filter) => {
    params.push(filter.propertyId);
    const propertyParam = `$${params.length}`;
    const rawValue = `${column} -> ${propertyParam}`;
    const scalar = `platform_object_property_filter_scalar(${rawValue})`;
    if (filter.operator === "has_property") {
      return `(${column} ? ${propertyParam} and ${column} -> ${propertyParam} <> 'null'::jsonb)`;
    }
    if (filter.operator === "not_has_property") {
      return `(not coalesce(${column} ? ${propertyParam}, false) or ${column} -> ${propertyParam} = 'null'::jsonb)`;
    }
    if ([
      "phrase",
      "phrase_prefix",
      "prefix_on_last_token",
      "match_any_token",
      "match_all_tokens",
      "fuzzy_match_any_token",
      "fuzzy_match_all_tokens"
    ].includes(filter.operator)) {
      params.push(
        filter.operator,
        filter.value,
        filter.fuzziness === undefined || filter.fuzziness === "auto" ? -1 : filter.fuzziness
      );
      return `platform_object_text_filter_matches(
        ${rawValue},
        $${params.length - 2}::text,
        $${params.length - 1}::text,
        $${params.length}::integer
      )`;
    }
    if (filter.operator === "in") {
      params.push(filter.value);
      return `${scalar} = any($${params.length}::text[])`;
    }
    params.push(filter.value);
    const valueParam = `$${params.length}`;
    if (filter.operator === "not_equals") {
      return `(${column} ? ${propertyParam} and ${scalar} <> ${valueParam})`;
    }
    if (filter.operator === "contains") {
      params[params.length - 1] = `%${escapePostgresLikePattern(String(filter.value))}%`;
      return `${scalar} like ${valueParam} escape '\\'`;
    }
    if (filter.operator === "starts_with") {
      params[params.length - 1] = `${escapePostgresLikePattern(String(filter.value))}%`;
      return `${scalar} like ${valueParam} escape '\\'`;
    }
    if (filter.operator === "lt" || filter.operator === "lte" || filter.operator === "gt" || filter.operator === "gte") {
      const sqlOperator = {
        lt: "<",
        lte: "<=",
        gt: ">",
        gte: ">="
      }[filter.operator];
      return `coalesce(platform_object_property_filter_compare(${rawValue}, ${valueParam}::text) ${sqlOperator} 0, false)`;
    }
    return `${scalar} = ${valueParam}`;
  });
}

function escapePostgresLikePattern(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}
