import { describe, expect, it } from "vitest";
import type { WorkshopVariable, WorkshopWidgetInstance } from "#shared/workshop";
import type { SavedMapTemplateState } from "../../map/model/templates/mapTemplate";
import { MAP_RESOURCE_SCHEMA_VERSION } from "../../map/model/resource/mapResource";
import { defaultMapSettings } from "../../map/model/settings/mapSettings";
import {
  canonicalWorkshopMapOverrideResourceId,
  canonicalWorkshopMapTemplateParameterValues,
  canonicalWorkshopMapTemplateRefreshKey,
  workshopMapTemplateParameterAcceptsVariable
} from "./workshopCanonicalMapTemplateRuntime";

describe("canonical Workshop Map template runtime", () => {
  it("maps object and primitive template parameters directly from compatible variables", () => {
    const variables: WorkshopVariable[] = [objectVariable(), numericVariable(), {
      id: "wrong",
      name: "Wrong object",
      type: { kind: "object_set", objectTypeIds: ["Port"] },
      definition: { kind: "ontology_object_set", objectTypeIds: ["Port"] }
    }];
    const values = canonicalWorkshopMapTemplateParameterValues({
      runtimeObjectSets: {
        vessels: {
          objectTypeId: "Vessel",
          records: [],
          total: 0,
          totalMode: "exact",
          hasMore: false,
          source: { kind: "saved_object_set", objectSetId: "saved-vessels", membershipVersion: "v3" }
        }
      },
      runtimeValues: { radius: 25 },
      template: template(),
      variables,
      widget: widget()
    });
    expect(values).toEqual({
      vessels: { kind: "object-set-rid", objectSetRid: "saved-vessels" },
      radius: 25
    });
    expect(workshopMapTemplateParameterAcceptsVariable(template().parameters[0]!, variables[2]!))
      .toBe(false);
  });

  it("uses canonical object RIDs for live widget output object sets", () => {
    const variable: WorkshopVariable = {
      id: "vessels",
      name: "Vessels",
      type: { kind: "object_set", objectTypeIds: ["Vessel"] },
      definition: { kind: "widget_output", widgetId: "source", outputId: "objects" }
    };
    expect(canonicalWorkshopMapTemplateParameterValues({
      runtimeObjectSets: {
        vessels: {
          objectTypeId: "Vessel",
          records: [{
            id: "vessel/1",
            objectTypeId: "Vessel",
            title: "Vessel 1",
            properties: {},
            createdAt: ""
          }],
          total: 1,
          totalMode: "exact",
          hasMore: false,
          source: { kind: "widget_materialized" }
        }
      },
      runtimeValues: {},
      template: template(),
      variables: [variable, numericVariable()],
      widget: widget()
    }).vessels).toEqual({
      kind: "object-rids",
      objectRids: ["foundry-object://Vessel/vessel%2F1"]
    });
  });

  it("derives deterministic refresh keys and override map RIDs", () => {
    const configured = {
      ...widget(),
      configuration: {
        ...widget().configuration,
        mapTemplateRefreshVariableId: "refresh",
        mapOverrideResourceVariableId: "override"
      }
    };
    expect(canonicalWorkshopMapTemplateRefreshKey(configured, {}, {
      refresh: { z: 2, a: 1 }
    })).toBe('{"a":1,"z":2}');
    expect(canonicalWorkshopMapOverrideResourceId(configured, {
      override: " saved-map-rid "
    })).toBe("saved-map-rid");
  });
});

function objectVariable(): WorkshopVariable {
  return {
    id: "vessels",
    name: "Vessels",
    type: { kind: "object_set", objectTypeIds: ["Vessel"] },
    definition: {
      kind: "ontology_object_set",
      objectTypeIds: ["Vessel"],
      savedObjectSetId: "saved-vessels"
    }
  };
}

function numericVariable(): WorkshopVariable {
  return {
    id: "radius",
    name: "Radius",
    type: { kind: "numeric" },
    definition: { kind: "static", value: 25 }
  };
}

function widget(): WorkshopWidgetInstance {
  return {
    id: "map",
    kind: "map",
    name: "Map",
    inputs: {},
    outputs: {},
    configuration: {
      mapTemplateParameterBindings: { vessels: "vessels", radius: "radius" }
    }
  };
}

function template(): SavedMapTemplateState {
  return {
    schemaVersion: 1,
    mapState: {
      schemaVersion: MAP_RESOURCE_SCHEMA_VERSION,
      viewport: { latitude: 0, longitude: 0, zoom: 1 },
      layers: [],
      drawings: [],
      annotations: [],
      settings: defaultMapSettings
    },
    layers: [],
    parameters: [{
      id: "vessels",
      name: "Vessels",
      type: "object",
      objectTypeId: "Vessel",
      layerId: "vessels-layer",
      required: true
    }, {
      id: "radius",
      name: "Radius",
      type: "double",
      required: true
    }],
    searchArounds: [],
    interface: { flyToObjects: true, timelineOpen: false }
  };
}
