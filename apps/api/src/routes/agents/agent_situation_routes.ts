import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema } from "../../http/route_helpers.js";
import { requireRoutePermission, requireRouteUser } from "../route_auth.js";
import { PLATFORM_PERMISSION_AGENT_RUN } from "../../platform/identity/platform_auth.js";
import { currentAgentObjectSecurityContext, currentAgentReadFilters, requireAgentProjectAccess, requireAgentResourceScope, withCurrentAgentActor, withVerifiedAgentProjectAccess, type AgentRouteContext } from "./agent_route_common.js";
import { situationCreateSchema, situationMonitorCommandSchema, situationCaseCommandSchema, situationPageSchema, situationHistorySchema,situationInvestigationSchema,situationPolicySchema } from "./agent_situation_request_schemas.js";
import {situationResponseRequestSchema} from "../../platform/agent-supervision/platform_agent_supervision.js";

export async function handleAgentSituationRoutes(req: IncomingMessage, res: ServerResponse, url: URL, ctx: AgentRouteContext): Promise<boolean> {
  const root = "/api/agents/:agentId/supervision/monitors";
  const wallSources=matchRoutePath(url,`${root}/cad-wall-sources`);
  const policy=matchRoutePath(url,`${root}/:monitorId/policy`);
  const responses=matchRoutePath(url,`${root}/:monitorId/cases/:caseId/responses`);
  const collection = matchRoutePath(url, root), item = matchRoutePath(url, `${root}/:monitorId`),
    commands = matchRoutePath(url, `${root}/:monitorId/commands`), cases = matchRoutePath(url, `${root}/:monitorId/cases`),
    subject = matchRoutePath(url, `${root}/:monitorId/cases/:caseId`), caseCommands = matchRoutePath(url, `${root}/:monitorId/cases/:caseId/commands`),
    evidence = matchRoutePath(url, `${root}/:monitorId/cases/:caseId/evidence`),
    investigations=matchRoutePath(url,`${root}/:monitorId/cases/:caseId/investigations`),
    caseControls = matchRoutePath(url, `${root}/:monitorId/cases/:caseId/controls`), monitorControls = matchRoutePath(url, `${root}/:monitorId/controls`);
  const route = wallSources ?? responses ?? policy ?? investigations ?? evidence ?? caseControls ?? monitorControls ?? caseCommands ?? subject ?? cases ?? commands ?? item ?? collection;
  if (!route) return false;
  res.setHeader("Cache-Control", "no-store");
  const service = ctx.agents.supervision?.situations;
  if (!service) throw new HttpRouteError("Situation supervision is unavailable", 503);
  const write = req.method !== "GET";
  if (write) await requireRoutePermission(req, ctx.auth, PLATFORM_PERMISSION_AGENT_RUN, "Situation controls require Agent run permission");
  else await requireRouteUser(req, ctx.auth);
  const base = requireAgentResourceScope(await currentAgentReadFilters(req, ctx.auth, url));
  const access = await requireAgentProjectAccess(req, ctx, base, write ? "write" : "read");
  const actor = await withCurrentAgentActor(req, ctx.auth, {});
  const scope = withVerifiedAgentProjectAccess({ ...base, ...actor }, access.accessOptions);
  if(wallSources){
    if(req.method!=="GET")throw new HttpRouteError("Unsupported situation operation",405);
    const jobId=url.searchParams.get("jobId"),resourceId=url.searchParams.get("sourceResourceId");
    if((jobId!==null||resourceId!==null)&&(!jobId||!/^[a-f0-9]{64}$/u.test(jobId)||!resourceId||resourceId.length>512||/[\u0000-\u001F\u007F]/u.test(resourceId)))
      throw new HttpRouteError("Invalid CAD wall snapshot selector",400);
    sendJson(res,await service.wallSources(route.agentId,scope,await currentAgentObjectSecurityContext(req,url,ctx),
      jobId&&resourceId?{jobId,resourceId}:undefined));
    return true;
  }
  const page = () => {
    const parsed = situationPageSchema.safeParse({ ...(url.searchParams.has("limit") ? { limit: url.searchParams.get("limit") } : {}),
      ...(url.searchParams.has("after") ? { after: url.searchParams.get("after") } : {}) });
    if (!parsed.success) throw new HttpRouteError("Invalid situation page", 400);
    return parsed.data;
  };
  if (collection && req.method === "POST") {
    sendJson(res, await service.create(route.agentId, scope, await readJsonBodyWithSchema(req, situationCreateSchema), await currentAgentObjectSecurityContext(req, url, ctx)));
    return true;
  }
  if (collection && req.method === "GET") { sendJson(res, await service.list(route.agentId, scope, page())); return true; }
  const id = route.monitorId;
  if (!id) throw new HttpRouteError("Monitor not found", 404);
  if(policy&&req.method==="POST"){
    if(!service.policy)throw new HttpRouteError("Situation policy controls are unavailable",503);
    sendJson(res,await service.policy(route.agentId,id,scope,await readJsonBodyWithSchema(req,situationPolicySchema),await currentAgentObjectSecurityContext(req,url,ctx)));
    return true;
  }
  if(investigations&&req.method==="POST"){
    sendJson(res,await service.investigate(route.agentId,id,route.caseId!,scope,await readJsonBodyWithSchema(req,situationInvestigationSchema),await currentAgentObjectSecurityContext(req,url,ctx)));
    return true;
  }
  if(responses&&req.method==="POST"){
    sendJson(res,await service.respond(route.agentId,id,route.caseId!,scope,await readJsonBodyWithSchema(req,situationResponseRequestSchema),await currentAgentObjectSecurityContext(req,url,ctx)));
    return true;
  }
  if ((evidence || caseControls || monitorControls) && req.method === "GET") {
    const parsed = situationHistorySchema.safeParse({ ...(url.searchParams.has("limit") ? {limit:url.searchParams.get("limit")} : {}),
      ...(url.searchParams.has("after") ? {after:url.searchParams.get("after")} : {}) });
    if (!parsed.success) throw new HttpRouteError("Invalid situation history page", 400);
    sendJson(res, await service.history(route.agentId,id,scope,{...parsed.data,kind:evidence?"evidence":"controls",...(route.caseId?{caseId:route.caseId}:{})},await currentAgentObjectSecurityContext(req,url,ctx)));
    return true;
  }
  if (item && req.method === "GET") { sendJson(res, await service.get(route.agentId, id, scope,()=>currentAgentObjectSecurityContext(req,url,ctx))); return true; }
  if (commands && req.method === "POST") {
    sendJson(res, await service.command(route.agentId, id, scope, await readJsonBodyWithSchema(req, situationMonitorCommandSchema), await currentAgentObjectSecurityContext(req, url, ctx)));
    return true;
  }
  if (cases && req.method === "GET") {
    sendJson(res, await service.listCases(route.agentId, id, scope, page(), await currentAgentObjectSecurityContext(req, url, ctx))); return true;
  }
  if (subject && req.method === "GET") {
    sendJson(res, await service.getCase(route.agentId, id, route.caseId!, scope, await currentAgentObjectSecurityContext(req, url, ctx))); return true;
  }
  if (caseCommands && req.method === "POST") {
    sendJson(res, await service.caseCommand(route.agentId, id, route.caseId!, scope, await readJsonBodyWithSchema(req, situationCaseCommandSchema), await currentAgentObjectSecurityContext(req, url, ctx))); return true;
  }
  throw new HttpRouteError("Unsupported situation operation", 405);
}
