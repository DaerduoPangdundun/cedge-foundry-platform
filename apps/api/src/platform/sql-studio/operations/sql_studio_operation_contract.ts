export const SQL_STUDIO_OPERATIONS = {catalog: "catalog", inspect: "table.inspect", preview: "table.preview", query: "query"} as const;
export type SqlReadAction = keyof typeof SQL_STUDIO_OPERATIONS;
const id = {type: "string", minLength: 1, maxLength: 256}, digest = {type: "string", pattern: "^[a-f0-9]{64}$"};
const shape = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({type: "object", additionalProperties: false, properties, required});
const list = (items: unknown, maxItems: number) => ({type: "array", items, maxItems});
export function sqlReadInput(action: SqlReadAction) {
  const properties = action === "catalog" ? {limit: {type: "integer", minimum: 1, maximum: 100}, cursor: {type: "string", maxLength: 8192}}
    : action === "query" ? {datasetResourceId: id, additionalResourceIds: {...list(id, 7), uniqueItems: true}, allowAdditionalDatasets: {type: "boolean"}, revision: digest, sql: {type: "string", minLength: 1, maxLength: 100000},
      rowLimit: {type: "integer", minimum: 1, maximum: 1000}, timeoutMs: {type: "integer", minimum: 100, maximum: 30000}}
    : {datasetResourceId: id, tableId: id, revision: digest, ...(action === "preview" ? {limit: {type: "integer", minimum: 1, maximum: 25}} : {})};
  return shape(properties, action === "catalog" ? [] : action === "query" ? ["datasetResourceId", "sql"] : ["datasetResourceId", "tableId"]);
}
export function sqlReadOutput(action: SqlReadAction) {
  const text = {type: "string", maxLength: 100000}, column = shape({id, label: text, type: {enum: ["string", "boolean", "long", "double", "date", "timestamp", "array", "map", "struct"]}});
  const table = shape({resourceId: id, sourceId: id, tableId: id, name: text, revision: digest, rowCount: {type: "integer", minimum: 0}, columns: list(column, 500)});
  const rows = list({type: "object", maxProperties: 500, additionalProperties: {$ref: "#/$defs/value"}}, action === "preview" ? 25 : 1000);
  const value = action === "catalog" ? shape({items: list(table, 100), page: shape({limit: {type: "integer"}, nextCursor: {type: ["string", "null"], maxLength: 8192}})})
    : action === "inspect" ? table : action === "preview" ? shape({table, rows, truncated: {type: "boolean"}})
    : shape({columns: list(column, 500), rows, rowCount: {type: "integer", minimum: 0}, durationMs: {type: "number", minimum: 0}, status: {const: "succeeded"}});
  return {...shape({authorityFingerprint: digest, sourceRevision: digest, value}), $defs: {value: {anyOf: [{type: "null"}, {type: "boolean"}, {type: "number"}, text,
    list({$ref: "#/$defs/value"}, 1000), {type: "object", maxProperties: 500, additionalProperties: {$ref: "#/$defs/value"}}]}}};
}
