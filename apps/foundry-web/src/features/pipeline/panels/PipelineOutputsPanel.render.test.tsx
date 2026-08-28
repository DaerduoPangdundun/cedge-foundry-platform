// @vitest-environment happy-dom
import { createElement, type ReactNode, useState } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import type { PipelineNode } from "../core/pipelineTypes";
import { PipelineOutputsPanel } from "./PipelineOutputsPanel";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    "aria-label": ariaLabel,
    children,
    disabled,
    onClick,
    title
  }: {
    "aria-label"?: string;
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
    title?: string;
  }) => createElement("button", { "aria-label": ariaLabel, disabled, onClick, title, type: "button" }, children),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  Intent: {
    DANGER: "danger",
    NONE: "none",
    PRIMARY: "primary",
    SUCCESS: "success",
    WARNING: "warning"
  },
  Tag: ({ children }: { children?: ReactNode }) => createElement("span", null, children)
}));

describe("PipelineOutputsPanel rendering", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  afterEach(() => {
    if (root) {
      act(() => root?.unmount());
    }
    container?.remove();
    root = null;
    container = null;
  });

  it("opens rail output tools as a real inspection panel instead of staging a tool action", () => {
    const onCollapsedChange = vi.fn();
    const onBackToOutputs = vi.fn();
    const onToolAction = vi.fn();

    renderPanel({ onBackToOutputs, onCollapsedChange, onToolAction });

    const relationshipsButton = container?.querySelector("button[aria-label='Relationships']") as HTMLButtonElement | null;

    act(() => {
      relationshipsButton?.click();
    });

    expect(onCollapsedChange).toHaveBeenCalledWith(false);
    expect(onToolAction).not.toHaveBeenCalled();
    expect(container?.querySelector(".pipeline-output-inspection-panel")).not.toBeNull();
    expect(container?.textContent).toContain("Relationships");
    expect(container?.textContent).toContain("Sync contracts");
    expect(container?.textContent).toContain("Windchill output");
    expect(container?.textContent).toContain("7 active mirror rows");

    const backButton = container?.querySelector(".pipeline-output-inspection-panel header button") as HTMLButtonElement | null;

    act(() => {
      backButton?.click();
    });

    expect(onBackToOutputs).toHaveBeenCalled();
    expect(container?.querySelector(".pipeline-output-inspection-panel")).toBeNull();
    expect(container?.textContent).toContain("Pipeline outputs");
  });

  it("does not show sync run controls for dataset-only pipelines", () => {
    renderPanel({
      initiallyCollapsed: false,
      outputNodes: [],
      selectedRunnableCount: 0,
      selectedSyncIds: [],
      onBackToOutputs: vi.fn(),
      onCollapsedChange: vi.fn(),
      onToolAction: vi.fn()
    });

    expect(container?.textContent).toContain("Sync contracts");
    expect(container?.textContent).toContain("None");
    expect(container?.textContent).not.toContain("Selected syncs");
    expect(container?.textContent).not.toContain("Run selected syncs");
  });

  function renderPanel({
    graphNodes = [outputNode(), transformNode()],
    initiallyCollapsed = true,
    onBackToOutputs,
    onCollapsedChange,
    onToolAction,
    outputNodes = [outputNode()],
    selectedRunnableCount = 1,
    selectedSyncIds = ["sync-1"]
  }: {
    graphNodes?: PipelineNode[];
    initiallyCollapsed?: boolean;
    onBackToOutputs: () => void;
    onCollapsedChange: (collapsed: boolean) => void;
    onToolAction: () => void;
    outputNodes?: PipelineNode[];
    selectedRunnableCount?: number;
    selectedSyncIds?: string[];
  }) {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    function Harness() {
      const [collapsed, setCollapsed] = useState(initiallyCollapsed);
      return (
        <PipelineOutputsPanel
          activeNode={null}
          activeOutputNode={null}
          activeOutputRecord={null}
          canAddOutput
          collapsed={collapsed}
          deployLoading={false}
          deployPanelSessionKey={0}
          deployStarting={false}
          deploymentRun={{ completedAt: null, elapsedMs: 0, startedAt: null }}
          deploymentRunningStage="building"
          deploymentStatus="idle"
          graphNodes={graphNodes}
          i18n={testI18n()}
          joinIds={["join-1"]}
          localOutputs={[]}
          localTransforms={[]}
          mode="outputs"
          parameters={[]}
          outputFolderLabel="Demo folder"
          outputFolderSelected
          outputNodes={outputNodes}
          running={false}
          scheduleLoading={false}
          scheduleMutating={false}
          schedules={[]}
          schedulePanelRequestKey={0}
          scheduleTargetOutputId={null}
          runStrategyLabel="1 snapshot"
          selectedRunnableCount={selectedRunnableCount}
          selectedSyncIds={selectedSyncIds}
          onBackToOutputs={onBackToOutputs}
          onApplyEventReplayLifecycle={vi.fn()}
          onCollapsedChange={(nextCollapsed) => {
            onCollapsedChange(nextCollapsed);
            setCollapsed(nextCollapsed);
          }}
          onDeploy={vi.fn()}
          onInspectOutput={vi.fn()}
          onOpenObjectType={() => true}
          onOutputNameChange={vi.fn()}
          onOntologyOutputChange={vi.fn()}
          onParametersChange={vi.fn()}
          onRequestEventReplayApproval={vi.fn()}
          onReviewEventReplayGovernance={vi.fn()}
          onRunPlan={vi.fn()}
          onScheduleMutate={vi.fn()}
          onSelectedSyncIdsChange={vi.fn()}
          onToolAction={onToolAction}
          onViewDeploymentHistory={vi.fn()}
        />
      );
    }

    act(() => {
      root?.render(<Harness />);
    });
  }
});

function outputNode(): PipelineNode {
  return {
    id: "output-1",
    kind: "output",
    label: "Windchill output",
    status: "ready",
    target: "platform://pipeline/output-1",
    x: 0,
    y: 0,
    payload: {
      target: "platform://pipeline/output-1",
      activeRowCount: 7,
      syncs: [{ id: "sync-1", sourceId: "source-1" }]
    },
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    }
  } as PipelineNode;
}

function transformNode(): PipelineNode {
  return {
    id: "transform-1",
    kind: "source",
    label: "Clean rows",
    status: "ready",
    payload: {},
    localTransform: {
      sourceNodeId: "source-1",
      steps: [{ id: "trim", kind: "trimWhitespace", columnKey: "Name" }]
    },
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    }
  } as PipelineNode;
}

function testI18n(): I18nApi {
  const labels: Record<string, string> = {
    "pipeline.action.inspectOutput": "Inspect output",
    "pipeline.output.auto": "Auto",
    "pipeline.output.collapse": "Collapse outputs panel",
    "pipeline.output.emptyDescription": "No outputs",
    "pipeline.output.expand": "Expand outputs panel",
    "pipeline.output.folder": "Output folder",
    "pipeline.output.inspection.currentSettings": "Current settings",
    "pipeline.output.inspection.description": "Review the current output graph state for Relationships.",
    "pipeline.output.inspection.joins": "Joins",
    "pipeline.output.inspection.outputPreview": "Output preview",
    "pipeline.output.inspection.outputs": "Outputs",
    "pipeline.output.inspection.readyOutputs": "Ready outputs",
    "pipeline.output.inspection.syncContracts": "Sync contracts",
    "pipeline.output.inspection.transforms": "Transforms",
    "pipeline.output.noSyncContracts": "None",
    "pipeline.output.noOntology": "No ontology selected",
    "pipeline.output.railAria": "Pipeline output tools",
    "pipeline.output.rail.checks": "Checks",
    "pipeline.output.rail.downloads": "Downloads",
    "pipeline.output.rail.files": "Files",
    "pipeline.output.rail.relationships": "Relationships",
    "pipeline.output.rail.schedules": "Schedules",
    "pipeline.output.rail.search": "Search",
    "pipeline.output.rail.settings": "Output settings",
    "pipeline.output.rail.transforms": "Build tools",
    "pipeline.output.runSelectedSyncs": "Run selected syncs",
    "pipeline.output.runStrategy": "Run strategy",
    "pipeline.output.runtimeOntology": "Runtime Ontology",
    "pipeline.output.selectedSyncs": "Selected syncs",
    "pipeline.output.settings": "Output settings",
    "pipeline.output.syncContracts": "Sync contracts",
    "pipeline.output.targetOntology": "Target ontology",
    "pipeline.output.title": "Pipeline outputs",
    "pipeline.activeMirrorRowsCount": "{count} active mirror rows",
    "pipeline.columnsCount": "{count} columns",
    "pipeline.syncContractsCount": "{count} sync contracts"
  };

  return {
    locale: "en-US",
    number: (value: number) => String(value),
    status: (status: string) => status,
    t: (key: string, params?: Record<string, unknown>) => {
      const label = labels[key] ?? key;
      return Object.entries(params ?? {}).reduce(
        (result, [name, value]) => result.replace(`{${name}}`, String(value)),
        label
      );
    }
  } as I18nApi;
}
