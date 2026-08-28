// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import { PipelineDeployPanel } from "./PipelineDeployPanel";
import type { PipelineLocalDeploymentStatus, PipelineNode } from "../core/pipelineTypes";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    "aria-label": ariaLabel,
    children,
    disabled,
    onClick
  }: {
    "aria-label"?: string;
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
  }) => createElement("button", { "aria-label": ariaLabel, disabled, onClick, type: "button" }, children),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  Spinner: () => createElement("span", { "data-testid": "spinner" }),
  Tag: ({ children }: { children?: ReactNode }) => createElement("span", null, children)
}));

describe("PipelineDeployPanel rendering", () => {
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

  it("announces the running deployment panel as status feedback", () => {
    renderDeployPanel({ deploymentStatus: "running" });

    const runningPanel = container?.querySelector(".pipeline-outputs-panel.deploy-panel.running");

    expect(runningPanel?.getAttribute("role")).toBe("status");
    expect(runningPanel?.getAttribute("aria-live")).toBe("polite");
    expect(runningPanel?.textContent).toContain("pipeline.deployPanel.runningTaskOf");
  });

  it("renders an accessible bounded-width resize separator", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1_280 });
    window.localStorage.clear();
    renderDeployPanel({ deploymentStatus: "idle" });

    const panel = container?.querySelector(".pipeline-outputs-panel.deploy-panel") as HTMLElement | null;
    const separator = container?.querySelector(".pipeline-deploy-resize-handle");

    expect(panel?.style.width).toBe("440px");
    expect(separator?.getAttribute("role")).toBe("separator");
    expect(separator?.getAttribute("aria-orientation")).toBe("vertical");
    expect(separator?.getAttribute("tabindex")).toBe("0");
  });

  it("renders deployment workflow navigation as tabs", () => {
    renderDeployPanel({ deploymentStatus: "idle" });

    const tablist = container?.querySelector(".pipeline-deploy-tabs");
    const tabs = Array.from(container?.querySelectorAll("[role='tab']") ?? []);
    const selectedTab = tabs.find((tab) => tab.getAttribute("aria-selected") === "true");
    const tabpanel = container?.querySelector("[role='tabpanel']");

    expect(tablist?.getAttribute("role")).toBe("tablist");
    expect(tabs).toHaveLength(4);
    expect(selectedTab?.id).toBe("pipeline-deploy-tab-settings");
    expect(selectedTab?.getAttribute("aria-controls")).toBe("pipeline-deploy-panel-settings");
    expect(tabpanel?.id).toBe("pipeline-deploy-panel-settings");
    expect(tabpanel?.getAttribute("aria-labelledby")).toBe("pipeline-deploy-tab-settings");
  });

  it("shows a clear empty state for a clean deployment error tab", () => {
    renderDeployPanel({ deploymentStatus: "idle" });

    const errorsTab = Array.from(container?.querySelectorAll("[role='tab']") ?? [])
      .find((tab) => tab.id === "pipeline-deploy-tab-errors") as HTMLButtonElement | undefined;

    act(() => {
      errorsTab?.click();
    });

    const tabpanel = container?.querySelector("[role='tabpanel']");
    const emptyState = container?.querySelector(".pipeline-deploy-empty-state");

    expect(tabpanel?.id).toBe("pipeline-deploy-panel-errors");
    expect(emptyState?.getAttribute("role")).toBe("status");
    expect(emptyState?.textContent).toContain("pipeline.deployPanel.errorsEmptyTitle");
    expect(emptyState?.textContent).toContain("pipeline.deployPanel.errorsEmptyDescription");
  });

  it("shows persisted expectation evidence in the build report", () => {
    renderDeployPanel({
      deploymentArtifacts: [expectationArtifact()],
      deploymentStatus: "succeeded"
    });

    const buildReportTab = container?.querySelector(
      "#pipeline-deploy-tab-buildReport"
    ) as HTMLButtonElement | null;
    act(() => {
      buildReportTab?.click();
    });

    expect(container?.textContent).toContain("pipeline.deployPanel.expectationsPassed");
    expect(container?.textContent).toContain("pipeline.deployPanel.expectation.rowCountMaximum");
    expect(container?.textContent).toContain("pipeline.deployPanel.expectation.primaryKey");
    expect(container?.textContent).toContain("_source_primary_key");
    expect(container?.textContent).toContain("pipeline.deployPanel.expectationRowsChecked");
  });

  it("shows external Virtual Table snapshot evidence in the build report", () => {
    renderDeployPanel({
      deploymentArtifacts: [virtualTableArtifact()],
      deploymentStatus: "succeeded"
    });

    const buildReportTab = container?.querySelector(
      "#pipeline-deploy-tab-buildReport"
    ) as HTMLButtonElement | null;
    act(() => {
      buildReportTab?.click();
    });

    expect(container?.textContent).toContain("pipeline.deployPanel.externalPublications");
    expect(container?.textContent).toContain("pipeline.deployPanel.externalSnapshot");
    expect(container?.textContent).toContain("SNAPSHOT");
    expect(container?.textContent).toContain("s3://exports/governed/orders/part-00000.parquet");
  });

  it("counts and displays the current deployment failure", () => {
    renderDeployPanel({
      deploymentError: "connector unavailable",
      deploymentStatus: "dirty"
    });

    const errorsTab = container?.querySelector(
      "#pipeline-deploy-tab-errors"
    ) as HTMLButtonElement | null;
    expect(errorsTab?.textContent).toContain("1");
    act(() => {
      errorsTab?.click();
    });
    expect(container?.querySelector("[role='alert']")?.textContent)
      .toContain("connector unavailable");
  });

  it("does not show a previous success state when there are no deployable outputs", () => {
    renderDeployPanel({
      deploymentRun: { completedAt: null, elapsedMs: 0, startedAt: null },
      deploymentStatus: "succeeded",
      outputNodes: []
    });

    const deployButton = Array.from(container?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent?.includes("pipeline.deployPanel.deployPipeline"));

    expect(container?.textContent).toContain("pipeline.deployPanel.none");
    expect(container?.textContent).not.toContain("pipeline.deployPanel.succeeded");
    expect(container?.textContent).toContain("pipeline.deployPanel.noOutputsTitle");
    expect(container?.textContent).toContain("pipeline.deployPanel.noOutputsDescription");
    expect(deployButton).toBeInstanceOf(HTMLButtonElement);
    expect((deployButton as HTMLButtonElement | undefined)?.disabled).toBe(true);
  });

  function renderDeployPanel({
    deploymentArtifacts,
    deploymentError,
    deploymentRun = { completedAt: null, elapsedMs: 1200, startedAt: "2026-06-30T00:00:00.000Z" },
    deploymentStatus,
    outputNodes = [outputNode("output-1", "sync-1")]
  }: {
    deploymentArtifacts?: PipelineDeploymentArtifact[];
    deploymentError?: string;
    deploymentRun?: {
      completedAt: string | null;
      elapsedMs: number;
      startedAt: string | null;
    };
    deploymentStatus: PipelineLocalDeploymentStatus;
    outputNodes?: PipelineNode[];
  }) {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        <PipelineDeployPanel
          activeOutputNode={null}
          deployLoading={false}
          deployPanelSessionKey={0}
          deployStarting={false}
          deploymentArtifacts={deploymentArtifacts}
          deploymentError={deploymentError}
          deploymentRun={deploymentRun}
          deploymentRunningStage="building"
          deploymentStatus={deploymentStatus}
          i18n={testI18n()}
          joinIds={[]}
          joinNodes={[]}
          outputNodes={outputNodes}
          selectedSyncIds={["sync-1"]}
          onDeploy={vi.fn()}
          onSelectedSyncIdsChange={vi.fn()}
          onViewDeploymentHistory={vi.fn()}
        />
      );
    });
  }
});

function expectationArtifact(): PipelineDeploymentArtifact {
  return {
    targetId: "output-1",
    nodeKind: "output",
    datasetName: "Parts",
    materializedAt: "2026-07-31T06:34:35.656Z",
    rowCount: 85,
    columns: [],
    rows: [],
    outputContract: {
      configuredColumnCount: 0,
      droppedColumnCount: 0,
      schemaMode: "inherit",
      writeMode: "default",
      expectationDefinitions: [
        { id: "maximum", kind: "rowCountMaximum", threshold: 85 },
        { id: "primary-key", kind: "primaryKey", columnKeys: ["_source_primary_key"] }
      ],
      expectations: [
        {
          id: "maximum",
          kind: "rowCountMaximum",
          status: "passed",
          observedValue: 85,
          checkedRowCount: 85
        },
        {
          id: "primary-key",
          kind: "primaryKey",
          status: "passed",
          observedValue: 0,
          checkedRowCount: 85,
          columnKeys: ["_source_primary_key"]
        }
      ]
    },
    provenance: {
      provider: "windchill",
      sourceIds: ["source"],
      syncIds: ["sync-1"],
      security: { markings: [] },
      diagnostics: []
    }
  };
}

function virtualTableArtifact(): PipelineDeploymentArtifact {
  return {
    targetId: "local-output:orders",
    nodeKind: "localOutput",
    datasetName: "External orders",
    materializedAt: "2026-07-31T06:34:35.656Z",
    rowCount: 1,
    columns: [],
    rows: [],
    virtualTableOutput: {
      virtualTableId: "external-orders",
      title: "External orders",
      sourceId: "amazon-s3",
      locator: { kind: "object_storage", path: "orders", format: "parquet" }
    },
    virtualTablePublication: {
      virtualTableId: "external-orders",
      sourceOutputId: "local-output:orders",
      sourceId: "amazon-s3",
      status: "built",
      transactionType: "SNAPSHOT",
      contractDigest: "digest",
      externalLocation: "s3://exports/governed/orders/part-00000.parquet",
      builtAt: "2026-07-31T06:34:35.656Z"
    },
    provenance: {
      provider: "pipeline",
      sourceIds: ["amazon-s3"],
      syncIds: [],
      security: { markings: [] },
      diagnostics: []
    }
  };
}

function outputNode(id: string, syncId: string): PipelineNode {
  return {
    id,
    kind: "output",
    label: "Output",
    subtitle: "1 sync contract",
    status: "ready",
    target: `platform://pipeline/${id}`,
    x: 0,
    y: 0,
    payload: {
      target: `platform://pipeline/${id}`,
      syncs: [{ id: syncId, sourceId: "source" }]
    },
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    }
  } as PipelineNode;
}

function testI18n(): I18nApi {
  return {
    locale: "en-US",
    number: (value: number) => String(value),
    t: (key: string, params?: Record<string, unknown>) =>
      `${key}${params ? `:${Object.values(params).join(",")}` : ""}`
  } as I18nApi;
}
