import { afterEach, describe, expect, it, vi } from "vitest";
import {
  pipelineLocalWorkspaceHydrationKey,
  pipelineWorkspaceLocalProjection
} from "./usePipelineWorkspaceLocalCache";
import {
  writePipelineWorkspaceCache,
  type PipelineWorkspaceCache
} from "../workspace/pipelineWorkspacePersistence";

const viewport = { x: 4, y: 8, zoom: 1.25 };

function stubLocalStorage() {
  const items = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
      clear: () => items.clear()
    }
  });
  return items;
}

describe("usePipelineWorkspaceLocalCache", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses a stable hydration key so rerenders do not reapply stale local state", () => {
    expect(pipelineLocalWorkspaceHydrationKey("pipeline:one", true)).toBe("pipeline:one:started");
    expect(pipelineLocalWorkspaceHydrationKey("pipeline:one", true)).toBe("pipeline:one:started");
    expect(pipelineLocalWorkspaceHydrationKey("pipeline:two", true)).not.toBe(
      pipelineLocalWorkspaceHydrationKey("pipeline:one", true)
    );
  });

  it("projects a local workspace cache into Builder view state", () => {
    stubLocalStorage();
    const cache: PipelineWorkspaceCache = {
      layout: {
        activeNodeId: "node-1",
        localDeploymentStatus: "dirty",
        pipelineStarted: true,
        previewTab: "preview"
      },
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: []
    };
    writePipelineWorkspaceCache("pipeline-cache", cache);

    expect(pipelineWorkspaceLocalProjection("pipeline-cache", viewport).view).toMatchObject({
      activeNodeId: "node-1",
      localDeploymentStatus: "dirty",
      pipelineStarted: true,
      previewTab: "preview",
      viewport
    });
  });

  it("can force a resource-bound workspace cache into remote Builder mode", () => {
    stubLocalStorage();
    const cache: PipelineWorkspaceCache = {
      layout: {
        activeNodeId: "node-1",
        pipelineStarted: false,
        pipelineStartMode: "foundryData",
        previewTab: "preview"
      },
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: []
    };
    writePipelineWorkspaceCache("pipeline-cache", cache);

    expect(pipelineWorkspaceLocalProjection("pipeline-cache", viewport, {
      forcePipelineStarted: true
    }).view).toMatchObject({
      activeNodeId: "node-1",
      pipelineStarted: true,
      pipelineStartMode: null,
      previewTab: "preview",
      viewport
    });
  });

});
