import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlatformAssetGraphLineageResponse, PlatformAssetGraphQueryResponse } from "#shared/asset-graph";
import {
  loadWorkshopRuntimeSceneSourceLineage,
  workshopRuntimeSceneSourceAssetQueryPath,
  workshopRuntimeSceneSourceLineagePath
} from "./workshopRuntimeSceneLineageClient";

afterEach(() => vi.unstubAllGlobals());

describe("Workshop runtime scene source Asset Graph lineage", () => {
  const source = {
    objectSetId: "saved-object-set:vessels / active",
    label: "Active vessels",
    required: true,
    status: "available" as const
  };
  const root = {
    id: "saved_object_set:saved-object-set:vessels / active",
    kind: "saved_object_set" as const,
    sourceId: source.objectSetId,
    label: source.label,
    source: "objects.saved-object-sets" as const
  };

  it("builds live project-scoped query and lineage paths without constructing the graph node id", () => {
    const query = new URL(workshopRuntimeSceneSourceAssetQueryPath(source, "project maritime"), "http://localhost");
    expect(query.pathname).toBe("/api/assets/graph/query");
    expect(Object.fromEntries(query.searchParams)).toMatchObject({
      kind: "saved_object_set",
      sourceId: source.objectSetId,
      includeNeighbors: "false",
      scope: "live",
      projectId: "project maritime"
    });

    const upstream = new URL(workshopRuntimeSceneSourceLineagePath(root, "project maritime", "upstream", 2), "http://localhost");
    expect(upstream.pathname).toBe("/api/assets/graph/lineage");
    expect(Object.fromEntries(upstream.searchParams)).toMatchObject({
      nodeId: root.id,
      direction: "upstream",
      depth: "2",
      projectId: "project maritime"
    });
  });

  it("discovers the exact Saved ObjectSet node before reading governed lineage", async () => {
    const query = { ok: true, nodes: [root] } as PlatformAssetGraphQueryResponse;
    const upstream = {
      ok: true,
      root,
      lineage: [{ node: root, depth: 0, direction: "self", viaEdgeIds: [] }],
      nodes: [root],
      edges: [],
      provenance: { scope: "live" }
    } as unknown as PlatformAssetGraphLineageResponse;
    const downstream = {
      ...upstream,
      query: { nodeId: root.id, direction: "downstream" }
    } as PlatformAssetGraphLineageResponse;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(query), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(upstream), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(downstream), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(loadWorkshopRuntimeSceneSourceLineage(source, "project-maritime")).resolves.toMatchObject({
      root,
      nodes: [root],
      edges: [],
      upstream,
      downstream
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("sourceId=saved-object-set%3Avessels+%2F+active");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("nodeId=saved_object_set%3Asaved-object-set%3Avessels+%2F+active");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("direction=upstream");
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain("direction=downstream");
  });

  it("does not invent lineage when the source node is absent", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, nodes: [] }), { status: 200, headers: { "Content-Type": "application/json" } })
    ));

    await expect(loadWorkshopRuntimeSceneSourceLineage(source, "project-maritime"))
      .rejects.toThrow("is not visible in the project Asset Graph");
  });
});
