// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MapSelection } from "../../map/model/shared/mapTypes";
import type { WorkshopMapSearchAroundRuntime } from "./useWorkshopMapSearchAround";
import { useWorkshopMapSearchAround } from "./useWorkshopMapSearchAround";

const mocks = vi.hoisted(() => ({
  loadCatalog: vi.fn(),
  loadRelationship: vi.fn(),
  resolveRids: vi.fn(),
  runFunction: vi.fn(),
  onResults: vi.fn()
}));

const relationship = { kind: "direct", link: { id: "visits" } };
const functionCandidate = {
  definition: { id: "nearby-vessels" },
  objectInput: { id: "source", type: "object", objectTypeId: "Vessel" },
  scalarInputs: [],
  output: { id: "result", type: "object" }
};
const catalog = { canonicalObjectTypes: [{ id: "Vessel" }], draftObjectTypes: [] };
const result = {
  objectType: { id: "Vessel" },
  record: { objectTypeId: "Vessel", objectId: "v2", properties: {} },
  point: {
    id: "v2:position",
    objectId: "v2",
    objectTypeId: "Vessel",
    displayName: "V2",
    bindingId: "position",
    longitude: 114,
    latitude: 22
  }
};

vi.mock("../../map/model/data/mapLinkMerge", () => ({
  mapSearchAroundRelationships: () => [relationship]
}));

vi.mock("../../map/model/templates/mapSearchAroundFunction", () => ({
  mapSearchAroundFunctionCandidatesForSelections: () => [functionCandidate]
}));

vi.mock("../../map/runtime/hooks/useMapSearchAroundFunctions", () => ({
  useMapSearchAroundFunctions: () => ({
    candidates: [functionCandidate],
    error: null,
    loading: false
  })
}));

vi.mock("../../map/runtime/services/mapService", () => ({
  loadMapOntologyCatalog: mocks.loadCatalog,
  resolveMapObjectRidRecords: mocks.resolveRids,
  runMapSearchAroundCandidate: mocks.runFunction
}));

vi.mock("../../map/runtime/services/mapSearchAroundService", () => ({
  loadMapSearchAroundRelationship: mocks.loadRelationship
}));

vi.mock("../../map/model/data/mapData", () => ({
  mapFindResults: () => [result]
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let current: WorkshopMapSearchAroundRuntime | undefined;
let root: ReturnType<typeof createRoot> | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  current = undefined;
  vi.clearAllMocks();
});

describe("Workshop governed Search Around runtime", () => {
  it("loads the project catalog and traverses relationships beyond loaded objects", async () => {
    mocks.loadCatalog.mockResolvedValue(catalog);
    mocks.loadRelationship.mockResolvedValue({
      kind: "direct",
      results: [result],
      recordCount: 1
    });
    await mount();

    expect(current?.relationships).toEqual([relationship]);
    await act(async () => current?.runRelationship(
      relationship as Parameters<WorkshopMapSearchAroundRuntime["runRelationship"]>[0]
    ));

    expect(mocks.loadRelationship).toHaveBeenCalledWith(expect.objectContaining({
      limit: 500,
      scope: { projectId: "project" },
      selection: expect.objectContaining({ objectId: "v1" }),
      signal: expect.any(AbortSignal)
    }));
    expect(mocks.onResults).toHaveBeenCalledWith({
      drawings: [],
      measures: [],
      objectTypes: catalog.canonicalObjectTypes,
      records: [result.record],
      results: [result]
    });
  });

  it("runs eligible read-only functions and resolves returned object RIDs", async () => {
    mocks.loadCatalog.mockResolvedValue(catalog);
    mocks.runFunction.mockResolvedValue({
      objectRids: ["foundry-object://Vessel/v1", "foundry-object://Vessel/v2"],
      edges: [{
        sourceObjectRid: "foundry-object://Vessel/v1",
        targetObjectRid: "foundry-object://Vessel/v2",
        intermediaryObjectRids: []
      }],
      measures: [{ objectRids: ["foundry-object://Vessel/v2"], measureId: "speed" }]
    });
    mocks.resolveRids.mockResolvedValue({
      identities: [
        { rid: "foundry-object://Vessel/v1", objectTypeId: "Vessel", objectId: "v1" },
        { rid: "foundry-object://Vessel/v2", objectTypeId: "Vessel", objectId: "v2" }
      ],
      records: [
        { objectTypeId: "Vessel", objectId: "v1", properties: {} },
        result.record
      ]
    });
    await mount();

    await act(async () => current?.runFunction(
      functionCandidate as unknown as Parameters<WorkshopMapSearchAroundRuntime["runFunction"]>[0],
      { radius: 10 }
    ));

    expect(mocks.runFunction).toHaveBeenCalledWith(
      functionCandidate,
      ["v1"],
      { radius: 10 },
      { projectId: "project" },
      expect.any(AbortSignal)
    );
    expect(mocks.resolveRids).toHaveBeenCalledWith(
      ["foundry-object://Vessel/v1", "foundry-object://Vessel/v2"],
      ["Vessel"],
      { projectId: "project" },
      expect.any(AbortSignal)
    );
    expect(mocks.onResults).toHaveBeenCalledWith(expect.objectContaining({
      measures: [{
        measureId: "speed",
        objects: [{ objectTypeId: "Vessel", objectId: "v2" }]
      }],
      objectTypes: catalog.canonicalObjectTypes,
      records: expect.arrayContaining([
        expect.objectContaining({ objectId: "v1" }),
        expect.objectContaining({ objectId: "v2" })
      ]),
      results: [result]
    }));
  });
});

async function mount(): Promise<void> {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<Harness />);
    await Promise.resolve();
  });
}

function Harness() {
  current = useWorkshopMapSearchAround({
    enabled: true,
    onResults: mocks.onResults,
    projectId: "project",
    selections: [selection()]
  });
  return null;
}

function selection(): MapSelection {
  return {
    objectTypeId: "Vessel",
    objectId: "v1",
    displayName: "V1",
    bindingId: "position",
    point: {
      id: "v1:position",
      objectId: "v1",
      objectTypeId: "Vessel",
      displayName: "V1",
      bindingId: "position",
      longitude: 113,
      latitude: 22
    }
  };
}
