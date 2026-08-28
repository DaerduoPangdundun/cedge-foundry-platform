// @vitest-environment happy-dom

import "./SqlStudioPanels.test-mocks";
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import {
  BuildView,
  DataGrid,
  DatasetHistoryJobDetailsView,
  DatasetHistoryView,
  DatasetLoadingView,
  DatasetSchemaDetails,
  DatasetView,
  EmptyWorksheets,
  HistoryPanel,
  LineageView,
  ProjectPickerDialog,
  ResultPane,
  SaveWorksheetDialog,
  SqlAiPanel,
  worksheetDisplayVersion
} from "./SqlStudioPanels";
import {
  buildRecord,
  buttonByLabel,
  buttonByText,
  buttonContainingText,
  clearFiltersButton,
  container,
  historyItems,
  inputByLabelText,
  inputByPlaceholder,
  navButton,
  renderProjectPicker,
  renderSqlAiPanel,
  renderWithI18n,
  schemaTable,
  setInputValue,
  spaceMenuButton,
  spaceSelectorButton,
  tagButton,
  tagPickerButton,
  typeFilterInput,
  workspace
} from "./SqlStudioPanels.test-support";
import type {
  SqlStudioAiModelSelection,
  SqlStudioBuildRecord,
  SqlStudioExecution,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioWorksheet,
  SqlStudioWorkspaceResponse
} from "./SqlStudioPanels.test-support";

describe("SqlAiPanel", () => {
  it("focuses the composer when the external focus tick changes", () => {
    renderSqlAiPanel(0);
    expect(document.activeElement).not.toBe(container?.querySelector("textarea"));

    renderSqlAiPanel(1);

    expect(document.activeElement).toBe(container?.querySelector("textarea"));
  });

  it("marks an unavailable SQL AI model without presenting a fallback", () => {
    renderSqlAiPanel(0, {
      id: "runtime-main",
      label: "Runtime Main",
      model: "gpt-5.1",
      provider: "openai_compatible",
      source: "unavailable",
      error: "Missing credential"
    });

    expect(container?.textContent).toContain("Runtime Main");
    expect(container?.textContent).toContain("Model unavailable");
    expect(container?.textContent).toContain("Missing credential");
    expect(buttonByText("Runtime Main")?.getAttribute("data-right-icon")).toBe("warning-sign");
    expect(container?.querySelector("textarea")?.disabled).toBe(true);
    expect(buttonByText("Explain the current SQL")?.disabled).toBe(true);
  });

  it("disables SQL AI when the caller lacks dataset preview or query permission", () => {
    renderSqlAiPanel(0, {
      id: "runtime-main",
      label: "Runtime Main",
      source: "aip-control"
    }, "worksheet", [], false, false, "SQL preview or query permission is required");

    expect(container?.textContent).toContain("SQL preview or query permission is required");
    expect(container?.querySelector("textarea")?.disabled).toBe(true);
    expect(buttonByText("Explain the current SQL")?.disabled).toBe(true);
  });

  it("keeps assistant grounding above the composer", () => {
    renderSqlAiPanel(0);

    const grounding = container?.querySelector(".sql-studio-ai-grounding");
    const composer = container?.querySelector(".sql-studio-ai-composer");

    expect(grounding?.textContent).toContain("SQL assistant context");
    expect(grounding?.textContent).toContain("Worksheet");
    expect(grounding?.textContent).toContain("Data mode");
    expect(grounding?.textContent).toContain("3 schema tables");
    expect(grounding?.compareDocumentPosition(composer!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("disables suggested prompts while SQL AI is generating", () => {
    renderSqlAiPanel(0, null, "worksheet", [], true);

    expect(buttonByText("Explain the current SQL")?.disabled).toBe(true);
    expect(buttonByText("Generate monthly completion rate SQL")?.disabled).toBe(true);
    expect(buttonByText("Check the current SQL for issues")?.disabled).toBe(true);
  });

  it("shows selected-SQL prompts when the assistant context is a selection", () => {
    renderSqlAiPanel(0, null, "selection");

    expect(container?.textContent).toContain("Selected SQL");
    expect(container?.textContent).toContain("Explain the selected SQL");
    expect(container?.textContent).toContain("Check the selected SQL for issues");
    expect(container?.textContent).toContain("Rewrite the selected SQL");
    expect(container?.textContent).not.toContain("Generate monthly completion rate SQL");
    expect(container?.querySelector("textarea")?.getAttribute("placeholder")).toBe("Ask about the selected SQL...");
  });

  it("uses scannable icon buttons for generated SQL actions", () => {
    renderSqlAiPanel(0, null, "worksheet", [{
      id: "exchange-one",
      question: "Explain current SQL",
      suggestion: {
        title: "Explain current SQL",
        summary: "The query previews visits.",
        prompt: ["Explain current SQL"],
        sql: "SELECT * FROM visits"
      }
    }]);

    expect(buttonByText("Apply")?.getAttribute("data-icon")).toBe("tick");
    expect(buttonByText("Insert")?.getAttribute("data-icon")).toBe("insert");
    expect(buttonByText("Append")?.getAttribute("data-icon")).toBe("add");
    expect(buttonByText("Apply and run")?.getAttribute("data-icon")).toBe("play");
  });
});

describe("worksheetDisplayVersion", () => {
  it("advances legacy seed worksheets after a new version is saved", () => {
    const worksheet: SqlStudioWorksheet = {
      id: "legacy-private",
      name: "Worksheet - Apr 29, 2026, 14:29",
      scope: "private",
      location: "analytics_tables",
      sql: "SELECT 1",
      version: 2,
      savedAt: "2026-07-10T08:00:00.000Z",
      versions: [{ version: 2, sql: "SELECT 1", savedAt: "2026-07-10T08:00:00.000Z" }]
    };

    expect(worksheetDisplayVersion({ ...worksheet, version: 1 })).toBe(0);
    expect(worksheetDisplayVersion(worksheet)).toBe(1);
  });
});

describe("EmptyWorksheets", () => {
  it("opens all project worksheets from the project empty state", () => {
    const onBrowseAll = vi.fn();
    renderWithI18n(<EmptyWorksheets scope="project" onBrowseAll={onBrowseAll} />);

    act(() => {
      buttonByText("Browse all")?.click();
    });

    expect(onBrowseAll).toHaveBeenCalledTimes(1);
  });
});

describe("SaveWorksheetDialog", () => {
  it("lets the user choose whether a worksheet is private or a project resource", () => {
    const onScopeChange = vi.fn();
    renderWithI18n(
      <SaveWorksheetDialog
        existingNames={[]}
        location="analytics_tables"
        name="Customer Query"
        saving={false}
        scope="private"
        onClose={() => undefined}
        onLocationChange={() => undefined}
        onNameChange={() => undefined}
        onSave={() => undefined}
        onScopeChange={onScopeChange}
      />
    );

    expect(container?.textContent).toContain("Visible only to you in this workspace.");
    expect(container?.textContent).toContain("Saved as a project resource for collaborators.");
    expect(buttonContainingText("Private")?.getAttribute("aria-pressed")).toBe("true");
    expect(buttonContainingText("In project")?.getAttribute("aria-pressed")).toBe("false");

    act(() => {
      buttonContainingText("In project")?.click();
    });

    expect(onScopeChange).toHaveBeenCalledWith("project");
  });
});

describe("ResultPane", () => {
  it("reports an atomically committed transaction with its statement count", () => {
    const execution: SqlStudioExecution = {
      id: "execution-transaction",
      status: "succeeded",
      sql: "BEGIN; UPDATE service_visits SET status = 'ready'; COMMIT;",
      durationMs: 42,
      startedAt: "2026-07-30T04:00:00.000Z",
      completedAt: "2026-07-30T04:00:00.042Z",
      transaction: {
        statementCount: 2,
        writeStatementCount: 1,
        resultTableIds: [schemaTable.id]
      },
      result: schemaTable
    };
    renderWithI18n(
      <ResultPane
        build={null}
        draftSql={execution.sql!}
        execution={execution}
        result={schemaTable}
        runningBuild={null}
        runPhase="idle"
        sourceMode="datasources"
        sqlContext="worksheet"
        onBuildOpen={() => undefined}
        onDatasetOpen={() => undefined}
        onEditQuerySql={() => undefined}
        onResultDatasetOpen={() => undefined}
        onRunSql={() => undefined}
        onSourceModeChange={() => undefined}
        onSqlAiOpen={() => undefined}
      />
    );

    expect(container?.textContent).toContain("Transaction committed · 2 statements");
  });

  it("offers a direct mode switch when dataset SQL is open in object mode", () => {
    const onSourceModeChange = vi.fn();
    renderWithI18n(
      <ResultPane
        build={null}
        draftSql="CREATE OR REPLACE TABLE `/Official Demo/path/output` USING parquet AS SELECT * FROM `ri.foundry.main.dataset.input`"
        execution={null}
        result={null}
        runningBuild={null}
        runPhase="idle"
        sourceMode="objectTypes"
        sqlContext="worksheet"
        onBuildOpen={() => undefined}
        onDatasetOpen={() => undefined}
        onEditQuerySql={() => undefined}
        onResultDatasetOpen={() => undefined}
        onRunSql={() => undefined}
        onSourceModeChange={onSourceModeChange}
        onSqlAiOpen={() => undefined}
      />
    );

    expect(container?.textContent).toContain("Object mode only runs read-only Ontology SQL");
    expect(buttonByText("Run object query")?.disabled).toBe(true);

    act(() => {
      buttonByText("Switch to Data mode")?.click();
    });

    expect(onSourceModeChange).toHaveBeenCalledWith("datasources");
  });

  it("keeps the direct mode switch available from the query tab", () => {
    const onSourceModeChange = vi.fn();
    const onEditQuerySql = vi.fn();
    const draftSql = "CREATE OR REPLACE TABLE `/Official Demo/path/output` USING parquet AS SELECT * FROM `ri.foundry.main.dataset.input`";
    renderWithI18n(
      <ResultPane
        build={null}
        draftSql={draftSql}
        execution={null}
        result={null}
        runningBuild={null}
        runPhase="idle"
        sourceMode="objectTypes"
        sqlContext="worksheet"
        onBuildOpen={() => undefined}
        onDatasetOpen={() => undefined}
        onEditQuerySql={onEditQuerySql}
        onResultDatasetOpen={() => undefined}
        onRunSql={() => undefined}
        onSourceModeChange={onSourceModeChange}
        onSqlAiOpen={() => undefined}
      />
    );

    act(() => {
      buttonByText("Query")?.click();
    });

    expect(container?.textContent).toContain("Copy query SQL");
    expect(container?.textContent).toContain("Edit query SQL");

    act(() => {
      buttonByText("Edit query SQL")?.click();
    });

    expect(onEditQuerySql).toHaveBeenCalledWith(draftSql);

    act(() => {
      buttonByText("Switch to Data mode")?.click();
    });

    expect(onSourceModeChange).toHaveBeenCalledWith("datasources");
  });

  it("offers an explicit open dataset action for saved table results", () => {
    const onDatasetOpen = vi.fn();
    const execution: SqlStudioExecution = {
      id: "execution-saved-result",
      status: "succeeded",
      sql: "CREATE OR REPLACE TABLE target AS SELECT * FROM source",
      durationMs: 7250,
      startedAt: "2026-06-28T09:30:00Z",
      completedAt: "2026-06-28T09:30:07Z",
      savedTable: schemaTable,
      result: schemaTable
    };
    renderWithI18n(
      <ResultPane
        build={null}
        draftSql=""
        execution={execution}
        result={schemaTable}
        runningBuild={null}
        runPhase="idle"
        sourceMode="datasources"
        sqlContext="worksheet"
        onBuildOpen={() => undefined}
        onDatasetOpen={onDatasetOpen}
        onEditQuerySql={() => undefined}
        onResultDatasetOpen={() => undefined}
        onRunSql={() => undefined}
        onSourceModeChange={() => undefined}
        onSqlAiOpen={() => undefined}
      />
    );

    act(() => {
      buttonByText("Open in Dataset Preview")?.click();
    });

    expect(onDatasetOpen).toHaveBeenCalledTimes(1);
  });

  it("shows feedback when result CSV download starts", async () => {
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:sql-studio-result")
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn()
    });
    const execution: SqlStudioExecution = {
      id: "execution-download-result",
      status: "succeeded",
      sql: "SELECT * FROM visits",
      durationMs: 1200,
      startedAt: "2026-06-28T09:30:00Z",
      completedAt: "2026-06-28T09:30:01Z",
      result: schemaTable
    };

    renderWithI18n(
      <ResultPane
        build={null}
        downloadAllowed
        draftSql="SELECT * FROM visits"
        execution={execution}
        result={schemaTable}
        runningBuild={null}
        runPhase="idle"
        sourceMode="datasources"
        sqlContext="worksheet"
        onBuildOpen={() => undefined}
        onDatasetOpen={() => undefined}
        onEditQuerySql={() => undefined}
        onResultDatasetOpen={() => undefined}
        onRunSql={() => undefined}
        onSourceModeChange={() => undefined}
        onSqlAiOpen={() => undefined}
      />
    );

    await act(async () => {
      await Promise.resolve();
    });

    const downloadLink = container?.querySelector<HTMLAnchorElement>(".sql-studio-download-button");
    expect(downloadLink?.getAttribute("href")).toBe("blob:sql-studio-result");
    expect(downloadLink?.getAttribute("download")).toBe("Monthly-Visits-Summary-execution-download-result.csv");

    const createdDownloadLink = document.createElement("a");
    const createdDownloadClick = vi.spyOn(createdDownloadLink, "click").mockImplementation(() => undefined);
    const createElement = vi.spyOn(document, "createElement").mockImplementation((tagName, options) => (
      tagName === "a" ? createdDownloadLink : document.createElement(tagName, options)
    ));

    act(() => {
      downloadLink?.click();
    });

    expect(createdDownloadClick).toHaveBeenCalledTimes(1);
    expect(createdDownloadLink.href).toBe("blob:sql-studio-result");
    expect(createdDownloadLink.download).toBe("Monthly-Visits-Summary-execution-download-result.csv");
    expect(container?.textContent).toContain("Download started");
    createElement.mockRestore();
  });

  it("opens the build report from the running build state", () => {
    const onBuildOpen = vi.fn();
    renderWithI18n(
      <ResultPane
        build={buildRecord}
        draftSql="CREATE OR REPLACE TABLE target AS SELECT * FROM source"
        execution={null}
        result={null}
        runningBuild={{
          buildRid: "ri.foundry.main.build.3",
          durationSeconds: 4,
          showDetails: true,
          startedAtLabel: "Today 2:30 PM"
        }}
        runPhase="executing"
        sourceMode="datasources"
        sqlContext="worksheet"
        onBuildOpen={onBuildOpen}
        onDatasetOpen={() => undefined}
        onEditQuerySql={() => undefined}
        onResultDatasetOpen={() => undefined}
        onRunSql={() => undefined}
        onSourceModeChange={() => undefined}
        onSqlAiOpen={() => undefined}
      />
    );

    const viewBuild = buttonByText("View Build");
    expect(viewBuild?.disabled).toBe(false);

    act(() => {
      viewBuild?.click();
    });

    expect(onBuildOpen).toHaveBeenCalledTimes(1);
  });

  it("uses the active query row limit for result table previews", () => {
    const rows = Array.from({ length: 120 }, (_, index) => ({
      id: index + 1,
      status: index % 2 === 0 ? "completed" : "scheduled"
    }));
    const largeResultTable: SqlStudioTable = {
      id: "large_result",
      name: "large_result",
      path: "/Official Demo/official demo project/analytics_tables/large_result",
      folder: "analytics_tables",
      rid: "ri.foundry.main.dataset.large-result",
      columns: [
        { id: "id", label: "id", type: "long" },
        { id: "status", label: "status", type: "string" }
      ],
      rowCount: 120,
      rows,
      sizeLabel: "32 KB",
      createdAt: "2026-06-27T09:30:00Z",
      updatedAt: "2026-06-28T09:30:00Z",
      updatedVia: "SQL Studio"
    };
    const execution: SqlStudioExecution = {
      id: "execution-large-result",
      status: "succeeded",
      sql: "SELECT * FROM large_result",
      durationMs: 2100,
      startedAt: "2026-06-28T09:30:00Z",
      completedAt: "2026-06-28T09:30:02Z",
      rowLimit: 100,
      result: largeResultTable
    };

    renderWithI18n(
      <ResultPane
        build={null}
        draftSql="SELECT * FROM large_result"
        execution={execution}
        result={largeResultTable}
        runningBuild={null}
        runPhase="idle"
        sourceMode="datasources"
        sqlContext="worksheet"
        onBuildOpen={() => undefined}
        onDatasetOpen={() => undefined}
        onEditQuerySql={() => undefined}
        onResultDatasetOpen={() => undefined}
        onRunSql={() => undefined}
        onSourceModeChange={() => undefined}
        onSqlAiOpen={() => undefined}
      />
    );

    expect(container?.textContent).toContain("Previewing 100 of 120 rows");
    expect(container?.textContent).toContain("Query limit: 100 rows");
    expect(container?.textContent).toContain("Showing 100 of 120 rows");
    expect(container?.textContent).not.toContain("Showing 36 of 120 rows");
    expect(container?.querySelector(".sql-studio-preview-result > .sql-studio-result-meta")).not.toBeNull();
    expect(container?.querySelector(".sql-studio-preview-result > .sql-studio-result-view:not([hidden]) .sql-studio-data-grid")).not.toBeNull();
  });

  it("copies the filtered visible result rows as CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    const serviceVisitsTable: SqlStudioTable = {
      id: "service_visits",
      name: "service_visits",
      path: "/Official Demo/official demo project/raw_data/service_visits",
      folder: "raw_data",
      rid: "ri.foundry.main.dataset.service-visits",
      columns: [
        { id: "name", label: "name", type: "string" },
        { id: "status", label: "status", type: "string" }
      ],
      rows: [
        { name: "visit-1", status: "completed" },
        { name: "visit-2", status: "scheduled" },
        { name: "visit-3", status: "completed" }
      ],
      createdAt: "2026-06-27T09:30:00Z",
      updatedAt: "2026-06-28T09:30:00Z",
      rowCount: 3,
      sizeLabel: "6 KB",
      updatedVia: "SQL Studio"
    };

    renderWithI18n(<DataGrid table={serviceVisitsTable} maxRows={10} />);

    const filterInput = inputByPlaceholder("Filter result rows");
    act(() => {
      setInputValue(filterInput, "completed");
      filterInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      buttonByText("Copy visible rows")?.click();
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledWith("name,status\r\nvisit-1,completed\r\nvisit-3,completed");
    expect(container?.textContent).toContain("Visible rows copied");
    expect(container?.textContent).toContain("Showing 2 of 3 rows");
  });

  it("selects visible result CSV when clipboard copy is blocked", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) }
    });
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: vi.fn(() => false)
    });
    const visibleRowsTable: SqlStudioTable = {
      ...schemaTable,
      columns: [
        { id: "visit_month", label: "visit_month", type: "string" },
        { id: "scheduled_visits", label: "scheduled_visits", type: "long" }
      ],
      rowCount: 2,
      rows: [
        { visit_month: "2026-01", scheduled_visits: 12 },
        { visit_month: "2026-02", scheduled_visits: 18 }
      ]
    };
    renderWithI18n(<DataGrid table={visibleRowsTable} maxRows={2} />);

    await act(async () => {
      buttonByText("Copy visible rows")?.click();
    });

    const fallback = container?.querySelector<HTMLTextAreaElement>(".sql-studio-data-grid-copy-fallback");
    expect(buttonByText("Visible rows selected")).not.toBeNull();
    expect(fallback?.value).toContain("visit_month,scheduled_visits");
    expect(fallback?.value.split("\r\n")).toHaveLength(3);
    expect(document.activeElement).toBe(fallback);
  });

  it("defaults result charts to category counts instead of technical timestamp metrics", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    const serviceVisitsTable: SqlStudioTable = {
      id: "service_visits",
      name: "service_visits",
      path: "/Official Demo/official demo project/raw_data/service_visits",
      folder: "raw_data",
      rid: "ri.foundry.main.dataset.service-visits",
      columns: [
        { id: "name", label: "name", type: "string" },
        { id: "completed_at", label: "completed_at", type: "long" },
        { id: "status", label: "status", type: "string" }
      ],
      rows: [
        { name: "visit-1", completed_at: 1745796182000000, status: "completed" },
        { name: "visit-2", completed_at: 1745797142000000, status: "completed" },
        { name: "visit-3", completed_at: 1745798102000000, status: "scheduled" }
      ],
      createdAt: "2026-06-27T09:30:00Z",
      updatedAt: "2026-06-28T09:30:00Z",
      rowCount: 3,
      sizeLabel: "6 KB",
      updatedVia: "SQL Studio"
    };

    renderWithI18n(
      <ResultPane
        build={null}
        draftSql="SELECT * FROM service_visits"
        execution={null}
        result={serviceVisitsTable}
        runningBuild={null}
        runPhase="idle"
        sourceMode="datasources"
        sqlContext="worksheet"
        onBuildOpen={() => undefined}
        onDatasetOpen={() => undefined}
        onEditQuerySql={() => undefined}
        onResultDatasetOpen={() => undefined}
        onRunSql={() => undefined}
        onSourceModeChange={() => undefined}
        onSqlAiOpen={() => undefined}
      />
    );

    act(() => {
      buttonByText("Chart")?.click();
    });

    const chart = container?.querySelector(".sql-studio-result-chart");
    expect(chart?.textContent).toContain("Row count by status");
    expect(chart?.textContent).toContain("completed2");
    expect(chart?.textContent).toContain("scheduled1");
    expect(chart?.textContent).not.toContain("completed_at by name");
    expect(buttonByText("Bar")?.getAttribute("aria-pressed")).toBe("true");

    const metricButton = buttonContainingText("Metric");
    expect(metricButton?.getAttribute("aria-expanded")).toBe("false");

    act(() => {
      metricButton?.click();
    });

    expect(metricButton?.getAttribute("aria-expanded")).toBe("true");

    act(() => {
      Array.from(container?.querySelectorAll<HTMLElement>(".sql-studio-result-chart-menu div") ?? [])
        .find((item) => item.textContent?.includes("completed_at"))
        ?.click();
    });

    expect(container?.querySelector(".sql-studio-result-chart-menu")).toBeNull();
    expect(container?.querySelector(".sql-studio-result-chart")?.textContent).toContain("completed_at by status");
    expect(container?.querySelector(".sql-studio-result-chart")?.textContent).not.toContain("Row count by status");

    act(() => {
      buttonByText("View Vega spec")?.click();
    });

    expect(container?.textContent).toContain("Vega-Lite spec");
    expect(container?.textContent).toContain("https://vega.github.io/schema/vega-lite/v5.json");
    expect(container?.textContent).toContain("\"completed_at\": 3491593324000000");

    await act(async () => {
      buttonByText("Copy Vega spec")?.click();
    });

    expect(writeText).toHaveBeenCalledTimes(1);
    const copiedSpec = JSON.parse(writeText.mock.calls[0]?.[0] ?? "{}") as {
      data?: { values?: Array<Record<string, string | number>> };
      encoding?: Record<string, unknown>;
      mark?: Record<string, unknown>;
      title?: string;
    };
    expect(copiedSpec.title).toBe("completed_at by status");
    expect(copiedSpec.mark?.type).toBe("bar");
    expect(copiedSpec.data?.values).toContainEqual({ status: "completed", completed_at: 3491593324000000 });
    expect(buttonByText("Vega spec copied")).not.toBeNull();

    act(() => {
      buttonByText("Line")?.click();
    });

    expect(container?.querySelector(".sql-studio-result-chart")?.className).toContain("is-line");
    expect(buttonByText("Line")?.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      buttonByText("Scatter")?.click();
    });

    expect(container?.querySelector(".sql-studio-result-chart")?.className).toContain("is-scatter");
    expect(buttonByText("Scatter")?.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      buttonByText("Pie")?.click();
    });

    expect(container?.querySelector(".sql-studio-result-chart")?.className).toContain("is-pie");
    expect(container?.querySelector(".sql-studio-result-chart-pie")).not.toBeNull();
    expect(buttonByText("Pie")?.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      buttonByText("Histogram")?.click();
    });

    expect(container?.querySelector(".sql-studio-result-chart")?.className).toContain("is-histogram");
    expect(buttonByText("Histogram")?.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      buttonByText("Table")?.click();
    });

    const chartView = container?.querySelector<HTMLElement>(".sql-studio-result-view:has(.sql-studio-result-chart)");
    const tableView = container?.querySelector<HTMLElement>(".sql-studio-result-view:has(.sql-studio-data-grid)");
    expect(chartView?.hidden).toBe(true);
    expect(tableView?.hidden).toBe(false);

    act(() => {
      buttonByText("Chart")?.click();
    });

    expect(chartView?.hidden).toBe(false);
    expect(tableView?.hidden).toBe(true);
    expect(container?.querySelector(".sql-studio-result-chart")?.className).toContain("is-histogram");
    expect(container?.querySelector(".sql-studio-result-chart")?.textContent).toContain("completed_at by status");
  });
});
