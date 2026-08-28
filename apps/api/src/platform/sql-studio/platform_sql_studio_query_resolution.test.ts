import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import { createSqlStudioService, fakePersistence } from "./platform_sql_studio_test_support.js";

describe("SQL Studio query resolution", () => {
  it("rejects unknown selected fields instead of silently returning every field", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    await assert.rejects(
      () => service.execute({
        sql: "SELECT definitely_not_a_column FROM service_visits LIMIT 1"
      }, { projectId: "project-one" }),
      (error: unknown) => {
        const queryError = error as { status?: unknown; details?: Record<string, unknown> };
        assert.equal(queryError.status, 400);
        assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unknownField);
        assert.equal(queryError.details?.field, "definitely_not_a_column");
        return true;
      }
    );
  });

  it("rejects unresolved data sources instead of falling back to the first raw table", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    await assert.rejects(
      () => service.execute({
        sql: "SELECT * FROM dataset_that_does_not_exist LIMIT 1"
      }, { projectId: "project-one" }),
      (error: unknown) => {
        const queryError = error as { status?: unknown; details?: Record<string, unknown> };
        assert.equal(queryError.status, 400);
        assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unknownDataSource);
        return true;
      }
    );
  });
});
