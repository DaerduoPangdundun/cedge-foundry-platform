import { describe, expect, it } from "vitest";
import {
  SQL_STUDIO_ADVANCED_AGGREGATE_SNIPPET,
  SQL_STUDIO_ALTER_TABLE_SNIPPET,
  SQL_STUDIO_AGGREGATE_FUNCTIONS,
  SQL_STUDIO_APPROX_DISTINCT_SNIPPET,
  SQL_STUDIO_BOOLEAN_KEYWORDS,
  SQL_STUDIO_BIVARIATE_AGGREGATE_SNIPPET,
  SQL_STUDIO_CAST_SNIPPET,
  SQL_STUDIO_CALENDAR_SNIPPET,
  SQL_STUDIO_CASE_SNIPPET,
  SQL_STUDIO_COLLECTION_FUNCTIONS,
  SQL_STUDIO_COLLECTION_SNIPPET,
  SQL_STUDIO_COMPOSITION_KEYWORDS,
  SQL_STUDIO_CREATE_TABLE_AS_SNIPPET,
  SQL_STUDIO_CREATE_TABLE_SNIPPET,
  SQL_STUDIO_DELETE_SNIPPET,
  SQL_STUDIO_CONDITIONAL_KEYWORDS,
  SQL_STUDIO_CONVERSION_FUNCTIONS,
  SQL_STUDIO_DISTRIBUTION_WINDOW_SNIPPET,
  SQL_STUDIO_FILTER_KEYWORDS,
  SQL_STUDIO_FILTER_SNIPPET,
  SQL_STUDIO_FURNACE_CONDITIONAL_FUNCTIONS,
  SQL_STUDIO_FURNACE_CALENDAR_FUNCTIONS,
  SQL_STUDIO_FURNACE_COLLECTION_FUNCTIONS,
  SQL_STUDIO_FURNACE_AGGREGATE_FUNCTIONS,
  SQL_STUDIO_FURNACE_AGGREGATE_SNIPPET,
  SQL_STUDIO_FURNACE_GEOSPATIAL_FUNCTIONS,
  SQL_STUDIO_FURNACE_HASH_FUNCTIONS,
  SQL_STUDIO_FURNACE_MATH_FUNCTIONS,
  SQL_STUDIO_FURNACE_NULL_FUNCTIONS,
  SQL_STUDIO_GROUPING_SETS_SNIPPET,
  SQL_STUDIO_GEOSPATIAL_SNIPPET,
  SQL_STUDIO_HASH_SNIPPET,
  SQL_STUDIO_INTROSPECTION_KEYWORDS,
  SQL_STUDIO_INSERT_SELECT_SNIPPET,
  SQL_STUDIO_INSERT_VALUES_SNIPPET,
  SQL_STUDIO_ICEBERG_TABLE_SNIPPET,
  SQL_STUDIO_PARQUET_CTAS_SNIPPET,
  SQL_STUDIO_FURNACE_TEMPORAL_FUNCTIONS,
  SQL_STUDIO_FURNACE_STRING_FUNCTIONS,
  SQL_STUDIO_FURNACE_STRING_METRIC_FUNCTIONS,
  SQL_STUDIO_FURNACE_WINDOW_FUNCTIONS,
  SQL_STUDIO_JOIN_KEYWORDS,
  SQL_STUDIO_NAMED_EXPRESSION_SNIPPET,
  SQL_STUDIO_MATH_SNIPPET,
  SQL_STUDIO_NULL_SNIPPET,
  SQL_STUDIO_PREDICATE_SNIPPET,
  SQL_STUDIO_PERCENTILE_SNIPPET,
  SQL_STUDIO_SCALAR_FUNCTIONS,
  SQL_STUDIO_SELECTOR_AGGREGATE_SNIPPET,
  SQL_STUDIO_STRING_FUNCTION_SNIPPET,
  SQL_STUDIO_STRING_EXTENSION_SNIPPET,
  SQL_STUDIO_STRING_METRIC_SNIPPET,
  SQL_STUDIO_SHOW_FUNCTIONS_SNIPPET,
  SQL_STUDIO_TEMPORAL_FUNCTIONS,
  SQL_STUDIO_TEMPORAL_SNIPPET,
  SQL_STUDIO_TEMPORAL_TYPES,
  SQL_STUDIO_SUBQUERY_SNIPPET,
  SQL_STUDIO_UPDATE_SNIPPET,
  SQL_STUDIO_VALUES_SNIPPET,
  SQL_STUDIO_WRITE_KEYWORDS,
  SQL_STUDIO_WINDOW_FUNCTIONS,
  SQL_STUDIO_WINDOW_SNIPPET,
  sqlStudioColumnCompletionDetail,
  sqlStudioTableCompletionDetail,
  sqlStudioTableCompletionInsertText,
  sqlStudioTableReferenceCompletionContext
} from "./sqlStudioCompletions";

describe("sqlStudioCompletions", () => {
  it("offers the aggregate functions implemented by the SQL preview kernel", () => {
    expect(SQL_STUDIO_AGGREGATE_FUNCTIONS).toEqual([
      "COUNT",
      "SUM",
      "AVG",
      "MIN",
      "MAX",
      "STDDEV",
      "STDDEV_POP",
      "STDDEV_SAMP"
    ]);
    expect(SQL_STUDIO_FURNACE_AGGREGATE_FUNCTIONS).toEqual([
      "APPROX_COUNT_DISTINCT",
      "GROUPING",
      "MEAN",
      "MIN_BY",
      "MAX_BY",
      "FIRST",
      "LAST",
      "COUNT_IF",
      "BOOL_AND",
      "BOOL_OR",
      "EVERY",
      "BIT_AND",
      "BIT_OR",
      "BIT_XOR",
      "VARIANCE",
      "VAR_POP",
      "VAR_SAMP",
      "SKEWNESS",
      "CORR",
      "COVAR_POP",
      "COVAR_SAMP",
      "REGR_SLOPE",
      "REGR_INTERCEPT",
      "COLLECT_SET",
      "COLLECT_LIST",
      "PERCENTILE",
      "PERCENTILE_APPROX",
      "APPROX_PERCENTILE"
    ]);
    expect(SQL_STUDIO_ADVANCED_AGGREGATE_SNIPPET).toContain("COUNT(DISTINCT ");
    expect(SQL_STUDIO_ADVANCED_AGGREGATE_SNIPPET).toContain("COUNT_IF(");
    expect(SQL_STUDIO_ADVANCED_AGGREGATE_SNIPPET).toContain("STDDEV_POP(");
    expect(SQL_STUDIO_SELECTOR_AGGREGATE_SNIPPET).toContain("MIN_BY(");
    expect(SQL_STUDIO_SELECTOR_AGGREGATE_SNIPPET).toContain("MAX_BY(");
    expect(SQL_STUDIO_SELECTOR_AGGREGATE_SNIPPET).toContain("FIRST(${6:nullable_column}, true)");
    expect(SQL_STUDIO_BIVARIATE_AGGREGATE_SNIPPET).toContain("CORR(");
    expect(SQL_STUDIO_BIVARIATE_AGGREGATE_SNIPPET).toContain("COVAR_POP(");
    expect(SQL_STUDIO_BIVARIATE_AGGREGATE_SNIPPET).toContain("REGR_SLOPE(");
    expect(SQL_STUDIO_FURNACE_AGGREGATE_SNIPPET).toContain("BIT_AND(");
    expect(SQL_STUDIO_FURNACE_AGGREGATE_SNIPPET).toContain("EVERY(");
    expect(SQL_STUDIO_FURNACE_AGGREGATE_SNIPPET).toContain("SKEWNESS(");
    expect(SQL_STUDIO_APPROX_DISTINCT_SNIPPET).toContain("COUNT(DISTINCT ");
    expect(SQL_STUDIO_APPROX_DISTINCT_SNIPPET).toContain("APPROX_COUNT_DISTINCT(");
    expect(SQL_STUDIO_APPROX_DISTINCT_SNIPPET).toContain("${4:0.01}");
    expect(SQL_STUDIO_GROUPING_SETS_SNIPPET).toContain("GROUPING(");
    expect(SQL_STUDIO_GROUPING_SETS_SNIPPET).toContain("GROUP BY ROLLUP(");
    expect(SQL_STUDIO_PERCENTILE_SNIPPET).toContain("PERCENTILE(");
    expect(SQL_STUDIO_PERCENTILE_SNIPPET).toContain("ARRAY(0.25, 0.75)");
    expect(SQL_STUDIO_PERCENTILE_SNIPPET).toContain("PERCENTILE_APPROX(");
  });

  it("offers implemented scalar functions and the official named-expression shape", () => {
    expect(SQL_STUDIO_SCALAR_FUNCTIONS).toEqual([
      "ABS",
      "CEIL",
      "CEILING",
      "FLOOR",
      "ROUND",
      "POWER",
      "MOD",
      "SQRT",
      "LENGTH",
      "CHAR_LENGTH",
      "CHARACTER_LENGTH",
      "LOWER",
      "UPPER",
      "CONCAT",
      "CONTAINS",
      "STARTSWITH",
      "TRIM",
      "REPLACE",
      "SUBSTR",
      "SUBSTRING",
      "REGEXP_EXTRACT",
      "REGEXP_REPLACE",
      "COALESCE",
      "NULLIF",
      "GREATEST",
      "LEAST"
    ]);
    expect(SQL_STUDIO_NAMED_EXPRESSION_SNIPPET).toContain("* ${3:1.1} AS ${4:adjusted_value}");
    expect(SQL_STUDIO_NAMED_EXPRESSION_SNIPPET).toContain("COALESCE(");
    expect(SQL_STUDIO_STRING_FUNCTION_SNIPPET).toContain("CONTAINS(");
    expect(SQL_STUDIO_STRING_FUNCTION_SNIPPET).toContain("REGEXP_REPLACE(");
    expect(SQL_STUDIO_FURNACE_STRING_FUNCTIONS).toEqual([
      "CONCAT_WS",
      "ENDSWITH",
      "INITCAP",
      "INSTR",
      "LOCATE",
      "LPAD",
      "RPAD",
      "LTRIM",
      "RTRIM",
      "REVERSE",
      "RIGHT",
      "SUBSTRING_INDEX",
      "SPLIT",
      "SPLIT_PART",
      "REGEXP_LIKE",
      "REGEXP_EXTRACT_ALL",
      "REGEXP_COUNT",
      "RLIKE",
      "REGEXP"
    ]);
    expect(SQL_STUDIO_STRING_EXTENSION_SNIPPET).toContain("SPLIT(");
    expect(SQL_STUDIO_STRING_EXTENSION_SNIPPET).toContain("REGEXP_COUNT(");
    expect(SQL_STUDIO_STRING_EXTENSION_SNIPPET).toContain("EXPLODE(");
  });

  it("offers official Furnace mathematical functions and a numeric workflow", () => {
    expect(SQL_STUDIO_FURNACE_MATH_FUNCTIONS).toEqual([
      "ACOS",
      "ASIN",
      "ATAN",
      "ATAN2",
      "BIN",
      "CBRT",
      "COS",
      "COSH",
      "DEGREES",
      "E",
      "EXP",
      "ISNAN",
      "LN",
      "LOG",
      "LOG10",
      "LOG2",
      "NANVL",
      "PI",
      "POW",
      "RADIANS",
      "RAND",
      "RANDOM",
      "SIGN",
      "SIN",
      "SINH",
      "TAN",
      "TANH"
    ]);
    expect(SQL_STUDIO_MATH_SNIPPET).toContain("ROUND(");
    expect(SQL_STUDIO_MATH_SNIPPET).toContain("SQRT(ABS(");
    expect(SQL_STUDIO_MATH_SNIPPET).toContain("DEGREES(ATAN2(");
    expect(SQL_STUDIO_MATH_SNIPPET).toContain("BIN(CAST(");
  });

  it("offers the remaining official Furnace null-handling functions", () => {
    expect(SQL_STUDIO_FURNACE_NULL_FUNCTIONS).toEqual([
      "NVL",
      "IFNULL",
      "NVL2"
    ]);
    expect(SQL_STUDIO_NULL_SNIPPET).toContain("NVL(");
    expect(SQL_STUDIO_NULL_SNIPPET).toContain("IFNULL(");
    expect(SQL_STUDIO_NULL_SNIPPET).toContain("NVL2(");
  });

  it("offers the official Furnace geospatial family and display-safe workflow", () => {
    expect(SQL_STUDIO_FURNACE_GEOSPATIAL_FUNCTIONS).toEqual([
      "ST_POINT",
      "ST_CONTAINS",
      "ST_EQUALS",
      "ST_GEOMFROMGEOJSON",
      "ST_ASTEXT",
      "ST_H3CELLIDS"
    ]);
    expect(SQL_STUDIO_GEOSPATIAL_SNIPPET).toContain("ST_ASTEXT(ST_POINT(");
    expect(SQL_STUDIO_GEOSPATIAL_SNIPPET).toContain("ST_H3CELLIDS(ST_POINT(");
    expect(SQL_STUDIO_GEOSPATIAL_SNIPPET).not.toContain(" AS ${5:geometry}");
  });

  it("offers the official Furnace hash family and a checksum workflow", () => {
    expect(SQL_STUDIO_FURNACE_HASH_FUNCTIONS).toEqual([
      "CRC32",
      "MD5",
      "SHA",
      "SHA1",
      "SHA2"
    ]);
    expect(SQL_STUDIO_HASH_SNIPPET).toContain("MD5(");
    expect(SQL_STUDIO_HASH_SNIPPET).toContain("SHA2(");
    expect(SQL_STUDIO_HASH_SNIPPET).toContain("CRC32(");
  });

  it("offers the remaining official Furnace string functions and standard POSITION syntax", () => {
    expect(SQL_STUDIO_FURNACE_STRING_METRIC_FUNCTIONS).toEqual([
      "BIT_LENGTH",
      "CHAR",
      "CHR",
      "FORMAT_NUMBER",
      "LUHN_CHECK",
      "OCTET_LENGTH",
      "POSITION"
    ]);
    expect(SQL_STUDIO_STRING_METRIC_SNIPPET).toContain("BIT_LENGTH(");
    expect(SQL_STUDIO_STRING_METRIC_SNIPPET).toContain("FORMAT_NUMBER(");
    expect(SQL_STUDIO_STRING_METRIC_SNIPPET).toContain("POSITION('${8:term}' IN ");
    expect(SQL_STUDIO_STRING_METRIC_SNIPPET).toContain("LUHN_CHECK(");
  });

  it("offers the window functions implemented by the SQL preview kernel", () => {
    expect(SQL_STUDIO_WINDOW_FUNCTIONS).toEqual([
      "ROW_NUMBER",
      "RANK",
      "DENSE_RANK",
      "LAG",
      "LEAD",
      "FIRST_VALUE",
      "LAST_VALUE",
      "NTH_VALUE"
    ]);
    expect(SQL_STUDIO_FURNACE_WINDOW_FUNCTIONS).toEqual([
      "PERCENT_RANK",
      "CUME_DIST",
      "NTILE"
    ]);
    expect(SQL_STUDIO_WINDOW_SNIPPET).toContain("ROW_NUMBER() OVER (");
    expect(SQL_STUDIO_WINDOW_SNIPPET).toContain("PARTITION BY ${2:group_column}");
    expect(SQL_STUDIO_DISTRIBUTION_WINDOW_SNIPPET).toContain("PERCENT_RANK() OVER");
    expect(SQL_STUDIO_DISTRIBUTION_WINDOW_SNIPPET).toContain("CUME_DIST() OVER");
    expect(SQL_STUDIO_DISTRIBUTION_WINDOW_SNIPPET).toContain("NTILE(${5:4}) OVER");
  });

  it("offers only the JOIN kinds implemented by the SQL preview kernel", () => {
    expect(SQL_STUDIO_JOIN_KEYWORDS).toEqual([
      "JOIN",
      "INNER JOIN",
      "LEFT JOIN",
      "RIGHT JOIN",
      "FULL OUTER JOIN",
      "CROSS JOIN"
    ]);
  });

  it("offers the implemented query composition keywords", () => {
    expect(SQL_STUDIO_COMPOSITION_KEYWORDS).toEqual([
      "WITH",
      "VALUES",
      "WINDOW",
      "DISTINCT",
      "UNION",
      "UNION ALL",
      "INTERSECT",
      "EXCEPT",
      "ROLLUP",
      "CUBE",
      "GROUPING SETS"
    ]);
    expect(SQL_STUDIO_VALUES_SNIPPET).toContain("FROM (\n  VALUES");
    expect(SQL_STUDIO_VALUES_SNIPPET).toContain("AS ${5:status_rows}(${6:id}, ${7:status})");
  });

  it("offers official function introspection in data mode", () => {
    expect(SQL_STUDIO_INTROSPECTION_KEYWORDS).toEqual(["SHOW FUNCTIONS"]);
    expect(SQL_STUDIO_SHOW_FUNCTIONS_SNIPPET).toBe("SHOW FUNCTIONS LIKE '${1:prefix}%';");
  });

  it("offers governed Data mode CREATE, INSERT, UPDATE, and DELETE workflows", () => {
    expect(SQL_STUDIO_WRITE_KEYWORDS).toEqual([
      "CREATE TABLE",
      "CREATE OR REPLACE TABLE",
      "ALTER TABLE",
      "USING",
      "PARTITIONED BY",
      "TBLPROPERTIES",
      "WRITE ORDERED BY",
      "WRITE LOCALLY ORDERED BY",
      "WRITE DISTRIBUTED BY PARTITION",
      "SET IDENTIFIER FIELDS",
      "CREATE BRANCH",
      "CREATE OR REPLACE BRANCH",
      "REPLACE BRANCH",
      "CREATE TAG",
      "CREATE OR REPLACE TAG",
      "REPLACE TAG",
      "DROP BRANCH",
      "DROP TAG",
      "IF NOT EXISTS",
      "IF EXISTS",
      "RETAIN",
      "WITH SNAPSHOT RETENTION",
      "VERSION AS OF",
      "TIMESTAMP AS OF",
      "BEGIN",
      "COMMIT",
      "INSERT INTO",
      "UPDATE",
      "DELETE FROM"
    ]);
    expect(SQL_STUDIO_CREATE_TABLE_SNIPPET).toContain("CREATE TABLE");
    expect(SQL_STUDIO_CREATE_TABLE_SNIPPET).toContain("${2:id} LONG");
    expect(SQL_STUDIO_CREATE_TABLE_AS_SNIPPET).toContain(" AS\nSELECT *");
    expect(SQL_STUDIO_ICEBERG_TABLE_SNIPPET).toContain("USING iceberg");
    expect(SQL_STUDIO_ICEBERG_TABLE_SNIPPET).toContain("PARTITIONED BY");
    expect(SQL_STUDIO_ICEBERG_TABLE_SNIPPET).toContain("TBLPROPERTIES");
    expect(SQL_STUDIO_PARQUET_CTAS_SNIPPET).toContain("USING parquet AS");
    expect(SQL_STUDIO_ALTER_TABLE_SNIPPET).toContain("ADD COLUMN");
    expect(SQL_STUDIO_INSERT_VALUES_SNIPPET).toContain("INSERT INTO");
    expect(SQL_STUDIO_INSERT_VALUES_SNIPPET).toContain("VALUES\n");
    expect(SQL_STUDIO_INSERT_SELECT_SNIPPET).toContain("SELECT\n");
    expect(SQL_STUDIO_UPDATE_SNIPPET).toContain("SET ${2:status}");
    expect(SQL_STUDIO_UPDATE_SNIPPET).toContain("WHERE ${4:id}");
    expect(SQL_STUDIO_DELETE_SNIPPET).toContain("DELETE FROM");
    expect(SQL_STUDIO_DELETE_SNIPPET).toContain("WHERE ${2:id}");
  });

  it("offers shared and Furnace collection functions with an EXPLODE workflow", () => {
    expect(SQL_STUDIO_COLLECTION_FUNCTIONS).toEqual([
      "ARRAY",
      "ARRAY_JOIN",
      "ARRAY_SIZE",
      "ARRAY_CONTAINS",
      "GET",
      "SIZE",
      "CARDINALITY",
      "EXPLODE"
    ]);
    expect(SQL_STUDIO_FURNACE_COLLECTION_FUNCTIONS).toContain("ARRAY_DISTINCT");
    expect(SQL_STUDIO_FURNACE_COLLECTION_FUNCTIONS).toContain("MAP");
    expect(SQL_STUDIO_FURNACE_COLLECTION_FUNCTIONS).toContain("GET_JSON_OBJECT");
    expect(SQL_STUDIO_FURNACE_COLLECTION_FUNCTIONS).toContain("TO_JSON");
    expect(SQL_STUDIO_COLLECTION_SNIPPET).toContain("ARRAY(");
    expect(SQL_STUDIO_COLLECTION_SNIPPET).toContain("MAP(");
    expect(SQL_STUDIO_COLLECTION_SNIPPET).toContain("EXPLODE(");
  });

  it("offers the implemented boolean filter grammar", () => {
    expect(SQL_STUDIO_FILTER_KEYWORDS).toEqual([
      "AND",
      "OR",
      "NOT",
      "IN",
      "NOT IN",
      "BETWEEN",
      "NOT BETWEEN",
      "LIKE",
      "NOT LIKE",
      "IS NULL",
      "IS NOT NULL",
      "IS TRUE",
      "IS NOT TRUE",
      "IS FALSE",
      "IS NOT FALSE"
    ]);
    expect(SQL_STUDIO_FILTER_SNIPPET).toContain("IN (");
    expect(SQL_STUDIO_FILTER_SNIPPET).toContain("OR ${2:status} IS NULL");
    expect(SQL_STUDIO_FILTER_SNIPPET).toContain("BETWEEN ${6:1} AND ${7:100}");
  });

  it("offers searched CASE keywords and an official conditional snippet", () => {
    expect(SQL_STUDIO_CONDITIONAL_KEYWORDS).toEqual([
      "CASE",
      "WHEN",
      "THEN",
      "ELSE",
      "END"
    ]);
    expect(SQL_STUDIO_CASE_SNIPPET).toContain("CASE\n");
    expect(SQL_STUDIO_CASE_SNIPPET).toContain("WHEN ${2:status}");
    expect(SQL_STUDIO_CASE_SNIPPET).toContain("END AS ${7:readiness}");
  });

  it("offers predicate projection and Furnace-only IF guidance", () => {
    expect(SQL_STUDIO_FURNACE_CONDITIONAL_FUNCTIONS).toEqual(["IF"]);
    expect(SQL_STUDIO_PREDICATE_SNIPPET).toContain(">= ${3:70} AS ${4:is_priority}");
    expect(SQL_STUDIO_PREDICATE_SNIPPET).toContain("IF(${5:status}");
  });

  it("offers implemented shared and Furnace temporal functions", () => {
    expect(SQL_STUDIO_TEMPORAL_FUNCTIONS).toEqual([
      "CURRENT_DATE",
      "CURRENT_TIMESTAMP",
      "DATE_ADD",
      "DATE_SUB",
      "DATE_FORMAT",
      "DATE_DIFF",
      "DAY",
      "MONTH",
      "QUARTER",
      "YEAR"
    ]);
    expect(SQL_STUDIO_FURNACE_TEMPORAL_FUNCTIONS).toEqual([
      "NOW",
      "DAYOFMONTH",
      "HOUR",
      "MINUTE",
      "SECOND",
      "TO_DATE",
      "TO_TIMESTAMP",
      "TIMESTAMP",
      "DATE_TRUNC",
      "TIMESTAMP_SECONDS",
      "TIMESTAMP_MILLIS",
      "TIMESTAMP_MICROS",
      "UNIX_SECONDS",
      "UNIX_MILLIS",
      "UNIX_MICROS"
    ]);
    expect(SQL_STUDIO_TEMPORAL_TYPES).toEqual(["DATE", "TIMESTAMP"]);
    expect(SQL_STUDIO_TEMPORAL_SNIPPET).toContain("DATE_ADD(DATE ");
    expect(SQL_STUDIO_TEMPORAL_SNIPPET).toContain("DATE_FORMAT(TIMESTAMP ");
    expect(SQL_STUDIO_TEMPORAL_SNIPPET).toContain("DATE_TRUNC(");
  });

  it("offers the remaining official Furnace calendar and timezone functions", () => {
    expect(SQL_STUDIO_FURNACE_CALENDAR_FUNCTIONS).toEqual([
      "ADD_MONTHS",
      "DAYOFWEEK",
      "WEEKDAY",
      "DAYOFYEAR",
      "WEEKOFYEAR",
      "FROM_UNIXTIME",
      "UNIX_TIMESTAMP",
      "TRUNC",
      "FROM_UTC_TIMESTAMP",
      "TO_UTC_TIMESTAMP",
      "LAST_DAY",
      "NEXT_DAY",
      "MONTHS_BETWEEN"
    ]);
    expect(SQL_STUDIO_CALENDAR_SNIPPET).toContain("ADD_MONTHS(");
    expect(SQL_STUDIO_CALENDAR_SNIPPET).toContain("LAST_DAY(");
    expect(SQL_STUDIO_CALENDAR_SNIPPET).toContain("NEXT_DAY(");
    expect(SQL_STUDIO_CALENDAR_SNIPPET).toContain("MONTHS_BETWEEN(");
    expect(SQL_STUDIO_CALENDAR_SNIPPET).toContain("FROM_UTC_TIMESTAMP(");
  });

  it("offers official CAST conversions and a fail-safe TRY_CAST snippet", () => {
    expect(SQL_STUDIO_CONVERSION_FUNCTIONS).toEqual(["CAST", "TRY_CAST"]);
    expect(SQL_STUDIO_BOOLEAN_KEYWORDS).toEqual(["TRUE", "FALSE", "BOOLEAN"]);
    expect(SQL_STUDIO_CAST_SNIPPET).toContain("CAST(${2:numeric_text} AS DOUBLE)");
    expect(SQL_STUDIO_CAST_SNIPPET).toContain("TRY_CAST(${4:date_text} AS DATE)");
    expect(SQL_STUDIO_CAST_SNIPPET).toContain("CAST(${6:boolean_text} AS BOOLEAN)");
  });

  it("uses the official parenthesized FROM subquery shape", () => {
    expect(SQL_STUDIO_SUBQUERY_SNIPPET).toContain("FROM (\n  SELECT");
    expect(SQL_STUDIO_SUBQUERY_SNIPPET).toContain(") ${6:filtered_rows}");
  });

  it("labels datasource completion metadata with paths", () => {
    expect(sqlStudioTableCompletionDetail("datasources", {
      path: "/Official Demo/analytics_tables/Monthly Visits Summary",
      rid: "ri.foundry.main.dataset.monthly-visits-summary"
    })).toBe("Dataset path /Official Demo/analytics_tables/Monthly Visits Summary");
  });

  it("labels object completion metadata with RIDs", () => {
    expect(sqlStudioTableCompletionDetail("objectTypes", {
      path: "/Official Demo/ontology/objects/Franchisee",
      rid: "ri.ontology.main.object-type.franchisee"
    })).toBe("Ontology object type RID ri.ontology.main.object-type.franchisee");
  });

  it("labels column completion metadata with the source table", () => {
    expect(sqlStudioColumnCompletionDetail(
      { type: "string" },
      { name: "Monthly Visits Summary" }
    )).toBe("string column from Monthly Visits Summary");
  });

  it("keeps dataset completions active inside backtick paths with spaces", () => {
    expect(sqlStudioTableReferenceCompletionContext(
      "datasources",
      "SELECT * FROM `/Official Demo/official demo project/raw"
    )).toBe("tableReference");
  });

  it("keeps object type completions active inside OBJECT_TYPE backticks", () => {
    expect(sqlStudioTableReferenceCompletionContext(
      "objectTypes",
      "SELECT * FROM OBJECT_TYPE(`ri.ontology.main.object"
    )).toBe("objectTypeRid");
  });

  it("inserts only the object RID when completing inside OBJECT_TYPE backticks", () => {
    expect(sqlStudioTableCompletionInsertText(
      "objectTypes",
      { rid: "ri.ontology.main.object-type.franchisee" },
      "objectTypeRid"
    )).toBe("ri.ontology.main.object-type.franchisee");
  });

  it("inserts the official quoted Object Type RID in a FROM reference", () => {
    expect(sqlStudioTableCompletionInsertText(
      "objectTypes",
      { rid: "ri.ontology.main.object-type.franchisee" },
      "tableReference"
    )).toBe("`ri.ontology.main.object-type.franchisee`");
  });
});
