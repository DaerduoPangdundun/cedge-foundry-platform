import type { PlatformAssetGraphNode } from "#shared/asset-graph";

export function platformAssetNodeTargetPath(
  node: Pick<PlatformAssetGraphNode, "route">,
  currentHref: string
): string | null {
  const route = node.route?.trim();
  if (!route) return null;
  try {
    const current = new URL(currentHref);
    const target = new URL(route, current);
    if (target.origin !== current.origin || target.pathname !== "/foundry/") return null;
    if (!target.searchParams.get("section")?.trim()) return null;
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return null;
  }
}

export function navigateToPlatformAssetNode(
  node: Pick<PlatformAssetGraphNode, "route">,
  browserWindow: Window = window
): boolean {
  const target = platformAssetNodeTargetPath(node, browserWindow.location.href);
  if (!target) return false;
  browserWindow.history.pushState(browserWindow.history.state, "", target);
  browserWindow.dispatchEvent(new PopStateEvent("popstate", { state: browserWindow.history.state }));
  return true;
}
