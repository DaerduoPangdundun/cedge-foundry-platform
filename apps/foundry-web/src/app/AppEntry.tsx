import { lazy, Suspense, useEffect } from "react";
import { WorkflowLineageLoading } from "../features/workflow-lineage/loading/WorkflowLineageLoading";
import { isAgentLiteRoute } from "../features/agent-lite/agentLiteRoute";
import { isPublicResultShareRoute } from "../features/result-sharing/publicResultShareModel";
import { legacyCadWorkspaceRedirectPath } from "../shared/cad-workspace-route";

const FoundryWorkspaceApp = lazy(() =>
  import("./App").then((module) => ({ default: module.FoundryWorkspaceApp }))
);
const AgentLiteSessionPage = lazy(() =>
  import("../features/agent-lite/AgentLiteSessionPage").then((module) => ({ default: module.AgentLiteSessionPage }))
);
const FreeApplicationApp = lazy(() =>
  import("../features/free-application/FreeApplicationApp").then((module) => ({ default: module.FreeApplicationApp }))
);
const PublicResultSharePage = lazy(() =>
  import("../features/result-sharing/PublicResultSharePage").then((module) => ({ default: module.PublicResultSharePage }))
);

export function RouteLoadingFallback() {
  if (typeof window !== "undefined" && new URL(window.location.href).searchParams.get("section") === "workflowLineage") {
    return <WorkflowLineageLoading label="Loading application" />;
  }
  return (
    <main aria-busy="true" aria-label="Loading application" className="workspace-section-loading" role="status">
      <div className="workspace-section-loading__content">
        <span className="app-route-loading__indicator" aria-hidden="true" />
      </div>
    </main>
  );
}

export function currentAppHref(): string {
  return typeof window === "undefined" ? "http://localhost/foundry/" : window.location.href;
}

/** The workspace entry also serves application and result-share links. */
export function AppEntry() {
  const href = currentAppHref();
  const cadRedirect = legacyCadWorkspaceRedirectPath(href);
  if (cadRedirect && !isPublicResultShareRoute(href)) return <LegacyCadWorkspaceRedirect path={cadRedirect} />;

  const route = workspaceAppEntryRoute(href);
  const Page = {
    resultShare: PublicResultSharePage,
    freeApplication: FreeApplicationApp,
    agentLite: AgentLiteSessionPage,
    workspace: FoundryWorkspaceApp
  }[route];
  return <Suspense fallback={<RouteLoadingFallback />}><Page /></Suspense>;
}

function LegacyCadWorkspaceRedirect({ path }: { path: string }) {
  useEffect(() => { window.location.replace(path); }, [path]);
  return <RouteLoadingFallback />;
}

export type WorkspaceAppEntryRoute = "agentLite" | "freeApplication" | "resultShare" | "workspace";

export function workspaceAppEntryRoute(href: string): WorkspaceAppEntryRoute {
  if (isPublicResultShareRoute(href)) return "resultShare";
  if (legacyCadWorkspaceRedirectPath(href)) return "workspace";
  const url = new URL(href, "http://localhost");
  const path = url.pathname.replace(/\/+$/u, "");
  if (path === "/free-apps/editor" || path === "/apps" || path.startsWith("/apps/")) return "freeApplication";
  return isAgentLiteRoute(url.search) ? "agentLite" : "workspace";
}
