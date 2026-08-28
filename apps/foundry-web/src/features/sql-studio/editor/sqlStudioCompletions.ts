import type { Monaco } from "@monaco-editor/react";
import {
  SQL_STUDIO_CALENDAR_SNIPPET,
  SQL_STUDIO_FURNACE_CALENDAR_FUNCTIONS,
  sqlStudioCalendarInsertText
} from "./sqlStudioCalendarCompletions";
import {
  SQL_STUDIO_AGGREGATE_FUNCTIONS,
  SQL_STUDIO_BOOLEAN_KEYWORDS,
  SQL_STUDIO_COLLECTION_FUNCTIONS,
  SQL_STUDIO_COMPOSITION_KEYWORDS,
  SQL_STUDIO_CONDITIONAL_KEYWORDS,
  SQL_STUDIO_CONVERSION_FUNCTIONS,
  SQL_STUDIO_FILTER_KEYWORDS,
  SQL_STUDIO_FURNACE_AGGREGATE_FUNCTIONS,
  SQL_STUDIO_FURNACE_COLLECTION_FUNCTIONS,
  SQL_STUDIO_FURNACE_CONDITIONAL_FUNCTIONS,
  SQL_STUDIO_FURNACE_STRING_FUNCTIONS,
  SQL_STUDIO_FURNACE_TEMPORAL_FUNCTIONS,
  SQL_STUDIO_FURNACE_WINDOW_FUNCTIONS,
  SQL_STUDIO_INTROSPECTION_KEYWORDS,
  SQL_STUDIO_JOIN_KEYWORDS,
  SQL_STUDIO_SCALAR_FUNCTIONS,
  SQL_STUDIO_TEMPORAL_FUNCTIONS,
  SQL_STUDIO_TEMPORAL_TYPES,
  SQL_STUDIO_WINDOW_FUNCTIONS
} from "./sqlStudioCompletionFunctions";
import {
  SQL_STUDIO_FURNACE_HASH_FUNCTIONS,
  SQL_STUDIO_HASH_SNIPPET,
  sqlStudioHashInsertText
} from "./sqlStudioHashCompletions";
import {
  SQL_STUDIO_FURNACE_GEOSPATIAL_FUNCTIONS,
  SQL_STUDIO_GEOSPATIAL_SNIPPET,
  sqlStudioGeospatialInsertText
} from "./sqlStudioGeospatialCompletions";
import {
  SQL_STUDIO_FURNACE_MATH_FUNCTIONS,
  SQL_STUDIO_MATH_SNIPPET,
  sqlStudioMathInsertText
} from "./sqlStudioMathCompletions";
import {
  SQL_STUDIO_FURNACE_NULL_FUNCTIONS,
  SQL_STUDIO_NULL_SNIPPET,
  sqlStudioNullInsertText
} from "./sqlStudioNullCompletions";
import {
  SQL_STUDIO_FURNACE_STRING_METRIC_FUNCTIONS,
  SQL_STUDIO_STRING_METRIC_SNIPPET,
  sqlStudioStringMetricInsertText
} from "./sqlStudioStringMetricCompletions";
import {
  SQL_STUDIO_CREATE_TABLE_AS_SNIPPET,
  SQL_STUDIO_CREATE_TABLE_SNIPPET,
  SQL_STUDIO_DELETE_SNIPPET,
  SQL_STUDIO_INSERT_SELECT_SNIPPET,
  SQL_STUDIO_INSERT_VALUES_SNIPPET,
  SQL_STUDIO_ICEBERG_TABLE_SNIPPET,
  SQL_STUDIO_PARQUET_CTAS_SNIPPET,
  SQL_STUDIO_REPLACE_TABLE_AS_SNIPPET,
  SQL_STUDIO_UPDATE_SNIPPET,
  SQL_STUDIO_WRITE_KEYWORDS
} from "./sqlStudioWriteCompletions";
import { sqlStudioWriteRouteCompletions } from "./sqlStudioWriteCompletionRoutes";
import { sqlStudioReferenceCompletions } from "./sqlStudioReferenceCompletions";
import { sqlStudioMetadataCompletions } from "./sqlStudioMetadataCompletions";

export {
  SQL_STUDIO_CALENDAR_SNIPPET,
  SQL_STUDIO_FURNACE_CALENDAR_FUNCTIONS
} from "./sqlStudioCalendarCompletions";
export {
  SQL_STUDIO_FURNACE_HASH_FUNCTIONS,
  SQL_STUDIO_HASH_SNIPPET
} from "./sqlStudioHashCompletions";
export {
  SQL_STUDIO_FURNACE_GEOSPATIAL_FUNCTIONS,
  SQL_STUDIO_GEOSPATIAL_SNIPPET
} from "./sqlStudioGeospatialCompletions";
export {
  SQL_STUDIO_FURNACE_MATH_FUNCTIONS,
  SQL_STUDIO_MATH_SNIPPET
} from "./sqlStudioMathCompletions";
export {
  SQL_STUDIO_FURNACE_NULL_FUNCTIONS,
  SQL_STUDIO_NULL_SNIPPET
} from "./sqlStudioNullCompletions";
export {
  SQL_STUDIO_FURNACE_STRING_METRIC_FUNCTIONS,
  SQL_STUDIO_STRING_METRIC_SNIPPET
} from "./sqlStudioStringMetricCompletions";
export * from "./sqlStudioWriteCompletions";

let sqlStudioCompletionsRegistered = false;

type SqlStudioCompletionColumn = {
  id: string;
  label: string;
  type: string;
};

type SqlStudioCompletionTable = {
  columns: SqlStudioCompletionColumn[];
  name: string;
  path: string;
  rid: string;
  tableFormat?: "iceberg" | "parquet" | "avro";
  references?: Array<{
    name: string;
    type: "branch" | "tag";
    snapshotVersion: number;
  }>;
};

type SqlStudioCompletionContext = {
  sourceMode: "datasources" | "objectTypes";
  tables: SqlStudioCompletionTable[];
};

export type SqlStudioTableReferenceCompletionContext = "none" | "tableReference" | "objectTypeRid";

export * from "./sqlStudioCompletionFunctions";
export const SQL_STUDIO_SUBQUERY_SNIPPET = "SELECT *\nFROM (\n  SELECT\n    ${1:id},\n    ${2:status}\n  FROM `${3:ri.foundry.main.dataset}`\n  WHERE ${4:status} = '${5:active}'\n) ${6:filtered_rows}\nORDER BY ${1:id}\nLIMIT 1000;";
export const SQL_STUDIO_VALUES_SNIPPET = "SELECT *\nFROM (\n  VALUES\n    (${1:1}, '${2:ready}'),\n    (${3:2}, '${4:review}')\n) AS ${5:status_rows}(${6:id}, ${7:status})\nORDER BY ${6:id};";
export const SQL_STUDIO_WINDOW_SNIPPET = "SELECT\n  ${1:id},\n  ${2:group_column},\n  ROW_NUMBER() OVER (\n    PARTITION BY ${2:group_column}\n    ORDER BY ${3:sort_column} DESC\n  ) AS ${4:row_number}\nFROM `${5:ri.foundry.main.dataset}`\nORDER BY ${2:group_column}, ${4:row_number}\nLIMIT 1000;";
export const SQL_STUDIO_DISTRIBUTION_WINDOW_SNIPPET = "SELECT\n  ${1:id},\n  PERCENT_RANK() OVER (ORDER BY ${2:sort_column}) AS ${3:relative_rank},\n  CUME_DIST() OVER (ORDER BY ${2:sort_column}) AS ${4:cumulative_distribution},\n  NTILE(${5:4}) OVER (ORDER BY ${2:sort_column}) AS ${6:bucket}\nFROM `${7:ri.foundry.main.dataset}`\nORDER BY ${2:sort_column}\nLIMIT 1000;";
export const SQL_STUDIO_NAMED_EXPRESSION_SNIPPET = "SELECT\n  ${1:id},\n  ${2:numeric_column} * ${3:1.1} AS ${4:adjusted_value},\n  COALESCE(${5:nullable_column}, ${6:0}) AS ${7:normalized_value}\nFROM `${8:ri.foundry.main.dataset}`\nORDER BY ${4:adjusted_value} DESC\nLIMIT 1000;";
export const SQL_STUDIO_FILTER_SNIPPET = "SELECT *\nFROM `${1:ri.foundry.main.dataset}`\nWHERE (${2:status} IN ('${3:active}', '${4:pending}')\n  OR ${2:status} IS NULL)\n  AND ${5:id} BETWEEN ${6:1} AND ${7:100}\nORDER BY ${5:id}\nLIMIT 1000;";
export const SQL_STUDIO_CASE_SNIPPET = "SELECT\n  ${1:id},\n  CASE\n    WHEN ${2:status} = '${3:active}' THEN '${4:ready}'\n    WHEN ${2:status} IS NULL THEN '${5:unknown}'\n    ELSE '${6:review}'\n  END AS ${7:readiness}\nFROM `${8:ri.foundry.main.dataset}`\nORDER BY ${1:id}\nLIMIT 1000;";
export const SQL_STUDIO_CAST_SNIPPET = "SELECT\n  ${1:id},\n  CAST(${2:numeric_text} AS DOUBLE) AS ${3:numeric_value},\n  TRY_CAST(${4:date_text} AS DATE) AS ${5:event_date},\n  CAST(${6:boolean_text} AS BOOLEAN) AS ${7:is_ready}\nFROM `${8:ri.foundry.main.dataset}`\nORDER BY ${1:id}\nLIMIT 1000;";
export const SQL_STUDIO_PREDICATE_SNIPPET = "SELECT\n  ${1:id},\n  ${2:score} >= ${3:70} AS ${4:is_priority},\n  IF(${5:status} = '${6:active}', '${7:ready}', '${8:review}') AS ${9:readiness}\nFROM `${10:ri.foundry.main.dataset}`\nORDER BY ${1:id}\nLIMIT 1000;";
export const SQL_STUDIO_STRING_FUNCTION_SNIPPET = "SELECT\n  ${1:id},\n  TRIM(${2:name}) AS ${3:clean_name},\n  CONTAINS(${2:name}, '${4:term}') AS ${5:matches_term},\n  REGEXP_REPLACE(${2:name}, '${6:[0-9]+}', '${7:X}') AS ${8:masked_name}\nFROM `${9:ri.foundry.main.dataset}`\nORDER BY ${1:id}\nLIMIT 1000;";
export const SQL_STUDIO_TEMPORAL_SNIPPET = "SELECT\n  ${1:id},\n  DATE_ADD(DATE '${2:2024-01-15}', ${3:7}) AS ${4:next_date},\n  DATE_FORMAT(TIMESTAMP '${5:2024-01-15 10:30:00}', '${6:yyyy-MM-dd}') AS ${7:formatted_date},\n  DATE_TRUNC('${8:month}', ${9:timestamp_column}) AS ${10:month_start}\nFROM `${11:ri.foundry.main.dataset}`\nORDER BY ${1:id}\nLIMIT 1000;";
export const SQL_STUDIO_ADVANCED_AGGREGATE_SNIPPET = "SELECT\n  ${1:group_column},\n  COUNT(DISTINCT ${2:id}) AS ${3:distinct_count},\n  COUNT_IF(${4:status} = '${5:active}') AS ${6:matching_count},\n  STDDEV_POP(${7:numeric_column}) AS ${8:population_stddev}\nFROM `${9:ri.foundry.main.dataset}`\nGROUP BY ${1:group_column}\nHAVING COUNT_IF(${4:status} = '${5:active}') > 0\nORDER BY ${3:distinct_count} DESC\nLIMIT 1000;";
export const SQL_STUDIO_SELECTOR_AGGREGATE_SNIPPET = "SELECT\n  ${1:group_column},\n  MIN_BY(${2:value_column}, ${3:sort_column}) AS ${4:value_at_minimum},\n  MAX_BY(${2:value_column}, ${3:sort_column}) AS ${5:value_at_maximum},\n  FIRST(${6:nullable_column}, true) AS ${7:first_known_value},\n  LAST(${6:nullable_column}, true) AS ${8:last_known_value}\nFROM `${9:ri.foundry.main.dataset}`\nGROUP BY ${1:group_column}\nORDER BY ${1:group_column}\nLIMIT 1000;";
export const SQL_STUDIO_BIVARIATE_AGGREGATE_SNIPPET = "SELECT\n  CORR(${1:y_column}, ${2:x_column}) AS ${3:correlation},\n  COVAR_POP(${1:y_column}, ${2:x_column}) AS ${4:population_covariance},\n  REGR_SLOPE(${1:y_column}, ${2:x_column}) AS ${5:slope},\n  REGR_INTERCEPT(${1:y_column}, ${2:x_column}) AS ${6:intercept}\nFROM `${7:ri.foundry.main.dataset}`\nLIMIT 1000;";
export const SQL_STUDIO_FURNACE_AGGREGATE_SNIPPET = "SELECT\n  BIT_AND(${1:integer_column}) AS ${2:common_flags},\n  BIT_OR(${1:integer_column}) AS ${3:any_flags},\n  BIT_XOR(${1:integer_column}) AS ${4:toggled_flags},\n  EVERY(${5:status} = '${6:ready}') AS ${7:all_ready},\n  SKEWNESS(${8:numeric_column}) AS ${9:distribution_skewness}\nFROM `${10:ri.foundry.main.dataset}`\nLIMIT 1000;";
export const SQL_STUDIO_APPROX_DISTINCT_SNIPPET = "SELECT\n  COUNT(DISTINCT ${1:id}) AS ${2:exact_distinct_count},\n  APPROX_COUNT_DISTINCT(${1:id}) AS ${3:estimated_distinct_count},\n  APPROX_COUNT_DISTINCT(${1:id}, ${4:0.01}) AS ${5:high_precision_estimate}\nFROM `${6:ri.foundry.main.dataset}`\nLIMIT 1000;";
export const SQL_STUDIO_GROUPING_SETS_SNIPPET = "SELECT\n  ${1:group_column},\n  GROUPING(${1:group_column}) AS ${2:is_total},\n  COUNT(*) AS ${3:row_count}\nFROM `${4:ri.foundry.main.dataset}`\nGROUP BY ROLLUP(${1:group_column})\nORDER BY ${2:is_total}, ${1:group_column}\nLIMIT 1000;";
export const SQL_STUDIO_SHOW_FUNCTIONS_SNIPPET = "SHOW FUNCTIONS LIKE '${1:prefix}%';";
export const SQL_STUDIO_COLLECTION_SNIPPET = "WITH ${1:collections} AS (\n  SELECT\n    ${2:id},\n    ARRAY(${3:primary_value}, ${4:secondary_value}) AS ${5:values},\n    MAP('${6:status}', ${7:status_column}) AS ${8:attributes}\n  FROM `${9:ri.foundry.main.dataset}`\n)\nSELECT\n  ${2:id},\n  EXPLODE(${5:values}) AS ${10:value},\n  TO_JSON(${8:attributes}) AS ${11:attributes_json}\nFROM ${1:collections}\nLIMIT 1000;";
export const SQL_STUDIO_PERCENTILE_SNIPPET = "SELECT\n  ${1:group_column},\n  PERCENTILE(${2:numeric_column}, 0.5) AS ${3:exact_median},\n  PERCENTILE(${2:numeric_column}, ARRAY(0.25, 0.75)) AS ${4:quartiles},\n  PERCENTILE_APPROX(${2:numeric_column}, 0.95, ${5:10000}) AS ${6:approx_p95}\nFROM `${7:ri.foundry.main.dataset}`\nGROUP BY ${1:group_column}\nORDER BY ${1:group_column}\nLIMIT 1000;";
export const SQL_STUDIO_STRING_EXTENSION_SNIPPET = "WITH ${1:tokenized} AS (\n  SELECT\n    ${2:id},\n    SPLIT(${3:text_column}, '${4:,}') AS ${5:tokens},\n    REGEXP_COUNT(${3:text_column}, '${6:[0-9]+}') AS ${7:number_count},\n    INITCAP(TRIM(${3:text_column})) AS ${8:clean_text}\n  FROM `${9:ri.foundry.main.dataset}`\n)\nSELECT\n  ${2:id},\n  EXPLODE(${5:tokens}) AS ${10:token},\n  ${7:number_count},\n  ${8:clean_text}\nFROM ${1:tokenized}\nLIMIT 1000;";

let sqlStudioCompletionContext: SqlStudioCompletionContext = {
  sourceMode: "datasources",
  tables: []
};

export function setSqlStudioCompletionContext(context: SqlStudioCompletionContext) {
  sqlStudioCompletionContext = context;
}

export function sqlStudioTableCompletionDetail(
  sourceMode: SqlStudioCompletionContext["sourceMode"],
  table: Pick<SqlStudioCompletionTable, "path" | "rid">
) {
  return sourceMode === "objectTypes"
    ? `Ontology object type RID ${table.rid}`
    : `Dataset path ${table.path}`;
}

export function sqlStudioColumnCompletionDetail(
  column: Pick<SqlStudioCompletionColumn, "type">,
  table: Pick<SqlStudioCompletionTable, "name">
) {
  return `${column.type} column from ${table.name}`;
}

export function sqlStudioTableReferenceCompletionContext(
  sourceMode: SqlStudioCompletionContext["sourceMode"],
  linePrefixRaw: string
): SqlStudioTableReferenceCompletionContext {
  if (sourceMode === "objectTypes" && /\bOBJECT_TYPE\s*\(\s*`[^`]*$/iu.test(linePrefixRaw)) {
    return "objectTypeRid";
  }
  if (/\b(FROM|JOIN)\s+(?:`[^`]*|[^\s;()]*)$/iu.test(linePrefixRaw)) {
    return "tableReference";
  }
  return "none";
}

export function sqlStudioTableCompletionInsertText(
  sourceMode: SqlStudioCompletionContext["sourceMode"],
  table: Pick<SqlStudioCompletionTable, "rid">,
  context: SqlStudioTableReferenceCompletionContext = "tableReference"
) {
  if (context === "objectTypeRid") return table.rid;
  return sourceMode === "objectTypes"
    ? `\`${table.rid}\``
    : `\`${table.rid}\``;
}

export function registerSqlStudioCompletions(monaco: Monaco) {
  if (sqlStudioCompletionsRegistered) return;
  sqlStudioCompletionsRegistered = true;
  monaco.languages.registerCompletionItemProvider("sql", {
    triggerCharacters: [" ", ".", "`", "C", "F", "J", "O", "R", "S", "T", "W", "_"],
    provideCompletionItems(
      model: {
        getLineContent: (lineNumber: number) => string;
        getWordUntilPosition: (position: { lineNumber: number; column: number }) => { startColumn: number; endColumn: number };
      },
      position: { lineNumber: number; column: number }
    ) {
      const linePrefixRaw = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
      const linePrefix = linePrefixRaw.trim().toUpperCase();
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn
      };
      const snippetRule = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
      const item = (
        label: string,
        sortText: string,
        kind: typeof monaco.languages.CompletionItemKind[keyof typeof monaco.languages.CompletionItemKind],
        detail?: string,
        filterText?: string,
        insertText = label,
        insertTextRules?: typeof monaco.languages.CompletionItemInsertTextRule[keyof typeof monaco.languages.CompletionItemInsertTextRule]
      ) => ({
        label,
        kind,
        detail,
        filterText,
        insertText,
        insertTextRules,
        range,
        sortText
      });
      const keyword = monaco.languages.CompletionItemKind.Keyword;
      const functionItem = monaco.languages.CompletionItemKind.Function;
      const snippet = monaco.languages.CompletionItemKind.Snippet;
      const tableKind = monaco.languages.CompletionItemKind.Class;
      const property = monaco.languages.CompletionItemKind.Property;
      const { sourceMode, tables } = sqlStudioCompletionContext;
      const tableReferenceContext = sqlStudioTableReferenceCompletionContext(sourceMode, linePrefixRaw);
      const selectContext = /^\s*(SELECT|,)|\.\s*$/iu.test(linePrefixRaw) || /\b(WHERE|GROUP BY|ORDER BY|ON)\b.*$/iu.test(linePrefixRaw);
      const tableSuggestions = tables.map((table, index) => {
        const sortIndex = String(index + 1).padStart(3, "0");
        const tableDetail = sqlStudioTableCompletionDetail(sourceMode, table);
        const tableInsert = sqlStudioTableCompletionInsertText(sourceMode, table, tableReferenceContext);
        return item(table.name, `20-${sortIndex}`, tableKind, tableDetail, `${table.name} ${table.rid} ${table.path}`, tableInsert);
      });
      const referenceSuggestions = sourceMode === "datasources"
        ? sqlStudioReferenceCompletions(tables).map((completion, index) => item(
          completion.label,
          `19-${String(index + 1).padStart(3, "0")}`,
          tableKind,
          completion.detail,
          completion.filterText,
          completion.insertText
        ))
        : [];
      const metadataSuggestions = sourceMode === "datasources"
        ? sqlStudioMetadataCompletions(tables).map((completion, index) => item(
          completion.label,
          `18-${String(index + 1).padStart(3, "0")}`,
          tableKind,
          completion.detail,
          completion.filterText,
          completion.insertText
        ))
        : [];
      const columnSuggestions = tables.flatMap((table, tableIndex) => table.columns.map((column, columnIndex) => item(
        column.label,
        `30-${String(tableIndex + 1).padStart(3, "0")}-${String(columnIndex + 1).padStart(2, "0")}`,
        property,
        sqlStudioColumnCompletionDetail(column, table),
        `${column.label} ${column.id} ${table.name}`,
        column.id
      )));
      const aggregateNames = sourceMode === "datasources"
        ? [...SQL_STUDIO_AGGREGATE_FUNCTIONS, ...SQL_STUDIO_FURNACE_AGGREGATE_FUNCTIONS]
        : [...SQL_STUDIO_AGGREGATE_FUNCTIONS];
      const aggregateSuggestions = aggregateNames.map((name, index) => item(
        name,
        `10-${String(index + 1).padStart(2, "0")}`,
        functionItem,
        `${name} aggregate`,
        `${name} aggregate`,
        aggregateInsertText(name),
        snippetRule
      ));
      const scalarSuggestions = SQL_STUDIO_SCALAR_FUNCTIONS.map((name, index) => {
        const insertText = name === "ROUND"
          ? `${name}(\${1:value}, \${2:decimal_places})`
          : ["POWER", "MOD", "NULLIF", "CONTAINS", "STARTSWITH", "REGEXP_EXTRACT"].includes(name)
          ? `${name}(\${1:value}, \${2:argument})`
          : ["REPLACE", "SUBSTR", "SUBSTRING", "REGEXP_REPLACE"].includes(name)
            ? `${name}(\${1:value}, \${2:argument}, \${3:argument})`
          : name === "CONCAT" || name === "COALESCE" || name === "GREATEST" || name === "LEAST"
            ? `${name}(\${1:value}, \${2:value})`
            : `${name}(\${1:value})`;
        return item(
          name,
          `09-${String(index + 1).padStart(2, "0")}`,
          functionItem,
          `${name} scalar function`,
          `${name} named expression`,
          insertText,
          snippetRule
        );
      });
      const furnaceStringSuggestions = sourceMode === "datasources"
        ? SQL_STUDIO_FURNACE_STRING_FUNCTIONS.map((name, index) => item(
          name,
          `09-string-${String(index + 1).padStart(2, "0")}`,
          functionItem,
          `${name} Furnace string function`,
          `${name} string regex split clean`,
          stringExtensionInsertText(name),
          snippetRule
        ))
        : [];
      const furnaceHashSuggestions = sourceMode === "datasources"
        ? SQL_STUDIO_FURNACE_HASH_FUNCTIONS.map((name, index) => item(
          name,
          `09-hash-${String(index + 1).padStart(2, "0")}`,
          functionItem,
          `${name} Furnace hash function`,
          `${name} checksum digest hash`,
          sqlStudioHashInsertText(name),
          snippetRule
        ))
        : [];
      const furnaceGeospatialSuggestions = sourceMode === "datasources"
        ? SQL_STUDIO_FURNACE_GEOSPATIAL_FUNCTIONS.map((name, index) => item(
          name,
          `09-geo-${String(index + 1).padStart(2, "0")}`,
          functionItem,
          `${name} Furnace geospatial function`,
          `${name} geometry GeoJSON WKT H3 spatial`,
          sqlStudioGeospatialInsertText(name),
          snippetRule
        ))
        : [];
      const furnaceMathSuggestions = sourceMode === "datasources"
        ? SQL_STUDIO_FURNACE_MATH_FUNCTIONS.map((name, index) => item(
          name,
          `09-math-${String(index + 1).padStart(2, "0")}`,
          functionItem,
          `${name} Furnace mathematical function`,
          `${name} mathematics trigonometry logarithm`,
          sqlStudioMathInsertText(name),
          snippetRule
        ))
        : [];
      const furnaceNullSuggestions = sourceMode === "datasources"
        ? SQL_STUDIO_FURNACE_NULL_FUNCTIONS.map((name, index) => item(
          name,
          `09-null-${String(index + 1).padStart(2, "0")}`,
          functionItem,
          `${name} Furnace null-handling function`,
          `${name} null fallback conditional`,
          sqlStudioNullInsertText(name),
          snippetRule
        ))
        : [];
      const furnaceStringMetricSuggestions = sourceMode === "datasources"
        ? SQL_STUDIO_FURNACE_STRING_METRIC_FUNCTIONS.map((name, index) => item(
          name,
          `09-string-metric-${String(index + 1).padStart(2, "0")}`,
          functionItem,
          `${name} Furnace string function`,
          `${name} string bytes position checksum format`,
          sqlStudioStringMetricInsertText(name),
          snippetRule
        ))
        : [];
      const conversionSuggestions = SQL_STUDIO_CONVERSION_FUNCTIONS.map((name, index) => item(
        name,
        `09-cast-${String(index + 1).padStart(2, "0")}`,
        functionItem,
        `${name} conversion expression`,
        `${name} AS STRING BOOLEAN INT DOUBLE DATE TIMESTAMP`,
        `${name}(\${1:value} AS \${2:STRING})`,
        snippetRule
      ));
      const collectionNames = sourceMode === "datasources"
        ? [...SQL_STUDIO_COLLECTION_FUNCTIONS, ...SQL_STUDIO_FURNACE_COLLECTION_FUNCTIONS]
        : [...SQL_STUDIO_COLLECTION_FUNCTIONS];
      const collectionSuggestions = collectionNames.map((name, index) => item(
        name,
        `09-collection-${String(index + 1).padStart(2, "0")}`,
        functionItem,
        `${name} collection function`,
        `${name} ARRAY MAP JSON collection`,
        collectionInsertText(name),
        snippetRule
      ));
      const temporalSuggestions = SQL_STUDIO_TEMPORAL_FUNCTIONS.map((name, index) =>
        temporalFunctionSuggestion(name, `09-date-${String(index + 1).padStart(2, "0")}`)
      );
      const furnaceTemporalSuggestions = sourceMode === "datasources"
        ? SQL_STUDIO_FURNACE_TEMPORAL_FUNCTIONS.map((name, index) =>
          temporalFunctionSuggestion(name, `09-furnace-date-${String(index + 1).padStart(2, "0")}`)
        )
        : [];
      const furnaceCalendarSuggestions = sourceMode === "datasources"
        ? SQL_STUDIO_FURNACE_CALENDAR_FUNCTIONS.map((name, index) => item(
          name,
          `09-calendar-${String(index + 1).padStart(2, "0")}`,
          functionItem,
          `${name} Furnace calendar function`,
          `${name} date timestamp calendar timezone epoch`,
          sqlStudioCalendarInsertText(name),
          snippetRule
        ))
        : [];
      const windowNames = sourceMode === "datasources"
        ? [...SQL_STUDIO_WINDOW_FUNCTIONS, ...SQL_STUDIO_FURNACE_WINDOW_FUNCTIONS]
        : [...SQL_STUDIO_WINDOW_FUNCTIONS];
      const windowSuggestions = windowNames.map((name, index) => {
        const insertText = windowInsertText(name);
        return item(
          name,
          `11-${String(index + 1).padStart(2, "0")}`,
          functionItem,
          `${name} window function`,
          `${name} OVER window`,
          insertText,
          snippetRule
        );
      });
      const objectTypeSnippet = item(
        "OBJECT_TYPE",
        "04",
        functionItem,
        "OBJECT_TYPE(`object type rid`)",
        "OBJECT_TYPE ontology object",
        "OBJECT_TYPE(`${1:ri.ontology.main.object-type.franchisee}`)",
        snippetRule
      );
      const starterSnippets = [
        item(
          sourceMode === "objectTypes" ? "SELECT FROM OBJECT_TYPE" : "SELECT FROM dataset",
          "01",
          snippet,
          sourceMode === "objectTypes" ? "Read Ontology object rows" : "Preview a dataset",
          "SELECT FROM",
          sourceMode === "objectTypes"
            ? "SELECT\n  ${1:name},\n  ${2:region}\nFROM `${3:ri.ontology.main.object-type.franchisee}`\nLIMIT 100;"
            : "SELECT *\nFROM `${1:ri.foundry.main.dataset}`\nLIMIT 1000;",
          snippetRule
        ),
        ...(sourceMode === "datasources" ? [
          item(
            "CREATE TABLE",
            "02",
            snippet,
            "Create a managed table with an explicit schema",
            "CREATE TABLE schema",
            SQL_STUDIO_CREATE_TABLE_SNIPPET,
            snippetRule
          ),
          item(
            "CREATE TABLE AS SELECT",
            "02a",
            snippet,
            "Create a managed table from a governed query",
            "CREATE TABLE AS SELECT",
            SQL_STUDIO_CREATE_TABLE_AS_SNIPPET,
            snippetRule
          ),
          item(
            "INSERT INTO",
            "02b",
            snippet,
            "Insert literal rows into a managed table",
            "INSERT INTO VALUES",
            SQL_STUDIO_INSERT_VALUES_SNIPPET,
            snippetRule
          ),
          item(
            "UPDATE",
            "02c",
            snippet,
            "Update rows in a managed table",
            "UPDATE SET WHERE",
            SQL_STUDIO_UPDATE_SNIPPET,
            snippetRule
          ),
          item(
            "DELETE FROM",
            "02d",
            snippet,
            "Delete matching rows from a managed table",
            "DELETE FROM WHERE",
            SQL_STUDIO_DELETE_SNIPPET,
            snippetRule
          )
        ] : []),
        item(
          "GROUP BY aggregate",
          "03",
          snippet,
          "Aggregate a dataset by one column",
          "GROUP BY COUNT SUM AVG",
          "SELECT\n  ${1:group_column},\n  COUNT(*) AS row_count\nFROM `${2:ri.foundry.main.dataset}`\nGROUP BY ${1:group_column}\nORDER BY row_count DESC\nLIMIT 1000;",
          snippetRule
        ),
        ...(sourceMode === "datasources" ? [item(
          "JOIN datasets",
          "04",
          snippet,
          "Join two datasets by matching columns",
          "JOIN INNER LEFT RIGHT FULL datasets",
          "SELECT\n  left_table.${1:id},\n  right_table.${2:name}\nFROM `${3:ri.foundry.main.dataset.left}` left_table\nJOIN `${4:ri.foundry.main.dataset.right}` right_table\n  ON left_table.${1:id} = right_table.${5:left_id}\nLIMIT 1000;",
          snippetRule
        ), item(
          "WITH aggregate",
          "05",
          snippet,
          "Build and query a common table expression",
          "WITH CTE aggregate",
          "WITH ${1:summary} (${2:group_name}, ${3:row_count}) AS (\n  SELECT\n    ${4:group_column},\n    COUNT(*)\n  FROM `${5:ri.foundry.main.dataset}`\n  GROUP BY ${4:group_column}\n)\nSELECT *\nFROM ${1:summary}\nORDER BY ${3:row_count} DESC\nLIMIT 1000;",
          snippetRule
        ), item(
          "UNION datasets",
          "06",
          snippet,
          "Combine compatible rows from two datasets",
          "UNION ALL datasets",
          "SELECT\n  ${1:id},\n  ${2:status}\nFROM `${3:ri.foundry.main.dataset.left}`\nUNION\nSELECT\n  ${4:id},\n  ${5:status}\nFROM `${6:ri.foundry.main.dataset.right}`\nORDER BY ${1:id}\nLIMIT 1000;",
          snippetRule
        ), item(
          "FROM subquery",
          "07",
          snippet,
          "Filter or compose an inline SELECT relation",
          "FROM inline subquery nested SELECT",
          SQL_STUDIO_SUBQUERY_SNIPPET,
          snippetRule
        ), item(
          "VALUES relation",
          "07b",
          snippet,
          "Create a typed inline relation without a source dataset",
          "VALUES inline relation temporary rows",
          SQL_STUDIO_VALUES_SNIPPET,
          snippetRule
        ), item(
          "Window analytics",
          "08",
          snippet,
          "Rank rows inside a partition",
          "WINDOW OVER ROW_NUMBER RANK",
          SQL_STUDIO_WINDOW_SNIPPET,
          snippetRule
        ), item(
          "Computed columns",
          "09",
          snippet,
          "Create official Spark SQL named expressions",
          "named expression computed arithmetic scalar",
          SQL_STUDIO_NAMED_EXPRESSION_SNIPPET,
          snippetRule
        ), item(
          "CASE conditional",
          "10",
          snippet,
          "Classify rows with searched CASE conditions",
          "CASE WHEN THEN ELSE conditional",
          SQL_STUDIO_CASE_SNIPPET,
          snippetRule
        ), item(
          "CAST conversions",
          "11",
          snippet,
          "Convert values with CAST or fail-safe TRY_CAST",
          "CAST TRY_CAST STRING INT DOUBLE DATE TIMESTAMP",
          SQL_STUDIO_CAST_SNIPPET,
          snippetRule
        ), item(
          "Predicate columns and IF",
          "12",
          snippet,
          "Project BOOLEAN predicates and use Furnace IF",
          "predicate BOOLEAN IF conditional",
          SQL_STUDIO_PREDICATE_SNIPPET,
          snippetRule
        ), item(
          "String functions",
          "13",
          snippet,
          "Clean, inspect, and mask string columns",
          "string CONTAINS TRIM REPLACE SUBSTR REGEXP",
          SQL_STUDIO_STRING_FUNCTION_SNIPPET,
          snippetRule
        ), item(
          "Date and timestamp functions",
          "14",
          snippet,
          "Parse, format, shift, and truncate temporal values",
          "DATE TIMESTAMP DATE_ADD DATE_FORMAT DATE_TRUNC",
          SQL_STUDIO_TEMPORAL_SNIPPET,
          snippetRule
        ), item(
          "Advanced aggregates",
          "15",
          snippet,
          "Compute distinct, conditional, and statistical aggregates",
          "COUNT DISTINCT COUNT_IF STDDEV variance aggregate",
          SQL_STUDIO_ADVANCED_AGGREGATE_SNIPPET,
          snippetRule
        ), item(
          "Distribution windows",
          "16",
          snippet,
          "Rank distributions and divide ordered rows into buckets",
          "PERCENT_RANK CUME_DIST NTILE distribution window",
          SQL_STUDIO_DISTRIBUTION_WINDOW_SNIPPET,
          snippetRule
        ), item(
          "Selector aggregates",
          "17",
          snippet,
          "Select values at minimum, maximum, first, or last positions",
          "MIN_BY MAX_BY FIRST LAST selector aggregate",
          SQL_STUDIO_SELECTOR_AGGREGATE_SNIPPET,
          snippetRule
        ), item(
          "Bivariate statistics",
          "18",
          snippet,
          "Measure correlation, covariance, and linear regression",
          "CORR COVAR REGR regression statistics",
          SQL_STUDIO_BIVARIATE_AGGREGATE_SNIPPET,
          snippetRule
        ), item(
          "Furnace aggregate extensions",
          "19",
          snippet,
          "Compute bitwise flags, universal predicates, and distribution skewness",
          "BIT_AND BIT_OR BIT_XOR EVERY SKEWNESS aggregate",
          SQL_STUDIO_FURNACE_AGGREGATE_SNIPPET,
          snippetRule
        ), item(
          "Approximate distinct count",
          "20",
          snippet,
          "Estimate cardinality with bounded-memory HyperLogLog++",
          "APPROX_COUNT_DISTINCT HyperLogLog cardinality relativeSD",
          SQL_STUDIO_APPROX_DISTINCT_SNIPPET,
          snippetRule
        ), item(
          "Rollup and grouping sets",
          "21",
          snippet,
          "Generate detail rows, subtotals, and grand totals",
          "ROLLUP CUBE GROUPING SETS GROUPING subtotal total",
          SQL_STUDIO_GROUPING_SETS_SNIPPET,
          snippetRule
        ), item(
          "Show SQL functions",
          "22",
          snippet,
          "Inspect the active SQL function catalog",
          "SHOW FUNCTIONS LIKE function catalog signature",
          SQL_STUDIO_SHOW_FUNCTIONS_SNIPPET,
          snippetRule
        ), item(
          "Array, map, and explode",
          "23",
          snippet,
          "Build and expand typed collection values",
          "ARRAY MAP EXPLODE JSON collection",
          SQL_STUDIO_COLLECTION_SNIPPET,
          snippetRule
        ), item(
          "Exact and approximate percentiles",
          "24",
          snippet,
          "Compute interpolated or bounded-error distribution percentiles",
          "PERCENTILE PERCENTILE_APPROX APPROX_PERCENTILE quantile median",
          SQL_STUDIO_PERCENTILE_SNIPPET,
          snippetRule
        ), item(
          "String cleaning and tokenization",
          "25",
          snippet,
          "Split, normalize, inspect, and expand text values",
          "SPLIT SPLIT_PART REGEXP_COUNT REGEXP_EXTRACT_ALL INITCAP string",
          SQL_STUDIO_STRING_EXTENSION_SNIPPET,
          snippetRule
        ), item(
          "Hash and checksum columns",
          "26",
          snippet,
          "Create official Furnace digest and checksum columns",
          "MD5 SHA SHA1 SHA2 CRC32 checksum hash",
          SQL_STUDIO_HASH_SNIPPET,
          snippetRule
        ), item(
          "String metrics and validation",
          "27",
          snippet,
          "Measure, format, locate, and validate string values",
          "BIT_LENGTH OCTET_LENGTH FORMAT_NUMBER POSITION LUHN_CHECK CHR",
          SQL_STUDIO_STRING_METRIC_SNIPPET,
          snippetRule
        ), item(
          "Mathematical analysis",
          "28",
          snippet,
          "Transform numeric columns with official mathematical functions",
          "SQRT LOG ATAN2 DEGREES ROUND BIN mathematical",
          SQL_STUDIO_MATH_SNIPPET,
          snippetRule
        ), item(
          "Calendar and timezone analysis",
          "29",
          snippet,
          "Shift, bucket, compare, and localize dates and timestamps",
          "ADD_MONTHS LAST_DAY WEEKOFYEAR NEXT_DAY MONTHS_BETWEEN timezone",
          SQL_STUDIO_CALENDAR_SNIPPET,
          snippetRule
        ), item(
          "Null handling and presence",
          "30",
          snippet,
          "Normalize nullable columns and branch on value presence",
          "NVL IFNULL NVL2 COALESCE NULLIF null conditional",
          SQL_STUDIO_NULL_SNIPPET,
          snippetRule
        ), item(
          "Geospatial geometry and H3",
          "31",
          snippet,
          "Create, compare, serialize, and index Furnace geometries",
          "ST_POINT ST_GEOMFROMGEOJSON ST_ASTEXT ST_H3CELLIDS geometry H3",
          SQL_STUDIO_GEOSPATIAL_SNIPPET,
          snippetRule
        )] : [])
      ];

      const writeRouteCompletions = sourceMode === "datasources"
        ? sqlStudioWriteRouteCompletions(linePrefix)
        : null;
      if (writeRouteCompletions) {
        return {
          suggestions: writeRouteCompletions.map((completion) => item(
            completion.label,
            completion.sortText,
            completion.kind === "keyword"
              ? keyword
              : completion.kind === "function" ? functionItem : snippet,
            completion.documentation,
            completion.filterText,
            completion.insertText,
            completion.kind === "snippet" ? snippetRule : undefined
          ))
        };
      }

      if (tableReferenceContext !== "none") {
        return { suggestions: [...metadataSuggestions, ...referenceSuggestions, ...tableSuggestions] };
      }

      if (selectContext) {
        return {
          suggestions: [
            ...(sourceMode === "datasources"
              ? SQL_STUDIO_FURNACE_CONDITIONAL_FUNCTIONS.map((name, index) =>
                item(name, `09-${index}`, functionItem, `${name} Furnace conditional function`)
              )
              : []),
            ...conversionSuggestions,
            ...furnaceGeospatialSuggestions,
            ...furnaceHashSuggestions,
            ...furnaceMathSuggestions,
            ...furnaceNullSuggestions,
            ...furnaceStringMetricSuggestions,
            ...collectionSuggestions,
            ...scalarSuggestions,
            ...furnaceStringSuggestions,
            ...temporalSuggestions,
            ...furnaceTemporalSuggestions,
            ...furnaceCalendarSuggestions,
            ...aggregateSuggestions,
            ...windowSuggestions,
            ...columnSuggestions
          ]
        };
      }

      if (sourceMode === "objectTypes" && /^OBJECT?_?T?Y?P?E?$/u.test(linePrefix)) {
        return { suggestions: [objectTypeSnippet, ...tableSuggestions] };
      }

      return {
        suggestions: [
          ...starterSnippets,
          ...(sourceMode === "objectTypes" ? [objectTypeSnippet] : []),
          item("SELECT", "10", keyword),
          item("FROM", "11", keyword),
          item("WHERE", "12", keyword),
          item("GROUP BY", "13", keyword),
          item("HAVING", "14", keyword),
          item("ORDER BY", "15", keyword),
          item("LIMIT", "16", keyword),
          ...SQL_STUDIO_JOIN_KEYWORDS.map((name, index) => item(name, `17-${index}`, keyword)),
          ...SQL_STUDIO_COMPOSITION_KEYWORDS.map((name, index) => item(name, `18-${index}`, keyword)),
          ...(sourceMode === "datasources"
            ? SQL_STUDIO_INTROSPECTION_KEYWORDS.map((name, index) => item(name, `18-show-${index}`, keyword))
            : []),
          ...(sourceMode === "datasources"
            ? SQL_STUDIO_WRITE_KEYWORDS.map((name, index) => item(name, `18-write-${index}`, keyword))
            : []),
          ...SQL_STUDIO_FILTER_KEYWORDS.map((name, index) => item(name, `19-${index}`, keyword)),
          ...SQL_STUDIO_CONDITIONAL_KEYWORDS.map((name, index) => item(name, `20-${index}`, keyword)),
          ...SQL_STUDIO_BOOLEAN_KEYWORDS.map((name, index) => item(name, `21-${index}`, keyword)),
          ...SQL_STUDIO_TEMPORAL_TYPES.map((name, index) => item(name, `21-date-${index}`, keyword)),
          ...(sourceMode === "datasources"
            ? SQL_STUDIO_FURNACE_CONDITIONAL_FUNCTIONS.map((name, index) =>
              item(name, `22-${index}`, functionItem, `${name} Furnace conditional function`)
            )
            : []),
          ...conversionSuggestions,
          ...collectionSuggestions,
          ...furnaceMathSuggestions,
          ...furnaceNullSuggestions,
          ...furnaceStringSuggestions,
          ...temporalSuggestions,
          ...furnaceTemporalSuggestions,
          ...furnaceCalendarSuggestions,
          ...tableSuggestions.slice(0, 8)
        ]
      };

      function temporalFunctionSuggestion(
        name: (typeof SQL_STUDIO_TEMPORAL_FUNCTIONS)[number]
          | (typeof SQL_STUDIO_FURNACE_TEMPORAL_FUNCTIONS)[number],
        sortText: string
      ) {
        const insertText = name === "DATE_TRUNC"
          ? `${name}('\${1:month}', \${2:timestamp_column})`
          : ["CURRENT_DATE", "CURRENT_TIMESTAMP", "NOW"].includes(name)
            ? `${name}()`
          : ["DATE_ADD", "DATE_SUB"].includes(name)
            ? `${name}(\${1:date_column}, \${2:days})`
            : name === "DATE_FORMAT"
              ? `${name}(\${1:timestamp_column}, '\${2:yyyy-MM-dd}')`
              : name === "DATE_DIFF"
                ? `${name}(\${1:left_date}, \${2:right_date})`
                : ["TO_DATE", "TO_TIMESTAMP"].includes(name)
                  ? `${name}('\${1:value}', '\${2:yyyy-MM-dd}')`
                : `${name}(\${1:value})`;
        return item(
          name,
          sortText,
          functionItem,
          `${name} temporal function`,
          `${name} DATE TIMESTAMP`,
          insertText,
          snippetRule
        );
      }

      function collectionInsertText(name: (typeof collectionNames)[number]) {
        if (name === "MAP") return `${name}('\${1:key}', \${2:value})`;
        if (name === "ARRAY") return `${name}(\${1:value}, \${2:value})`;
        if (["ARRAY_INTERSECT", "ARRAY_UNION", "ARRAY_EXCEPT", "ARRAYS_OVERLAP"].includes(name)) {
          return `${name}(\${1:left_array}, \${2:right_array})`;
        }
        if (["ARRAY_JOIN", "ARRAY_POSITION", "ARRAY_REMOVE", "ARRAY_CONTAINS", "ARRAY_REPEAT", "GET", "ELEMENT_AT"].includes(name)) {
          return `${name}(\${1:collection}, \${2:argument})`;
        }
        if (name === "SLICE") return `${name}(\${1:array}, \${2:start}, \${3:length})`;
        if (name === "SEQUENCE") return `${name}(\${1:start}, \${2:stop}, \${3:step})`;
        if (name === "GET_JSON_OBJECT") return `${name}(\${1:json}, '\${2:$.path}')`;
        return `${name}(\${1:value})`;
      }
    }
  });
}

function aggregateInsertText(name: string): string {
  if (name === "COUNT") return "COUNT(${1:*})";
  if (name === "MIN_BY" || name === "MAX_BY") {
    return `${name}(\${1:value_column}, \${2:sort_column})`;
  }
  if (
    name === "CORR"
    || name === "COVAR_POP"
    || name === "COVAR_SAMP"
    || name === "REGR_SLOPE"
    || name === "REGR_INTERCEPT"
  ) {
    return `${name}(\${1:y_column}, \${2:x_column})`;
  }
  if (name === "FIRST" || name === "LAST") {
    return `${name}(\${1:column}, \${2:false})`;
  }
  if (
    name === "COUNT_IF"
    || name === "BOOL_AND"
    || name === "BOOL_OR"
    || name === "EVERY"
  ) {
    return `${name}(\${1:condition})`;
  }
  return `${name}(\${1:column})`;
}

function stringExtensionInsertText(
  name: (typeof SQL_STUDIO_FURNACE_STRING_FUNCTIONS)[number]
): string {
  if (name === "CONCAT_WS") return `${name}('\${1:,}', \${2:value}, \${3:value})`;
  if (["LPAD", "RPAD"].includes(name)) {
    return `${name}(\${1:string}, \${2:length}, '\${3: }')`;
  }
  if (["SUBSTRING_INDEX", "SPLIT_PART"].includes(name)) {
    return `${name}(\${1:string}, '\${2:,}', \${3:index})`;
  }
  if (name === "LOCATE") return `${name}('\${1:substring}', \${2:string}, \${3:1})`;
  if (name === "REGEXP_EXTRACT_ALL") {
    return `${name}(\${1:string}, '\${2:[0-9]+}', \${3:0})`;
  }
  if (["SPLIT", "REGEXP_LIKE", "REGEXP_COUNT", "RLIKE", "REGEXP"].includes(name)) {
    return `${name}(\${1:string}, '\${2:pattern}')`;
  }
  if (["ENDSWITH", "INSTR", "RIGHT"].includes(name)) {
    return `${name}(\${1:string}, \${2:argument})`;
  }
  return `${name}(\${1:string})`;
}

function windowInsertText(name: string): string {
  if (
    name === "ROW_NUMBER"
    || name === "RANK"
    || name === "DENSE_RANK"
    || name === "PERCENT_RANK"
    || name === "CUME_DIST"
  ) {
    return `${name}() OVER (PARTITION BY \${1:group_column} ORDER BY \${2:sort_column})`;
  }
  if (name === "NTILE") {
    return "NTILE(${1:4}) OVER (PARTITION BY ${2:group_column} ORDER BY ${3:sort_column})";
  }
  if (name === "LAG" || name === "LEAD") {
    return `${name}(\${1:column}, \${2:1}) OVER (PARTITION BY \${3:group_column} ORDER BY \${4:sort_column})`;
  }
  if (name === "NTH_VALUE") {
    return `${name}(\${1:column}, \${2:2}) OVER (PARTITION BY \${3:group_column} ORDER BY \${4:sort_column})`;
  }
  return `${name}(\${1:column}) OVER (PARTITION BY \${2:group_column} ORDER BY \${3:sort_column})`;
}
