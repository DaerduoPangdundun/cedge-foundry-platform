import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SqlStudioServiceError } from "./platform_sql_studio_internal.js";
import {
  assertSqlExecutionBudget,
  assertSqlResultWithinHardLimit,
  normalizeSqlStudioTimeout,
  runWithSqlExecutionBudget
} from "./platform_sql_studio_execution_budget.js";

describe("SQL Studio execution budgets", () => {
  it("fails a cooperatively checked synchronous query after its deadline", () => {
    let now = 1_000;
    assert.throws(
      () => runWithSqlExecutionBudget(100, () => {
        assert.doesNotThrow(() => assertSqlExecutionBudget());
        now = 1_101;
        assertSqlExecutionBudget();
      }, () => now),
      (error) => error instanceof SqlStudioServiceError
        && error.status === 408
        && error.details.code === "SQL_STUDIO_QUERY_TIMEOUT"
    );
  });

  it("bounds caller timeouts and rejects silent hard-limit truncation", () => {
    assert.equal(normalizeSqlStudioTimeout(1), 100);
    assert.equal(normalizeSqlStudioTimeout(60_000), 30_000);
    assert.throws(
      () => assertSqlResultWithinHardLimit(10_001, 10_000, false),
      (error) => error instanceof SqlStudioServiceError
        && error.status === 413
        && error.details.code === "SQL_STUDIO_RESULT_LIMIT_EXCEEDED"
    );
    assert.doesNotThrow(() => assertSqlResultWithinHardLimit(10_001, 10_000, true));
  });
});
