// @vitest-environment happy-dom

import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SqlStudioAiModelSelection, SqlStudioBuildRecord, SqlStudioExecution, SqlStudioHistoryItem, SqlStudioTable, SqlStudioWorksheet, SqlStudioWorkspaceResponse } from "#shared/sql-studio";
import { createI18n } from "../../i18n";
import { I18nProvider } from "../../i18n/context";
import { BuildView, DataGrid, DatasetHistoryJobDetailsView, DatasetHistoryView, DatasetLoadingView, DatasetSchemaDetails, DatasetView, EmptyWorksheets, HistoryPanel, LineageView, ProjectPickerDialog, ResultPane, SaveWorksheetDialog, SqlAiPanel, worksheetDisplayVersion, type SqlAiExchange } from "./SqlStudioPanels";

export {
  act,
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
  vi,
  worksheetDisplayVersion
};
export type {
  SqlAiExchange,
  SqlStudioAiModelSelection,
  SqlStudioBuildRecord,
  SqlStudioExecution,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioWorksheet,
  SqlStudioWorkspaceResponse
};

export let root: Root | undefined;
export let container: HTMLDivElement | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    callback(0);
    return 1;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);
});

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  root = undefined;
  container = undefined;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

export function renderSqlAiPanel(
  focusTick: number,
  model: SqlStudioAiModelSelection | null = null,
  sqlContext: "selection" | "scratchpad" | "worksheet" = "worksheet",
  exchanges: SqlAiExchange[] = [],
  loading = false,
  enabled = true,
  disabledReason?: string
) {
  if (!container) {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  }

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <SqlAiPanel
          applyRunning={false}
          contextResourceCount={3}
          exchanges={exchanges}
          enabled={enabled}
          disabledReason={disabledReason}
          focusTick={focusTick}
          loading={loading}
          model={model}
          question=""
          sourceMode="datasources"
          sqlContext={sqlContext}
          onAppend={() => undefined}
          onApply={() => undefined}
          onApplyAndRun={() => undefined}
          onInsert={() => undefined}
          onQuestionChange={() => undefined}
          onSubmit={() => undefined}
          onSuggestedQuestion={() => undefined}
        />
      </I18nProvider>
    );
  });
}

export function renderWithI18n(node: ReactNode, locale: Parameters<typeof createI18n>[0] = "en-US") {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n(locale)}>
        {node}
      </I18nProvider>
    );
  });
}

export function renderProjectPicker(
  projectWorkspace: SqlStudioWorkspaceResponse = workspace,
  onSelect: () => void = () => undefined
) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ProjectPickerDialog
          workspace={projectWorkspace}
          onClose={() => undefined}
          onSelect={onSelect}
        />
      </I18nProvider>
    );
  });
}

export function buttonByText(labelText: string): HTMLButtonElement | null {
  return Array.from(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])
    .find((button) => button.textContent?.trim() === labelText) ?? null;
}

export function buttonContainingText(labelText: string): HTMLButtonElement | null {
  return Array.from(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])
    .find((button) => button.textContent?.includes(labelText)) ?? null;
}

export function buttonByLabel(labelText: string): HTMLButtonElement | null {
  return container?.querySelector<HTMLButtonElement>(`button[aria-label='${labelText}']`) ?? null;
}

export function inputByLabelText(labelText: string): HTMLInputElement | null {
  return Array.from(container?.querySelectorAll<HTMLLabelElement>("label") ?? [])
    .find((label) => label.textContent?.trim() === labelText)
    ?.querySelector("input") ?? null;
}

export function inputByPlaceholder(placeholder: string): HTMLInputElement | null {
  return container?.querySelector<HTMLInputElement>(`input[placeholder='${placeholder}']`) ?? null;
}

export function setInputValue(input: HTMLInputElement | null, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
}

export function typeFilterInput(labelText: string): HTMLInputElement | null {
  return Array.from(container?.querySelectorAll(".sql-studio-project-type-filter") ?? [])
    .find((label) => label.textContent?.includes(labelText))
    ?.querySelector("input") ?? null;
}

export function navButton(labelText: string): HTMLButtonElement | null {
  return Array.from(container?.querySelectorAll<HTMLButtonElement>(".sql-studio-project-nav-group button") ?? [])
    .find((button) => button.textContent?.trim() === labelText) ?? null;
}

export function tagPickerButton(): HTMLButtonElement | null {
  return container?.querySelector<HTMLButtonElement>(".sql-studio-project-tags > button") ?? null;
}

export function tagButton(labelText: string): HTMLButtonElement | null {
  return Array.from(container?.querySelectorAll<HTMLButtonElement>(".sql-studio-project-tag-options button") ?? [])
    .find((button) => button.textContent?.trim() === labelText) ?? null;
}

export function spaceSelectorButton(): HTMLButtonElement | null {
  return container?.querySelector<HTMLButtonElement>(".sql-studio-space-selector") ?? null;
}

export function spaceMenuButton(labelText: string): HTMLButtonElement | null {
  return Array.from(container?.querySelectorAll<HTMLButtonElement>(".sql-studio-space-menu button") ?? [])
    .find((button) => button.textContent?.trim().includes(labelText)) ?? null;
}

export function clearFiltersButton(): HTMLButtonElement | null {
  return Array.from(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])
    .find((button) => button.textContent?.trim() === "Clear filters") ?? null;
}

export const schemaTable: SqlStudioTable = {
  id: "monthly_visits_summary",
  name: "Monthly Visits Summary",
  path: "/Current Projects/Current Project/analytics_tables/Monthly Visits Summary",
  folder: "analytics_tables",
  rid: "ri.foundry.main.dataset.monthly-visits-summary",
  columns: [
    { id: "visit_month", label: "visit_month", type: "string" },
    { id: "scheduled_visits", label: "scheduled_visits", type: "long" }
  ],
  rows: [],
  createdAt: "2026-06-27T09:30:00Z",
  updatedAt: "2026-06-28T09:30:00Z",
  rowCount: 12,
  sizeLabel: "12 KB",
  updatedVia: "SQL Studio"
};

export const workspace = {
  project: {
    id: "project-a",
    name: "Current Project",
    path: "/Current Projects/Current Project"
  },
  folders: [
    { id: "raw_data", name: "raw_data", path: "/Current Projects/Current Project/raw_data", tables: [] },
    { id: "analytics_tables", name: "analytics_tables", path: "/Current Projects/Current Project/analytics_tables", tables: [schemaTable] }
  ]
} as SqlStudioWorkspaceResponse;

export const buildRecord: SqlStudioBuildRecord = {
  id: "build-monthly-visits",
  datasetId: "monthly_visits_summary",
  datasetName: "Monthly Visits Summary",
  status: "succeeded",
  startedAt: "2026-06-28T09:30:00Z",
  completedAt: "2026-06-28T09:30:07Z",
  durationMs: 7000,
  comparison: {
    baselineBuildId: "build-monthly-visits-previous",
    durationDeltaMs: 750,
    rowsChanged: 4,
    schemaChanges: 0
  },
  stages: [
    { id: "started", label: "Started", status: "succeeded", durationMs: 3000 },
    { id: "ran", label: "Ran", status: "succeeded", durationMs: 3000 },
    { id: "succeeded", label: "Succeeded", status: "succeeded", durationMs: 1000 }
  ]
};

export const historyItems: SqlStudioHistoryItem[] = [
  {
    id: "history-created",
    label: "Created Monthly Visits Summary",
    status: "succeeded",
    durationMs: 7000,
    startedAt: "2026-06-28T09:30:00Z",
    completedAt: "2026-06-28T09:30:07Z",
    sql: "CREATE OR REPLACE TABLE monthly_visits_summary AS SELECT * FROM service_visits",
    resultTableId: "monthly_visits_summary",
    buildId: "build-monthly-visits"
  },
  {
    id: "history-running",
    label: "Running ad hoc query",
    status: "running",
    durationMs: 1400,
    startedAt: "2026-06-28T09:31:00Z",
    sql: "SELECT * FROM service_visits LIMIT 100"
  }
];
