import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanupManualGraphPositions,
  focusLineageGraphNodes,
  graphCardSizing,
  graphCompactNodeHeight,
  graphCompactNodeWidth,
  graphNodeHeight,
  graphNodeWidth,
  graphNodes,
  graphPositionStorageKeyForProject,
  graphPositionStorageKey,
  positionGraphNodes,
  readStoredGraphPositions,
  statusCounts,
  statusFilterLabel,
  visibleGraphNodesForStatus,
  writeStoredGraphPositions,
  type GraphNode,
  type Source,
  type Sync
} from "./dataConnectionGraphModel";

function source({ id, ...overrides }: Partial<Source> & Pick<Source, "id">): Source {
  return {
    id,
    name: "Source",
    kind: "s3",
    status: "ready",
    runtime: "s3_client",
    system: "Object Storage",
    description: "",
    owner: "owner",
    authMode: "local_runtime",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: [],
    agentIds: [],
    webhookIds: [],
    health: {
      configured: true,
      diagnostics: []
    },
    ...overrides
  };
}

function sync({ id, sourceId, ...overrides }: Partial<Sync> & Pick<Sync, "id" | "sourceId">): Sync {
  return {
    id,
    sourceId,
    name: "Sync",
    mode: "batch",
    status: "ready",
    target: "Dataset",
    description: "",
    schedule: "manual",
    tools: [],
    blockers: [],
    ...overrides
  };
}

function graphNode({ id, ...overrides }: Partial<GraphNode> & Pick<GraphNode, "id">): GraphNode {
  const payload = source({ id: `source-${id}` });
  return {
    id,
    kind: "source",
    label: id,
    sublabel: "system",
    status: "ready",
    x: 10,
    y: 10,
    payload,
    ...overrides
  };
}

function installStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const localStorage = {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      values.delete(key);
    })
  };
  vi.stubGlobal("window", { localStorage });
  return { localStorage, values };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("graphCardSizing", () => {
  it("uses compact cards and two-column layout below the compact threshold", () => {
    const sizing = graphCardSizing({ width: 559, height: 520 }, false);

    expect(sizing.useCompactCards).toBe(true);
    expect(sizing.useTwoColumnGraph).toBe(true);
    expect(sizing.nodeWidth).toBe(graphCompactNodeWidth);
    expect(sizing.nodeHeight).toBe(graphCompactNodeHeight);
    expect(sizing.nodeCenter.x).toBeCloseTo(15.206, 3);
    expect(sizing.nodeCenter.y).toBeCloseTo(7.5, 3);
  });

  it("uses full cards and non-compact graph at the wide threshold", () => {
    const sizing = graphCardSizing({ width: 790, height: 520 }, true);

    expect(sizing.useCompactCards).toBe(false);
    expect(sizing.useTwoColumnGraph).toBe(false);
    expect(sizing.nodeWidth).toBe(graphNodeWidth);
    expect(sizing.nodeHeight).toBe(graphNodeHeight);
  });
});

describe("graphNodes", () => {
  it("maps sources and syncs to the selected static layout", () => {
    const sourceA = source({
      id: "source-a",
      name: "ERP",
      system: "MinIO S3",
      kind: "s3",
      status: "partial",
      endpoint: "http://127.0.0.1:9000/foundry-platform-demo/foundry/source/"
    });
    const syncA = sync({ id: "sync-a", sourceId: "source-a", name: "Parts", target: "Parts Dataset", status: "blocked" });

    const nodes = graphNodes([sourceA], [syncA], "radial");

    expect(nodes).toEqual([
      expect.objectContaining({ id: "source-a", kind: "source", label: "ERP", sublabel: "MinIO S3", status: "partial", x: 8, y: 16, payload: sourceA }),
      expect.objectContaining({ id: "sync-a", kind: "sync", label: "Parts", sublabel: "Parts Dataset", status: "blocked", x: 60, y: 8, payload: syncA })
    ]);
  });
});

describe("positionGraphNodes", () => {
  it("uses two-column generated positions unless a manual override exists", () => {
    const nodes = [
      graphNode({ id: "source-a", x: 90, y: 90 }),
      graphNode({ id: "sync-a", kind: "sync", status: "blocked", x: 90, y: 90 })
    ];

    const positioned = positionGraphNodes(
      nodes,
      { "sync-a": { x: 98, y: -4 } },
      { width: 700, height: 520 },
      { useTwoColumnGraph: true, nodeWidth: graphCompactNodeWidth, nodeHeight: graphCompactNodeHeight }
    );

    expect(positioned[0]).toEqual(expect.objectContaining({ id: "source-a", x: 4, y: 18 }));
    expect(positioned[1].x).toBeCloseTo(74.714, 3);
    expect(positioned[1].y).toBe(1);
  });

  it("keeps static layout positions when two-column layout is disabled", () => {
    const positioned = positionGraphNodes(
      [graphNode({ id: "source-a", x: 35.126, y: 60.994 })],
      {},
      { width: 1000, height: 520 },
      { useTwoColumnGraph: false, nodeWidth: graphNodeWidth, nodeHeight: graphCompactNodeHeight }
    );

    expect(positioned[0]).toEqual(expect.objectContaining({ x: 35.13, y: 60.99 }));
  });
});

describe("focusLineageGraphNodes", () => {
  it("returns the original node list when lineage focus is disabled", () => {
    const nodes = [graphNode({ id: "source-a" })];

    expect(focusLineageGraphNodes(nodes, false, source({ id: "source-a" }))).toBe(nodes);
  });

  it("keeps the active source and its sync lineage", () => {
    const activeSource = source({ id: "source-a", syncIds: ["sync-a", "sync-c"] });
    const focused = focusLineageGraphNodes([
      graphNode({ id: "source-a" }),
      graphNode({ id: "source-b" }),
      graphNode({ id: "sync-a", kind: "sync" }),
      graphNode({ id: "sync-b", kind: "sync" }),
      graphNode({ id: "sync-c", kind: "sync" })
    ], true, activeSource);

    expect(focused.map((node) => node.id)).toEqual(["source-a", "sync-a", "sync-c"]);
  });
});

describe("status filters", () => {
  it("counts and filters nodes by graph status", () => {
    const nodes = [
      graphNode({ id: "ready", status: "ready" }),
      graphNode({ id: "partial", status: "partial" }),
      graphNode({ id: "blocked", status: "blocked" }),
      graphNode({ id: "planned", status: "planned" }),
      graphNode({ id: "ready-2", status: "ready" })
    ];

    expect(statusCounts(nodes)).toEqual({ all: 5, ready: 2, partial: 1, blocked: 1, planned: 1 });
    expect(visibleGraphNodesForStatus(nodes, "all")).toBe(nodes);
    expect(visibleGraphNodesForStatus(nodes, "ready").map((node) => node.id)).toEqual(["ready", "ready-2"]);
  });

  it("labels status filters with the localized status text and count", () => {
    const i18n = {
      t: vi.fn(() => "All"),
      status: vi.fn((status: string) => `Status ${status}`)
    };

    expect(statusFilterLabel("all", 7, i18n as never)).toBe("All 7");
    expect(statusFilterLabel("blocked", 2, i18n as never)).toBe("Status blocked 2");
  });
});

describe("cleanupManualGraphPositions", () => {
  it("removes manual positions for nodes that no longer exist", () => {
    const positions = {
      "source-a": { x: 10, y: 20 },
      "sync-a": { x: 30, y: 40 },
      stale: { x: 50, y: 60 }
    };

    const cleaned = cleanupManualGraphPositions(positions, [{ id: "source-a" }, { id: "sync-a" }]);

    expect(cleaned).toEqual({
      "source-a": { x: 10, y: 20 },
      "sync-a": { x: 30, y: 40 }
    });
    expect(cleaned).not.toBe(positions);
  });

  it("preserves object identity when no cleanup is needed", () => {
    const positions = { "source-a": { x: 10, y: 20 } };

    expect(cleanupManualGraphPositions(positions, [{ id: "source-a" }])).toBe(positions);
  });
});

describe("stored graph positions", () => {
  it("keeps the existing localStorage key and ignores invalid stored entries", () => {
    installStorage({
      [graphPositionStorageKey]: JSON.stringify({
        valid: { x: 12, y: 34 },
        invalidX: { x: "12", y: 34 },
        invalidY: { x: 12 }
      })
    });

    expect(graphPositionStorageKey).toBe("foundry-data-connection-node-positions");
    expect(readStoredGraphPositions()).toEqual({ valid: { x: 12, y: 34 } });
  });

  it("scopes stored graph positions by project when a project is active", () => {
    const projectKey = graphPositionStorageKeyForProject("project-a");
    const otherProjectKey = graphPositionStorageKeyForProject("project-b");
    installStorage({
      [graphPositionStorageKey]: JSON.stringify({ global: { x: 1, y: 2 } }),
      [projectKey]: JSON.stringify({ scoped: { x: 12, y: 34 } }),
      [otherProjectKey]: JSON.stringify({ other: { x: 56, y: 78 } })
    });

    expect(projectKey).toBe("foundry-data-connection-node-positions:project:project-a");
    expect(readStoredGraphPositions(projectKey)).toEqual({ scoped: { x: 12, y: 34 } });
    expect(readStoredGraphPositions(otherProjectKey)).toEqual({ other: { x: 56, y: 78 } });
    expect(readStoredGraphPositions()).toEqual({ global: { x: 1, y: 2 } });
  });

  it("writes non-empty manual positions and removes storage for an empty layout", () => {
    const { localStorage, values } = installStorage();

    writeStoredGraphPositions({ manual: { x: 7, y: 8 } });
    expect(localStorage.setItem).toHaveBeenCalledWith(graphPositionStorageKey, JSON.stringify({ manual: { x: 7, y: 8 } }));
    expect(values.get(graphPositionStorageKey)).toBe(JSON.stringify({ manual: { x: 7, y: 8 } }));

    writeStoredGraphPositions({});
    expect(localStorage.removeItem).toHaveBeenCalledWith(graphPositionStorageKey);
    expect(values.has(graphPositionStorageKey)).toBe(false);
  });

  it("writes and clears manual positions under the provided storage key", () => {
    const { localStorage, values } = installStorage();
    const storageKey = graphPositionStorageKeyForProject("project-a");

    writeStoredGraphPositions({ manual: { x: 7, y: 8 } }, storageKey);
    expect(localStorage.setItem).toHaveBeenCalledWith(storageKey, JSON.stringify({ manual: { x: 7, y: 8 } }));
    expect(values.get(storageKey)).toBe(JSON.stringify({ manual: { x: 7, y: 8 } }));

    writeStoredGraphPositions({}, storageKey);
    expect(localStorage.removeItem).toHaveBeenCalledWith(storageKey);
    expect(values.has(storageKey)).toBe(false);
  });
});
