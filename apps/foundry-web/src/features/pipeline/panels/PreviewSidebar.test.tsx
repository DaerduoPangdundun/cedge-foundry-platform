// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import type { PipelineNode } from "../core/pipelineTypes";
import { PreviewSidebar } from "./PreviewSidebar";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    "aria-label": ariaLabel,
    children,
    onClick,
    title,
    type = "button"
  }: {
    "aria-label"?: string;
    children?: ReactNode;
    onClick?: () => void;
    title?: string;
    type?: "button";
  }) => createElement("button", { "aria-label": ariaLabel, onClick, title, type }, children),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  InputGroup: ({ placeholder }: { placeholder?: string }) => createElement("input", { placeholder }),
  Tag: ({ children }: { children?: ReactNode }) => createElement("span", null, children)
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

describe("PreviewSidebar", () => {
  it("switches node detail tabs instead of leaving columns and schedules inert", () => {
    const onOpenColumnProfile = vi.fn();
    renderPreviewSidebar({ onOpenColumnProfile });

    expect(buttonByText("About").className).toContain("active");

    act(() => {
      buttonByText("Columns").click();
    });

    expect(buttonByText("Columns").className).toContain("active");
    expect(container?.querySelector("input")?.getAttribute("placeholder")).toBe("Search 1 columns");

    act(() => {
      buttonByText("Part Number").click();
    });

    expect(onOpenColumnProfile).toHaveBeenCalledWith("part_number");

    act(() => {
      buttonByText("Schedules").click();
    });

    expect(buttonByText("Schedules").className).toContain("active");
    expect(container?.textContent).toContain("pipeline.preview.scheduleOutputRequired");
  });

  it("returns to the about tab when the active node changes", () => {
    const firstNode = syncNode("sync-one", "First sync");
    const secondNode = syncNode("sync-two", "Second sync");
    renderPreviewSidebar({ activeNode: firstNode, displayName: firstNode.label });

    act(() => {
      buttonByText("Schedules").click();
    });

    expect(buttonByText("Schedules").className).toContain("active");

    act(() => {
      root?.render(previewSidebarElement({ activeNode: secondNode, displayName: secondNode.label }));
    });

    expect(buttonByText("About").className).toContain("active");
    expect(container?.textContent).toContain("Second sync");
  });
});

function renderPreviewSidebar({
  activeNode = syncNode("sync-one", "Windchill sync"),
  displayName = activeNode.label,
  onOpenColumnProfile = vi.fn()
}: {
  activeNode?: PipelineNode;
  displayName?: string;
  onOpenColumnProfile?: (columnKey: string) => void;
} = {}) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(previewSidebarElement({ activeNode, displayName, onOpenColumnProfile }));
  });
}

function previewSidebarElement({
  activeNode,
  displayName,
  onOpenColumnProfile = vi.fn()
}: {
  activeNode: PipelineNode;
  displayName: string;
  onOpenColumnProfile?: (columnKey: string) => void;
}) {
  return (
    <PreviewSidebar
      activeNode={activeNode}
      batchInferenceStep={null}
      displayName={displayName}
      i18n={testI18n()}
      isBatchInferencePreview={false}
      isTrainedModelDownstreamPreview={false}
      location="/Pipeline"
      profileColumnKey={null}
      scheduleCount={0}
      showColumnSidebar={false}
      tableColumns={[{ key: "part_number", label: "Part Number", type: "String" }]}
      unstructuredPreview={null}
      onOpenColumnProfile={onOpenColumnProfile}
      onManageSchedules={vi.fn()}
    />
  );
}

function buttonByText(text: string): HTMLButtonElement {
  const button = Array.from(container?.querySelectorAll("button") ?? [])
    .find((candidate) => candidate.textContent?.trim() === text);
  expect(button).toBeInstanceOf(HTMLButtonElement);
  return button as HTMLButtonElement;
}

function syncNode(id: string, label: string): PipelineNode {
  return {
    id,
    kind: "sync",
    label,
    payload: {
      mode: "manual",
      schedule: "manual",
      status: "ready"
    } as PipelineNode["payload"],
    status: "ready",
    syncId: id
  } as PipelineNode;
}

function testI18n(): I18nApi {
  const labels: Record<string, string> = {
    "pipeline.notRun": "Not run",
    "pipeline.preview.about": "About",
    "pipeline.preview.columns": "Columns",
    "pipeline.preview.created": "Created",
    "pipeline.preview.joinedDataset": "Joined dataset",
    "pipeline.preview.location": "Location",
    "pipeline.preview.outputDataset": "Output dataset",
    "pipeline.preview.rawDataset": "Raw dataset",
    "pipeline.preview.schedules": "Schedules",
    "pipeline.preview.type": "Type",
    "pipeline.preview.updated": "Updated",
    "pipeline.preview.updatedBy": "Runtime"
  };
  return {
    locale: "en-US",
    bool: (value?: boolean) => String(Boolean(value)),
    number: (value: number) => String(value),
    status: (value?: string | boolean) => String(value ?? ""),
    t: (key: string, params?: Record<string, unknown>) => {
      if (key === "pipeline.preview.searchColumnsCount") return `Search ${params?.count} columns`;
      return labels[key] ?? key;
    }
  };
}
