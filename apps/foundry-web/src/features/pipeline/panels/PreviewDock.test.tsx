// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import { PreviewDock } from "./PreviewDock";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    "aria-label": ariaLabel,
    children,
    disabled,
    onClick,
    title,
    type = "button"
  }: {
    "aria-label"?: string;
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
    title?: string;
    type?: "button";
  }) => createElement("button", { "aria-label": ariaLabel, disabled, onClick, title, type }, children),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  Tag: ({ children }: { children?: ReactNode }) => createElement("span", null, children)
}));

vi.mock("../controllers/usePipelinePreviewDockController", () => ({
  usePipelinePreviewDockController: () => ({
    applyKeepValues: vi.fn(),
    applyRemoveValues: vi.fn(),
    applySort: vi.fn(),
    clearFilter: vi.fn(),
    clearSort: vi.fn(),
    closeColumnMenu: vi.fn(),
    closeProfile: vi.fn(),
    columnMenuKey: null,
    copyColumnName: vi.fn(),
    filterLabel: () => "",
    filters: [],
    openColumnProfile: vi.fn(),
    previewLoading: false,
    previewModel: {
      batchInferenceStep: null,
      batchSchemaErrors: [],
      datasetName: "preview_dataset",
      displayName: "Preview dataset",
      graphSummary: { agents: 0, sources: 0, syncs: 0 },
      isBatchInferencePreview: false,
      isTrainedModelDownstreamPreview: false,
      isTrainedModelPreview: false,
      location: "/Pipeline",
      previewProfile: { column: null },
      previewProvenance: null,
      previewRowLabel: "Showing 0 rows",
      previewTabs: [
        { icon: "panel-table", id: "selection", label: "Selection preview" },
        { icon: "eye-open", id: "preview", label: "Preview" },
        { icon: "manual", id: "suggestions", label: "Suggestions" }
      ],
      profiledRows: [],
      showColumnSidebar: false,
      tableColumns: [],
      tableRows: [],
      unstructuredPreview: null,
      visibleRows: []
    },
    profileColumnKey: null,
    profileLoading: false,
    selectedProfileValues: [],
    sort: null,
    sortLabel: () => "",
    toggleColumnMenu: vi.fn(),
    toggleProfileValue: vi.fn()
  })
}));

vi.mock("./PreviewSidebar", () => ({
  PreviewSidebar: () => createElement("aside", { "data-testid": "preview-sidebar" })
}));

vi.mock("./PreviewTableContent", () => ({
  PreviewTableContent: () => createElement("div", { "data-testid": "preview-table" })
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

describe("PreviewDock", () => {
  it("renders preview switchers as accessible tabs", () => {
    renderPreviewDock({ previewTab: "suggestions" });

    const tablist = elementByRole("tablist");
    expect(tablist.querySelectorAll("[role='tab']")).toHaveLength(3);
    expect(tabByText("Suggestions").getAttribute("aria-selected")).toBe("true");
    expect(tabByText("Preview").getAttribute("aria-selected")).toBe("false");
    expect(elementByRole("tabpanel").getAttribute("aria-labelledby")).toBe("pipeline-preview-tab-suggestions");
  });

  it("renders suggestions as a dedicated workflow panel", () => {
    const onPreviewTabChange = vi.fn();
    renderPreviewDock({ onPreviewTabChange, previewTab: "suggestions" });

    const tabpanel = elementByRole("tabpanel");
    const selectDataButton = tabpanel.querySelector(".pipeline-preview-suggestion button") as HTMLButtonElement | null;

    expect(tabpanel.textContent).toContain("pipeline.preview.suggestions.title");
    expect(tabpanel.textContent).toContain("pipeline.preview.suggestions.selectDataTitle");
    expect(tabpanel.querySelector("[data-testid='preview-sidebar']")).toBeNull();
    expect(tabpanel.querySelector("[data-testid='preview-table']")).toBeNull();
    expect(selectDataButton).toBeInstanceOf(HTMLButtonElement);

    act(() => {
      selectDataButton?.click();
    });

    expect(onPreviewTabChange).toHaveBeenCalledWith("selection");
  });

  it("routes tab clicks through preview tab changes", () => {
    const onPreviewTabChange = vi.fn();
    renderPreviewDock({ onPreviewTabChange, previewTab: "selection" });

    act(() => {
      tabByText("Preview").click();
    });

    expect(onPreviewTabChange).toHaveBeenCalledWith("preview");
  });

  it("exposes a keyboard-accessible height resizer and restores the default height", () => {
    renderPreviewDock();

    const separator = elementByRole("separator");
    act(() => {
      separator.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "ArrowUp" }));
    });
    expect((container?.querySelector(".pipeline-preview-dock") as HTMLElement | null)?.style.height).toBe("180px");

    act(() => {
      separator.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect((container?.querySelector(".pipeline-preview-dock") as HTMLElement | null)?.style.height).toBe("");
  });

  it("hides the height resizer when the preview is collapsed", () => {
    renderPreviewDock({ collapsed: true });
    expect(container?.querySelector("[role='separator']")).toBeNull();
  });

  it("renders a request status instead of a blank preview panel while loading", () => {
    renderPreviewDock({ previewLoading: true });

    const tabpanel = elementByRole("tabpanel");
    expect(tabpanel.querySelector("[role='status']")?.textContent).toContain("pipeline.preview.loadingTitle");
    expect(tabpanel.querySelector("[data-testid='preview-table']")).toBeNull();
  });

  it("renders the preview error and retries the same request", () => {
    const onRetryPreview = vi.fn();
    renderPreviewDock({
      onRetryPreview,
      previewError: "preview unavailable"
    });

    const alert = elementByRole("alert");
    expect(alert.textContent).toContain("pipeline.preview.loadFailedTitle");
    expect(alert.textContent).toContain("preview unavailable");

    act(() => {
      buttonByText("common.refresh").click();
    });
    expect(onRetryPreview).toHaveBeenCalledOnce();
  });

  it("renders an explicit confirmation action when automatic preview is disabled", () => {
    const onConfirmPreview = vi.fn();
    renderPreviewDock({
      onConfirmPreview,
      previewBehavior: "confirmation",
      previewConfirmationRequired: true
    });

    const status = elementByRole("status");
    expect(status.textContent).toContain("pipeline.preview.confirmation.title");
    expect(status.textContent).toContain("pipeline.preview.confirmation.description");
    act(() => {
      buttonByText("pipeline.preview.confirmation.run").click();
    });
    expect(onConfirmPreview).toHaveBeenCalledOnce();
  });

  it("opens preview after selecting a graph node from the selection panel", () => {
    const onPreviewTabChange = vi.fn();
    const onSelectGraphNode = vi.fn();
    renderPreviewDock({
      graphNodes: [
        {
          id: "source-windchill",
          kind: "source",
          label: "Windchill WRS/OData",
          payload: {},
          status: "ready",
          subtitle: "1 source",
          x: 0,
          y: 0
        },
        {
          id: "sync-coverage",
          kind: "sync",
          label: "Windchill coverage",
          payload: { sourceId: "source-windchill" },
          sourceId: "source-windchill",
          status: "ready",
          subtitle: "batch",
          syncId: "sync-coverage",
          x: 0,
          y: 0
        }
      ],
      onPreviewTabChange,
      onSelectGraphNode,
      previewTab: "selection"
    });

    act(() => {
      buttonByText("Windchill coveragebatch").click();
    });

    expect(onSelectGraphNode).toHaveBeenCalledWith(expect.objectContaining({ id: "sync-coverage" }));
    expect(onPreviewTabChange).toHaveBeenCalledWith("preview");
  });

  it("uses source-only selection copy when the graph has no sync contracts", () => {
    renderPreviewDock({
      graphNodes: [
        {
          id: "dataset-source",
          kind: "source",
          label: "Windchill Parts",
          payload: {},
          status: "ready",
          subtitle: "11 columns",
          x: 0,
          y: 0
        }
      ],
      previewTab: "selection"
    });

    expect(container?.textContent).toContain("pipeline.preview.dataSelection.sourceOnlyDescription");
    expect(container?.textContent).not.toContain("pipeline.preview.dataSelection.description");
  });
});

function renderPreviewDock({
  collapsed = false,
  graphNodes = [],
  onPreviewTabChange = vi.fn(),
  onRetryPreview = vi.fn(),
  onSelectGraphNode = vi.fn(),
  onConfirmPreview = vi.fn(),
  onPreviewBehaviorChange = vi.fn(),
  previewError = null,
  previewLoading = false,
  previewBehavior = "automatic",
  previewConfirmationRequired = false,
  previewTab = "preview"
}: {
  collapsed?: boolean;
  graphNodes?: Array<Record<string, unknown>>;
  onPreviewTabChange?: (tab: "selection" | "preview" | "suggestions" | "join" | "transformations") => void;
  onRetryPreview?: () => void;
  onSelectGraphNode?: (node: Record<string, unknown>) => void;
  onConfirmPreview?: () => void;
  onPreviewBehaviorChange?: (behavior: "automatic" | "confirmation") => void;
  previewError?: string | null;
  previewLoading?: boolean;
  previewBehavior?: "automatic" | "confirmation";
  previewConfirmationRequired?: boolean;
  previewTab?: "selection" | "preview" | "suggestions" | "join" | "transformations";
} = {}) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <PreviewDock
        activeNode={null}
        collapsed={collapsed}
        graphNodes={graphNodes as never}
        i18n={testI18n()}
        preview={null}
        previewBehavior={previewBehavior}
        previewConfirmationRequired={previewConfirmationRequired}
        previewError={previewError}
        previewLoading={previewLoading}
        previewTab={previewTab}
        samplingStrategies={{}}
        scheduleCount={0}
        sources={[]}
        onCollapsedChange={vi.fn()}
        onConfirmPreview={onConfirmPreview}
        onManageSchedules={vi.fn()}
        onPreviewTabChange={onPreviewTabChange}
        onRetryPreview={onRetryPreview}
        onSelectGraphNode={onSelectGraphNode as never}
        onPreviewBehaviorChange={onPreviewBehaviorChange}
      />
    );
  });
}

function elementByRole(role: string): HTMLElement {
  const element = container?.querySelector(`[role='${role}']`);
  expect(element).toBeInstanceOf(HTMLElement);
  return element as HTMLElement;
}

function tabByText(text: string): HTMLElement {
  const tabs = Array.from(container?.querySelectorAll("[role='tab']") ?? []);
  const tab = tabs.find((candidate) => candidate.textContent?.trim() === text);
  expect(tab).toBeInstanceOf(HTMLElement);
  return tab as HTMLElement;
}

function buttonByText(text: string): HTMLButtonElement {
  const buttons = Array.from(container?.querySelectorAll("button") ?? []);
  const button = buttons.find((candidate) => candidate.textContent?.trim() === text);
  expect(button).toBeInstanceOf(HTMLButtonElement);
  return button as HTMLButtonElement;
}

function testI18n(): I18nApi {
  return {
    locale: "en-US",
    bool: (value?: boolean) => String(Boolean(value)),
    number: (value: number) => String(value),
    status: (value?: string | boolean) => String(value ?? ""),
    t: (key: string) => key
  };
}
