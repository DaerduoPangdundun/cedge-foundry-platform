import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SqlStudioTable } from "#shared/sql-studio";
import {
  sqlStudioAuthoritativeAiRequest,
  sqlStudioCanonicalizeAiSql
} from "./platform_sql_studio_ai.js";

describe("SQL Studio authoritative AI grounding", () => {
  it("replaces client schemas and prioritizes every table referenced by current SQL", () => {
    const browsingTables = Array.from({ length: 13 }, (_, index) => (
      table(`browse_${index + 1}`, `/Project/raw_data/browse_${index + 1}`)
    ));
    const referenced = table(
      "authoritative_target",
      "/Project/analytics_tables/authoritative_target",
      [
        { id: "port_call_id", label: "port_call_id", type: "string", nullable: false },
        { id: "readiness", label: "readiness", type: "string", nullable: true }
      ]
    );

    const grounded = sqlStudioAuthoritativeAiRequest({
      sql: "SELECT readiness FROM `/Project/analytics_tables/authoritative_target`",
      tables: [{
        id: "forged",
        name: "forged",
        path: "/Other Project/forged",
        columns: [{ id: "secret", label: "secret", type: "string" }]
      }]
    }, [...browsingTables, referenced]);

    assert.equal(grounded.tables?.length, 12);
    assert.deepEqual(grounded.tables?.[0], {
      id: "authoritative_target",
      name: "authoritative_target",
      path: "/Project/analytics_tables/authoritative_target",
      columns: [
        { id: "port_call_id", label: "port_call_id", type: "string" },
        { id: "readiness", label: "readiness", type: "string" }
      ]
    });
    assert.equal(grounded.tables?.some((candidate) => candidate.id === "forged"), false);
    assert.equal(grounded.tables?.some((candidate) => candidate.id === "browse_13"), false);
  });

  it("keeps all referenced schemas even when a worksheet references more than the browse cap", () => {
    const tables = Array.from({ length: 14 }, (_, index) => (
      table(`joined_${index + 1}`, `/Project/analytics_tables/joined_${index + 1}`)
    ));
    const sql = tables
      .map((candidate, index) => (
        index === 0
          ? `SELECT * FROM \`${candidate.path}\` t${index}`
          : `JOIN \`${candidate.path}\` t${index} ON t${index - 1}.id = t${index}.id`
      ))
      .join(" ");

    const grounded = sqlStudioAuthoritativeAiRequest({ sql }, tables);

    assert.equal(grounded.tables?.length, 14);
    assert.deepEqual(
      grounded.tables?.map((candidate) => candidate.id),
      tables.map((candidate) => candidate.id)
    );
  });

  it("canonicalizes model relation names and ids to authoritative SQL paths", () => {
    const windSpeed = {
      ...table(
        "wind_speed",
        "/Singapore/raw_data/wind_speed"
      ),
      name: "OCEANS-X Weather - Wind Speed"
    };
    const stations = table(
      "weather_stations",
      "/Singapore/raw_data/weather_stations"
    );

    assert.equal(
      sqlStudioCanonicalizeAiSql(
        'SELECT * FROM "OCEANS-X Weather - Wind Speed" JOIN weather_stations s ON 1 = 1 LIMIT 5',
        [windSpeed, stations]
      ),
      "SELECT * FROM `/Singapore/raw_data/wind_speed` JOIN `/Singapore/raw_data/weather_stations` s ON 1 = 1 LIMIT 5"
    );
  });
});

function table(
  id: string,
  path: string,
  columns: SqlStudioTable["columns"] = [
    { id: "id", label: "id", type: "long", nullable: false }
  ]
): SqlStudioTable {
  return {
    id,
    name: id,
    path,
    folder: path.includes("/raw_data/") ? "raw_data" : "analytics_tables",
    rid: `ri.foundry.main.dataset.${id}`,
    columns,
    rows: [],
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    rowCount: 0,
    sizeLabel: "0 rows",
    tableFormat: "iceberg"
  };
}
