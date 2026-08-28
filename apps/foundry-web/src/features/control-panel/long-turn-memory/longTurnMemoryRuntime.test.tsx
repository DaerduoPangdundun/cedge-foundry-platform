// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TUTORIAL_SAMPLE_DATASET_ID,
  TUTORIAL_SAMPLE_SEARCH,
  useLongTurnMemoryRuntime
} from "./longTurnMemoryRuntime";
import {
  getLongTurnMemoryMetrics,
  listLongTurnMemory,
  listLongTurnMemoryJobs,
  searchLongTurnMemory
} from "./client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("./client", () => ({
  drainLongTurnMemoryJobs: vi.fn(),
  getLongTurnMemoryMetrics: vi.fn(),
  listLongTurnMemory: vi.fn(),
  listLongTurnMemoryJobs: vi.fn(),
  replayLongTurnMemoryJob: vi.fn(),
  searchLongTurnMemory: vi.fn(),
  startLongTurnMemoryJob: vi.fn()
}));

const labels = {
  loadFailed: "Load failed",
  searchFailed: "Search failed",
  jobCreateFailed: "Job create failed",
  drainFailed: "Drain failed",
  replayFailed: "Replay failed"
};

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

beforeEach(() => {
  vi.mocked(listLongTurnMemory).mockResolvedValue({
    generatedAt: "2026-06-18T00:00:00.000Z",
    datasets: [{
      datasetId: TUTORIAL_SAMPLE_DATASET_ID,
      documents: 1,
      chunks: 2,
      embedded: 2,
      updatedAt: "2026-06-18T00:00:00.000Z"
    }]
  } as Awaited<ReturnType<typeof listLongTurnMemory>>);
  vi.mocked(listLongTurnMemoryJobs).mockResolvedValue({
    ok: true,
    generatedAt: "2026-06-18T00:00:00.000Z",
    jobs: []
  } as Awaited<ReturnType<typeof listLongTurnMemoryJobs>>);
  vi.mocked(getLongTurnMemoryMetrics).mockResolvedValue({
    queued: 0,
    running: 0,
    completed: 0,
    failed: 0,
    chunks: 2,
    embedded: 2
  } as Awaited<ReturnType<typeof getLongTurnMemoryMetrics>>);
  vi.mocked(searchLongTurnMemory).mockResolvedValue({
    retrieval: "keyword",
    results: [{
      memoryId: "memory-1",
      datasetId: TUTORIAL_SAMPLE_DATASET_ID,
      documentId: "doc-1",
      chunkId: "doc-1#0",
      chunkIndex: 0,
      title: "Tutorial frame group",
      documentTitle: "Tutorial frame group",
      text: "Frame evidence for the long-turn memory workflow.",
      tags: ["long-turn-memory"],
      updatedAt: "2026-06-18T00:00:00.000Z",
      score: 0.91
    }]
  } as Awaited<ReturnType<typeof searchLongTurnMemory>>);
});

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.clearAllMocks();
});

describe("useLongTurnMemoryRuntime", () => {
  it("loads scoped memory state and auto-searches the tutorial dataset", async () => {
    type Runtime = ReturnType<typeof useLongTurnMemoryRuntime>;
    let runtime: Runtime | undefined;
    function Harness() {
      runtime = useLongTurnMemoryRuntime(labels, "project-one");
      return null;
    }

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    await act(async () => {
      root.render(<Harness />);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(listLongTurnMemory).toHaveBeenCalledWith({
      projectId: "project-one",
      indexId: "platform_long_turn_memory"
    });
    expect(searchLongTurnMemory).toHaveBeenCalledWith(
      {
        projectId: "project-one",
        indexId: "platform_long_turn_memory"
      },
      TUTORIAL_SAMPLE_SEARCH,
      TUTORIAL_SAMPLE_DATASET_ID,
      8
    );
    const current = runtime as Runtime;
    expect(current.selectedDatasetId).toBe(TUTORIAL_SAMPLE_DATASET_ID);
    expect(current.searchResponse?.results[0]?.title).toBe("Tutorial frame group");
  });

  it("does not load memory state without an explicit project", async () => {
    type Runtime = ReturnType<typeof useLongTurnMemoryRuntime>;
    let runtime: Runtime | undefined;
    function Harness() {
      runtime = useLongTurnMemoryRuntime(labels, null);
      return null;
    }

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    await act(async () => {
      root.render(<Harness />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(listLongTurnMemory).not.toHaveBeenCalled();
    expect(searchLongTurnMemory).not.toHaveBeenCalled();
    const current = runtime as Runtime;
    expect(current.scopeReady).toBe(false);
    expect(current.scope.projectId).toBe("");
  });
});
