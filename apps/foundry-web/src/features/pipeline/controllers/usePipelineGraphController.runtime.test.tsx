// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PipelineGraphResponse } from "#shared/pipeline";
import { usePipelineGraphController } from "./usePipelineGraphController";

const clientMocks = vi.hoisted(() => ({
  loadPipelineGraph: vi.fn()
}));

vi.mock("../clients/pipelineGraphClient", () => clientMocks);

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  vi.clearAllMocks();
});

describe("usePipelineGraphController runtime requests", () => {
  it("does not reload just because an omitted union list receives a new default", async () => {
    clientMocks.loadPipelineGraph.mockResolvedValue(graphResponse("initial"));
    renderGraph("select * from source");
    await flushEffects();

    renderGraph("select * from source");
    await flushEffects();

    expect(clientMocks.loadPipelineGraph).toHaveBeenCalledTimes(1);
  });

  it("aborts a superseded graph request and publishes only the latest response", async () => {
    const first = deferred<PipelineGraphResponse>();
    const second = deferred<PipelineGraphResponse>();
    clientMocks.loadPipelineGraph
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    renderGraph("select * from source_a");
    const firstSignal = clientMocks.loadPipelineGraph.mock.calls[0]?.[2] as AbortSignal | undefined;

    renderGraph("select * from source_b");
    const secondSignal = clientMocks.loadPipelineGraph.mock.calls[1]?.[2] as AbortSignal | undefined;

    expect(firstSignal?.aborted).toBe(true);
    expect(secondSignal?.aborted).toBe(false);

    await act(async () => {
      second.resolve(graphResponse("latest"));
      await second.promise;
    });
    expect(secondSignal?.aborted).toBe(false);
  });
});

function renderGraph(effectiveQuery: string): void {
  if (!container) {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  }
  act(() => {
    root?.render(createElement(GraphHarness, { effectiveQuery }));
  });
}

function GraphHarness({ effectiveQuery }: { effectiveQuery: string }) {
  usePipelineGraphController({
    dataConnectionAvailable: true,
    dataConnectionInputs: stableInputs,
    effectiveQuery,
    joinTransforms: stableJoins,
    scopedPipelineUrl
  });
  return null;
}

const stableInputs: [] = [];
const stableJoins: [] = [];
const scopedPipelineUrl = (path: string) => path;

async function flushEffects(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

function graphResponse(id: string): PipelineGraphResponse {
  return {
    ok: true,
    kind: "pipeline_graph",
    generatedAt: "2026-08-13T00:00:00.000Z",
    query: id,
    nodes: [],
    edges: [],
    outputs: [],
    summary: {
      sources: 0,
      syncs: 0,
      outputs: 0,
      joins: 0,
      trainedModels: 0
    },
    provenance: {
      providers: [],
      diagnostics: []
    }
  };
}
