// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createVertexGraphDocument } from "#shared/vertex";
import { VertexGraphEmbed } from "./VertexGraphEmbed";

const client = vi.hoisted(() => ({
  getVertexGraph: vi.fn(),
  loadVertexObjectSet: vi.fn(),
  traverseVertexLink: vi.fn()
}));

vi.mock("../client/vertexClient", () => client);

describe("VertexGraphEmbed", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    const documentEnvelope = createVertexGraphDocument("graph-1", "Port system");
    documentEnvelope.graph.layers = [{
      id: "ports",
      name: "Ports",
      objectTypeId: "Port",
      savedObjectSetId: "set-ports",
      display: "node",
      colorMode: "object-type",
      color: "#2d72d2",
      badgePropertyIds: []
    }];
    client.getVertexGraph.mockResolvedValue({ resource: { metadata: { content: documentEnvelope } } });
    client.loadVertexObjectSet.mockResolvedValue({
      objectSet: { objectSetId: "set-ports" },
      records: [{ objectTypeId: "Port", objectId: "port-1", displayName: "Jurong Port", properties: { status: "Open" } }]
    });
    client.traverseVertexLink.mockResolvedValue({ objectIds: [] });
  });

  afterEach(() => {
    container.remove();
    vi.clearAllMocks();
  });

  it("hydrates through governed resource and Saved ObjectSet APIs and emits typed outputs", async () => {
    const onSelected = vi.fn();
    const onVisible = vi.fn();
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <VertexGraphEmbed
          projectId="project-maritime"
          resourceId="vertex-port-system"
          objectTypes={[]}
          onSelectedObjectsChange={onSelected}
          onVisibleObjectsChange={onVisible}
        />
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(client.getVertexGraph).toHaveBeenCalledWith("project-maritime", "vertex-port-system");
    expect(client.loadVertexObjectSet).toHaveBeenCalledWith("project-maritime", "vertex-port-system", "set-ports");
    expect(container.textContent).toContain("Port system");
    expect(container.textContent).toContain("Jurong Port");
    expect(onVisible).toHaveBeenLastCalledWith([expect.objectContaining({ objectId: "port-1" })]);

    await act(async () => {
      container.querySelector<SVGGElement>(".vertex-node")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onSelected).toHaveBeenCalledWith([expect.objectContaining({ objectId: "port-1" })]);
    await act(async () => root.unmount());
  });

  it("does not render graph content when the governed resource request fails", async () => {
    client.getVertexGraph.mockRejectedValueOnce(new Error("Forbidden"));
    const root = createRoot(container);
    await act(async () => {
      root.render(<VertexGraphEmbed projectId="project" resourceId="graph" objectTypes={[]} />);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain("Forbidden");
    expect(container.querySelector(".vertex-canvas")).toBeNull();
    await act(async () => root.unmount());
  });
});
