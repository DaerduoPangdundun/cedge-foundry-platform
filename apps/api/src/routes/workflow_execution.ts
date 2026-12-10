import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { sendJson } from "../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, routeErrorBody, routeErrorStatus, readPositiveIntegerQueryParam } from "../http/route_helpers.js";
import type { PlatformExecutionCursor } from "../platform/executions/platform_execution_kernel.js";
import { requestStrictObject } from "../http/request_schema.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import type { WorkflowExecutionService } from "../workflow_orchestration/workflow_execution_service.js";
import { WorkflowRunError, workflowIdentifier } from "../workflow_orchestration/workflow_run_model.js";
import { requireRouteSessionUser } from "./route_auth.js";
import {createRouteAipModelAccess} from "../http/route_aip_model_access.js";
import {bindPlatformModelAccessContext} from "../platform/model-resources/platform_model_access_context.js";
import {resolvePlatformOperationProjectAuthority} from "../platform/operations/platform_operation_project_authority.js";
import {requestHasApplicationToken} from "../http/application_token_header.js";
import type {WorkflowNativeInvocationOptions,WorkflowNativeAction} from "../workflow_orchestration/workflow_native_authority.js";

const positive = z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1);
const startBody = requestStrictObject({ workflowId: z.string().min(1).max(128), version: positive, idempotencyKey: z.string().min(1).max(128), input: z.json() });
const decisionBody = requestStrictObject({ expectedRevision: positive, approvalId: z.string().min(1).max(512), outcome: z.enum(["approved", "rejected"]) });
const controlBody = requestStrictObject({ expectedRevision: positive });
export interface WorkflowExecutionRouteContext {
  auth?: PlatformAuthService; projects?: PlatformProjectService;
  execution?: Pick<WorkflowExecutionService, "start" | "get" | "decide" | "list"> & Partial<Pick<WorkflowExecutionService, "cancel" | "retry" | "readResult">>;
  /** Dispatch admission stays closed without a worker; stopping existing work remains available. */
  executionEnabled?: boolean | ((scope: { organizationId: string; spaceId: string; projectId: string }) => boolean);
}

export async function handleWorkflowExecutionRoutes(request: IncomingMessage, response: ServerResponse, url: URL, context: WorkflowExecutionRouteContext): Promise<boolean> {
  const start = url.pathname === "/api/workflow-runs";
  const detail = matchRoutePath(url, "/api/workflow-runs/:runId");
  const result = matchRoutePath(url, "/api/workflow-runs/:runId/result");
  const decision = matchRoutePath(url, "/api/workflow-runs/:runId/approval");
  const cancel = matchRoutePath(url, "/api/workflow-runs/:runId/cancel"), retry = matchRoutePath(url, "/api/workflow-runs/:runId/retry");
  if (!start && !detail && !decision && !cancel && !retry && !result) return false;
  const disconnected = new AbortController();
  const close = () => {if (!response.writableEnded) disconnected.abort(new Error("Workflow request disconnected"));};
  request.once("aborted", close); response.once("close", close);
  try {
    const read = request.method === "GET" && (detail || start || result);
    const write = request.method === "POST" && (start || decision || cancel || retry);
    if (!read && !write) throw new HttpRouteError("method not allowed", 405);
    const action: WorkflowNativeAction = result ? "result" : read ? start ? "list" : "status" : decision ? "decide" : cancel ? "cancel" : retry ? "retry" : "start";
    const {scope, actor, options} = await nativeRouteAccess(request, url, context, write ? "write" : "read", action, disconnected.signal);
    const enabled = typeof context.executionEnabled === "function" ? context.executionEnabled(scope) : context.executionEnabled === true;
    if (!context.execution || (write && !cancel && !enabled)) throw new HttpRouteError("workflow execution is unavailable", 503);
    if (read && start) {
      const view = url.searchParams.get("view") ?? "mine";
      if (view !== "mine" && view !== "reviews") throw new HttpRouteError("invalid run view", 400);
      const binding = JSON.stringify([scope.organizationId, scope.spaceId, scope.projectId, actor, view]);
      const page = await context.execution.list(scope, actor, view, readPositiveIntegerQueryParam(url, "limit", 30, 100), runCursor(url, binding), options);
      sendJson(response, { ok: true, items: page.items, executionEnabled: enabled && page.canStart,
        nextCursor: page.nextCursor ? Buffer.from(JSON.stringify({ binding, ...page.nextCursor })).toString("base64url") : null });
      return true;
    }
    const runId = result?.runId ?? detail?.runId ?? decision?.runId ?? cancel?.runId ?? retry?.runId;
    if (runId) workflowIdentifier(runId);
    if (result) {
      if (!context.execution.readResult) throw new HttpRouteError("workflow result reading is unavailable", 503);
      sendJson(response, {ok: true, result: await context.execution.readResult(scope, actor, runId!, options, {nodeId: url.searchParams.get("nodeId") ?? undefined})});
      return true;
    }
    const run = read ? await context.execution.get(scope, actor, runId!, options) : cancel || retry
      ? await (async () => { const method = cancel ? context.execution!.cancel : context.execution!.retry;
        if (!method) throw new HttpRouteError("workflow lifecycle control is unavailable", 503);
        const body = await readJsonBodyWithSchema(request, controlBody); return method.call(context.execution, scope, actor, runId!, body.expectedRevision, options); })() : start
      ? await context.execution.start(scope, actor, await readJsonBodyWithSchema(request, startBody), options)
      : await (async () => { const body = await readJsonBodyWithSchema(request, decisionBody); return context.execution!.decide(scope, actor, runId!, body.expectedRevision, body.approvalId, body.outcome, options); })();
    sendJson(response, { ok: true, run });
  } catch (error) {
    if (error instanceof WorkflowRunError) sendJson(response, { ok: false, error: error.code }, workflowStatus(error.code));
    else sendJson(response, routeErrorBody(error), routeErrorStatus(error));
  } finally {request.removeListener("aborted", close); response.removeListener("close", close); }
  return true;
}

export function workflowStatus(code: string): number {
  if (code === "project_archived") return 410;
  if (["original_credential_forbidden", "result_forbidden", "execution_forbidden", "reviewer_forbidden", "run_forbidden", "project_forbidden", "requester_unavailable"].includes(code)) return 403;
  if (["run_not_found", "workflow_version_unavailable", "result_node_unavailable"].includes(code)) return 404;
  if (code === "result_payload_limit") return 413;
  if (["output_receipt_mismatch", "revision_conflict", "approval_conflict", "idempotency_conflict", "publication_mismatch", "invalid_publication", "cancel_conflict", "retry_conflict"].includes(code)) return 409;
  if (["result_authority_unavailable", "execution_authority_unavailable", "reviewer_authority_unavailable"].includes(code)) return 503;
  if (["invalid_start_request", "invalid_run_id", "invalid_actor", "invalid_payload", "payload_limit", "invalid_decision", "invalid_run_page", "invalid_run_revision"].includes(code)) return 400;
  return 500;
}
function runCursor(url: URL, binding: string): PlatformExecutionCursor | undefined {
  const encoded = url.searchParams.get("cursor");
  if (!encoded) return undefined;
  try {
    if (encoded.length > 4096) throw new Error();
    const value = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Record<string, unknown>;
    if (value.binding !== binding || typeof value.updatedAt !== "string" || !Number.isFinite(Date.parse(value.updatedAt)) || typeof value.executionId !== "string" || !value.executionId.startsWith("workflow/run/") || value.executionId.length > 160) throw new Error();
    return { updatedAt: value.updatedAt, executionId: value.executionId };
  } catch { throw new HttpRouteError("invalid run cursor", 400); }
}

export async function nativeRouteAccess(request: IncomingMessage, url: URL, context: WorkflowExecutionRouteContext,
  mode: "read" | "write", action: WorkflowNativeAction, signal: AbortSignal) {
  if (requestHasApplicationToken(request)) throw new HttpRouteError("Native Workflow HTTP does not support an auxiliary SDK credential; use the authorized public operations.", 403);
  const session = await requireRouteSessionUser(request, context.auth), actor = session.user.userId;
  if (!session.principal || session.principal.id !== actor || !["verified_session", "api_key"].includes(session.principal.source ?? "")
    || mode === "write" && session.principal.source !== "verified_session") throw new HttpRouteError("Workflow requires its verified original transport credential", 403);
  const projectId = url.searchParams.get("projectId")?.trim(); if (!projectId) throw new HttpRouteError("workflow execution access requires projectId", 400);
  const consumer = createRouteAipModelAccess(request, context.auth!, session);
  const tenant = {organizationId: consumer.organizationId, spaceId: consumer.spaceId};
  const access = bindPlatformModelAccessContext({...tenant, projectId, scope: "project" as const, mode: mode === "write" ? "use" as const : "read" as const,
    principal: session.principal}, consumer, context.auth?.captureModelAuthorityCredential ? async () => {
      await consumer.resolvePrincipal(actor, tenant); const captured = await context.auth!.captureModelAuthorityCredential!(request);
      await consumer.resolvePrincipal(actor, tenant); return captured;
    } : undefined);
  const presented = await consumer.resolvePrincipal(actor, tenant); if (!presented) throw new HttpRouteError("Workflow credential unavailable", 403);
  const authority = await resolvePlatformOperationProjectAuthority({auth: () => context.auth, projects: () => context.projects},
    {actor, ...tenant, access: {...access, principal: presented}, signal}, {mode});
  const options: WorkflowNativeInvocationOptions = {access: bindPlatformModelAccessContext(authority.access, consumer,
    context.auth?.captureModelAuthorityCredential ? async () => {
      await consumer.resolvePrincipal(actor, tenant); const captured = await context.auth!.captureModelAuthorityCredential!(request);
      await consumer.resolvePrincipal(actor, tenant); return captured;
    } : undefined), origin: {kind: "native_http", action, version: "1.0.0"}, signal};
  return {scope: {...tenant, projectId}, actor, options};
}
