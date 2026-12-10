/** Preserve draft-07 tuple constraints in Google's JSON Schema dialect. */
export function googleFunctionJsonSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const result = { ...schema };
  const visit = (value: unknown): unknown => value !== null && typeof value === "object" && !Array.isArray(value)
    ? googleFunctionJsonSchema(value as Record<string, unknown>) : value;
  for (const key of ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas", "dependencies"]) {
    const value = schema[key];
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      result[key] = Object.fromEntries(Object.entries(value).map(([name, child]) => [name, visit(child)]));
    }
  }
  for (const key of ["allOf", "anyOf", "oneOf", "prefixItems"]) {
    if (Array.isArray(schema[key])) result[key] = schema[key].map(visit);
  }
  for (const key of ["items", "additionalItems", "contains", "additionalProperties", "unevaluatedProperties", "unevaluatedItems", "propertyNames", "if", "then", "else", "not", "contentSchema"]) {
    if (key in schema) result[key] = visit(schema[key]);
  }
  if (Array.isArray(schema.items)) {
    result.prefixItems = schema.items.map(visit);
    if ("additionalItems" in schema) result.items = visit(schema.additionalItems);
    else delete result.items;
    delete result.additionalItems;
  }
  return result;
}
