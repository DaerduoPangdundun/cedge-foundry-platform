import { lazy, Suspense } from "react";
import { isAgentLiteRoute } from "../features/agent-lite/agentLiteRoute";
import { isMarketingHomeRoute, marketingPublicPage } from "./PublicMarketingRoutes";

const FoundryWorkspaceApp = lazy(() =>
  import("./App").then((module) => ({ default: module.FoundryWorkspaceApp }))
);

const PublicMarketingApp = lazy(() =>
  import("./PublicMarketingApp").then((module) => ({ default: module.PublicMarketingApp }))
);

const AgentLiteSessionPage = lazy(() =>
  import("../features/agent-lite/AgentLiteSessionPage").then((module) => ({ default: module.AgentLiteSessionPage }))
);

function RouteLoadingFallback() {
  return (
    <main aria-busy="true" aria-label="Loading application" className="workspace-section-loading" role="status">
      <div className="workspace-section-loading__content">
        <span className="app-route-loading__indicator" aria-hidden="true" />
      </div>
    </main>
  );
}

/**
 * Keep the public and lightweight routes independent from the authenticated
 * workspace graph. Importing App.tsx at bootstrap made every visitor parse the
 * full workspace controller before React could choose the actual route.
 */
export function AppEntry() {
  const href = typeof window === "undefined" ? "http://localhost/foundry/" : window.location.href;
  const route = appEntryRoute(href);

  if (route === "marketing") {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <PublicMarketingApp page={marketingPublicPage(href)} />
      </Suspense>
    );
  }

  if (route === "agentLite") {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <AgentLiteSessionPage />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <FoundryWorkspaceApp />
    </Suspense>
  );
}

export type AppEntryRoute = "marketing" | "agentLite" | "workspace";

export function appEntryRoute(href: string): AppEntryRoute {
  if (isMarketingHomeRoute(href)) return "marketing";
  const url = new URL(href, "http://localhost");
  return isAgentLiteRoute(url.search) ? "agentLite" : "workspace";
}
