import { describe, expect, it } from "vitest";
import {
  compileWorkshopModule,
  createWorkshopRuntimeState,
  type WorkshopModule
} from "#shared/workshop";
import { executeWorkshopCanonicalEvent } from "./workshopCanonicalEventRuntime";

describe("canonical Workshop event runtime", () => {
  it("executes module-load navigation and widget refresh/set effects", () => {
    const module = moduleFixture();
    const compiled = compileWorkshopModule(module);
    const initial = createWorkshopRuntimeState(module);

    const loaded = executeWorkshopCanonicalEvent({
      compiled,
      currentPageId: "main",
      runtimeValues: { flag: false },
      state: initial,
      trigger: { kind: "module_load" }
    });
    expect(loaded.state.activePageId).toBe("details");

    const changed = executeWorkshopCanonicalEvent({
      compiled,
      currentPageId: "details",
      runtimeValues: { flag: false },
      state: loaded.state,
      trigger: { kind: "widget", widgetId: "map", eventId: "drawn_shapes_change" }
    });
    expect(changed.state.activePageId).toBe("details");
    expect(changed.state.variables.flag?.value).toBe(true);
    expect(changed.touchedVariableIds).toEqual(["flag"]);
    expect(changed.refreshRequested).toBe(true);
  });

  it("reports commands that the preview host must delegate", () => {
    const module = moduleFixture();
    module.events.push({
      id: "open-resource",
      trigger: { kind: "widget", widgetId: "map", eventId: "selection_change" },
      effects: [{ kind: "open_resource", resourceType: "map", resourceId: "resource" }]
    });
    const compiled = compileWorkshopModule(module);
    const result = executeWorkshopCanonicalEvent({
      compiled,
      currentPageId: "main",
      runtimeValues: {},
      state: createWorkshopRuntimeState(module),
      trigger: { kind: "widget", widgetId: "map", eventId: "selection_change" }
    });
    expect(result.unsupportedCommands).toEqual(["open_resource"]);
  });
});

function moduleFixture(): WorkshopModule {
  return {
    id: "module",
    name: "Module",
    variables: [{
      id: "flag",
      name: "Flag",
      type: { kind: "boolean" },
      definition: { kind: "static", value: false }
    }],
    widgets: [{
      id: "map",
      kind: "map",
      name: "Map",
      inputs: {},
      outputs: {},
      configuration: {}
    }],
    layout: {
      pages: [
        { id: "main", title: "Main", root: { id: "main-root", kind: "container", direction: "columns", children: [] } },
        { id: "details", title: "Details", root: { id: "details-root", kind: "container", direction: "columns", children: [] } }
      ],
      overlays: []
    },
    events: [
      {
        id: "load",
        trigger: { kind: "module_load" },
        effects: [{ kind: "navigate_page", pageId: "details" }]
      },
      {
        id: "map-draw",
        trigger: { kind: "widget", widgetId: "map", eventId: "drawn_shapes_change" },
        effects: [
          { kind: "set_variable", targetVariableId: "flag", value: true },
          { kind: "refresh_data" }
        ]
      }
    ],
    settings: {
      defaultPageId: "main",
      routing: { enabled: false, preservePage: false },
      stateSaving: { enabled: false, preservePage: false }
    }
  };
}
