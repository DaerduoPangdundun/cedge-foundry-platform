import { describe, expect, it } from "vitest";
import { vi } from "vitest";
import type { ActionType } from "../../../shared/types";
import {
  runWorkshopMapRuntimeEvent,
  workshopMapEventNavigationPageId
} from "./workshopMapEvents";

describe("Workshop Map events", () => {
  const bindings = [{
    trigger: "selected_objects_change" as const,
    effect: { type: "navigate_page" as const, pageId: "details" }
  }];

  it("resolves a configured page for the matching event", () => {
    expect(workshopMapEventNavigationPageId(
      bindings,
      "selected_objects_change",
      new Set(["details"])
    )).toBe("details");
  });

  it("does not navigate for another trigger or a removed page", () => {
    expect(workshopMapEventNavigationPageId(
      bindings,
      "selected_action_application",
      new Set(["details"])
    )).toBeUndefined();
    expect(workshopMapEventNavigationPageId(
      bindings,
      "selected_objects_change",
      new Set()
    )).toBeUndefined();
  });

  it("navigates and submits the configured Action with the real Saved map RID", () => {
    const selectPage = vi.fn();
    const submitAction = vi.fn();
    const widget = {
      id: "map",
      kind: "map" as const,
      sectionId: "main",
      mapEventBindings: bindings,
      mapCreatedActionId: "save-map",
      mapCreatedActionSavedMapRidParameterId: "mapRid"
    };
    runWorkshopMapRuntimeEvent({
      actions: [{ id: "save-map", parameters: [] } as unknown as ActionType],
      event: { trigger: "create_new_map", savedMapRid: "ri.map.123" },
      pages: [{ id: "details", title: "Details" }],
      selectPage,
      submitAction,
      widget
    });
    expect(submitAction).toHaveBeenCalledWith(
      widget,
      expect.objectContaining({ id: "save-map" }),
      { mapRid: "ri.map.123" }
    );
  });
});
