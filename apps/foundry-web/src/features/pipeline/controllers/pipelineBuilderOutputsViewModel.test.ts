import { describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import type { PipelineNode } from "../core/pipelineTypes";
import { buildPipelineBuilderOutputsProps } from "./pipelineBuilderOutputsViewModel";
import type { PipelineBuilderRuntimeViewModelArgs } from "./pipelineBuilderRuntimeViewModelTypes";

describe("pipelineBuilderOutputsViewModel", () => {
  it("passes output job group execution scope when running from the job group panel", () => {
    const runSelectedSyncs = vi.fn();
    const props = buildPipelineBuilderOutputsProps({
      activeOutputNode: outputNode("output:containers"),
      activeSyncId: null,
      i18n: testI18n(),
      outputsPanelMode: "jobGroup",
      runSelectedSyncs,
      runnableSyncIds: ["sync-containers"],
      selectedSyncIds: ["sync-containers"],
      syncReadModes: { "sync-containers": "incremental" }
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    expect(props.runStrategyLabel).toBe("1 incremental");
    props.onRunPlan();

    expect(runSelectedSyncs).toHaveBeenCalledWith(null, {
      kind: "pipeline_job_group",
      jobGroupId: "output:containers:default",
      jobGroupName: "Independent job",
      outputId: "output:containers",
      outputName: "Containers output",
      outputIds: ["output:containers"],
      outputNames: ["Containers output"],
      syncIds: ["sync-containers"]
    });
  });

  it("navigates to the history tab from the deployment panel", () => {
    const setOutputsCollapsed = vi.fn();
    const setOutputsPanelMode = vi.fn();
    const setTab = vi.fn();
    const props = buildPipelineBuilderOutputsProps({
      activeOutputNode: outputNode("output:containers"),
      activeSyncId: null,
      i18n: testI18n(),
      outputsPanelMode: "deploy",
      runSelectedSyncs: vi.fn(),
      runnableSyncIds: ["sync-containers"],
      selectedSyncIds: ["sync-containers"],
      setOutputsCollapsed,
      setOutputsPanelMode,
      setTab,
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props.onViewDeploymentHistory();

    expect(setTab).toHaveBeenCalledWith("history");
    expect(setOutputsPanelMode).toHaveBeenCalledWith("outputs");
    expect(setOutputsCollapsed).toHaveBeenCalledWith(true);
  });

  it("clears mode-specific notices when returning to the outputs list", () => {
    const setNotice = vi.fn();
    const setOutputsPanelMode = vi.fn();
    const props = buildPipelineBuilderOutputsProps({
      activeOutputNode: null,
      activeSyncId: null,
      i18n: testI18n(),
      outputsPanelMode: "parameters",
      runSelectedSyncs: vi.fn(),
      runnableSyncIds: [],
      selectedSyncIds: [],
      setNotice,
      setOutputsPanelMode,
      syncReadModes: {}
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props.onBackToOutputs();

    expect(setOutputsPanelMode).toHaveBeenCalledWith("outputs");
    expect(setNotice).toHaveBeenCalledWith(null);
  });

});

function outputNode(id: string): PipelineNode {
  return {
    id,
    kind: "output",
    label: "Containers output",
    subtitle: "1 sync contract",
    status: "ready",
    target: "platform://data-connection/windchill/containers",
    x: 0,
    y: 0,
    payload: {
      target: "platform://data-connection/windchill/containers",
      syncs: [{ id: "sync-containers", sourceId: "source-windchill-wrs-core" }]
    },
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    }
  } as PipelineNode;
}

function transformNode(id: string): PipelineNode {
  return {
    id,
    kind: "source",
    label: "Clean parts",
    subtitle: "Transform",
    status: "ready",
    target: "platform://pipeline/transform-clean",
    x: 0,
    y: 0,
    localTransform: {
      sourceNodeId: "source",
      steps: [{ id: "trim", kind: "trimWhitespace", columnKey: "Name" }]
    },
    payload: { kind: "transform" },
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    }
  } as PipelineNode;
}

function testI18n(): I18nApi {
  return {
    number: (value: number) => String(value),
    t: (key: string, params?: Record<string, unknown>) => {
      if (key === "pipeline.outputJobGroup.defaultGroup") return "Default group";
      if (key === "pipeline.outputJobGroup.independent") return "Independent job";
      if (key === "pipeline.output.runStrategy.incremental") return `${params?.count} incremental`;
      if (key === "pipeline.output.runStrategy.snapshot") return `${params?.count} snapshot`;
      return key;
    }
  } as I18nApi;
}
