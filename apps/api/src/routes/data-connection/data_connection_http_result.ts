import type { ServerResponse } from "node:http";
import type {
  DataConnectionRouteControllerOutcome,
  DataConnectionRouteControllerResult
} from "../../data_connection/routes/route_controller.js";
import { sendJson } from "../../http/http.js";

export function dataConnectionRouteControllerHttpStatus(
  outcome: DataConnectionRouteControllerOutcome
): number {
  if (outcome === "not_found") return 404;
  if (outcome === "unavailable") return 501;
  if (outcome === "upstream_failure") return 502;
  return 200;
}

export function sendDataConnectionControllerJson(
  response: ServerResponse,
  result: DataConnectionRouteControllerResult
): void {
  sendJson(response, result.body, dataConnectionRouteControllerHttpStatus(result.outcome));
}
