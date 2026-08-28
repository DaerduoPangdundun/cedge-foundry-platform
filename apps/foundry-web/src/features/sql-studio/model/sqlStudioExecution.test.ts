import { describe, expect, it } from "vitest";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import { createI18n } from "../../../i18n";
import { ApiError } from "../../../shared/api";
import { sqlStudioExecutionErrorMessage } from "./sqlStudioExecution";

describe("sqlStudioExecutionErrorMessage", () => {
  it("distinguishes non-Iceberg DML from an unmanaged write target", () => {
    const i18n = createI18n("en-US");
    const formatError = new ApiError("read-only", 400, {
      code: SQL_STUDIO_QUERY_ERROR_CODES.writeFormatReadOnly
    });
    const targetError = new ApiError("read-only", 400, {
      code: SQL_STUDIO_QUERY_ERROR_CODES.writeTargetReadOnly
    });
    const alterError = new ApiError("read-only", 400, {
      code: SQL_STUDIO_QUERY_ERROR_CODES.alterFormatReadOnly
    });

    expect(sqlStudioExecutionErrorMessage(formatError, i18n)).toContain(
      "Only Iceberg tables"
    );
    expect(sqlStudioExecutionErrorMessage(targetError, i18n)).toContain(
      "SQL Studio-managed tables"
    );
    expect(sqlStudioExecutionErrorMessage(alterError, i18n)).toContain(
      "ALTER TABLE"
    );
  });
});
