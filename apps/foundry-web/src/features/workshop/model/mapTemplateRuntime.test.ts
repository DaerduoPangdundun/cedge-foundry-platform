import { describe, expect, it } from "vitest";
import {
  workshopMapActionParameterDefaults,
  workshopMapProjectActions,
  workshopMapTemplateParameterValues,
  workshopMapTemplateRefreshKey,
  workshopMapOverrideResourceId,
  workshopObjectPropertyBinding,
  workshopObjectVariableBinding,
  workshopTextWidgetBinding
} from "./mapTemplateRuntime";

describe("Workshop Map template runtime", () => {
  it("fails closed to actions governed by the active Workshop project", () => {
    const actions = [{
      id: "project-action",
      projectId: "project-1"
    }, {
      id: "bound-project-action",
      projectBinding: { projectId: "project-1" }
    }, {
      id: "cross-project-action",
      projectId: "project-2"
    }, {
      id: "unscoped-action"
    }] as never;
    expect(workshopMapProjectActions(actions, "project-1").map((action) => action.id))
      .toEqual(["project-action", "bound-project-action"]);
    expect(workshopMapProjectActions(actions, undefined)).toEqual([]);
  });

  it("binds object and primitive parameters from Workshop variables", () => {
    const textWidget = {
      id: "radius-input",
      kind: "textInput",
      sectionId: "main",
      textInputValue: "25"
    } as const;
    const mapWidget = {
      id: "map",
      kind: "map",
      sectionId: "main",
      mapTemplateParameterBindings: {
        vessels: workshopObjectVariableBinding("vessels"),
        radius: workshopTextWidgetBinding("radius-input")
      },
      mapTemplateRefreshBinding: workshopTextWidgetBinding("radius-input")
    } as const;
    const values = workshopMapTemplateParameterValues({
      objectVariables: [{
        id: "vessels",
        name: "Vessels",
        objectTypeId: "vessel",
        savedObjectSetId: "saved-vessels"
      }],
      outputObjectSets: {},
      placedWidgets: [textWidget, mapWidget],
      widget: mapWidget
    });
    expect(values).toEqual({
      vessels: { kind: "object-set-rid", objectSetRid: "saved-vessels" },
      radius: "25"
    });
    expect(workshopMapTemplateRefreshKey(
      mapWidget,
      [],
      {},
      [textWidget, mapWidget]
    )).toBe("25");
  });

  it("uses live action output objects instead of a stale saved set", () => {
    const mapWidget = {
      id: "map",
      kind: "map",
      sectionId: "main",
      mapTemplateParameterBindings: {
        vessels: workshopObjectVariableBinding("action-vessels")
      }
    } as const;
    expect(workshopMapTemplateParameterValues({
      objectVariables: [{
        id: "action-vessels",
        name: "Action vessels",
        objectTypeId: "vessel",
        source: "action_output",
        savedObjectSetId: "stale"
      }],
      outputObjectSets: {
        "action-vessels": [{
          id: "vessel-2",
          objectTypeId: "vessel",
          title: "Vessel 2",
          properties: {},
          createdAt: ""
        }]
      },
      placedWidgets: [mapWidget],
      widget: mapWidget
    })).toEqual({
      vessels: { kind: "object-rids", objectRids: ["vessel-2"] }
    });
  });

  it("resolves an override Map RID from text or the first live object property", () => {
    const textWidget = {
      id: "map-rid",
      kind: "textInput",
      sectionId: "main",
      textInputValue: " map-from-text "
    } as const;
    const mapWidget = {
      id: "map",
      kind: "map",
      sectionId: "main",
      mapOverrideResourceBinding: workshopObjectPropertyBinding("voyages", "map:rid")
    } as const;
    const outputObjectSets = {
      voyages: [{
        id: "voyage-1",
        objectTypeId: "voyage",
        title: "Voyage 1",
        properties: { "map:rid": " map-from-object " },
        createdAt: ""
      }]
    };
    expect(workshopMapOverrideResourceId(mapWidget, outputObjectSets, [textWidget, mapWidget]))
      .toBe("map-from-object");
    expect(workshopMapOverrideResourceId({
      ...mapWidget,
      mapOverrideResourceBinding: workshopTextWidgetBinding("map-rid")
    }, outputObjectSets, [textWidget, mapWidget])).toBe("map-from-text");
  });

  it("resolves Map Action defaults from live Workshop scalar bindings", () => {
    const textWidget = {
      id: "reason",
      kind: "textInput",
      sectionId: "main",
      textInputValue: " monitor weather "
    } as const;
    const mapWidget = {
      id: "map",
      kind: "map",
      sectionId: "main",
      mapActionParameterBindings: {
        "action.route": {
          reason: workshopTextWidgetBinding("reason"),
          speed: workshopObjectPropertyBinding("voyages", "best:speed"),
          missing: workshopTextWidgetBinding("unknown")
        }
      }
    } as const;
    expect(workshopMapActionParameterDefaults(mapWidget, {
      voyages: [{
        id: "voyage-1",
        objectTypeId: "voyage",
        title: "Voyage 1",
        properties: { "best:speed": " 12.5 " },
        createdAt: ""
      }]
    }, [textWidget, mapWidget])).toEqual({
      "action.route": {
        reason: "monitor weather",
        speed: "12.5"
      }
    });
  });
});
