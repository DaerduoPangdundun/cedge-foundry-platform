// @vitest-environment happy-dom

import "./SqlStudioPanels.test-mocks";
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createI18n } from "../../i18n";
import { I18nProvider } from "../../i18n/context";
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
  root,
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

describe("LineageView", () => {
  it("renders only persisted lineage nodes and authoritative table metadata", () => {
    const lineageWorkspace = {
      ...workspace,
      lineage: {
        nodes: [
          { id: "source_parts", label: "Windchill Parts", kind: "uploaded-dataset" as const },
          { id: schemaTable.id, label: schemaTable.name, kind: "transform" as const }
        ],
        edges: [{ id: "parts-to-summary", from: "source_parts", to: schemaTable.id }]
      }
    };
    renderWithI18n(<LineageView workspace={lineageWorkspace} table={schemaTable} onBack={() => undefined} />);

    expect(container?.textContent).toContain("Windchill Parts");
    expect(container?.textContent).toContain("Monthly Visits Summary");
    expect(container?.textContent).toContain(schemaTable.path);
    expect(container?.textContent).toContain("12");
    expect(container?.textContent).toContain("2");
    expect(container?.textContent).not.toContain("service_visits");
    expect(container?.textContent).not.toContain("franchisees");
    expect(container?.textContent).not.toContain("contracts");
    expect(container?.textContent).not.toContain("There are no monitors configured");
  });

  it("renders an explicit empty state when the backend returns no lineage evidence", () => {
    renderWithI18n(<LineageView workspace={{ ...workspace, lineage: { nodes: [], edges: [] } }} table={null} onBack={() => undefined} />);

    expect(container?.textContent).toContain("No lineage records");
    expect(container?.textContent).toContain("no persisted lineage nodes or edges");
    expect(container?.querySelector(".sql-studio-lineage-node")).toBeNull();
  });
});

describe("DatasetSchemaDetails", () => {
  it("marks schema edit and delete actions as unavailable", () => {
    renderWithI18n(<DatasetSchemaDetails table={schemaTable} />);

    expect(buttonByText("Edit")?.disabled).toBe(true);
    expect(buttonByText("Delete")?.disabled).toBe(true);
  });

  it("renders only schema fields supported by the table contract", () => {
    renderWithI18n(<DatasetSchemaDetails table={schemaTable} />);

    expect(container?.textContent).not.toContain("schemaVersion");
    expect(container?.textContent).not.toContain("transactionView");
    expect(container?.textContent).not.toContain("master");
    expect(container?.textContent).toContain("fieldSchemaList");
  });
});

describe("DatasetLoadingView", () => {
  it("reflects the active dataset tab while metadata is loading", () => {
    const onDatasetTabChange = vi.fn();
    renderWithI18n(
      <DatasetLoadingView
        activeTab="history"
        table={schemaTable}
        onDatasetTabChange={onDatasetTabChange}
      />
    );

    expect(buttonByText("History")?.className).toContain("is-active");
    expect(buttonByText("Preview")?.className).not.toContain("is-active");

    act(() => {
      buttonByText("Compare")?.click();
    });

    expect(onDatasetTabChange).toHaveBeenCalledWith("compare");
    expect(buttonByText("About")?.disabled).toBe(true);
    expect(buttonByText("Columns")?.disabled).toBe(true);
    expect(buttonByText("Schedules")?.disabled).toBe(true);
  });
});

describe("DatasetHistoryView", () => {
  it("summarizes real dataset history and updates the range and metric menus", () => {
    renderWithI18n(<DatasetHistoryView build={buildRecord} history={historyItems} onJobDetailsOpen={() => undefined} />);

    const rangeButton = container?.querySelector<HTMLButtonElement>(".sql-studio-date-range") ?? null;
    expect(rangeButton?.getAttribute("aria-expanded")).toBe("false");
    expect(container?.textContent).toContain("Created Monthly Visits Summary");
    expect(container?.textContent).toContain("build-monthly-visits");
    expect(container?.textContent).not.toContain("Apr 29");

    act(() => {
      rangeButton?.click();
    });

    expect(rangeButton?.getAttribute("aria-expanded")).toBe("true");

    act(() => {
      buttonContainingText("Last 24 hours")?.click();
    });

    expect(rangeButton?.getAttribute("aria-expanded")).toBe("false");
    expect(container?.querySelector(".sql-studio-date-range")?.textContent).toContain("Jun 28, 2026");

    const metricButton = buttonContainingText("Job duration");
    expect(metricButton?.getAttribute("aria-expanded")).toBe("false");

    act(() => {
      metricButton?.click();
    });

    expect(metricButton?.getAttribute("aria-expanded")).toBe("true");

    act(() => {
      buttonByText("Failed")?.click();
    });

    expect(metricButton?.getAttribute("aria-expanded")).toBe("false");
    expect(container?.querySelector("[aria-label='Failed']")).toBeTruthy();
  });
});

describe("DatasetHistoryJobDetailsView", () => {
  it("filters the selected detail history event by status", () => {
    renderWithI18n(<DatasetHistoryJobDetailsView build={buildRecord} item={historyItems[0]} table={schemaTable} onBack={() => undefined} onBuildOpen={() => undefined} />);

    expect(container?.textContent).toContain("Created Monthly Visits Summary");

    act(() => {
      buttonContainingText("Filter")?.click();
    });

    act(() => {
      buttonByText("Succeeded")?.click();
    });

    expect(container?.textContent).not.toContain("Created Monthly Visits Summary");
    expect(container?.textContent).toContain("No matching history");

    act(() => {
      buttonByText("Succeeded")?.click();
    });

    expect(container?.textContent).toContain("Created Monthly Visits Summary");
  });

  it("renders the persisted build comparison instead of a selectable demo baseline", () => {
    renderWithI18n(<DatasetHistoryJobDetailsView build={buildRecord} item={historyItems[0]} table={schemaTable} onBack={() => undefined} onBuildOpen={() => undefined} />);

    const comparison = container?.querySelector(".sql-studio-history-compare-card");
    expect(comparison?.textContent).toContain("Previous build");
    expect(comparison?.textContent).toContain("4");
    expect(comparison?.textContent).toContain("None");
    expect(comparison?.textContent).toContain("+750ms");
    expect(buttonContainingText("Previous snapshot")).toBeNull();
  });

  it("does not associate an older history event with the current build", () => {
    const olderItem: SqlStudioHistoryItem = {
      ...historyItems[0],
      id: "history-older-build",
      buildId: "build-monthly-visits-previous",
      startedAt: "2026-06-27T09:30:00Z"
    };
    renderWithI18n(<DatasetHistoryJobDetailsView build={buildRecord} item={olderItem} table={schemaTable} onBack={() => undefined} onBuildOpen={() => undefined} />);

    expect(container?.querySelector(".sql-studio-history-compare-card")).toBeNull();
    expect(buttonByText("View build report")).toBeNull();
    expect(container?.textContent).toContain("build-monthly-visits-previous");
  });

  it("shows failure feedback when copying the job RID is blocked", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined
    });
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: vi.fn().mockReturnValue(false)
    });
    renderWithI18n(<DatasetHistoryJobDetailsView build={buildRecord} item={historyItems[0]} table={schemaTable} onBack={() => undefined} onBuildOpen={() => undefined} />);

    act(() => {
      buttonByLabel("More details actions")?.click();
    });

    await act(async () => {
      buttonByText("Copy job RID")?.click();
      await Promise.resolve();
    });

    expect(buttonByText("Could not copy to clipboard.")).not.toBeNull();
  });

  it("closes the details menu when opening the build report", () => {
    const onBuildOpen = vi.fn();
    renderWithI18n(<DatasetHistoryJobDetailsView build={buildRecord} item={historyItems[0]} table={schemaTable} onBack={() => undefined} onBuildOpen={onBuildOpen} />);

    const menuButton = buttonByLabel("More details actions");
    act(() => {
      menuButton?.click();
    });

    expect(menuButton?.getAttribute("aria-expanded")).toBe("true");

    act(() => {
      buttonByText("View build report")?.click();
    });

    expect(onBuildOpen).toHaveBeenCalledTimes(1);
    expect(menuButton?.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("DatasetView", () => {
  it("shows authoritative table format, partitions, properties, and DML support", () => {
    const icebergTable: SqlStudioTable = {
      ...schemaTable,
      tableFormat: "iceberg",
      partitionExpressions: ["days(occurred_at)", "bucket(16, id)"],
      tableProperties: { "write.format.default": "parquet" },
      writeOrder: {
        mode: "distributedByPartition",
        fields: [{ columnId: "occurred_at", direction: "desc" }]
      },
      identifierFields: ["id"],
      snapshotSummary: {
        currentVersion: 3,
        snapshotCount: 3,
        committedAt: "2026-07-30T10:00:00.000Z",
        references: [
          {
            name: "production",
            type: "branch",
            snapshotVersion: 3,
            createdAt: "2026-07-30T10:00:00.000Z",
            maxReferenceAgeDays: 30,
            minSnapshotsToKeep: 5,
            maxSnapshotAgeDays: 10
          },
          {
            name: "validated",
            type: "tag",
            snapshotVersion: 2,
            createdAt: "2026-07-30T09:00:00.000Z",
            maxReferenceAgeDays: 14
          }
        ]
      }
    };
    renderWithI18n(
      <DatasetView
        build={buildRecord}
        consoleOpen={false}
        consoleFocusTick={0}
        datasetTab="preview"
        table={icebergTable}
        onBuildOpen={() => undefined}
        onConsoleOpen={() => undefined}
        onConsoleOpenChange={() => undefined}
        onDatasetTabChange={() => undefined}
        onLineageOpen={() => undefined}
      />
    );

    expect(container?.textContent).toContain("Table format");
    expect(container?.textContent).toContain("ICEBERG");
    expect(container?.textContent).toContain("INSERT / UPDATE / DELETE");
    expect(container?.textContent).toContain("days(occurred_at), bucket(16, id)");
    expect(container?.textContent).toContain(
      "DISTRIBUTED BY PARTITION · LOCALLY ORDERED BY occurred_at DESC"
    );
    expect(container?.textContent).toContain("Identifier fields");
    expect(container?.textContent).toContain("id");
    expect(container?.textContent).toContain("write.format.default=parquet");
    expect(container?.textContent).toContain("Current snapshot");
    expect(container?.textContent).toContain("v3");
    expect(container?.textContent).toContain("3 snapshots");
    expect(container?.textContent).toContain(
      "BRANCH production → v3 · retain 30d · keep 5 snapshots · snapshot age 10d"
    );
    expect(container?.textContent).toContain("TAG validated → v2 · retain 14d");
  });

  it("marks non-Iceberg tables as read-only in resource details", () => {
    renderWithI18n(
      <DatasetView
        build={buildRecord}
        consoleOpen={false}
        consoleFocusTick={0}
        datasetTab="details"
        table={{ ...schemaTable, tableFormat: "parquet" }}
        onBuildOpen={() => undefined}
        onConsoleOpen={() => undefined}
        onConsoleOpenChange={() => undefined}
        onDatasetTabChange={() => undefined}
        onLineageOpen={() => undefined}
      />
    );

    expect(container?.textContent).toContain("PARQUET");
    expect(container?.textContent).toContain("Read-only");
    expect(container?.textContent).toContain("Partitions");
    expect(container?.textContent).toContain("None");
  });

  it("does not render validation counters without persisted validation evidence", () => {
    renderWithI18n(
      <DatasetView
        build={buildRecord}
        consoleOpen={false}
        consoleFocusTick={0}
        datasetTab="preview"
        table={schemaTable}
        onBuildOpen={() => undefined}
        onConsoleOpen={() => undefined}
        onConsoleOpenChange={() => undefined}
        onDatasetTabChange={() => undefined}
        onLineageOpen={() => undefined}
      />
    );

    const counters = container?.querySelector(".sql-studio-resource-status.is-in-dataset-tabs");
    expect(counters).toBeNull();
  });

  it("keeps the embedded SQL console collapsed until it is requested", () => {
    renderWithI18n(
      <DatasetView
        build={buildRecord}
        consoleOpen={false}
        consoleFocusTick={0}
        datasetTab="preview"
        table={schemaTable}
        onBuildOpen={() => undefined}
        onConsoleOpen={() => undefined}
        onConsoleOpenChange={() => undefined}
        onDatasetTabChange={() => undefined}
        onLineageOpen={() => undefined}
      />
    );

    expect(container?.textContent).toContain("SQL console");
    expect(container?.textContent).not.toContain("Expand to SQL Studio");
  });

  it("shows the embedded SQL console body when the controlled state is open", () => {
    renderWithI18n(
      <DatasetView
        build={buildRecord}
        consoleOpen
        consoleFocusTick={0}
        datasetTab="preview"
        table={schemaTable}
        onBuildOpen={() => undefined}
        onConsoleOpen={() => undefined}
        onConsoleOpenChange={() => undefined}
        onDatasetTabChange={() => undefined}
        onLineageOpen={() => undefined}
      />
    );

    expect(container?.textContent).toContain("Starter query");
    expect(container?.textContent).toContain("Expand to SQL Studio");
    expect(container?.textContent).toContain("Save as worksheet");
  });

  it("routes embedded console starter SQL into the worksheet save flow", () => {
    const onConsoleOpen = vi.fn();
    renderWithI18n(
      <DatasetView
        build={buildRecord}
        consoleOpen
        consoleFocusTick={0}
        datasetTab="preview"
        table={schemaTable}
        onBuildOpen={() => undefined}
        onConsoleOpen={onConsoleOpen}
        onConsoleOpenChange={() => undefined}
        onDatasetTabChange={() => undefined}
        onLineageOpen={() => undefined}
      />
    );

    act(() => {
      buttonByText("Save as worksheet")?.click();
    });

    expect(onConsoleOpen).toHaveBeenCalledWith(expect.stringContaining("SELECT *"), { save: true });
  });

  it("requests the embedded SQL console when the context bar focuses it", () => {
    const onConsoleOpenChange = vi.fn();

    renderWithI18n(
      <DatasetView
        build={buildRecord}
        consoleOpen={false}
        consoleFocusTick={1}
        datasetTab="preview"
        table={schemaTable}
        onBuildOpen={() => undefined}
        onConsoleOpen={() => undefined}
        onConsoleOpenChange={onConsoleOpenChange}
        onDatasetTabChange={() => undefined}
        onLineageOpen={() => undefined}
      />
    );

    expect(onConsoleOpenChange).toHaveBeenCalledWith(true);
  });

  it("keeps the preview row count consistent with the rendered grid limit", () => {
    const rows = Array.from({ length: 169 }, (_, index) => ({
      scheduled_visits: index + 1,
      visit_month: `2026-${String((index % 12) + 1).padStart(2, "0")}`
    }));
    renderWithI18n(
      <DatasetView
        build={buildRecord}
        consoleOpen={false}
        consoleFocusTick={0}
        datasetTab="preview"
        table={{ ...schemaTable, rowCount: rows.length, rows }}
        onBuildOpen={() => undefined}
        onConsoleOpen={() => undefined}
        onConsoleOpenChange={() => undefined}
        onDatasetTabChange={() => undefined}
        onLineageOpen={() => undefined}
      />
    );

    expect(container?.textContent).toContain("Showing 70 rows");
    expect(container?.textContent).toContain("Showing 70 of 169 rows");
    expect(container?.textContent).not.toContain("Showing 300 rows");
  });

  it("filters the dataset preview table from the header search", () => {
    const serviceVisitsTable: SqlStudioTable = {
      ...schemaTable,
      columns: [
        { id: "name", label: "name", type: "string" },
        { id: "status", label: "status", type: "string" }
      ],
      rows: [
        { name: "visit-1", status: "completed" },
        { name: "visit-2", status: "scheduled" },
        { name: "visit-3", status: "completed" }
      ],
      rowCount: 3
    };

    renderWithI18n(
      <DatasetView
        build={buildRecord}
        consoleOpen={false}
        consoleFocusTick={0}
        datasetTab="preview"
        table={serviceVisitsTable}
        onBuildOpen={() => undefined}
        onConsoleOpen={() => undefined}
        onConsoleOpenChange={() => undefined}
        onDatasetTabChange={() => undefined}
        onLineageOpen={() => undefined}
      />
    );

    const searchInput = inputByPlaceholder("Search table...");
    act(() => {
      setInputValue(searchInput, "completed");
      searchInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container?.textContent).toContain("Showing 2 rows");
    expect(container?.textContent).toContain("Showing 2 of 3 rows");
    expect(container?.textContent).toContain("visit-1");
    expect(container?.textContent).toContain("visit-3");
    expect(container?.textContent).not.toContain("visit-2");
  });

  it("resets dataset-local filters when a different dataset opens", () => {
    const firstTable: SqlStudioTable = {
      ...schemaTable,
      id: "service_visits",
      name: "service_visits",
      columns: [
        { id: "name", label: "name", type: "string" },
        { id: "status", label: "status", type: "string" }
      ],
      rows: [
        { name: "visit-1", status: "completed" },
        { name: "visit-2", status: "scheduled" },
        { name: "visit-3", status: "completed" }
      ],
      rowCount: 3
    };
    const secondTable: SqlStudioTable = {
      ...firstTable,
      id: "contracts",
      name: "contracts",
      path: "/Official Demo/official demo project/raw_data/contracts",
      rid: "ri.foundry.main.dataset.contracts",
      rows: [
        { name: "contract-1", status: "active" },
        { name: "contract-2", status: "paused" }
      ],
      rowCount: 2
    };

    renderWithI18n(
      <DatasetView
        build={buildRecord}
        consoleOpen={false}
        consoleFocusTick={0}
        datasetTab="preview"
        table={firstTable}
        onBuildOpen={() => undefined}
        onConsoleOpen={() => undefined}
        onConsoleOpenChange={() => undefined}
        onDatasetTabChange={() => undefined}
        onLineageOpen={() => undefined}
      />
    );

    const searchInput = inputByPlaceholder("Search table...");
    act(() => {
      setInputValue(searchInput, "completed");
      searchInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container?.textContent).toContain("Showing 2 of 3 rows");

    act(() => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <DatasetView
            build={buildRecord}
            consoleOpen={false}
            consoleFocusTick={0}
            datasetTab="preview"
            table={secondTable}
            onBuildOpen={() => undefined}
            onConsoleOpen={() => undefined}
            onConsoleOpenChange={() => undefined}
            onDatasetTabChange={() => undefined}
            onLineageOpen={() => undefined}
          />
        </I18nProvider>
      );
    });

    const resetSearchInput = inputByPlaceholder("Search table...");
    expect(resetSearchInput?.value).toBe("");
    expect(container?.textContent).toContain("contracts");
    expect(container?.textContent).toContain("Showing 2 of 2 rows");
    expect(container?.textContent).toContain("contract-1");
    expect(container?.textContent).toContain("contract-2");
  });

  it("shows feedback when dataset metadata copy is blocked", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) }
    });
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: vi.fn(() => false)
    });
    renderWithI18n(
      <DatasetView
        build={buildRecord}
        consoleOpen={false}
        consoleFocusTick={0}
        datasetTab="preview"
        table={schemaTable}
        onBuildOpen={() => undefined}
        onConsoleOpen={() => undefined}
        onConsoleOpenChange={() => undefined}
        onDatasetTabChange={() => undefined}
        onLineageOpen={() => undefined}
      />
    );

    await act(async () => {
      container?.querySelector<HTMLButtonElement>(".sql-studio-rid-copy")?.click();
      await Promise.resolve();
    });

    expect(container?.querySelector<HTMLButtonElement>(".sql-studio-rid-copy")?.getAttribute("aria-label")).toBe("Could not copy to clipboard.");
    expect(container?.querySelector<HTMLButtonElement>(".sql-studio-rid-copy")?.getAttribute("title")).toBe("Could not copy to clipboard.");
  });
});

describe("BuildView", () => {
  it("tracks the active build table sort column and direction", () => {
    renderWithI18n(<BuildView build={buildRecord} table={schemaTable} onDatasetOpen={() => undefined} onLineageOpen={() => undefined} />);

    expect(buttonByText("Start time")?.getAttribute("aria-pressed")).toBe("true");
    expect(buttonByText("Start time")?.getAttribute("data-sort-direction")).toBe("desc");

    act(() => {
      buttonByText("Duration")?.click();
    });

    expect(buttonByText("Duration")?.getAttribute("aria-pressed")).toBe("true");
    expect(buttonByText("Duration")?.getAttribute("data-sort-direction")).toBe("asc");
    expect(buttonByText("Start time")?.getAttribute("aria-pressed")).toBe("false");

    act(() => {
      buttonByText("Duration")?.click();
    });

    expect(buttonByText("Duration")?.getAttribute("data-sort-direction")).toBe("desc");
  });

  it("toggles the build gantt chart visibility", () => {
    renderWithI18n(<BuildView build={buildRecord} table={schemaTable} onDatasetOpen={() => undefined} onLineageOpen={() => undefined} />);

    const ganttToggle = inputByLabelText("Gantt chart");
    expect(ganttToggle?.checked).toBe(true);
    expect(container?.querySelector(".sql-studio-stage-row")).toBeTruthy();

    act(() => {
      ganttToggle?.click();
    });

    expect(ganttToggle?.checked).toBe(false);
    expect(container?.querySelector(".sql-studio-stage-row")).toBeFalsy();

    act(() => {
      ganttToggle?.click();
    });

    expect(ganttToggle?.checked).toBe(true);
    expect(container?.querySelector(".sql-studio-stage-row")).toBeTruthy();
  });

  it("filters build timeline stages from the header search", () => {
    renderWithI18n(<BuildView build={buildRecord} table={schemaTable} onDatasetOpen={() => undefined} onLineageOpen={() => undefined} />);

    const searchInput = inputByPlaceholder("Search build...");
    act(() => {
      setInputValue(searchInput, "Started job");
      searchInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container?.querySelectorAll(".sql-studio-stage-row > div")).toHaveLength(1);
    expect(container?.querySelector(".sql-studio-stage-row")?.textContent).toContain("Started job");
    expect(container?.querySelector(".sql-studio-stage-row")?.textContent).not.toContain("Ran");

    act(() => {
      setInputValue(searchInput, "not-a-stage");
      searchInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container?.querySelector(".sql-studio-stage-row")).toBeFalsy();
    expect(container?.textContent).toContain("No matching stages");
  });

  it("filters build rows and stages from the job status menu", () => {
    renderWithI18n(<BuildView build={buildRecord} table={schemaTable} onDatasetOpen={() => undefined} onLineageOpen={() => undefined} />);

    expect(container?.querySelector(".sql-studio-build-job")?.textContent).toContain("Monthly Visits Summary");
    expect(container?.querySelector(".sql-studio-stage-row")).toBeTruthy();

    act(() => {
      buttonByText("Job status")?.click();
    });

    act(() => {
      buttonByText("Succeeded")?.click();
    });

    expect(container?.querySelector(".sql-studio-build-job")).toBeFalsy();
    expect(container?.querySelector(".sql-studio-stage-row")).toBeFalsy();
    expect(container?.textContent).toContain("No matching jobs");

    act(() => {
      buttonByText("Succeeded")?.click();
    });

    expect(container?.querySelector(".sql-studio-build-job")?.textContent).toContain("Monthly Visits Summary");
    expect(container?.querySelector(".sql-studio-stage-row")).toBeTruthy();
  });

  it("opens build comparison details without routing to lineage", () => {
    const onLineageOpen = vi.fn();
    renderWithI18n(<BuildView build={buildRecord} table={schemaTable} onDatasetOpen={() => undefined} onLineageOpen={onLineageOpen} />);

    act(() => {
      buttonByText("Compare")?.click();
    });

    expect(onLineageOpen).not.toHaveBeenCalled();
    expect(container?.querySelector(".sql-studio-build-compare-card")?.textContent).toContain("Comparison summary");
    expect(container?.querySelector(".sql-studio-build-compare-card")?.textContent).toContain("Rows changed");
    expect(container?.querySelector(".sql-studio-build-compare-card")?.textContent).toContain("4");
    expect(container?.querySelector(".sql-studio-build-compare-card")?.textContent).toContain("+750ms");
  });

  it("explains unavailable Spark UI links instead of rendering a dead action", () => {
    renderWithI18n(<BuildView build={buildRecord} table={schemaTable} onDatasetOpen={() => undefined} onLineageOpen={() => undefined} />);

    const sparkButton = buttonByText("Spark UI");
    expect(sparkButton?.disabled).toBe(false);

    act(() => {
      sparkButton?.click();
    });

    expect(container?.textContent).toContain("Spark UI unavailable");
    expect(container?.textContent).toContain("Use Telemetry for runtime counters.");
  });
});
