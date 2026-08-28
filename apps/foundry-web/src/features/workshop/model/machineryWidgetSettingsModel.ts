import {
  isMachineryWidgetSettings,
  type MachineryMetricView,
  type MachineryMetricColorRule,
  type MachineryWidgetSettings,
} from "#shared/machinery";

export function defaultMachineryWidgetSettings(): MachineryWidgetSettings {
  return {
    metricViews: [
      metricView("historical-count", "Historical count", "transition-count"),
      metricView("current-count", "Current count"),
      metricView("historical-duration", "Historical duration", "median-duration"),
      metricView("current-duration", "Current duration"),
    ],
    activeMetricViewId: "historical-count",
    conformanceFiltering: true,
    showTransitionNodes: true,
    showSubprocesses: true,
    showDeviations: false,
    includeDeviationsInOutput: false,
    nodeSelection: "current",
    edgeSelection: "ever",
    analysisPanel: "paths",
  };
}

export function machineryWidgetSettingsFromUnknown(value: unknown): MachineryWidgetSettings {
  return isMachineryWidgetSettings(value)
    ? value
    : defaultMachineryWidgetSettings();
}

export function patchMachineryWidgetSettings(
  settings: MachineryWidgetSettings,
  patch: Partial<MachineryWidgetSettings>,
): MachineryWidgetSettings {
  const next = { ...settings, ...patch };
  const activeMetricViewId = next.metricViews.some(
    (view) => view.id === next.activeMetricViewId,
  )
    ? next.activeMetricViewId
    : next.metricViews[0]?.id ?? "historical-count";
  return { ...next, activeMetricViewId };
}

export function patchMachineryMetricView(
  settings: MachineryWidgetSettings,
  viewId: string,
  patch: Partial<MachineryMetricView>,
): MachineryWidgetSettings {
  return patchMachineryWidgetSettings(settings, {
    metricViews: settings.metricViews.map((view) =>
      view.id === viewId ? { ...view, ...patch } : view,
    ),
  });
}

export function addMachineryMetricView(
  settings: MachineryWidgetSettings,
): MachineryWidgetSettings {
  const baseId = "custom-view";
  let suffix = 1;
  let id = baseId;
  const existing = new Set(settings.metricViews.map((view) => view.id));
  while (existing.has(id)) id = `${baseId}-${suffix++}`;
  const view = metricView(id, `Custom view ${suffix - 1}`);
  return patchMachineryWidgetSettings(settings, {
    metricViews: [...settings.metricViews, view],
    activeMetricViewId: id,
  });
}

export function removeMachineryMetricView(
  settings: MachineryWidgetSettings,
  viewId: string,
): MachineryWidgetSettings {
  if (settings.metricViews.length <= 1) return settings;
  return patchMachineryWidgetSettings(settings, {
    metricViews: settings.metricViews.filter((view) => view.id !== viewId),
  });
}

/**
 * Reorders the persisted metric-view list. The order is part of the Workshop
 * contract because it controls both the cycling order and the builder's
 * presentation of the configured views.
 */
export function moveMachineryMetricView(
  settings: MachineryWidgetSettings,
  viewId: string,
  offset: -1 | 1,
): MachineryWidgetSettings {
  const views = [...settings.metricViews];
  const currentIndex = views.findIndex((view) => view.id === viewId);
  const nextIndex = currentIndex + offset;
  if (currentIndex < 0 || nextIndex < 0 || nextIndex >= views.length) return settings;
  [views[currentIndex], views[nextIndex]] = [views[nextIndex]!, views[currentIndex]!];
  return patchMachineryWidgetSettings(settings, { metricViews: views });
}

export function addMachineryColorRule(
  settings: MachineryWidgetSettings,
  viewId: string,
): MachineryWidgetSettings {
  const view = settings.metricViews.find((candidate) => candidate.id === viewId);
  if (!view) return settings;
  const current = view.conditionalColoring ?? [];
  let suffix = current.length + 1;
  let id = `color-${suffix}`;
  const existing = new Set(current.map((rule) => rule.id));
  while (existing.has(id)) id = `color-${++suffix}`;
  return patchMachineryMetricView(settings, viewId, {
    conditionalColoring: [
      ...current,
      { id, operator: "gte", threshold: 0, color: "red" },
    ],
  });
}

export function patchMachineryColorRule(
  settings: MachineryWidgetSettings,
  viewId: string,
  ruleId: string,
  patch: Partial<MachineryMetricColorRule>,
): MachineryWidgetSettings {
  const view = settings.metricViews.find((candidate) => candidate.id === viewId);
  if (!view) return settings;
  return patchMachineryMetricView(settings, viewId, {
    conditionalColoring: (view.conditionalColoring ?? []).map((rule) =>
      rule.id === ruleId ? { ...rule, ...patch } : rule,
    ),
  });
}

export function removeMachineryColorRule(
  settings: MachineryWidgetSettings,
  viewId: string,
  ruleId: string,
): MachineryWidgetSettings {
  const view = settings.metricViews.find((candidate) => candidate.id === viewId);
  if (!view) return settings;
  return patchMachineryMetricView(settings, viewId, {
    conditionalColoring: (view.conditionalColoring ?? []).filter((rule) => rule.id !== ruleId),
  });
}

export function moveMachineryColorRule(
  settings: MachineryWidgetSettings,
  viewId: string,
  ruleId: string,
  offset: -1 | 1,
): MachineryWidgetSettings {
  const view = settings.metricViews.find((candidate) => candidate.id === viewId);
  if (!view) return settings;
  const rules = [...(view.conditionalColoring ?? [])];
  const currentIndex = rules.findIndex((rule) => rule.id === ruleId);
  const nextIndex = currentIndex + offset;
  if (currentIndex < 0 || nextIndex < 0 || nextIndex >= rules.length) return settings;
  [rules[currentIndex], rules[nextIndex]] = [rules[nextIndex]!, rules[currentIndex]!];
  return patchMachineryMetricView(settings, viewId, { conditionalColoring: rules });
}

function metricView(
  id: string,
  label: string,
  edgeMetric?: MachineryMetricView["edgeMetric"],
): MachineryMetricView {
  const nodeMetric: MachineryMetricView["nodeMetric"] =
    id === "current-count"
      ? "current-count"
      : id === "historical-duration"
        ? "historical-duration"
        : id === "current-duration"
          ? "current-duration"
          : "historical-count";
  return {
    id,
    label,
    nodeMetric,
    ...(edgeMetric ? { edgeMetric, sankeyEdges: edgeMetric === "transition-count" } : {}),
    format: {
      style: id.includes("duration") ? "duration" : "number",
      decimals: id.includes("duration") ? 1 : 0,
      compact: true,
    },
  };
}
