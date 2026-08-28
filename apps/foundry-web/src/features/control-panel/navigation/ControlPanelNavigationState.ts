import type { ControlPanelFavoriteView, ControlPanelView } from "../shared/types";

const CONTROL_PANEL_VIEW_QUERY_PARAM = "controlPanelView";
const CONTROL_PANEL_MODULE_QUERY_PARAM = "controlPanelModule";
const CONTROL_PANEL_FAVORITES_STORAGE_KEY = "foundry.controlPanel.favoriteViews";

export const defaultControlPanelFavoriteViews: ControlPanelFavoriteView[] = [];
const LEGACY_DEFAULT_FAVORITE_VIEWS = ["aipSettings", "serviceAccounts", "auditLog"] as const;

export function readStoredControlPanelFavoriteViews(): ControlPanelFavoriteView[] {
  if (typeof window === "undefined") return defaultControlPanelFavoriteViews;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(CONTROL_PANEL_FAVORITES_STORAGE_KEY) ?? "null") as unknown;
    if (!Array.isArray(parsed)) return defaultControlPanelFavoriteViews;
    if (
      parsed.length === LEGACY_DEFAULT_FAVORITE_VIEWS.length
      && LEGACY_DEFAULT_FAVORITE_VIEWS.every((view) => parsed.includes(view))
    ) return [];
    const favorites = parsed.filter((item): item is ControlPanelFavoriteView =>
      typeof item === "string" && isControlPanelFavoriteView(item as ControlPanelView)
    );
    return [...new Set(favorites)];
  } catch {
    return defaultControlPanelFavoriteViews;
  }
}

export function writeStoredControlPanelFavoriteViews(favorites: ControlPanelFavoriteView[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(CONTROL_PANEL_FAVORITES_STORAGE_KEY, JSON.stringify(favorites));
}

export function controlPanelViewFromUrl(): ControlPanelView {
  if (typeof window === "undefined") return "home";
  const value = new URL(window.location.href).searchParams.get(CONTROL_PANEL_VIEW_QUERY_PARAM);
  return isControlPanelView(value) ? value : "home";
}

export function controlPanelModuleIdFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  return new URL(window.location.href).searchParams.get(CONTROL_PANEL_MODULE_QUERY_PARAM);
}

export function syncControlPanelNavigationUrl(view: ControlPanelView, moduleId?: string | null): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set("section", "controlPanel");
  if (view === "home") {
    url.searchParams.delete(CONTROL_PANEL_VIEW_QUERY_PARAM);
  } else {
    url.searchParams.set(CONTROL_PANEL_VIEW_QUERY_PARAM, view);
  }
  if (view === "moduleSettings" && moduleId) {
    url.searchParams.set(CONTROL_PANEL_MODULE_QUERY_PARAM, moduleId);
  } else {
    url.searchParams.delete(CONTROL_PANEL_MODULE_QUERY_PARAM);
  }
  window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

export function isControlPanelFavoriteView(view: ControlPanelView): view is ControlPanelFavoriteView {
  return view === "aipSettings"
    || view === "authentication"
    || view === "organizationPermissions"
    || view === "pluginRegistry"
    || view === "sessionManagement"
    || view === "userActivityMetrics"
    || view === "serviceAccounts";
}

function isControlPanelView(value: string | null): value is ControlPanelView {
  return value === "allSettings"
    || value === "actionRegistry"
    || value === "approvals"
    || value === "auditLog"
    || value === "contentSecurityPolicy"
    || value === "contactInformation"
    || value === "codeWorkbook"
    || value === "dataConnection"
    || value === "emailSettings"
    || value === "foundrySuite"
    || value === "governance"
    || value === "logicGovernance"
    || value === "longTurnMemory"
    || value === "networkEgress"
    || value === "search"
    || value === "simulationPlanning"
    || value === "aipSettings"
    || value === "authentication"
    || value === "modelingObjective"
    || value === "objectDatabases"
    || value === "organizationPermissions"
    || value === "platformExperience"
    || value === "persistence"
    || value === "pluginRegistry"
    || value === "resourceManagement"
    || value === "remoteMarketplaceStores"
    || value === "foundryProducts"
    || value === "connectedHubs"
    || value === "runtimeCapabilities"
    || value === "sessionManagement"
    || value === "serviceAccounts"
    || value === "toolboxRegistry"
    || value === "userActivityMetrics"
    || value === "moduleSettings"
    || value === "home";
}
