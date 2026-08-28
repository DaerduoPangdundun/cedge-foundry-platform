export const DATASET_PREVIEW_CREATE_ROUTE_PARAM = "create";
export const DATASET_PREVIEW_OBJECT_CREATE_ROUTE_VALUE = "objectType";
export const DATASET_PREVIEW_TAB_ROUTE_PARAM = "datasetTab";
export const DATASET_PREVIEW_COMPARE_ROUTE_PARAM = "datasetCompare";
export type DatasetPreviewRouteTab = "preview" | "history" | "details" | "health" | "compare";

const DATASET_PREVIEW_ROUTE_TABS = new Set<DatasetPreviewRouteTab>([
  "preview",
  "history",
  "details",
  "health",
  "compare"
]);

export function datasetPreviewTabRouteTargetFromHref(
  href = typeof window === "undefined" ? null : window.location.href
): DatasetPreviewRouteTab {
  if (!href) return "preview";
  const value = new URL(href, "http://localhost").searchParams.get(DATASET_PREVIEW_TAB_ROUTE_PARAM)?.trim();
  return value && DATASET_PREVIEW_ROUTE_TABS.has(value as DatasetPreviewRouteTab)
    ? value as DatasetPreviewRouteTab
    : "preview";
}

export function datasetPreviewUrlWithTabRouteTarget(href: string, tab: DatasetPreviewRouteTab): string {
  const url = new URL(href, "http://localhost");
  if (tab === "preview") {
    url.searchParams.delete(DATASET_PREVIEW_TAB_ROUTE_PARAM);
  } else {
    url.searchParams.set(DATASET_PREVIEW_TAB_ROUTE_PARAM, tab);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export function setDatasetPreviewTabRouteTarget(tab: DatasetPreviewRouteTab): void {
  if (typeof window === "undefined") return;
  window.history.replaceState(
    window.history.state,
    "",
    datasetPreviewUrlWithTabRouteTarget(window.location.href, tab)
  );
}

export function datasetPreviewCompareRouteTargetFromHref(
  href = typeof window === "undefined" ? null : window.location.href
): string {
  if (!href) return "";
  return new URL(href, "http://localhost").searchParams.get(DATASET_PREVIEW_COMPARE_ROUTE_PARAM)?.trim() ?? "";
}

export function datasetPreviewUrlWithCompareRouteTarget(href: string, target: string): string {
  const url = new URL(href, "http://localhost");
  const routeTarget = target.trim();
  if (routeTarget) {
    url.searchParams.set(DATASET_PREVIEW_COMPARE_ROUTE_PARAM, routeTarget);
  } else {
    url.searchParams.delete(DATASET_PREVIEW_COMPARE_ROUTE_PARAM);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export function setDatasetPreviewCompareRouteTarget(target: string): void {
  if (typeof window === "undefined") return;
  window.history.replaceState(
    window.history.state,
    "",
    datasetPreviewUrlWithCompareRouteTarget(window.location.href, target)
  );
}

export function datasetPreviewCreateRouteTargetFromHref(
  href = typeof window === "undefined" ? null : window.location.href
): string | null {
  if (!href) return null;
  const value = new URL(href, "http://localhost").searchParams.get(DATASET_PREVIEW_CREATE_ROUTE_PARAM)?.trim();
  return value || null;
}

export function datasetPreviewUrlWithoutCreateRouteTarget(href: string): string {
  const url = new URL(href, "http://localhost");
  url.searchParams.delete(DATASET_PREVIEW_CREATE_ROUTE_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function datasetPreviewUrlWithCreateRouteTarget(href: string, target: string): string {
  const url = new URL(href, "http://localhost");
  const routeTarget = target.trim();
  if (routeTarget) {
    url.searchParams.set(DATASET_PREVIEW_CREATE_ROUTE_PARAM, routeTarget);
  } else {
    url.searchParams.delete(DATASET_PREVIEW_CREATE_ROUTE_PARAM);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export function clearDatasetPreviewCreateRouteTarget(): void {
  if (typeof window === "undefined") return;
  window.history.replaceState(
    window.history.state,
    "",
    datasetPreviewUrlWithoutCreateRouteTarget(window.location.href)
  );
}

export function setDatasetPreviewCreateRouteTarget(target: string): void {
  if (typeof window === "undefined") return;
  window.history.replaceState(
    window.history.state,
    "",
    datasetPreviewUrlWithCreateRouteTarget(window.location.href, target)
  );
}
