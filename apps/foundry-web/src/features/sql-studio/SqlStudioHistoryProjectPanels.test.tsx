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

describe("HistoryPanel", () => {
  it("localizes runtime labels and exposes a compact SQL preview", () => {
    renderWithI18n(
      <HistoryPanel
        availableResultTableIds={new Set()}
        history={[{
          id: "history-query",
          label: "Query executed",
          status: "succeeded",
          durationMs: 1967,
          startedAt: "2026-07-10T06:00:00.000Z",
          completedAt: "2026-07-10T06:00:01.967Z",
          sql: "SELECT *\nFROM windchill_parts\nLIMIT 100"
        }]}
        onDatasetOpen={() => undefined}
        onSqlOpen={() => undefined}
        onSqlRun={() => undefined}
      />,
      "zh-CN"
    );

    expect(container?.textContent).toContain("查询已执行");
    expect(container?.textContent).toContain("SELECT * FROM windchill_parts LIMIT 100");
    expect(container?.textContent).not.toContain("Query executed");
  });

  it("keeps history SQL reopenable without exposing missing result datasets", () => {
    const onDatasetOpen = vi.fn();
    const onSqlOpen = vi.fn();
    const onSqlRun = vi.fn();
    const staleResultItem: SqlStudioHistoryItem = {
      ...historyItems[0],
      id: "history-stale-result",
      resultTableId: "deleted_result_table"
    };
    renderWithI18n(
      <HistoryPanel
        availableResultTableIds={new Set(["monthly_visits_summary"])}
        history={[...historyItems, staleResultItem]}
        onDatasetOpen={onDatasetOpen}
        onSqlOpen={onSqlOpen}
        onSqlRun={onSqlRun}
      />
    );

    const openSqlButtons = Array.from(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])
      .filter((button) => button.textContent?.includes("Open SQL"));
    const runAgainButtons = Array.from(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])
      .filter((button) => button.textContent?.includes("Run again"));
    const openResultButtons = Array.from(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])
      .filter((button) => button.textContent?.includes("Open result"));
    expect(openSqlButtons).toHaveLength(3);
    expect(runAgainButtons).toHaveLength(3);
    expect(openResultButtons).toHaveLength(3);
    expect(openResultButtons[0]?.disabled).toBe(false);
    expect(openResultButtons[1]?.disabled).toBe(true);
    expect(openResultButtons[2]?.disabled).toBe(true);
    expect(openResultButtons[2]?.title).toBe("No result dataset is available for this history item.");

    act(() => {
      openSqlButtons[1]?.click();
      runAgainButtons[1]?.click();
      openResultButtons[0]?.click();
      openResultButtons[1]?.click();
      openResultButtons[2]?.click();
    });

    expect(onDatasetOpen).toHaveBeenCalledTimes(1);
    expect(onDatasetOpen).toHaveBeenCalledWith(historyItems[0]);
    expect(onSqlOpen).toHaveBeenCalledWith(historyItems[1]);
    expect(onSqlRun).toHaveBeenCalledWith(historyItems[1]);
  });

  it("filters history by SQL text and clears the search", () => {
    renderWithI18n(
      <HistoryPanel
        availableResultTableIds={new Set(["monthly_visits_summary"])}
        history={historyItems}
        onDatasetOpen={() => undefined}
        onSqlOpen={() => undefined}
        onSqlRun={() => undefined}
      />
    );

    const searchInput = inputByPlaceholder("Search query history");
    act(() => {
      setInputValue(searchInput, "ad hoc");
      searchInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container?.textContent).toContain("Running ad hoc query");
    expect(container?.textContent).not.toContain("Created Monthly Visits Summary");
    expect(container?.textContent).toContain("Showing 1 of 2");

    act(() => {
      setInputValue(searchInput, "missing term");
      searchInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container?.textContent).toContain("No history items match this search.");

    act(() => {
      buttonByText("Clear search")?.click();
    });

    expect(container?.textContent).toContain("Created Monthly Visits Summary");
    expect(container?.textContent).toContain("Running ad hoc query");
  });

  it("filters query history by execution status", () => {
    renderWithI18n(
      <HistoryPanel
        availableResultTableIds={new Set(["monthly_visits_summary"])}
        history={historyItems}
        onDatasetOpen={() => undefined}
        onSqlOpen={() => undefined}
        onSqlRun={() => undefined}
      />
    );

    expect(container?.textContent).toContain("Created Monthly Visits Summary");
    expect(container?.textContent).toContain("Running ad hoc query");

    act(() => {
      buttonContainingText("Filter")?.click();
    });

    expect(buttonByText("Canceled")).toBeNull();

    act(() => {
      buttonByText("Running")?.click();
    });

    expect(container?.textContent).toContain("Created Monthly Visits Summary");
    expect(container?.textContent).not.toContain("Running ad hoc query");
    expect(container?.textContent).toContain("Showing 1 of 2");

    act(() => {
      buttonByText("Succeeded")?.click();
    });

    expect(container?.textContent).toContain("No matching history");

    act(() => {
      buttonByText("Running")?.click();
    });

    expect(container?.textContent).toContain("Running ad hoc query");
    expect(container?.textContent).not.toContain("Created Monthly Visits Summary");
  });

  it("renders failed SQL history with its persisted error summary", () => {
    renderWithI18n(
      <HistoryPanel
        availableResultTableIds={new Set()}
        history={[{
          id: "history-failed",
          label: "Query failed",
          status: "failed",
          durationMs: 12,
          startedAt: "2026-07-11T18:30:00.000Z",
          completedAt: "2026-07-11T18:30:00.012Z",
          sql: "DELETE FROM windchill_parts",
          errorMessage: "SQL Studio only executes read-only queries."
        }]}
        onDatasetOpen={() => undefined}
        onSqlOpen={() => undefined}
        onSqlRun={() => undefined}
      />
    );

    expect(container?.textContent).toContain("Query failed");
    expect(container?.textContent).toContain("SQL Studio only executes read-only queries.");
    expect(container?.textContent).toContain("DELETE FROM windchill_parts");
  });
});

describe("ProjectPickerDialog", () => {
  it("marks unavailable history navigation controls as disabled", () => {
    renderProjectPicker();

    const backButton = container?.querySelector<HTMLButtonElement>("button[aria-label='Back']");
    const nextButton = container?.querySelector<HTMLButtonElement>("button[aria-label='Next']");

    expect(backButton?.disabled).toBe(true);
    expect(nextButton?.disabled).toBe(true);
  });

  it("filters project rows from the search box and shows an empty result", () => {
    renderProjectPicker();

    act(() => {
      vi.advanceTimersByTime(530);
    });

    expect(container?.textContent).toContain("analytics_tables");
    expect(container?.textContent).toContain("raw_data");

    const searchInput = container?.querySelector("input[placeholder='Search files...']") as HTMLInputElement | null;
    expect(searchInput).toBeTruthy();

    act(() => {
      setInputValue(searchInput, "analytics");
      searchInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container?.textContent).toContain("analytics_tables");
    expect(container?.textContent).not.toContain("raw_data");

    act(() => {
      setInputValue(searchInput, "not-present");
      searchInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container?.textContent).toContain("No files match your search.");
  });

  it("filters project rows by selected resource type", () => {
    renderProjectPicker();

    act(() => {
      vi.advanceTimersByTime(530);
    });

    expect(container?.textContent).toContain("Monthly Visits Summary");
    expect(container?.textContent).toContain("sql-studio");

    const datasetFilter = typeFilterInput("Dataset");
    expect(datasetFilter).toBeTruthy();

    act(() => {
      datasetFilter?.click();
    });

    expect(container?.textContent).toContain("Monthly Visits Summary");
    expect(container?.textContent).not.toContain("sql-studio/Official Demo/official demo project");
    expect(datasetFilter?.checked).toBe(true);
  });

  it("changes the visible project collection from the left navigation", () => {
    renderProjectPicker();

    act(() => {
      vi.advanceTimersByTime(530);
    });

    expect(container?.textContent).toContain("sql-studio");
    expect(container?.textContent).not.toContain("[Gena] Model Training");

    act(() => {
      navButton("Data Catalog")?.click();
    });

    expect(container?.textContent).toContain("Monthly Visits Summary");
    expect(container?.textContent).not.toContain("sql-studio/Official Demo/official demo project");
    expect(navButton("Data Catalog")?.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      navButton("Shared with you")?.click();
    });

    expect(container?.textContent).toContain("No files match your search.");
    expect(container?.textContent).not.toContain("Monthly Visits Summary");
  });

  it("filters project rows by selected tag", () => {
    renderProjectPicker();

    act(() => {
      vi.advanceTimersByTime(530);
    });

    expect(container?.textContent).toContain("Monthly Visits Summary");

    act(() => {
      tagPickerButton()?.click();
    });

    expect(tagButton("analytics_tables")).toBeTruthy();

    act(() => {
      tagButton("analytics_tables")?.click();
    });

    expect(container?.textContent).toContain("Monthly Visits Summary");
    expect(container?.textContent).not.toContain("sql-studio/Official Demo/official demo project");
    expect(tagButton("analytics_tables")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the project picker scoped to the current project space", () => {
    renderProjectPicker();

    act(() => {
      vi.advanceTimersByTime(530);
    });

    expect(container?.textContent).toContain("sql-studio");

    act(() => {
      spaceSelectorButton()?.click();
    });

    expect(spaceMenuButton("Current Project")).toBeTruthy();
    expect(spaceMenuButton("Ontologize Public")).toBeNull();
    expect(container?.textContent).not.toContain("[Gena] Model Training");
    expect(container?.textContent).not.toContain("sql-studio/Official Demo/official demo project");
    expect(spaceSelectorButton()?.textContent).toContain("Current Project");
  });

  it("clears combined project picker filters from the empty result", () => {
    renderProjectPicker();

    act(() => {
      vi.advanceTimersByTime(530);
    });

    act(() => {
      navButton("Shared with you")?.click();
    });

    expect(container?.textContent).toContain("No files match your search.");

    act(() => {
      clearFiltersButton()?.click();
    });

    expect(container?.textContent).toContain("sql-studio");
    expect(container?.textContent).toContain("Monthly Visits Summary");
    expect(spaceSelectorButton()?.textContent).toContain("Current Project");
    expect(navButton("Recent files")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("does not open a same-name folder as the current workspace", () => {
    const onSelect = vi.fn();
    const duplicateWorkspace = {
      ...workspace,
      folders: [
        {
          id: "same-name-folder",
          name: "sql-studio",
          path: "/Current Projects/Current Project/sql-studio",
          tables: [{
            ...schemaTable,
            id: "same-name-dataset",
            name: "sql-studio",
            path: "/Current Projects/Current Project/sql-studio/sql-studio",
            rid: "ri.foundry.main.dataset.same-name"
          }]
        },
        ...workspace.folders
      ]
    } as SqlStudioWorkspaceResponse;
    renderProjectPicker(duplicateWorkspace, onSelect);

    const projectRows = Array.from(container?.querySelectorAll<HTMLButtonElement>(".sql-studio-project-list > button") ?? []);
    const sameNameFolderRow = projectRows.find((row) => row.querySelector("small")?.textContent === "/Current Projects/Current Project/sql-studio");
    const workspaceRow = projectRows.find((row) => row.querySelector("small")?.textContent === workspace.project.path);

    act(() => sameNameFolderRow?.click());
    expect(buttonByText("Select")?.disabled).toBe(true);
    act(() => sameNameFolderRow?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(onSelect).not.toHaveBeenCalled();

    act(() => workspaceRow?.click());
    expect(buttonByText("Select")?.disabled).toBe(false);
  });
});
