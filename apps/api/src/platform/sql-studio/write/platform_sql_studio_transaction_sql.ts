import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";

export interface SqlStudioTransactionBlock {
  statements: string[];
  writeStatementCount: number;
}

export function sqlTransactionBlock(sql: string): SqlStudioTransactionBlock | null {
  const statements = sqlStatements(sql);
  const boundaries = statements
    .map((statement, index) => ({ index, keyword: statement.trim().toUpperCase() }))
    .filter(({ keyword }) => keyword === "BEGIN" || keyword === "COMMIT");
  if (!boundaries.length) return null;

  if (statements[0]?.trim().toUpperCase() !== "BEGIN") {
    throw invalidTransaction("COMMIT requires a preceding BEGIN.");
  }
  if (statements.at(-1)?.trim().toUpperCase() !== "COMMIT") {
    throw invalidTransaction("BEGIN requires a matching COMMIT.");
  }
  const body = statements.slice(1, -1);
  if (body.some((statement) => /^(?:BEGIN|COMMIT)$/iu.test(statement.trim()))) {
    throw invalidTransaction("Transaction blocks cannot be nested.");
  }
  if (!body.length) {
    throw invalidTransaction("Transaction blocks must contain at least one statement.");
  }
  const writeStatementCount = body.filter(sqlTransactionWriteStatement).length;
  if (!writeStatementCount) {
    throw invalidTransaction("Transaction blocks must contain at least one write statement.");
  }
  return { statements: body, writeStatementCount };
}

export function sqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let currentStatement = "";
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (let index = 0; index < sql.length; index += 1) {
    const current = sql[index] ?? "";
    const next = sql[index + 1] ?? "";
    if (quote) {
      currentStatement += current;
      if (quote === "]") {
        if (current === "]") quote = null;
      } else if (current === quote) {
        if (next === quote) {
          currentStatement += next;
          index += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (current === "'" || current === "\"" || current === "`") quote = current;
    else if (current === "[") quote = "]";
    if (current === ";") {
      if (currentStatement.trim()) statements.push(currentStatement.trim());
      currentStatement = "";
    } else {
      currentStatement += current;
    }
  }
  if (currentStatement.trim()) statements.push(currentStatement.trim());
  return statements;
}

function sqlTransactionWriteStatement(statement: string): boolean {
  return /^(?:create(?:\s+or\s+replace)?\s+table|alter\s+table|insert\s+into|update\b|delete\s+from)\b/iu
    .test(statement.trim());
}

function invalidTransaction(message: string): SqlStudioServiceError {
  return new SqlStudioServiceError(message, 400, {
    code: SQL_STUDIO_QUERY_ERROR_CODES.invalidTransaction
  });
}
