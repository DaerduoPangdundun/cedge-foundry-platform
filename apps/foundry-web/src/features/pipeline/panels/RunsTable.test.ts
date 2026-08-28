// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi, MessageKey } from "../../../i18n";
import type { DataConnectionSyncRunRecord } from "../../../shared/types";
import {
  hasPipelineDeploymentHistoryRecord,
  pipelineDeploymentHistoryStatusLabel,
  pipelineRunExecutionLabel,
  pipelineRunScopeLabel,
  pipelineRunTransactionLabel,
  RunsTable
} from "./RunsTable";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  HTMLTable: ({ children, className }: { children: ReactNode; className?: string }) =>
    createElement("table", { className }, children),
  Intent: {
    DANGER: "danger",
    PRIMARY: "primary",
    SUCCESS: "success",
    WARNING: "warning"
  },
  NonIdealState: ({ title, description }: { title: ReactNode; description?: ReactNode }) =>
    createElement("div", { className: "bp6-non-ideal-state" }, title, description),
  Tag: ({ children }: { children: ReactNode }) => createElement("span", {}, children)
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  root = null;
  container = null;
  vi.clearAllMocks();
});

const i18n = {
  t: (key: MessageKey, values?: Record<string, string>) => values?.group ? `${key}:${values.group}` : key
} as I18nApi;

function makeRun(overrides: Partial<DataConnectionSyncRunRecord> = {}): DataConnectionSyncRunRecord {
  return {
    runId: "run-1",
    syncId: "sync-1",
    syncName: "Windchill parts",
    sourceId: "source-1",
    sourceName: "Windchill WRS/OData",
    status: "completed",
    mode: "batch",
    target: "/Official Demo/raw/windchill",
    dryRun: false,
    startedAt: "2026-06-29T00:00:00.000Z",
    finishedAt: "2026-06-29T00:00:01.000Z",
    detail: "Completed",
    blockers: [],
    toolNames: [],
    ...overrides
  };
}

describe("RunsTable model helpers", () => {
  it("labels live and dry-run executions from the run record", () => {
    expect(pipelineRunExecutionLabel(makeRun({ dryRun: false }), i18n)).toBe("pipeline.history.execution.live");
    expect(pipelineRunExecutionLabel(makeRun({ dryRun: true }), i18n)).toBe("pipeline.history.execution.dryRun");
  });

  it("labels the stored sync transaction type", () => {
    expect(pipelineRunTransactionLabel(makeRun({ transactionType: "snapshot" }), i18n)).toBe("pipeline.history.transaction.snapshot");
    expect(pipelineRunTransactionLabel(makeRun({ transactionType: "append" }), i18n)).toBe("pipeline.history.transaction.append");
    expect(pipelineRunTransactionLabel(makeRun({ transactionType: "update" }), i18n)).toBe("pipeline.history.transaction.update");
    expect(pipelineRunTransactionLabel(makeRun({ transactionType: undefined }), i18n)).toBe("pipeline.history.transaction.snapshot");
  });

  it("labels job group execution scope on run records", () => {
    expect(pipelineRunScopeLabel(makeRun(), i18n)).toBe("pipeline.history.scope.direct");
    expect(pipelineRunScopeLabel(makeRun({
      executionScope: {
        kind: "pipeline_job_group",
        jobGroupId: "output-1:default",
        jobGroupName: "Default group",
        outputId: "output-1",
        outputName: "Orders output",
        syncIds: ["sync-1"]
      }
    }), i18n)).toBe("pipeline.history.scope.jobGroup:Default group");
  });

  it("labels deployment status separately from sync run status", () => {
    expect(pipelineDeploymentHistoryStatusLabel("dirty", i18n)).toBe("pipeline.history.deploymentStatus.dirty");
  });

  it("selects a run row and renders run details", () => {
    const onSelect = vi.fn();
    renderRunsTable([makeRun({
      runId: "run-1",
      detail: "Completed 31 rows",
      rows: 31,
      toolNames: ["Windchill WRS"],
      blockers: []
    })], onSelect);

    const row = Array.from(container?.querySelectorAll("tbody tr") ?? [])[0] as HTMLTableRowElement;
    expect(row).toBeInstanceOf(HTMLTableRowElement);

    act(() => {
      row.click();
    });

    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ runId: "run-1" }));
    expect(row.getAttribute("aria-selected")).toBe("true");
    expect(container?.querySelector(".pipeline-run-detail")?.textContent).toContain("Completed 31 rows");
    expect(container?.querySelector(".pipeline-run-detail")?.textContent).toContain("Windchill WRS");
  });

  it("renders sync runs inside a horizontally scrollable region", () => {
    renderRunsTable([makeRun({
      runId: "run-1",
      sourceName: "Windchill WRS metadata and relationship coverage",
      syncName: "Containers, folders, lifecycle, and type-definition metadata"
    })], vi.fn());

    const tableRegion = container?.querySelector(".pipeline-runs-table-scroll");
    const table = tableRegion?.querySelector(".pipeline-runs-table");
    const firstSyncCell = table?.querySelector("tbody td:first-child");
    const firstSourceCell = table?.querySelector("tbody td:nth-child(2)");

    expect(tableRegion?.getAttribute("role")).toBe("region");
    expect(tableRegion?.getAttribute("aria-label")).toBe("pipeline.history.syncRunsTitle");
    expect(table).toBeInstanceOf(HTMLTableElement);
    expect(firstSyncCell?.getAttribute("title")).toBe("Containers, folders, lifecycle, and type-definition metadata");
    expect(firstSourceCell?.getAttribute("title")).toBe("Windchill WRS metadata and relationship coverage");
  });

  it("renders deployment history before the sync run table", () => {
    renderRunsTable([], vi.fn(), {
      deploymentScope: {
        mode: "selectedOutputs",
        joinCount: 1,
        joinIds: ["join-1"],
        outputCount: 1,
        outputIds: ["output-1"],
        syncCount: 2,
        syncIds: ["sync-1", "sync-2"]
      },
      deploymentStatus: "succeeded"
    });

    expect(container?.querySelector(".pipeline-deployment-history")?.textContent)
      .toContain("pipeline.history.deploymentsTitle");
    expect(container?.querySelector(".pipeline-deployment-history")?.textContent)
      .toContain("pipeline.deployPanel.selectedScopeSummary");
    expect(container?.querySelector(".pipeline-sync-run-history")?.textContent)
      .toContain("pipeline.history.noRunsTitle");
  });

  it("does not call a completed deployment record empty when scope metadata is unavailable", () => {
    renderRunsTable([], vi.fn(), {
      deploymentRun: {
        completedAt: "2026-06-29T00:00:00.000Z",
        elapsedMs: 44_000,
        startedAt: "2026-06-28T23:59:16.000Z"
      },
      deploymentStatus: "succeeded"
    });

    const deploymentHistoryText = container?.querySelector(".pipeline-deployment-history")?.textContent;

    expect(hasPipelineDeploymentHistoryRecord({
      deploymentRun: {
        completedAt: "2026-06-29T00:00:00.000Z",
        elapsedMs: 44_000,
        startedAt: "2026-06-28T23:59:16.000Z"
      },
      deploymentStatus: "idle"
    })).toBe(true);
    expect(deploymentHistoryText).toContain("pipeline.deployPanel.lastDeployment");
    expect(deploymentHistoryText).toContain("pipeline.deployPanel.scopeUnavailable");
    expect(deploymentHistoryText).not.toContain("pipeline.history.noDeployment");
  });

  it("does not show an empty deployment record for succeeded status with missing metadata", () => {
    renderRunsTable([], vi.fn(), {
      deploymentRun: {
        completedAt: null,
        elapsedMs: 0,
        startedAt: null
      },
      deploymentStatus: "succeeded"
    });

    const deploymentHistoryText = container?.querySelector(".pipeline-deployment-history")?.textContent;

    expect(hasPipelineDeploymentHistoryRecord({
      deploymentRun: {
        completedAt: null,
        elapsedMs: 0,
        startedAt: null
      },
      deploymentStatus: "succeeded"
    })).toBe(true);
    expect(deploymentHistoryText).toContain("pipeline.deployPanel.timeUnavailable");
    expect(deploymentHistoryText).toContain("pipeline.deployPanel.scopeUnavailable");
    expect(deploymentHistoryText).not.toContain("pipeline.history.noDeployment");
  });
});

function renderRunsTable(
  runs: DataConnectionSyncRunRecord[],
  onSelect: (run: DataConnectionSyncRunRecord) => void,
  overrides: Partial<Parameters<typeof RunsTable>[0]> = {}
) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(createElement(RunsTable, {
      deploymentRun: {
        completedAt: "2026-06-29T00:00:00.000Z",
        elapsedMs: 44_000,
        startedAt: "2026-06-28T23:59:16.000Z"
      },
      deploymentStatus: "idle",
      i18n: componentI18n(),
      runs,
      onSelect,
      ...overrides
    }));
  });
}

function componentI18n(): I18nApi {
  return {
    locale: "en-US",
    number: (value: number) => String(value),
    status: (value: string) => value,
    t: (key: MessageKey, values?: Record<string, string>) => values?.group ? `${key}:${values.group}` : key
  } as I18nApi;
}
