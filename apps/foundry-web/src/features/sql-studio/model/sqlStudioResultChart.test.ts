import { describe, expect, it } from "vitest";
import type { SqlStudioTable } from "#shared/sql-studio";
import {
  aggregateResultChartRows,
  aggregateResultHistogramRows,
  pickResultChartLabelColumn,
  pickResultChartNumericColumn,
  resultChartVegaLiteSpec
} from "./sqlStudioResultChart";

describe("sqlStudioResultChart", () => {
  it("prefers category row counts over technical timestamp metrics", () => {
    const table = resultTable();

    expect(pickResultChartNumericColumn(table, table.rows, "Row count")?.id).toBe("__row_count__");
    expect(pickResultChartLabelColumn(table, "__row_count__")?.id).toBe("visit_month");
    expect(aggregateResultChartRows(table.rows, "__row_count__", "status")).toEqual([
      { label: "completed", value: 2 },
      { label: "scheduled", value: 1 }
    ]);
  });

  it("sorts temporal labels and preserves every histogram sample", () => {
    const rows = [
      { month: "2026-03", value: 30 },
      { month: "2026-01", value: 10 },
      { month: "2026-02", value: 20 },
      { month: "2026-04", value: 40 }
    ];

    expect(aggregateResultChartRows(rows, "value", "month").map((row) => row.label)).toEqual([
      "2026-01",
      "2026-02",
      "2026-03",
      "2026-04"
    ]);
    expect(aggregateResultHistogramRows(rows, "value").reduce((sum, row) => sum + row.value, 0)).toBe(rows.length);
  });

  it("prefers a SQL aggregate metric over the synthetic preview row count", () => {
    const table: SqlStudioTable = {
      ...resultTable(),
      columns: [
        { id: "_last_run_id", label: "_last_run_id", type: "string" },
        { id: "row_count", label: "row_count", type: "long" }
      ],
      rows: [{ _last_run_id: "run-1", row_count: 377 }],
      rowCount: 1
    };

    expect(pickResultChartNumericColumn(table, table.rows, "Row count")?.id).toBe("row_count");
    expect(pickResultChartLabelColumn(table, "row_count")?.id).toBe("_last_run_id");
  });

  it("projects the selected chart into a portable Vega-Lite specification", () => {
    const spec = resultChartVegaLiteSpec({
      chartType: "pie",
      label: "status",
      metric: "count",
      rows: [{ label: "completed", value: 2 }]
    });

    expect(spec.mark).toEqual({ type: "arc" });
    expect(spec.data.values).toEqual([{ status: "completed", count: 2 }]);
    expect(spec.encoding).toHaveProperty("theta");
  });
});

function resultTable(): SqlStudioTable {
  return {
    id: "service_visits",
    name: "service_visits",
    path: "/project/raw_data/service_visits",
    folder: "raw_data",
    rid: "ri.foundry.main.dataset.service-visits",
    columns: [
      { id: "completed_at", label: "completed_at", type: "long" },
      { id: "visit_month", label: "visit_month", type: "string" },
      { id: "status", label: "status", type: "string" }
    ],
    rows: [
      { completed_at: 1745796182000000, visit_month: "2026-01", status: "completed" },
      { completed_at: 1745797142000000, visit_month: "2026-02", status: "completed" },
      { completed_at: 1745798102000000, visit_month: "2026-03", status: "scheduled" }
    ],
    createdAt: "2026-07-17T00:00:00.000Z",
    updatedAt: "2026-07-17T00:00:00.000Z",
    rowCount: 3,
    sizeLabel: "6 KB",
    updatedVia: "SQL Studio"
  };
}
