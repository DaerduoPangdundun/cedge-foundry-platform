import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio VALUES relation execution", () => {
  it("executes the official inline orders example with typed columns", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: `
        SELECT order_id, customer_id, order_date, payment_method, total, status, created_at
        FROM (
          VALUES
            (9001, 1001, DATE '2023-06-01', 'credit_card', 1329.98, 'completed',
             TIMESTAMP '2023-06-01 11:00:00'),
            (9002, 1002, DATE '2023-06-02', 'wire', 75, NULL,
             TIMESTAMP_NTZ '2023-06-02 09:30:00')
        ) AS orders(order_id, customer_id, order_date, payment_method, total, status, created_at)
        ORDER BY order_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(
      response.execution.result.columns.map((column) => [column.id, column.type]),
      [
        ["order_id", "long"],
        ["customer_id", "long"],
        ["order_date", "date"],
        ["payment_method", "string"],
        ["total", "double"],
        ["status", "string"],
        ["created_at", "timestamp"]
      ]
    );
    assert.deepEqual(response.execution.result.rows, [
      {
        order_id: 9001,
        customer_id: 1001,
        order_date: "2023-06-01",
        payment_method: "credit_card",
        total: 1329.98,
        status: "completed",
        created_at: Date.parse("2023-06-01T11:00:00Z")
      },
      {
        order_id: 9002,
        customer_id: 1002,
        order_date: "2023-06-02",
        payment_method: "wire",
        total: 75,
        status: null,
        created_at: Date.parse("2023-06-02T09:30:00Z")
      }
    ]);
    assert.deepEqual(response.execution.result.inputs, []);
  });

  it("provides default column names and widens mixed numeric values", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: `
        SELECT col1, col2
        FROM (VALUES (1, 'one'), (2.5, 'two-point-five'), (NULL, 'missing'))
        ORDER BY col2
      `
    }, { projectId: "project-one" });

    assert.deepEqual(
      response.execution.result.columns.map((column) => [column.id, column.type]),
      [["col1", "double"], ["col2", "string"]]
    );
    assert.deepEqual(response.execution.result.rows, [
      { col1: null, col2: "missing" },
      { col1: 1, col2: "one" },
      { col1: 2.5, col2: "two-point-five" }
    ]);
  });

  it("joins a bounded VALUES relation to a governed dataset", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: `
        SELECT visits.business_id, labels.priority
        FROM service_visits visits
        JOIN (VALUES (1, 'high'), (2, 'normal')) AS labels(business_id, priority)
          ON visits.business_id = labels.business_id
        ORDER BY visits.business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, priority: "high" },
      { business_id: 2, priority: "normal" }
    ]);
    assert.deepEqual(response.execution.result.inputs, ["service_visits"]);
  });

  it("materializes VALUES results without fabricating dataset lineage", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: `
        CREATE OR REPLACE TABLE readiness_codes AS
        SELECT code, label
        FROM (VALUES (1, 'ready'), (2, 'review')) AS codes(code, label)
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { code: 1, label: "ready" },
      { code: 2, label: "review" }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, []);
  });

  it("rejects malformed rows, aliases, expressions, and incompatible types", async () => {
    const service = queryService();
    for (const sql of [
      "SELECT * FROM (VALUES (1, 'ready'), (2)) AS rows(id, status)",
      "SELECT * FROM (VALUES (1, 'ready')) AS rows(id, id)",
      "SELECT * FROM (VALUES (CURRENT_DATE(), 'ready')) AS rows(id, status)",
      "SELECT * FROM (VALUES (1), ('one')) AS rows(value)"
    ]) {
      await assert.rejects(
        () => service.execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(queryError.status, 400);
          assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape);
          return true;
        }
      );
    }
  });
});

function queryService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-values-test" },
    persistence: fakePersistence()
  });
}
