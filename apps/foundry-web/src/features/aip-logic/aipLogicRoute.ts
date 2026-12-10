import { aipLogicModeFromUrl, aipLogicModeUrl, parseAipLogicRouteTarget, type AipLogicRouteTarget } from "../../shared/aip-logic-route";
import type { LogicMode } from "./AipLogicModel";
export type {
  AipLogicRouteMode,
  AipLogicRouteTarget
} from "../../shared/aip-logic-route";
export {
  aipLogicModeFromUrl,
  aipLogicModeUrl,
  aipLogicResourcePath,
  aipLogicRouteTargetCanFail,
  parseAipLogicRouteTarget
} from "../../shared/aip-logic-route";


export function initialLogicMode(): LogicMode {
  if (typeof window === "undefined") return "home";
  return aipLogicModeFromUrl(window.location.href);
}

export function initialAipLogicRouteTarget(): AipLogicRouteTarget | null {
  return typeof window === "undefined" ? null : parseAipLogicRouteTarget(window.location.href);
}

export function syncLogicModeToUrl(mode: LogicMode) {
  if (typeof window === "undefined") return;
  window.history.replaceState(null, "", aipLogicModeUrl(window.location.href, mode));
}
