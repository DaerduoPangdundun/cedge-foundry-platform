import { AsyncLocalStorage } from "node:async_hooks";
import { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";

interface SqlExecutionBudget {
  deadlineMs: number;
  timeoutMs: number;
  now: () => number;
}

const budgetStorage = new AsyncLocalStorage<SqlExecutionBudget>();

export const SQL_STUDIO_DEFAULT_TIMEOUT_MS = 5_000;
export const SQL_STUDIO_MAX_TIMEOUT_MS = 30_000;

export function normalizeSqlStudioTimeout(value: number | undefined): number {
  if (value === undefined) return SQL_STUDIO_DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(value)) return SQL_STUDIO_DEFAULT_TIMEOUT_MS;
  return Math.max(100, Math.min(SQL_STUDIO_MAX_TIMEOUT_MS, Math.floor(value)));
}

export function runWithSqlExecutionBudget<T>(
  timeoutMs: number,
  task: () => T,
  now: () => number = Date.now
): T {
  const startedAt = now();
  return budgetStorage.run({ deadlineMs: startedAt + timeoutMs, timeoutMs, now }, task);
}

export function assertSqlExecutionBudget(iteration?: number): void {
  if (iteration !== undefined && (iteration & 1023) !== 0) return;
  const budget = budgetStorage.getStore();
  if (!budget || budget.now() <= budget.deadlineMs) return;
  throw new SqlStudioServiceError(
    `SQL query exceeded the ${budget.timeoutMs} ms execution timeout.`,
    408,
    { code: "SQL_STUDIO_QUERY_TIMEOUT", timeoutMs: budget.timeoutMs },
    "SQL query timed out. Narrow the input, add selective filters, or reduce the join size."
  );
}

export function assertSqlResultWithinHardLimit(
  availableRows: number,
  rowLimit: number | undefined,
  hasExplicitSqlLimit: boolean
): void {
  if (hasExplicitSqlLimit || rowLimit !== 10_000 || availableRows <= rowLimit) return;
  throw new SqlStudioServiceError(
    `SQL query produced more than the ${rowLimit.toLocaleString()} row hard limit.`,
    413,
    { code: "SQL_STUDIO_RESULT_LIMIT_EXCEEDED", rowLimit, availableRows },
    `Query results exceed ${rowLimit.toLocaleString()} rows. Add a selective WHERE clause or an explicit LIMIT.`
  );
}
