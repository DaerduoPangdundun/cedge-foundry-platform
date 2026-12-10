import {sqlWithoutComments, validateSqlStatement} from "../dialect/platform_sql_studio_data_sql.js";
import {sqlCteReadQueries} from "../dialect/platform_sql_studio_cte_sql.js";
import {SqlStudioServiceError} from "../support/platform_sql_studio_internal.js";

/** The native CTE parser validates every leaf. Quoted values/identifiers are never treated as command keywords. */
export function assertSqlStudioReadOnlyQuery(sql: string): string {
  const normalized = sqlWithoutComments(sql);
  validateSqlStatement(normalized, false);
  for (const select of sqlCteReadQueries(normalized)) {
    const words: string[] = []; let quote: string | undefined, word = "";
    const flush = () => {if (word) words.push(word.toLowerCase()); word = "";};
    for (let index = 0; index < select.length; index++) {
      const character = select[index]!;
      if (quote) {
        if (character === quote) {if (select[index + 1] === quote) index++; else quote = undefined;}
      } else if (["'", "\"", "`", "["].includes(character)) {flush(); quote = character === "[" ? "]" : character;}
      else if (/[\w$]/u.test(character)) word += character;
      else flush();
    }
    flush();
    if (quote || words[0] !== "select" || words.some(value => ["into", "insert", "update", "delete", "merge", "create", "drop", "alter", "truncate", "grant", "revoke", "call", "execute", "commit", "rollback"].includes(value)))
      throw new SqlStudioServiceError("Public SQL queries support read-only SELECT and native SELECT-only CTEs.", 400);
  }
  return normalized;
}
