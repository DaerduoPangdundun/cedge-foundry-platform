// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import type {
  PipelineLocalFilePreview,
  PipelineNode
} from "../core/pipelineTypes";
import { PipelineActiveNodeOverlay } from "./PipelineActiveNodeOverlay";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon })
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

describe("PipelineActiveNodeOverlay", () => {
  it("disables visible node-menu actions that are not connected to a runnable contract", () => {
    renderOverlay();

    expect(buttonByText("Transform").disabled).toBe(false);
    expect(buttonByText("Split").disabled).toBe(false);
    expect(buttonByText("Join").disabled).toBe(false);
    expect(buttonByText("Explain").disabled).toBe(false);
    expect(buttonByText("Trained model").disabled).toBe(false);
    expect(buttonByText("Add output").disabled).toBe(false);

    expect(buttonByText("Union").disabled).toBe(false);
    expect(buttonByText("Use LLM").disabled).toBe(true);
    expect(buttonByText("Generate").disabled).toBe(true);
  });

  it("disables add output when the selected node is already an output", () => {
    renderOverlay(outputNode());

    expect(buttonByText("Add output").disabled).toBe(true);
  });

  it("exposes the complete selected node name outside the compact node card", () => {
    const activeNode = outputNode();
    activeNode.label = "sg_oceansx_arrived_port_calls_official";

    renderOverlay(activeNode);

    const label = container?.querySelector(".pipeline-active-node-label");
    expect(label?.textContent).toBe(activeNode.label);
    expect(label?.getAttribute("title")).toBe(activeNode.label);
  });
});

function renderOverlay(activeNode = syncNode()) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <PipelineActiveNodeOverlay
        actionMenuOpen
        activeNode={activeNode}
        activeNodePreviewUnavailable={false}
        activeOverlayStyles={{ edit: {}, label: {}, menu: {} }}
        analyzeLocalOutputInContour={vi.fn()}
        handleToolAction={vi.fn()}
        i18n={testI18n()}
        localDeploymentStatus="idle"
        localOutputs={[]}
        openExistingJoinConfig={vi.fn(() => false)}
        pipelineCoachVisible={false}
        setActionMenuOpen={vi.fn()}
        onPreviewCollapsedChange={vi.fn()}
        onPreviewTabChange={vi.fn()}
      />
    );
  });
}

function buttonByText(text: string): HTMLButtonElement {
  const button = Array.from(container?.querySelectorAll("button") ?? [])
    .find((candidate) => candidate.textContent === text);
  expect(button).toBeInstanceOf(HTMLButtonElement);
  return button as HTMLButtonElement;
}

function syncNode(): PipelineNode {
  return {
    id: "sync:sync-parts",
    kind: "sync",
    label: "Windchill parts and BOM",
    localPreview: tabularPreview(),
    payload: {},
    status: "ready",
    syncId: "sync-parts"
  } as unknown as PipelineNode;
}

function outputNode(): PipelineNode {
  return {
    id: "output:parts",
    kind: "output",
    label: "Parts output",
    localPreview: tabularPreview(),
    payload: {},
    status: "ready"
  } as unknown as PipelineNode;
}

function tabularPreview(): PipelineLocalFilePreview {
  return {
    columns: [{ key: "object_id", label: "Object ID", type: "CHAR" }],
    datasetName: "parts",
    fileName: "parts.csv",
    kind: "tabular",
    rowCount: 1,
    rows: [["OR:wt.part.WTPart:1"]],
    sizeBytes: 128
  };
}

function testI18n(): I18nApi {
  const labels: Record<string, string> = {
    "common.edit": "Edit",
    "files.context.analyzeInContour": "Analyze in Contour",
    "pipeline.action.addOutput": "Add output",
    "pipeline.action.explain": "Explain",
    "pipeline.action.generate": "Generate",
    "pipeline.action.join": "Join",
    "pipeline.action.split": "Split",
    "pipeline.action.trainedModel": "Trained model",
    "pipeline.action.transform": "Transform",
    "pipeline.action.union": "Union",
    "pipeline.action.useLlm": "Use LLM",
    "pipeline.preview.tab.preview": "Preview",
    "pipeline.snapshot": "Snapshot"
  };
  return {
    locale: "en-US",
    t: (key: string) => labels[key] ?? key
  } as I18nApi;
}
