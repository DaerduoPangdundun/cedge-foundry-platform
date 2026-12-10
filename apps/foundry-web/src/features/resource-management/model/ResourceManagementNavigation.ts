import type { MessageKey } from "../../../i18n/core";

export type ResourceManagementViewId =
  | "overview"
  | "analysis"
  | "anomalies"
  | "budgets"
  | "usageAccounts"
  | "resourceQueues"
  | "aipUsage"
  | "inventory";

export type ResourceManagementNavigationItem = {
  descriptionKey: MessageKey;
  icon: string;
  id: ResourceManagementViewId;
  labelKey: MessageKey;
};

export type ResourceManagementNavigationGroup = {
  id: "explore" | "monitor" | "allocate" | "platform";
  labelKey: MessageKey;
  items: ResourceManagementNavigationItem[];
};

export const resourceManagementNavigationGroups: ResourceManagementNavigationGroup[] = [
  {
    id: "explore",
    labelKey: "resourceManagement.nav.explore",
    items: [
      {
        id: "overview",
        icon: "dashboard",
        labelKey: "resourceManagement.overview",
        descriptionKey: "resourceManagement.view.overview.description"
      },
      {
        id: "analysis",
        icon: "timeline-area-chart",
        labelKey: "resourceManagement.analysis",
        descriptionKey: "resourceManagement.view.analysis.description"
      }
    ]
  },
  {
    id: "monitor",
    labelKey: "resourceManagement.nav.monitor",
    items: [
      {
        id: "anomalies",
        icon: "issue",
        labelKey: "resourceManagement.anomalyDetectionTitle",
        descriptionKey: "resourceManagement.view.anomalies.description"
      },
      {
        id: "budgets",
        icon: "dollar",
        labelKey: "resourceManagement.budgetsTitle",
        descriptionKey: "resourceManagement.view.budgets.description"
      }
    ]
  },
  {
    id: "allocate",
    labelKey: "resourceManagement.nav.allocate",
    items: [
      {
        id: "usageAccounts",
        icon: "people",
        labelKey: "resourceManagement.usageAccounts",
        descriptionKey: "resourceManagement.view.usageAccounts.description"
      },
      {
        id: "resourceQueues",
        icon: "flag",
        labelKey: "resourceManagement.resourceQueues",
        descriptionKey: "resourceManagement.view.resourceQueues.description"
      }
    ]
  },
  {
    id: "platform",
    labelKey: "resourceManagement.nav.platform",
    items: [
      {
        id: "aipUsage",
        icon: "timeline-events",
        labelKey: "resourceManagement.aipUsageLimits",
        descriptionKey: "resourceManagement.view.aipUsage.description"
      },
      {
        id: "inventory",
        icon: "database",
        labelKey: "resourceManagement.inventoryNav",
        descriptionKey: "resourceManagement.view.inventory.description"
      }
    ]
  }
];

const resourceManagementViewIds = new Set<ResourceManagementViewId>(
  resourceManagementNavigationGroups.flatMap((group) => group.items.map((item) => item.id))
);

export function isResourceManagementViewId(value: string | null | undefined): value is ResourceManagementViewId {
  return Boolean(value && resourceManagementViewIds.has(value as ResourceManagementViewId));
}

export function resourceManagementViewFromSearch(search: string): ResourceManagementViewId {
  const value = new URLSearchParams(search).get("resourceView");
  return isResourceManagementViewId(value) ? value : "overview";
}

export function searchForResourceManagementView(search: string, view: ResourceManagementViewId): string {
  const params = new URLSearchParams(search);
  if (view === "overview") params.delete("resourceView");
  else params.set("resourceView", view);
  const next = params.toString();
  return next ? `?${next}` : "";
}

export function resourceManagementNavigationItem(view: ResourceManagementViewId): ResourceManagementNavigationItem {
  return resourceManagementNavigationGroups
    .flatMap((group) => group.items)
    .find((item) => item.id === view) ?? resourceManagementNavigationGroups[0].items[0];
}
