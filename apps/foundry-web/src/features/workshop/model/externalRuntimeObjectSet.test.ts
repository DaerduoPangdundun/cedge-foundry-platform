import { describe, expect, it } from "vitest";
import type { ObjectSetVariable, WorkshopRuntimeObject } from "../workshopTypes";
import {
  workshopRuntimeSceneSourceEvidence,
  workshopRuntimeSceneSourceEvidenceFileName,
  workshopRuntimeObjectsForVariable,
  workshopRuntimeSceneObjectsForVariable,
  workshopRuntimeSceneObjectTypeLabels,
  workshopRuntimeSceneSpatialBindings,
  workshopRuntimeVisibleLinkTypeIdsForVariable
} from "./externalRuntimeObjectSet";

const variable: ObjectSetVariable = {
  id: "var-map",
  name: "Map objects",
  objectTypeId: "Vessel",
  source: "saved_object_set",
  savedObjectSetId: "set-vessels"
};
const current: WorkshopRuntimeObject = {
  id: "current",
  objectTypeId: "Vessel",
  title: "Current vessel",
  properties: {},
  createdAt: "2026-07-20T00:00:00.000Z"
};
const historical: WorkshopRuntimeObject = {
  ...current,
  id: "historical",
  title: "Historical vessel"
};

describe("Workshop external runtime ObjectSet", () => {
  it("overrides only the matching object type and Saved ObjectSet binding", () => {
    expect(workshopRuntimeObjectsForVariable(variable, { "var-map": [current] }, {
      objectTypeId: "Vessel",
      savedObjectSetId: "set-vessels",
      records: [historical]
    })).toEqual([historical]);
    expect(workshopRuntimeObjectsForVariable(variable, { "var-map": [current] }, {
      objectTypeId: "Vessel",
      savedObjectSetId: "set-other",
      records: []
    })).toEqual([current]);
    expect(workshopRuntimeObjectsForVariable(variable, { "var-map": [current] }, {
      objectTypeId: "PortCall",
      records: []
    })).toEqual([current]);
  });

  it("keeps an explicitly matching empty temporal set empty instead of falling back to current objects", () => {
    expect(workshopRuntimeObjectsForVariable(variable, { "var-map": [current] }, {
      objectTypeId: "Vessel",
      savedObjectSetId: "set-vessels",
      records: []
    })).toEqual([]);
  });

  it("exposes relationship types only for the matching external temporal set", () => {
    const external = {
      objectTypeId: "Vessel",
      savedObjectSetId: "set-vessels",
      records: [historical],
      visibleLinkTypeIds: ["vessel-near-vessel"]
    };
    expect(workshopRuntimeVisibleLinkTypeIdsForVariable(variable, external)).toEqual(["vessel-near-vessel"]);
    expect(workshopRuntimeVisibleLinkTypeIdsForVariable({ ...variable, savedObjectSetId: "set-other" }, external)).toBeUndefined();
  });

  it("merges the exact temporal scene for maps while keeping variable matching as the gate", () => {
    const portCall = { ...historical, id: "call-one", objectTypeId: "PortCall", title: "Port call" };
    const scene = {
      objectSets: [
        { objectTypeId: "Vessel", label: "Vessels", savedObjectSetId: "set-vessels", records: [historical] },
        { objectTypeId: "PortCall", label: "Port calls", savedObjectSetId: "set-port-calls", records: [portCall] },
        { objectTypeId: "Vessel", savedObjectSetId: "set-vessels-copy", records: [historical] }
      ],
      visibleLinkTypeIds: ["vessel-port-call"]
    };

    expect(workshopRuntimeSceneObjectsForVariable(variable, scene)).toEqual([historical, portCall]);
    expect(workshopRuntimeSceneObjectsForVariable({ ...variable, savedObjectSetId: "not-declared" }, scene)).toBeUndefined();
    expect(workshopRuntimeSceneObjectTypeLabels(scene)).toEqual({ Vessel: "Vessels", PortCall: "Port calls" });
  });

  it("derives per-object-type spatial bindings from configured map widgets", () => {
    const callVariable = { ...variable, id: "var-calls", objectTypeId: "PortCall", savedObjectSetId: "set-calls" };
    const vesselMap = {
      id: "map-vessels",
      kind: "map" as const,
      sectionId: "main",
      variableId: variable.id,
      mapLongitudePropertyId: "vessel_lon",
      mapLatitudePropertyId: "vessel_lat"
    };
    const callMap = {
      id: "map-calls",
      kind: "map" as const,
      sectionId: "details",
      variableId: callVariable.id,
      mapLongitudePropertyId: "berth_lon",
      mapLatitudePropertyId: "berth_lat",
      mapLabelPropertyId: "call_sign"
    };
    expect(workshopRuntimeSceneSpatialBindings([variable, callVariable], [vesselMap, callMap], vesselMap)).toEqual({
      Vessel: { longitudePropertyId: "vessel_lon", latitudePropertyId: "vessel_lat" },
      PortCall: { longitudePropertyId: "berth_lon", latitudePropertyId: "berth_lat", labelPropertyId: "call_sign" }
    });
  });

  it("serializes a portable source-evidence envelope without application-specific fields", () => {
    const source = {
      objectSetId: "saved-object-set:vessels / active",
      bindingId: "binding-vessels",
      label: "Active vessels",
      required: true,
      status: "available" as const,
      history: {
        requestedAt: "2026-07-20T00:00:00.000Z",
        coverage: "available" as const,
        membershipVersion: "membership-v1",
        loadedMembers: 1,
        totalMembers: 1,
        present: 1,
        absent: 0,
        unknown: 0,
        page: { limit: 25, nextCursor: null }
      }
    };
    const evidence = workshopRuntimeSceneSourceEvidence(source);

    expect(evidence).toEqual({
      schemaVersion: "workshop.runtime-scene-source-evidence/v1",
      source
    });
    expect(workshopRuntimeSceneSourceEvidenceFileName(source)).toBe("saved-object-set-vessels-active-evidence.json");
  });
});
