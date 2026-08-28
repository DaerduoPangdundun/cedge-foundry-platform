import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SqlStudioTable } from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import { sqlJoinPreviewTable } from "./platform_sql_studio_join_sql.js";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio JOIN execution", () => {
  it("executes aliased INNER JOIN projections, filters, ordering, and limits", () => {
    const result = sqlJoinPreviewTable(tables(), `
      SELECT v.name AS vessel, p.port_name, p.country
      FROM vessels v
      JOIN ports p ON v.port_id = p.id
      WHERE p.country = 'SG'
      ORDER BY vessel DESC
      LIMIT 1
    `, 1000);

    assert.deepEqual(result?.result.columns.map((column) => column.id), ["vessel", "port_name", "country"]);
    assert.deepEqual(result?.result.rows, [{
      vessel: "Merlion Star",
      port_name: "Singapore",
      country: "SG"
    }]);
    assert.deepEqual(result?.result.inputs, ["vessels", "ports"]);
  });

  it("preserves unmatched left rows and disambiguates wildcard columns", () => {
    const result = sqlJoinPreviewTable(tables(), `
      SELECT *
      FROM vessels v
      LEFT OUTER JOIN ports p ON v.port_id = p.id
      ORDER BY v.name ASC
    `, 1000);

    assert.equal(result?.result.rows.length, 3);
    assert.equal(result?.result.columns.some((column) => column.id === "p_id"), true);
    const unmatched = result?.result.rows.find((row) => row.name === "Unknown");
    assert.equal(unmatched?.port_name, null);
    assert.equal(unmatched?.p_id, null);
  });

  it("executes bounded CROSS JOIN and applies the preview limit", () => {
    const result = sqlJoinPreviewTable(tables(), `
      SELECT v.name AS vessel, p.port_name
      FROM vessels v
      CROSS JOIN ports p
      ORDER BY vessel ASC, port_name ASC
    `, 2);

    assert.equal(result?.result.rows.length, 2);
    assert.deepEqual(result?.result.rows[0], { vessel: "Jolly Rover", port_name: "Rotterdam" });
  });

  it("preserves unmatched right rows and supports empty-side filtering", () => {
    const result = sqlJoinPreviewTable(tables(), `
      SELECT v.name AS vessel, p.port_name
      FROM vessels v
      RIGHT OUTER JOIN ports p ON v.port_id = p.id
      WHERE v.id IS NULL
    `, 1000);

    assert.deepEqual(result?.result.rows, [{ vessel: null, port_name: "Rotterdam" }]);
  });

  it("preserves unmatched rows from both sides of a FULL OUTER JOIN", () => {
    const result = sqlJoinPreviewTable(tables(), `
      SELECT v.name AS vessel, p.port_name
      FROM vessels v
      FULL OUTER JOIN ports p ON v.port_id = p.id
      ORDER BY vessel ASC NULLS LAST, port_name ASC NULLS LAST
    `, 1000);

    assert.equal(result?.result.rows.length, 4);
    assert.deepEqual(result?.result.rows, [
      { vessel: "Jolly Rover", port_name: "Singapore" },
      { vessel: "Merlion Star", port_name: "Singapore" },
      { vessel: "Unknown", port_name: null },
      { vessel: null, port_name: "Rotterdam" }
    ]);
  });

  it("reuses OR, IN, and BETWEEN predicates across ON and WHERE clauses", () => {
    const result = sqlJoinPreviewTable(tables(), `
      SELECT v.name AS vessel, p.port_name, p.country
      FROM vessels v
      FULL OUTER JOIN ports p
        ON v.port_id = p.id AND p.country IN ('SG', 'NL')
      WHERE v.id IS NULL OR (v.name LIKE 'J%' AND p.country BETWEEN 'S' AND 'SZ')
      ORDER BY vessel ASC NULLS LAST
    `, 1000);

    assert.deepEqual(result?.result.rows, [
      { vessel: "Jolly Rover", port_name: "Singapore", country: "SG" },
      { vessel: null, port_name: "Rotterdam", country: "NL" }
    ]);
  });

  it("composes FULL JOIN across inline relations with expanded lineage", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-full-join-test" },
      persistence: fakePersistence()
    });
    const response = await service.execute({
      sql: `
        SELECT left_rows.business_id, right_rows.business_id AS right_id
        FROM (
          SELECT business_id FROM service_visits WHERE business_id <= 2
        ) left_rows
        FULL JOIN (
          SELECT business_id FROM service_visits WHERE business_id >= 2 AND business_id <= 3
        ) right_rows
          ON left_rows.business_id = right_rows.business_id
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, right_id: null },
      { business_id: 2, right_id: 2 },
      { business_id: null, right_id: 3 }
    ]);
    assert.deepEqual(response.execution.result.inputs, ["service_visits"]);
  });

  it("rejects ambiguous unqualified fields", () => {
    assert.throws(
      () => sqlJoinPreviewTable(tables(), "SELECT id FROM vessels v JOIN ports p ON v.port_id = p.id", 1000),
      (error: unknown) => {
        const queryError = error as { status?: unknown; details?: Record<string, unknown> };
        assert.equal(queryError.status, 400);
        assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape);
        return true;
      }
    );
  });
});

function tables(): SqlStudioTable[] {
  return [
    table({
      id: "vessels",
      name: "Vessels",
      columns: [
        { id: "id", label: "id", type: "string" },
        { id: "name", label: "name", type: "string" },
        { id: "port_id", label: "port_id", type: "string" }
      ],
      rows: [
        { id: "v-1", name: "Jolly Rover", port_id: "p-sg" },
        { id: "v-2", name: "Merlion Star", port_id: "p-sg" },
        { id: "v-3", name: "Unknown", port_id: "p-missing" }
      ]
    }),
    table({
      id: "ports",
      name: "Ports",
      columns: [
        { id: "id", label: "id", type: "string" },
        { id: "port_name", label: "port_name", type: "string" },
        { id: "country", label: "country", type: "string" }
      ],
      rows: [
        { id: "p-sg", port_name: "Singapore", country: "SG" },
        { id: "p-rtm", port_name: "Rotterdam", country: "NL" }
      ]
    })
  ];
}

function table(overrides: Pick<SqlStudioTable, "id" | "name" | "columns" | "rows">): SqlStudioTable {
  return {
    ...overrides,
    path: `/project/raw_data/${overrides.id}`,
    folder: "raw_data",
    rid: `ri.foundry.main.dataset.${overrides.id}`,
    createdAt: "2026-07-29T00:00:00.000Z",
    updatedAt: "2026-07-29T00:00:00.000Z",
    rowCount: overrides.rows.length,
    sizeLabel: `${overrides.rows.length} rows`
  };
}
