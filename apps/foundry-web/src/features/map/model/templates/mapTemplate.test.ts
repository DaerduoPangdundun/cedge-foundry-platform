import { describe, expect, it } from "vitest";
import { defaultMapSettings } from "../settings/mapSettings";
import { MAP_RESOURCE_SCHEMA_VERSION, type SavedMapState } from "../resource/mapResource";
import {
  MAP_TEMPLATE_SCHEMA_VERSION,
  buildMapTemplateState,
  savedMapTemplateState
} from "./mapTemplate";

const mapState: SavedMapState = {
  schemaVersion: MAP_RESOURCE_SCHEMA_VERSION,
  viewport: { latitude: 1, longitude: 103, zoom: 8 },
  layers: [
    {
      id: "constant",
      objectTypeId: "vessel",
      visible: true,
      locked: false,
      color: "#137CBD",
      includedObjectIds: ["vessel-one"]
    },
    {
      id: "styling",
      objectTypeId: "port",
      visible: true,
      locked: false,
      color: "#0F9960",
      includedObjectIds: ["port-one"],
      excludedObjectIds: ["port-two"]
    },
    {
      id: "excluded",
      objectTypeId: "weather",
      visible: true,
      locked: false,
      color: "#D9822B"
    }
  ],
  drawings: [],
  annotations: [],
  settings: defaultMapSettings
};

describe("map template resources", () => {
  it("materializes constant and styling layers without carrying styling objects", () => {
    const template = buildMapTemplateState(
      mapState,
      new Map([
        ["constant", "constant"],
        ["styling", "styling"],
        ["excluded", "excluded"]
      ]),
      { flyToObjects: true, timelineOpen: false },
      [{
        id: "origin",
        name: "Origin vessel",
        type: "object",
        objectTypeId: "vessel",
        layerId: "constant",
        required: true
      }],
      [{
        id: "origin-to-port",
        parameterId: "origin",
        linkTypeId: "vessel-port",
        direction: "outgoing",
        targetObjectTypeId: "port"
      }]
    );

    expect(template.schemaVersion).toBe(MAP_TEMPLATE_SCHEMA_VERSION);
    expect(template.mapState.layers.map((layer) => layer.id)).toEqual(["constant", "styling"]);
    expect(template.mapState.layers[0]?.includedObjectIds).toEqual(["vessel-one"]);
    expect(template.mapState.layers[1]?.includedObjectIds).toEqual([]);
    expect(template.mapState.layers[1]?.excludedObjectIds).toEqual([]);
    expect(template.parameters[0]?.id).toBe("origin");
    expect(template.searchArounds[0]).toMatchObject({ targetObjectTypeId: "port" });
  });

  it("fails closed when persisted layer configuration no longer matches the map state", () => {
    const template = buildMapTemplateState(
      mapState,
      new Map([["constant", "constant"]]),
      { flyToObjects: false, timelineOpen: true }
    );
    const restored = savedMapTemplateState({ mapTemplate: template });
    expect(restored?.schemaVersion).toBe(MAP_TEMPLATE_SCHEMA_VERSION);
    expect(restored?.mapState.layers.map((layer) => layer.id)).toEqual([
      "constant",
      "styling",
      "excluded"
    ]);
    expect(restored?.interface).toEqual({ flyToObjects: false, timelineOpen: true });
    expect(savedMapTemplateState({
      mapTemplate: {
        ...template,
        layers: [{ layerId: "unknown", objectTypeId: "vessel", mode: "constant" }]
      }
    })).toBeNull();
  });

  it("rejects search arounds that do not reference an object parameter", () => {
    const template = buildMapTemplateState(
      mapState,
      new Map(),
      { flyToObjects: true, timelineOpen: false },
      [{ id: "radius", name: "Radius", type: "double", required: true }],
      []
    );
    expect(savedMapTemplateState({
      mapTemplate: {
        ...template,
        searchArounds: [{
          id: "invalid",
          parameterId: "radius",
          linkTypeId: "link",
          direction: "outgoing",
          targetObjectTypeId: "port"
        }]
      }
    })).toBeNull();
  });

  it("restores function Search Around parameter and constant mappings", () => {
    const template = buildMapTemplateState(
      mapState,
      new Map([["styling", "styling"]]),
      { flyToObjects: true, timelineOpen: false },
      [
        {
          id: "ports",
          name: "Ports",
          type: "object",
          objectTypeId: "port",
          layerId: "styling",
          required: true
        },
        { id: "radius", name: "Radius", type: "double", required: true }
      ],
      [{
        id: "nearby",
        kind: "function",
        parameterId: "ports",
        functionId: "nearby-ports",
        objectInputId: "ports",
        outputId: "result",
        argumentMappings: {
          radius: { kind: "parameter", parameterId: "radius" },
          includeClosed: { kind: "constant", value: false }
        }
      }]
    );

    expect(savedMapTemplateState({ mapTemplate: template })?.searchArounds[0])
      .toEqual(template.searchArounds[0]);
    expect(savedMapTemplateState({
      mapTemplate: {
        ...template,
        searchArounds: [{
          ...template.searchArounds[0],
          argumentMappings: {
            radius: { kind: "parameter", parameterId: "missing" }
          }
        }]
      }
    })).toBeNull();
  });
});
