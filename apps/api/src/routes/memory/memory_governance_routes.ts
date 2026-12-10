import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  PlatformMemoryApprovalRequest,
  PlatformMemoryProposalResponse,
  PlatformMemoryProposalsResponse,
  PlatformMemoryProposalRequest,
  PlatformMemoryRejectRequest,
  PlatformMemorySkillResponse,
  PlatformMemorySkillsResponse
} from "#shared/memory";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam } from "../../http/route_helpers.js";
import { requestIsoTimestampSchema, requestRequiredTextSchema, requestStrictObject } from "../../http/request_schema.js";
import { memoryTenant, requireMemoryAdmin, type MemoryRouteContext } from "./memory_route_common.js";

const memorySourceSchema = requestStrictObject({
  type: requestRequiredTextSchema.max(160),
  ref: requestRequiredTextSchema.optional(),
  note: requestRequiredTextSchema.optional()
});
const memoryProposalRequestSchema = requestStrictObject({
  scope: requestRequiredTextSchema.max(160),
  title: requestRequiredTextSchema.max(512),
  content: z.string().min(1).max(1_048_576),
  tags: z.array(requestRequiredTextSchema.max(160)).max(1_000).optional(),
  source: memorySourceSchema.optional(),
  reviewAt: requestIsoTimestampSchema.optional()
}) satisfies z.ZodType<PlatformMemoryProposalRequest>;
const memoryApprovalRequestSchema = requestStrictObject({
  approvalSecret: z.string().min(1).max(4_096),
  comment: requestRequiredTextSchema.optional()
}) satisfies z.ZodType<PlatformMemoryApprovalRequest>;
const memoryRejectRequestSchema = requestStrictObject({
  reason: requestRequiredTextSchema.optional()
}) satisfies z.ZodType<PlatformMemoryRejectRequest>;

function memoryProposalCursorFromUrl(url: URL) {
  const createdAt = url.searchParams.get("cursorCreatedAt")?.trim() || undefined;
  const proposalId = url.searchParams.get("cursorProposalId")?.trim() || undefined;
  if (!createdAt && !proposalId) return undefined;
  if (!createdAt || !proposalId) {
    throw new HttpRouteError("cursorCreatedAt and cursorProposalId must be provided together", 400);
  }
  return { createdAt, proposalId };
}

function memorySkillCursorFromUrl(url: URL) {
  const name = url.searchParams.get("cursorName")?.trim() || undefined;
  return name ? { name } : undefined;
}

function isMemoryGovernanceRoute(url: URL): boolean {
  return url.pathname === "/api/memory/skills"
    || url.pathname.startsWith("/api/memory/skills/")
    || url.pathname === "/api/memory/proposals"
    || url.pathname.startsWith("/api/memory/proposals/");
}

export async function handleMemoryGovernanceRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: MemoryRouteContext
): Promise<boolean> {
  if (!isMemoryGovernanceRoute(url)) return false;

  const { memory } = context;
  if (request.method === "GET" && url.pathname === "/api/memory/skills") {
    const session = await requireMemoryAdmin(request, context.auth, "skill listing");
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    const cursor = memorySkillCursorFromUrl(url);
    const body: PlatformMemorySkillsResponse = await memory.listSkillsPage({
      ...memoryTenant(session),
      limit,
      ...(cursor ? { cursor } : {})
    });
    sendJson(response, body);
    return true;
  }

  const memorySkillRoute = matchRoutePath(url, "/api/memory/skills/:name");
  if (request.method === "GET" && memorySkillRoute) {
    const session = await requireMemoryAdmin(request, context.auth, "skill read");
    const body: PlatformMemorySkillResponse = {
      skill: await memory.getSkill(memorySkillRoute.name, memoryTenant(session))
    };
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/memory/proposals") {
    const session = await requireMemoryAdmin(request, context.auth, "proposal listing");
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    const cursor = memoryProposalCursorFromUrl(url);
    const body: PlatformMemoryProposalsResponse = await memory.listProposalsPage({
      ...memoryTenant(session),
      limit,
      ...(cursor ? { cursor } : {})
    });
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/memory/proposals") {
    const session = await requireMemoryAdmin(request, context.auth, "proposal creation");
    const body = await readJsonBodyWithSchema(request, memoryProposalRequestSchema);
    sendJson(response, await memory.createProposal(body, memoryTenant(session)));
    return true;
  }

  const memoryProposalRoute = matchRoutePath(url, "/api/memory/proposals/:proposalId");
  const memoryProposalApproveRoute = matchRoutePath(url, "/api/memory/proposals/:proposalId/approve");
  const memoryProposalRejectRoute = matchRoutePath(url, "/api/memory/proposals/:proposalId/reject");
  if (memoryProposalRoute || memoryProposalApproveRoute || memoryProposalRejectRoute) {
    const proposalId = memoryProposalRoute?.proposalId
      ?? memoryProposalApproveRoute?.proposalId
      ?? memoryProposalRejectRoute?.proposalId
      ?? "";
    if (request.method === "GET" && memoryProposalRoute) {
      const session = await requireMemoryAdmin(request, context.auth, "proposal read");
      const body: PlatformMemoryProposalResponse = {
        proposal: await memory.getProposal(proposalId, memoryTenant(session))
      };
      sendJson(response, body);
      return true;
    }
    if (request.method === "POST" && memoryProposalApproveRoute) {
      const session = await requireMemoryAdmin(request, context.auth, "proposal approval");
      const body = await readJsonBodyWithSchema(request, memoryApprovalRequestSchema);
      sendJson(response, await memory.approveProposal(proposalId, body, memoryTenant(session)));
      return true;
    }
    if (request.method === "POST" && memoryProposalRejectRoute) {
      const session = await requireMemoryAdmin(request, context.auth, "proposal rejection");
      const body = await readJsonBodyWithSchema(request, memoryRejectRequestSchema);
      sendJson(response, await memory.rejectProposal(proposalId, body, memoryTenant(session)));
      return true;
    }
  }

  return false;
}
