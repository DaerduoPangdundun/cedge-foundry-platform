import {
  SQL_STUDIO_ALTER_TABLE_SNIPPET,
  SQL_STUDIO_CREATE_BRANCH_SNIPPET,
  SQL_STUDIO_CREATE_TABLE_AS_SNIPPET,
  SQL_STUDIO_CREATE_TABLE_SNIPPET,
  SQL_STUDIO_CREATE_TAG_SNIPPET,
  SQL_STUDIO_DELETE_SNIPPET,
  SQL_STUDIO_INSERT_SELECT_SNIPPET,
  SQL_STUDIO_INSERT_VALUES_SNIPPET,
  SQL_STUDIO_ICEBERG_TABLE_SNIPPET,
  SQL_STUDIO_PARQUET_CTAS_SNIPPET,
  SQL_STUDIO_REPLACE_TABLE_AS_SNIPPET,
  SQL_STUDIO_TRANSACTION_SNIPPET,
  SQL_STUDIO_UPDATE_SNIPPET
} from "./sqlStudioWriteCompletions";

export interface SqlStudioWriteRouteCompletion {
  label: string;
  sortText: string;
  kind: "keyword" | "snippet" | "function";
  documentation?: string;
  filterText: string;
  insertText?: string;
}

export function sqlStudioWriteRouteCompletions(
  linePrefix: string
): SqlStudioWriteRouteCompletion[] | null {
  if (/^CREATE OR REPLACE T(?:A(?:B(?:L(?:E)?)?)?)?$/u.test(linePrefix)) {
    return [completion("TABLE", "01", "keyword", "TABLE")];
  }
  if (/^BEG(?:I(?:N)?)?$/u.test(linePrefix)) {
    return [
      completion(
        "BEGIN transaction",
        "01",
        "snippet",
        linePrefix,
        "Run multiple writes atomically",
        SQL_STUDIO_TRANSACTION_SNIPPET
      )
    ];
  }
  if (linePrefix.startsWith("CREATE OR ") && linePrefix.endsWith("REP")) {
    return [
      completion("REPLACE", "01", "keyword", "REP"),
      completion(
        "REPLACE TABLE",
        "02",
        "snippet",
        "REP",
        "CREATE OR REPLACE TABLE",
        SQL_STUDIO_REPLACE_TABLE_AS_SNIPPET.replace(/^CREATE OR /u, "")
      )
    ];
  }
  if (linePrefix === "CREATE") return createCompletions("CREATE");
  if (linePrefix === "CR") {
    return [
      completion("CREATE", "01", "keyword", "CR"),
      completion("CREATE TABLE", "02", "snippet", "CR", "Create an empty managed table", SQL_STUDIO_CREATE_TABLE_SNIPPET),
      completion("CREATE OR REPLACE TABLE", "03", "snippet", "CR", "Replace a managed table from a query", SQL_STUDIO_REPLACE_TABLE_AS_SNIPPET),
      completion("CROSS JOIN", "04", "keyword", "CR"),
      completion("CURRENT_DATE", "05", "function", "CR"),
      completion("CURRENT_TIMESTAMP", "06", "function", "CR")
    ];
  }
  if (/^ALT(?:E(?:R)?)?$/u.test(linePrefix)) {
    return [
      completion("ALTER TABLE", "01", "snippet", linePrefix, "Alter a managed Iceberg table", SQL_STUDIO_ALTER_TABLE_SNIPPET)
    ];
  }
  if (/^INS(?:E(?:R(?:T)?)?)?$/u.test(linePrefix)) {
    return [
      completion("INSERT INTO ... VALUES", "01", "snippet", linePrefix, "Insert literal rows into a managed table", SQL_STUDIO_INSERT_VALUES_SNIPPET),
      completion("INSERT INTO ... SELECT", "02", "snippet", linePrefix, "Insert governed query rows into a managed table", SQL_STUDIO_INSERT_SELECT_SNIPPET)
    ];
  }
  if (/^UPD(?:A(?:T(?:E)?)?)?$/u.test(linePrefix)) {
    return [
      completion("UPDATE ... SET", "01", "snippet", linePrefix, "Update rows in a managed table", SQL_STUDIO_UPDATE_SNIPPET)
    ];
  }
  if (/^DEL(?:E(?:T(?:E)?)?)?$/u.test(linePrefix)) {
    return [
      completion("DELETE FROM ... WHERE", "01", "snippet", linePrefix, "Delete matching rows from a managed table", SQL_STUDIO_DELETE_SNIPPET)
    ];
  }
  return null;
}

function createCompletions(filterText: string): SqlStudioWriteRouteCompletion[] {
  return [
    completion("CREATE", "01", "keyword", filterText),
    completion("CREATE TABLE", "02", "snippet", filterText, "Create an empty managed table", SQL_STUDIO_CREATE_TABLE_SNIPPET),
    completion("CREATE TABLE AS SELECT", "03", "snippet", filterText, "Create a managed table from a query", SQL_STUDIO_CREATE_TABLE_AS_SNIPPET),
    completion("CREATE ICEBERG TABLE", "03a", "snippet", filterText, "Create a partitioned Iceberg table", SQL_STUDIO_ICEBERG_TABLE_SNIPPET),
    completion("CREATE PARQUET TABLE AS SELECT", "03b", "snippet", filterText, "Create a read-only Parquet table", SQL_STUDIO_PARQUET_CTAS_SNIPPET),
    completion("CREATE OR REPLACE TABLE", "04", "snippet", filterText, "Replace a managed table from a query", SQL_STUDIO_REPLACE_TABLE_AS_SNIPPET),
    completion("CREATE BRANCH", "04a", "snippet", filterText, "Create a retained Iceberg branch", SQL_STUDIO_CREATE_BRANCH_SNIPPET),
    completion("CREATE TAG", "04b", "snippet", filterText, "Create a retained Iceberg tag", SQL_STUDIO_CREATE_TAG_SNIPPET),
    completion("CURRENT_DATE", "05", "function", filterText),
    completion("CURRENT_TIMESTAMP", "06", "function", filterText)
  ];
}

function completion(
  label: string,
  sortText: string,
  kind: SqlStudioWriteRouteCompletion["kind"],
  filterText: string,
  documentation?: string,
  insertText?: string
): SqlStudioWriteRouteCompletion {
  return {
    label,
    sortText,
    kind,
    filterText,
    ...(documentation ? { documentation } : {}),
    ...(insertText ? { insertText } : {})
  };
}
