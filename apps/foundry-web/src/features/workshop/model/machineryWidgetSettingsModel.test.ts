import { describe, expect, it } from "vitest";
import {
  addMachineryColorRule,
  addMachineryMetricView,
  defaultMachineryWidgetSettings,
  moveMachineryColorRule,
  moveMachineryMetricView,
  patchMachineryColorRule,
  patchMachineryMetricView,
  patchMachineryWidgetSettings,
  removeMachineryColorRule,
  removeMachineryMetricView,
} from "./machineryWidgetSettingsModel";

describe("Machinery widget settings model", () => {
  it("starts with the four official metric views and defaults deviations off", () => {
    const settings = defaultMachineryWidgetSettings();
    expect(settings.metricViews.map((view) => view.id)).toEqual([
      "historical-count",
      "current-count",
      "historical-duration",
      "current-duration",
    ]);
    expect(settings.showDeviations).toBe(false);
    expect(settings.includeDeviationsInOutput).toBe(false);
  });

  it("keeps the active view valid after updates and removal", () => {
    const settings = defaultMachineryWidgetSettings();
    const added = addMachineryMetricView(settings);
    expect(added.activeMetricViewId).toBe("custom-view");
    const renamed = patchMachineryMetricView(added, "custom-view", {
      label: "Outlier review",
      nodeMetric: "current-duration",
    });
    const removed = removeMachineryMetricView(renamed, "custom-view");
    expect(removed.activeMetricViewId).toBe("historical-count");
    expect(removed.metricViews).toHaveLength(4);
  });

  it("falls back to the first remaining metric when the active id is stale", () => {
    const settings = defaultMachineryWidgetSettings();
    const patched = patchMachineryWidgetSettings(settings, {
      activeMetricViewId: "does-not-exist",
    });
    expect(patched.activeMetricViewId).toBe("historical-count");
  });

  it("reorders metric views without changing the active view", () => {
    const settings = defaultMachineryWidgetSettings();
    const moved = moveMachineryMetricView(settings, "historical-duration", -1);
    expect(moved.metricViews.map((view) => view.id)).toEqual([
      "historical-count",
      "historical-duration",
      "current-count",
      "current-duration",
    ]);
    expect(moved.activeMetricViewId).toBe("historical-count");
    expect(moveMachineryMetricView(moved, "historical-count", -1)).toBe(moved);
    expect(moveMachineryMetricView(moved, "current-duration", 1)).toBe(moved);
  });

  it("keeps conditional color rules ordered and valid", () => {
    const settings = defaultMachineryWidgetSettings();
    const withRule = addMachineryColorRule(settings, "historical-count");
    expect(withRule.metricViews[0]?.conditionalColoring).toEqual([
      { id: "color-1", operator: "gte", threshold: 0, color: "red" },
    ]);
    const edited = patchMachineryColorRule(withRule, "historical-count", "color-1", {
      threshold: 12,
      color: "orange",
    });
    const second = addMachineryColorRule(edited, "historical-count");
    expect(second.metricViews[0]?.conditionalColoring?.map((rule) => rule.id)).toEqual([
      "color-1",
      "color-2",
    ]);
    const moved = moveMachineryColorRule(second, "historical-count", "color-2", -1);
    expect(moved.metricViews[0]?.conditionalColoring?.map((rule) => rule.id)).toEqual([
      "color-2",
      "color-1",
    ]);
    const removed = removeMachineryColorRule(moved, "historical-count", "color-2");
    expect(removed.metricViews[0]?.conditionalColoring).toHaveLength(1);
  });
});
