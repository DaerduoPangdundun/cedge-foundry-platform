import { describe, expect, it, vi } from "vitest";
import { buildPipelineBuilderProjectBarProps } from "./pipelineBuilderProjectViewModel";
import type { PipelineBuilderRuntimeViewModelArgs } from "./pipelineBuilderRuntimeViewModelTypes";

describe("pipelineBuilderProjectViewModel", () => {
  it("opens history in a reading layout from the project tabs", () => {
    const setOutputsCollapsed = vi.fn();
    const setOutputsPanelMode = vi.fn();
    const setTab = vi.fn();
    const props = buildPipelineBuilderProjectBarProps({
      deployStarting: false,
      i18n: testI18n(),
      localDeploymentStatus: "idle",
      openDeployPanel: vi.fn(),
      projectPathSegments: ["Demo pipeline"],
      runtimeLabel: "Runtime",
      saveButtonState: { icon: "tick", label: "Saved", loading: false },
      savePipelineWorkspace: vi.fn(),
      setOutputsCollapsed,
      setOutputsPanelMode,
      setTab,
      syncCount: 8,
      tab: "graph",
      versionControl: testVersionControl()
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props.onTabChange("history");

    expect(setTab).toHaveBeenCalledWith("history");
    expect(setOutputsPanelMode).toHaveBeenCalledWith("outputs");
    expect(setOutputsCollapsed).toHaveBeenCalledWith(true);
  });

  it("keeps output panel state unchanged when returning to the graph tab", () => {
    const setOutputsCollapsed = vi.fn();
    const setOutputsPanelMode = vi.fn();
    const setTab = vi.fn();
    const props = buildPipelineBuilderProjectBarProps({
      deployStarting: false,
      i18n: testI18n(),
      localDeploymentStatus: "idle",
      openDeployPanel: vi.fn(),
      projectPathSegments: ["Demo pipeline"],
      runtimeLabel: "Runtime",
      saveButtonState: { icon: "tick", label: "Saved", loading: false },
      savePipelineWorkspace: vi.fn(),
      setOutputsCollapsed,
      setOutputsPanelMode,
      setTab,
      syncCount: 8,
      tab: "history",
      versionControl: testVersionControl()
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props.onTabChange("graph");

    expect(setTab).toHaveBeenCalledWith("graph");
    expect(setOutputsPanelMode).not.toHaveBeenCalled();
    expect(setOutputsCollapsed).not.toHaveBeenCalled();
  });
});

function testI18n() {
  return {
    number: (value: number) => String(value),
    t: (key: string) => key
  };
}

function testVersionControl() {
  return {
    activeBranchName: "main",
    approvalRequired: false,
    approveProposal: vi.fn(),
    archiveBranch: vi.fn(),
    branches: [],
    fallbackBranches: [],
    closeProposal: vi.fn(),
    createBranch: vi.fn(),
    createProposal: vi.fn(),
    loading: false,
    mergeProposal: vi.fn(),
    mutating: false,
    proposals: [],
    proposalTemplate: "",
    revisions: [],
    restoreBranch: vi.fn(),
    revokeProposalApproval: vi.fn(),
    saveCurrentBranch: vi.fn(),
    setGovernanceSettings: vi.fn(),
    switchBranch: vi.fn()
  };
}
