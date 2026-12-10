import type { IncomingMessage } from "node:http";
import { matchRoutePath } from "../../http/route_helpers.js";
import type { RouteProjectAccessMode } from "../access/route_project_access.js";

export type DataConnectionSourceAccessMode = "read" | "operate" | "manage";

export interface DataConnectionRouteModeRule {
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  path?: string;
  pathPrefix?: string;
  pathnamePattern?: RegExp;
  projectMode: RouteProjectAccessMode;
  sourceAccessMode?: DataConnectionSourceAccessMode;
}

const SOURCE_MANAGE_RULES: DataConnectionRouteModeRule[] = [
  { method: "PATCH", path: "/api/data-connection/sources/:resourceId/identity", projectMode: "write", sourceAccessMode: "manage" },
  { method: "PATCH", path: "/api/data-connection/sources/:resourceId/configuration", projectMode: "write", sourceAccessMode: "manage" },
  { method: "PATCH", path: "/api/data-connection/sources/:resourceId/security", projectMode: "write", sourceAccessMode: "manage" },
  { method: "DELETE", path: "/api/data-connection/sources/:sourceId", projectMode: "write", sourceAccessMode: "manage" }
];

export const DATA_CONNECTION_ROUTE_MODE_RULES: DataConnectionRouteModeRule[] = [
  ...SOURCE_MANAGE_RULES,
  { method: "DELETE", path: "/api/data-connection/sync-schedules/:scheduleId", projectMode: "write" },
  { method: "PUT", path: "/api/data-connection/source-mirror-alert-subscription", projectMode: "write" },
  { method: "PUT", path: "/api/data-connection/streams/:streamId/alert-subscription", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/sources", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/streams", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/streams/:streamId/edge-ingest", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/streams/:streamId/control", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/streams/:streamId/alerts/reconcile", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/sources/save-discovered", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/source-credentials/rotate", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/syncs/run", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/sync-schedules", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/sync-schedules/drain", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/operations", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/source-mirror-runs", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/source-mirror-checkpoints/drain", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/source-mirror-checkpoints/:checkpointId/control", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/source-mirror-alerts/reconcile", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/writeback", projectMode: "write" },
  {
    method: "POST",
    pathnamePattern: /^\/api\/data-connection\/mirror-schema-reviews\/[^/]+\/decision$/u,
    projectMode: "write"
  },
  { method: "POST", pathPrefix: "/api/data-connection/writeback/proposals/", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/agents/register", projectMode: "write" },
  { method: "POST", path: "/api/data-connection/agents/heartbeat", projectMode: "write" }
];

function matchesDataConnectionRouteModeRule(
  request: IncomingMessage,
  url: URL,
  rule: DataConnectionRouteModeRule
): boolean {
  if (request.method !== rule.method) return false;
  if (rule.path !== undefined) return Boolean(matchRoutePath(url, rule.path));
  if (rule.pathPrefix !== undefined) return url.pathname.startsWith(rule.pathPrefix);
  if (rule.pathnamePattern !== undefined) return rule.pathnamePattern.test(url.pathname);
  return false;
}

export function dataConnectionProjectAccessMode(request: IncomingMessage, url: URL): RouteProjectAccessMode {
  for (const rule of DATA_CONNECTION_ROUTE_MODE_RULES) {
    if (matchesDataConnectionRouteModeRule(request, url, rule)) return rule.projectMode;
  }
  return "read";
}

export function dataConnectionSourceAccessMode(
  request: IncomingMessage,
  url: URL,
  projectMode: RouteProjectAccessMode
): DataConnectionSourceAccessMode {
  for (const rule of DATA_CONNECTION_ROUTE_MODE_RULES) {
    if (!matchesDataConnectionRouteModeRule(request, url, rule)) continue;
    return rule.sourceAccessMode ?? (projectMode === "write" ? "operate" : "read");
  }
  return projectMode === "write" ? "operate" : "read";
}
