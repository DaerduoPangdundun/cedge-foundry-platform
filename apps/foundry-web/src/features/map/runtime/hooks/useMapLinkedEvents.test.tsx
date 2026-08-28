// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MapRelatedLink } from "../../model/data/mapData";
import type { MapSelection } from "../../model/shared/mapTypes";
import { loadMapLinkedObjects } from "../services/mapService";
import {
  useMapLinkedEvents,
  type MapLinkedEventRuntime
} from "./useMapLinkedEvents";

vi.mock("../services/mapService", () => ({
  loadMapLinkedObjects: vi.fn()
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.clearAllMocks();
});

describe("useMapLinkedEvents", () => {
  it("traverses only links whose target has a published event capability", async () => {
    vi.mocked(loadMapLinkedObjects).mockResolvedValue({
      ok: true,
      kind: "object_link_traversal",
      generatedAt: "2026-07-28T00:00:00.000Z",
      source: null,
      linkTypeId: "vessel-observations",
      direction: "incoming",
      total: 2,
      objectIds: ["observation-1"],
      missingObjectIds: [],
      records: [{
        objectTypeId: "VesselPositionObservation",
        objectId: "observation-1",
        displayName: "Observation 1",
        properties: { observedAt: "2026-07-28T01:00:00.000Z" }
      }]
    });
    let latest: MapLinkedEventRuntime | undefined;
    const container = document.createElement("div");
    const root = createRoot(container);
    roots.push({ container, root });

    await act(async () => root.render(
      <Harness onRuntime={(runtime) => { latest = runtime; }} />
    ));

    expect(loadMapLinkedObjects).toHaveBeenCalledWith({
      objectTypeId: "Vessel",
      objectId: "vessel-1",
      linkTypeId: "vessel-observations",
      direction: "incoming",
      limit: 500
    }, {
      projectId: "project-one"
    }, expect.any(AbortSignal));
    expect(latest).toMatchObject({
      loading: false,
      total: 2,
      truncated: true
    });
    expect(latest?.events.map((event) => event.record.objectId)).toEqual([
      "observation-1"
    ]);
  });
});

function Harness({
  onRuntime
}: {
  onRuntime: (runtime: MapLinkedEventRuntime) => void;
}) {
  const runtime = useMapLinkedEvents({
    limit: 500,
    projectId: "project-one",
    relatedLinks: [eventLink(), ordinaryLink()],
    selection: selection()
  });
  onRuntime(runtime);
  return null;
}

function selection(): MapSelection {
  return {
    objectTypeId: "Vessel",
    objectId: "vessel-1",
    displayName: "Vessel 1",
    bindingId: "position",
    point: {
      id: "point-1",
      objectTypeId: "Vessel",
      objectId: "vessel-1",
      displayName: "Vessel 1",
      bindingId: "position",
      longitude: 103.8,
      latitude: 1.3
    }
  };
}

function eventLink(): MapRelatedLink {
  return {
    link: {
      id: "vessel-observations",
      from: "VesselPositionObservation",
      to: "Vessel",
      implemented: true
    } as never,
    direction: "incoming",
    targetObjectType: {
      id: "VesselPositionObservation",
      properties: [],
      event: { startTimePropertyId: "observedAt" }
    } as never
  };
}

function ordinaryLink(): MapRelatedLink {
  return {
    link: {
      id: "vessel-owner",
      from: "Vessel",
      to: "Organization",
      implemented: true
    } as never,
    direction: "outgoing",
    targetObjectType: {
      id: "Organization",
      properties: []
    } as never
  };
}
