import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema } from "../../http/route_helpers.js";
import { requireRoutePermission, requireRouteUser } from "../route_auth.js";
import { PLATFORM_PERMISSION_AGENT_RUN } from "../../platform/identity/platform_auth.js";
import { applyAgentResourceScope, currentAgentObjectSecurityContext, currentAgentReadFilters, requireAgentProjectAccess, requireAgentResourceScope, withCurrentAgentActor, withVerifiedAgentProjectAccess, type AgentRouteContext } from "./agent_route_common.js";
import { goalCreateSchema as create, goalInputSchema as input, goalCommandSchema as command, goalReviseSchema as revise, goalPolicySchema as policy } from "./agent_goal_request_schemas.js";
import { handleAgentSituationRoutes } from "./agent_situation_routes.js";
export async function handleAgentGoalRoutes(req: IncomingMessage, res: ServerResponse, url: URL, ctx: AgentRouteContext): Promise<boolean> {
    if (await handleAgentSituationRoutes(req, res, url, ctx)) return true;
    const collection = matchRoutePath(url, "/api/agents/:agentId/goals"), item = matchRoutePath(url, "/api/agents/:agentId/goals/:goalId"), inputs = matchRoutePath(url, "/api/agents/:agentId/goals/:goalId/inputs"), commands = matchRoutePath(url, "/api/agents/:agentId/goals/:goalId/commands"), events = matchRoutePath(url, "/api/agents/:agentId/goals/:goalId/events");
    const policies = matchRoutePath(url, "/api/agents/:agentId/goals/:goalId/policy");
    const specialist = matchRoutePath(url, "/api/agents/:agentId/supervision/specialists/:specialistAgentId");
    const route = specialist ?? policies ?? inputs ?? commands ?? events ?? item ?? collection;
    if (!route)
        return false;
    res.setHeader("Cache-Control", "no-store");
    const service = ctx.agents.supervision;
    if (!service)
        throw new HttpRouteError("Agent supervision is unavailable", 503);
    const write = req.method !== "GET";
    if (write)
        await requireRoutePermission(req, ctx.auth, PLATFORM_PERMISSION_AGENT_RUN, "Agent goals require run permission");
    else
        await requireRouteUser(req, ctx.auth);
    const base = requireAgentResourceScope(await currentAgentReadFilters(req, ctx.auth, url)), access = await requireAgentProjectAccess(req, ctx, base, write ? "write" : "read");
    const actor = await withCurrentAgentActor(req, ctx.auth, {});
    const scope = withVerifiedAgentProjectAccess({ ...base, ...actor }, access.accessOptions);
    if (specialist && req.method === "GET") {
        const resourceId = url.searchParams.get("specialistResourceId")?.trim();
        if (!resourceId || resourceId.length > 200 || resourceId.includes("\0")) throw new HttpRouteError("specialistResourceId required", 400);
        sendJson(res, { ok: true, kind: "agent_specialist_candidate", candidate: await service.inspectSpecialist(route.agentId, scope, { agentId: specialist.specialistAgentId, resourceId }) });
        return true;
    }
    if (collection && req.method === "POST") {
        const body = await readJsonBodyWithSchema(req, create);
        const request = withVerifiedAgentProjectAccess({ ...body, ...scope, ...applyAgentResourceScope(url, {}) }, access.accessOptions);
        const result = await service.create(route.agentId, request, await currentAgentObjectSecurityContext(req, url, ctx));
        sendJson(res, result);
        return true;
    }
    if (collection && req.method === "GET") {
        const conversationId = url.searchParams.get("conversationId");
        if (!conversationId)
            throw new HttpRouteError("conversationId required", 400);
        sendJson(res, { ok: true, kind: "agent_goals", goals: await service.list(route.agentId, conversationId, scope,await currentAgentObjectSecurityContext(req,url,ctx)) });
        return true;
    }
    const goalId = route.goalId;
    if (!goalId)
        throw new HttpRouteError("Goal not found", 404);
    if ((item || events) && req.method === "GET") {
        const result = await service.get(route.agentId, goalId, scope,await currentAgentObjectSecurityContext(req,url,ctx));
        if (events) {
            const after = Number(url.searchParams.get("after") ?? 0);
            if (!Number.isSafeInteger(after) || after < 0)
                throw new HttpRouteError("Invalid event cursor", 400);
            sendJson(res, { ok: true, events: result.view.events.filter(e => e.seq > after), cursor: result.view.events.at(-1)?.seq ?? after, resetRequired: after > 0 && ((result.view.events[0]?.seq ?? after + 1) > after + 1 || after > (result.view.events.at(-1)?.seq ?? 0)) });
        }
        else
            sendJson(res, result);
        return true;
    }
    if (inputs && req.method === "POST") {
        sendJson(res, await service.input(route.agentId, goalId, scope, await readJsonBodyWithSchema(req, input),await currentAgentObjectSecurityContext(req,url,ctx)));
        return true;
    }
    if (commands && req.method === "POST") {
        const body = await readJsonBodyWithSchema(req, command);
        sendJson(res, await service.command(route.agentId, goalId, scope, body.command, body.expectedRevision,await currentAgentObjectSecurityContext(req,url,ctx)));
        return true;
    }
    if (item && req.method === "PATCH") {
        sendJson(res, await service.revise(route.agentId, goalId, scope, await readJsonBodyWithSchema(req, revise),await currentAgentObjectSecurityContext(req,url,ctx)));
        return true;
    }
    if (policies && req.method === "PUT") {
        sendJson(res, await service.policy(route.agentId, goalId, scope, await readJsonBodyWithSchema(req, policy),await currentAgentObjectSecurityContext(req,url,ctx)));
        return true;
    }
    throw new HttpRouteError("Unsupported goal operation", 405);
}
