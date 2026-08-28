// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OntologyCatalogResponse } from "../../../../shared/types";
import type { MapLayerState } from "../../model/shared/mapTypes";
import { aggregateMapObjectLinks } from "../services/mapService";
import {
  useMapLinkedEventCountRuntime,
  type MapLinkedEventCountRuntime
} from "./useMapLinkedEventCountRuntime";

vi.mock("../services/mapService", () => ({ aggregateMapObjectLinks: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  vi.clearAllMocks();
});

describe("Workshop-compatible linked object count runtime", () => {
  it("aggregates a generic linked-object count without requiring selected time", async () => {
    vi.mocked(aggregateMapObjectLinks).mockResolvedValue({
      ok: true,
      kind: "object_link_aggregation",
      generatedAt: "2026-08-13T00:00:00.000Z",
      objectTypeId: "Vessel",
      linkedObjectTypeId: "Port",
      linkTypeId: "VesselArrivesAtPort",
      direction: "outgoing",
      sourceObjectCount: 1,
      totalLinkedObjects: 2,
      groups: [{ sourceObjectId: "vessel-1", objectCount: 2 }]
    });
    let latest: MapLinkedEventCountRuntime | undefined;
    const root = createRoot(document.createElement("div"));
    roots.push(root);
    await act(async () => {
      root.render(<Harness onRuntime={(runtime) => { latest = runtime; }} />);
      await Promise.resolve();
    });
    expect(aggregateMapObjectLinks).toHaveBeenCalledWith({
      objectTypeId: "Vessel",
      objectIds: ["vessel-1"],
      linkedObjectTypeId: "Port",
      linkTypeId: "VesselArrivesAtPort",
      direction: "outgoing"
    }, { projectId: "project-one" }, expect.any(AbortSignal));
    expect(latest).toMatchObject({
      loading: false,
      countsByLayerId: {
        vessels: {
          "linked-object-count:outgoing:VesselArrivesAtPort:Port": {
            "vessel-1": 2
          }
        }
      }
    });
  });
});

function Harness({ onRuntime }: { onRuntime: (runtime: MapLinkedEventCountRuntime) => void }) {
  const runtime = useMapLinkedEventCountRuntime({
    catalog: TEST_CATALOG,
    layers: TEST_LAYERS,
    loadState: "ready",
    mapRef: TEST_MAP_REF,
    projectId: "project-one",
    selectedTime: null
  });
  onRuntime(runtime);
  return null;
}

const TEST_CATALOG = catalog();
const TEST_LAYERS = [layer()];
const TEST_MAP_REF = { current: {} } as never;

function layer(): MapLayerState {
  return {
    id: "vessels",
    visible: true,
    objectType: { id: "Vessel", properties: [] },
    records: [{ objectTypeId: "Vessel", objectId: "vessel-1", properties: {} }],
    style: { displays: [{
      id: "position",
      type: "circle",
      visible: true,
      radius: 8,
      label: {
        visibility: "always",
        presentation: "minimal",
        rows: [{
          type: "linked-object-count",
          linkTypeId: "VesselArrivesAtPort",
          linkedObjectTypeId: "Port",
          direction: "outgoing"
        }],
        enableHeader: false,
        showMissingData: false
      }
    }] }
  } as unknown as MapLayerState;
}

function catalog(): OntologyCatalogResponse {
  return {
    canonicalObjectTypes: [
      { id: "Vessel", properties: [] },
      { id: "Port", properties: [] }
    ],
    draftObjectTypes: [],
    links: [{
      id: "VesselArrivesAtPort",
      from: "Vessel",
      to: "Port",
      implemented: true
    }]
  } as unknown as OntologyCatalogResponse;
}
