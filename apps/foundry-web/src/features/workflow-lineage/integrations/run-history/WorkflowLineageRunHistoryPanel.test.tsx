// @vitest-environment happy-dom

import { act, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogicFunctionRunResponse } from "#shared/logic";
import type { WorkflowLineageRunHistoryResponse } from "#shared/workflow-lineage";
import { createI18n } from "../../../../i18n";
import { WorkflowLineageRunHistoryPanel } from "./WorkflowLineageRunHistoryPanel";

const mocks = vi.hoisted(() => ({
  loadRunHistory: vi.fn(),
  loadRunDetail: vi.fn()
}));

vi.mock("../../client/workflowLineageClient", () => ({
  loadWorkflowLineageLogicRunDetail: mocks.loadRunDetail,
  loadWorkflowLineageRunHistory: mocks.loadRunHistory
}));

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children, text, icon: _icon, minimal: _minimal, small: _small, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { text?: ReactNode; icon?: string; minimal?: boolean; small?: boolean }) => (
    <button type="button" {...props}>{children ?? text}</button>
  ),
  HTMLSelect: (props: SelectHTMLAttributes<HTMLSelectElement>) => <select {...props} />,
  Icon: ({ icon }: { icon: string }) => <i data-icon={icon} />,
  InputGroup: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageRunHistoryPanel", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mocks.loadRunHistory.mockReset();
    mocks.loadRunDetail.mockReset();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("loads selected Logic runs with governed filters and preserves unsupported dimensions", async () => {
    const response: WorkflowLineageRunHistoryResponse = {
      ok: true,
      kind: "workflow_lineage_run_history",
      generatedAt: "2026-08-02T00:00:00.000Z",
      runtimeId: "runtime-1",
      projectId: "project-a",
      filters: { functionId: "logic-one", status: "failure", limit: 100 },
      runs: [{
        runId: "run-one",
        functionId: "logic-one",
        functionVersion: "1.2.0",
        status: "failure",
        mode: "read_only",
        startedAt: "2026-08-01T10:00:00.000Z",
        completedAt: "2026-08-01T10:00:01.000Z",
        timestamp: "2026-08-01T10:00:01.000Z",
        durationMs: 1000,
        user: "operator",
        sourceExecutor: "logic",
        failureType: "rate_limit"
      }],
      total: 1,
      truncated: false,
      capabilities: {
        sourceContracts: ["logic.run_history"],
        supportedFilters: ["status", "timestamp", "user", "runtime", "version", "failureType", "sourceExecutor"],
        unsupportedFilters: ["caller"]
      },
      diagnostics: []
    };
    mocks.loadRunHistory.mockResolvedValue(response);
    await act(async () => {
      root.render(
        <WorkflowLineageRunHistoryPanel
          i18n={createI18n("en-US")}
          projectId="project-a"
          selectedNode={{
            id: "aip-logic-one",
            kind: "aip",
            label: "Quality Logic",
            subtitle: "v1.2.0",
            status: "ready",
            x: 0,
            y: 0,
            icon: "clean",
            branchState: "live",
            payload: { workflowLineageLogic: { functionId: "logic-one" } },
            provenance: { sourceContract: "logic.registry", confidence: "declared", diagnostics: [] }
          }}
        />
      );
      await Promise.resolve();
    });

    expect(mocks.loadRunHistory).toHaveBeenCalledWith(
      "project-a",
      { functionId: "logic-one", limit: 100 },
      expect.any(AbortSignal)
    );
    expect(container.textContent).toContain("Run history");
    expect(container.textContent).toContain("Quality Logic");
    expect(container.textContent).toContain("Failure");
    expect(container.textContent).toContain("Caller filtering is unavailable");
    expect(container.textContent).toContain("rate_limit");
  });

  it("sends status changes as AND-filter query state", async () => {
    mocks.loadRunHistory.mockResolvedValue({
      ok: true,
      kind: "workflow_lineage_run_history",
      generatedAt: "2026-08-02T00:00:00.000Z",
      runtimeId: "runtime-1",
      filters: {},
      runs: [],
      total: 0,
      truncated: false,
      capabilities: {
        sourceContracts: ["logic.run_history"],
        supportedFilters: ["status", "timestamp", "user", "runtime", "version", "failureType", "sourceExecutor"],
        unsupportedFilters: ["caller"]
      },
      diagnostics: []
    } satisfies WorkflowLineageRunHistoryResponse);
    await act(async () => {
      root.render(<WorkflowLineageRunHistoryPanel i18n={createI18n("en-US")} projectId="project-a" />);
      await Promise.resolve();
    });
    const status = container.querySelector<HTMLSelectElement>('[aria-label="Status"]');
    expect(status).not.toBeNull();
    await act(async () => {
      status!.value = "failure";
      status!.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
    });
    expect(mocks.loadRunHistory.mock.calls.at(-1)?.[1]).toMatchObject({ status: "failure", limit: 100 });
  });

  it("filters the governed source executor without dropping other query state", async () => {
    mocks.loadRunHistory.mockResolvedValue({
      ok: true,
      kind: "workflow_lineage_run_history",
      generatedAt: "2026-08-02T00:00:00.000Z",
      runtimeId: "runtime-1",
      filters: {},
      runs: [],
      total: 0,
      truncated: false,
      capabilities: {
        sourceContracts: ["logic.run_history"],
        supportedFilters: ["status", "timestamp", "user", "runtime", "version", "failureType", "sourceExecutor"],
        unsupportedFilters: ["caller"]
      },
      diagnostics: []
    } satisfies WorkflowLineageRunHistoryResponse);
    await act(async () => {
      root.render(<WorkflowLineageRunHistoryPanel i18n={createI18n("en-US")} projectId="project-a" />);
      await Promise.resolve();
    });
    const sourceExecutor = container.querySelector<HTMLSelectElement>('[aria-label="Source executor"]');
    expect(sourceExecutor).not.toBeNull();
    await act(async () => {
      sourceExecutor!.value = "logic";
      sourceExecutor!.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
    });
    expect(mocks.loadRunHistory.mock.calls.at(-1)?.[1]).toMatchObject({ sourceExecutor: "logic", limit: 100 });
  });

  it("opens governed Logic trace details for a selected execution", async () => {
    mocks.loadRunHistory.mockResolvedValue({
      ok: true,
      kind: "workflow_lineage_run_history",
      generatedAt: "2026-08-02T00:00:00.000Z",
      runtimeId: "runtime-1",
      filters: {},
      runs: [{
        runId: "run-one",
        functionId: "logic-one",
        status: "success",
        mode: "read_only",
        startedAt: "2026-08-01T10:00:00.000Z",
        completedAt: "2026-08-01T10:00:01.000Z",
        timestamp: "2026-08-01T10:00:01.000Z",
        durationMs: 1000,
        sourceExecutor: "logic"
      }],
      total: 1,
      truncated: false,
      capabilities: {
        sourceContracts: ["logic.run_history"],
        supportedFilters: ["status", "timestamp", "user", "runtime", "version", "failureType", "sourceExecutor"],
        unsupportedFilters: ["caller"]
      },
      diagnostics: []
    } satisfies WorkflowLineageRunHistoryResponse);
    const detail: LogicFunctionRunResponse = {
      ok: true,
      run: {
        runId: "run-one",
        functionId: "logic-one",
        projectId: "project-a",
        status: "completed",
        mode: "read_only",
        startedAt: "2026-08-01T10:00:00.000Z",
        completedAt: "2026-08-01T10:00:01.000Z",
        input: {},
        outputs: {},
        blocks: [],
        trace: [{
          id: "trace-one",
          kind: "run",
          label: "Logic completed",
          startedAt: "2026-08-01T10:00:00.000Z",
          completedAt: "2026-08-01T10:00:01.000Z",
          durationMs: 1000,
          detail: "Governed read-only execution"
        }],
        problems: [],
        proposalRequired: false,
        audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
      }
    };
    mocks.loadRunDetail.mockResolvedValue(detail);

    await act(async () => {
      root.render(<WorkflowLineageRunHistoryPanel i18n={createI18n("en-US")} projectId="project-a" />);
      await Promise.resolve();
      await Promise.resolve();
    });
    const detailsButton = container.querySelector<HTMLButtonElement>('[aria-label="View log details"]');
    expect(detailsButton).not.toBeNull();
    await act(async () => {
      detailsButton!.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mocks.loadRunDetail).toHaveBeenCalledWith("project-a", "run-one", expect.any(AbortSignal));
    expect(container.textContent).toContain("Execution details");
    expect(container.textContent).toContain("Logic completed");
    expect(container.textContent).toContain("Governed read-only execution");
  });
});
