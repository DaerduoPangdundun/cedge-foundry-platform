// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import type { PipelineNode } from "../core/pipelineTypes";
import { PipelineOutputConfigPanel } from "./PipelineOutputConfigPanel";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    "aria-label": ariaLabel,
    children,
    disabled,
    icon,
    onClick,
    title
  }: {
    "aria-label"?: string;
    children?: ReactNode;
    disabled?: boolean;
    icon?: string;
    onClick?: () => void;
    title?: string;
  }) => createElement("button", {
    "aria-label": ariaLabel,
    "data-icon": icon,
    disabled,
    onClick,
    title,
    type: "button"
  }, children),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  InputGroup: ({ value }: { value: string }) => createElement("input", { value, readOnly: true })
}));

vi.mock("./PipelineDatasetOutputSettingsPanel", () => ({
  PipelineDatasetOutputSettingsPanel: () => createElement("div", { "data-testid": "dataset-settings" })
}));

vi.mock("./PipelineEventReplaySourcePanel", () => ({
  PipelineEventReplaySourcePanel: () => createElement("div", { "data-testid": "event-replay" })
}));

describe("PipelineOutputConfigPanel rendering", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = null;
    container = null;
  });

  it("opens Workflow Lineage with the configured object type id", () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    const onOpenWorkflowLineage = vi.fn();

    act(() => {
      root?.render(
        <PipelineOutputConfigPanel
          activeOutputNode={outputNode()}
          activeOutputPreview={null}
          activeOutputRecord={null}
          i18n={testI18n()}
          onApplyEventReplayLifecycle={vi.fn()}
          onBackToOutputs={vi.fn()}
          onOpenObjectType={vi.fn()}
          onOpenWorkflowLineage={onOpenWorkflowLineage}
          onOutputNameChange={vi.fn()}
          onOntologyOutputChange={vi.fn()}
          onRequestEventReplayApproval={vi.fn()}
          onReviewEventReplayGovernance={vi.fn()}
          onSettingsChange={vi.fn()}
        />
      );
    });

    const button = container.querySelector("button[aria-label='Open in Workflow Lineage']") as HTMLButtonElement | null;
    expect(button?.dataset.icon).toBe("layout-hierarchy");
    act(() => button?.click());
    expect(onOpenWorkflowLineage).toHaveBeenCalledWith("PortCall");
  });
});

function outputNode(): PipelineNode {
  return {
    id: "pipeline-output-1",
    kind: "output",
    label: "Port calls",
    subtitle: "Object type output",
    status: "ready",
    target: "project://pipeline-output-1",
    x: 0,
    y: 0,
    payload: {
      target: "Port calls",
      syncs: [],
      ontologyOutput: {
        objectTypeName: "Port call",
        objectTypeId: "PortCall"
      }
    },
    provenance: {
      confidence: "declared",
      sourceContract: "pipeline.output"
    }
  } as PipelineNode;
}

function testI18n(): I18nApi {
  const labels: Record<string, string> = {
    "pipeline.outputConfig.back": "Back to outputs",
    "pipeline.outputConfig.columnsMapped": "{mapped}/{total} columns mapped",
    "pipeline.outputConfig.createAfterBuild": "Output will be created after first build",
    "pipeline.outputConfig.openObjectType": "Open",
    "pipeline.outputConfig.searchColumns": "Search columns...",
    "workshop.menu.openInWorkflowLineage": "Open in Workflow Lineage"
  };
  return {
    locale: "en-US",
    number: (value: number) => String(value),
    status: (status: string) => status,
    t: (key: string, params?: Record<string, unknown>) => Object.entries(params ?? {}).reduce(
      (result, [name, value]) => result.replace(`{${name}}`, String(value)),
      labels[key] ?? key
    )
  } as I18nApi;
}
