import type {IncomingMessage, ServerResponse} from "node:http";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import type {PlatformSimulationService} from "../../platform/simulation/simulation_service_contract.js";
import type {SimulationReadAction} from "../../platform/simulation/queries/simulation_read_contract.js";
import {requireRouteSessionUser, routeSessionTenantScope} from "../route_auth.js";
import {requireRouteProjectAccess} from "../access/route_project_access.js";
import {createRouteAipModelAccess} from "../../http/route_aip_model_access.js";
import {sendJson} from "../../http/http.js";
import {HttpRouteError, readPositiveIntegerQueryParam, readOptionalPositiveIntegerQueryParam, sendRouteError} from "../../http/route_helpers.js";
export async function handleSimulationReadProjection(request: IncomingMessage, response: ServerResponse, url: URL,
  context: {simulation: PlatformSimulationService; auth?: PlatformAuthService; projects?: PlatformProjectService}): Promise<boolean> {
  if (request.method !== "GET") return false;
  const scenario = /^\/api\/simulations\/scenarios(?:\/([^/]+)(?:\/(runs))?)?$/u.exec(url.pathname);
  const run = /^\/api\/simulation-runs\/([^/]+)(?:\/(events|metrics|state|proposal-evidence))?$/u.exec(url.pathname);
  if (!scenario && !run) return false;
  try {
    const session = await requireRouteSessionUser(request, context.auth), projectId = url.searchParams.get("projectId")?.trim();
    if (!projectId) throw new HttpRouteError("simulation read access requires projectId",400);
    if (url.searchParams.get("resourceId") || url.searchParams.get("resourceType")) throw new HttpRouteError("simulation project reads cannot expand a resource-scoped request",403);
    await requireRouteProjectAccess(request,{auth:context.auth,projects:context.projects,scope:{projectId},mode:"read",area:"simulation"});
    if (!context.simulation.readProjection) throw new HttpRouteError("simulation source-authorized reads are unavailable",503);
    const action: SimulationReadAction = scenario ? scenario[2] ? "runs" : scenario[1] ? "scenario" : "scenarios" : run![2] === "proposal-evidence" ? "evidence" : (run![2] ?? "run") as SimulationReadAction;
    if (action === "metrics" && url.searchParams.get("scopeId") && !url.searchParams.get("scopeType")) throw new HttpRouteError("simulation metrics scopeType is required when scopeId is provided",400);
    const fromTick = readOptionalPositiveIntegerQueryParam(url,"fromTick"), toTick = readOptionalPositiveIntegerQueryParam(url,"toTick");
    if (action==="metrics" && fromTick !== undefined && toTick !== undefined && fromTick > toTick) throw new HttpRouteError("simulation metrics fromTick cannot be greater than toTick",400);
    const filters = {...Object.fromEntries(["eventType","metricKey","objectTypeId","objectId","scopeType","scopeId"].flatMap(key=>url.searchParams.get(key)?[[key,url.searchParams.get(key)!]]:[])),fromTick,toTick};
    const input = {...routeSessionTenantScope(session),projectId,consumer:createRouteAipModelAccess(request,context.auth!,session),action,filters,
      ...(scenario?.[1] ? {scenarioId:decodeURIComponent(scenario[1])} : {}),...(run?.[1] ? {runId:decodeURIComponent(run[1])} : {})};
    const value = await context.simulation.readProjection(input), limit = Math.min(500,readPositiveIntegerQueryParam(url,"limit",50));
    const rows = value.items.slice(0,limit);
    const generatedAt = new Date().toISOString();
    const body = action === "scenarios" ? {ok:true,kind:"simulation_scenarios",generatedAt,scenarios:rows}
      : action === "scenario" ? {ok:true,kind:"simulation_scenario",generatedAt,scenario:rows[0]}
      : action === "runs" ? {ok:true,kind:"simulation_runs",generatedAt,runs:rows}
      : action === "run" ? {ok:true,kind:"simulation_run",generatedAt,run:rows[0]}
      : action === "evidence" ? {kind:"simulation_proposal_evidence",runId:input.runId,limit,evidence:rows[0]}
      : {ok:true,kind:action === "state"?"simulation_state":`simulation_${action}`,generatedAt,runId:input.runId,items:rows,page:{limit,nextCursor:null}};
    const fresh = await context.simulation.readProjection(input);
    if (fresh.revision !== value.revision) throw new HttpRouteError("simulation source changed during read",409);
    sendJson(response,body); return true;
  } catch(error) {sendRouteError(response,error); return true;}
}
