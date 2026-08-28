// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PipelinePreviewResponse } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { PipelineNode } from "../core/pipelineTypes";
import {
  usePipelinePreviewController,
  type PipelinePreviewController
} from "./usePipelinePreviewController";

const clientMocks = vi.hoisted(() => ({
  loadPipelineJoinPreview: vi.fn(),
  loadPipelinePreview: vi.fn()
}));

vi.mock("../clients/pipelineGraphClient", () => clientMocks);

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const samplingStrategies = {};
const syncReadModes = {};
const activeNode = syncNode();
const graphJoinDraftForConfig = vi.fn();
const scopedPipelineUrl = (path: string) => path;
const setJoinConfig = vi.fn();
const i18n = {
  locale: "en-US",
  bool: (value?: boolean) => String(Boolean(value)),
  number: (value: number) => String(value),
  status: (value?: string | boolean) => String(value ?? ""),
  t: (key: string) => key
} satisfies I18nApi;

let container: HTMLDivElement | null = null;
let root: Root | null = null;
let controller: PipelinePreviewController | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  controller = null;
  vi.clearAllMocks();
});

beforeEach(() => {
  window.localStorage.clear();
});

describe("usePipelinePreviewController runtime state", () => {
  it("reports loading until the active node preview resolves", async () => {
    const request = deferred<PipelinePreviewResponse>();
    clientMocks.loadPipelinePreview.mockReturnValueOnce(request.promise);
    renderController();

    expect(controller?.pipelinePreviewLoading).toBe(true);
    expect(controller?.pipelinePreview).toBeNull();
    expect(controller?.pipelinePreviewError).toBeNull();

    await act(async () => {
      request.resolve(preview());
      await request.promise;
    });

    expect(controller?.pipelinePreviewLoading).toBe(false);
    expect(controller?.pipelinePreview?.datasetName).toBe("windchill_parts");
    expect(controller?.pipelinePreviewError).toBeNull();
  });

  it("aborts the active preview transport when the controller unmounts", () => {
    const request = deferred<PipelinePreviewResponse>();
    clientMocks.loadPipelinePreview.mockReturnValueOnce(request.promise);
    renderController();
    const signal = clientMocks.loadPipelinePreview.mock.calls[0]?.[2] as AbortSignal | undefined;

    act(() => root?.unmount());
    root = null;

    expect(signal?.aborted).toBe(true);
  });

  it("does not reload a semantically identical preview when node projection identity changes", () => {
    const request = deferred<PipelinePreviewResponse>();
    clientMocks.loadPipelinePreview.mockReturnValueOnce(request.promise);
    renderController();

    rerenderController({ ...activeNode, payload: { ...activeNode.payload } });

    expect(clientMocks.loadPipelinePreview).toHaveBeenCalledTimes(1);
  });

  it("exposes request failures and retries the same active node", async () => {
    const retryRequest = deferred<PipelinePreviewResponse>();
    clientMocks.loadPipelinePreview
      .mockRejectedValueOnce(new Error("preview unavailable"))
      .mockReturnValueOnce(retryRequest.promise);
    renderController();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(controller?.pipelinePreviewLoading).toBe(false);
    expect(controller?.pipelinePreviewError).toBe("preview unavailable");

    act(() => controller?.retryPipelinePreview());
    expect(clientMocks.loadPipelinePreview).toHaveBeenCalledTimes(2);
    expect(controller?.pipelinePreviewLoading).toBe(true);
    expect(controller?.pipelinePreviewError).toBeNull();

    await act(async () => {
      retryRequest.resolve(preview());
      await retryRequest.promise;
    });
    expect(controller?.pipelinePreview?.datasetName).toBe("windchill_parts");
  });

  it("holds a remote preview until the user confirms when confirmation behavior is selected", async () => {
    const request = deferred<PipelinePreviewResponse>();
    clientMocks.loadPipelinePreview.mockReturnValueOnce(request.promise);
    renderController("confirmation");

    expect(controller?.pipelinePreviewConfirmationRequired).toBe(true);
    expect(controller?.pipelinePreviewLoading).toBe(false);
    expect(clientMocks.loadPipelinePreview).not.toHaveBeenCalled();

    act(() => controller?.confirmPipelinePreview());
    expect(controller?.pipelinePreviewConfirmationRequired).toBe(false);
    expect(controller?.pipelinePreviewLoading).toBe(true);
    expect(clientMocks.loadPipelinePreview).toHaveBeenCalledTimes(1);

    await act(async () => {
      request.resolve(preview());
      await request.promise;
    });
    expect(controller?.pipelinePreview?.datasetName).toBe("windchill_parts");
  });
});

function renderController(previewBehavior?: "automatic" | "confirmation") {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(createElement(ControllerHarness, { activeNode, previewBehavior }));
  });
}

function rerenderController(nextActiveNode: PipelineNode) {
  act(() => {
    root?.render(createElement(ControllerHarness, { activeNode: nextActiveNode }));
  });
}

function ControllerHarness({
  activeNode: nextActiveNode,
  previewBehavior
}: {
  activeNode: PipelineNode;
  previewBehavior?: "automatic" | "confirmation";
}) {
  controller = usePipelinePreviewController({
    activeNode: nextActiveNode,
    effectiveQuery: "",
    graphJoinDraftForConfig,
    i18n,
    joinConfig: null,
    joinConfigLeftNode: null,
    joinConfigRightNode: null,
    joinTransforms: [],
    samplingStrategies,
    scopedPipelineUrl,
    setJoinConfig,
    syncReadModes,
    ...(previewBehavior ? { initialPreviewBehavior: previewBehavior } : {})
  });
  return null;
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

function preview(): PipelinePreviewResponse {
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt: "2026-07-11T00:00:00.000Z",
    nodeKind: "sync",
    title: "Windchill parts",
    datasetName: "windchill_parts",
    columns: [{ key: "number", label: "Number", type: "String" }],
    rows: [["P-100"]],
    rowCount: 1,
    masked: false,
    provenance: {
      actionable: true,
      actionability: "actionable_snapshot",
      diagnostics: [],
      provider: "data_connection_preview",
      sourceIds: ["source-windchill"],
      syncIds: ["sync-parts"],
      security: { markings: ["source:windchill"] }
    }
  };
}

function syncNode(): PipelineNode {
  return {
    id: "sync:sync-parts",
    kind: "sync",
    label: "Parts sync",
    subtitle: "Windchill",
    status: "ready",
    x: 10,
    y: 10,
    sourceId: "source-windchill",
    syncId: "sync-parts",
    payload: {
      id: "sync-parts",
      sourceId: "source-windchill",
      name: "Parts sync",
      mode: "incremental",
      status: "ready",
      target: "windchill_parts",
      description: "Parts sync",
      schedule: "manual",
      tools: [],
      blockers: []
    },
    previewRequest: {
      nodeKind: "sync",
      syncId: "sync-parts",
      limit: 8
    },
    provenance: {
      confidence: "declared",
      sourceContract: "data_connection"
    }
  };
}
