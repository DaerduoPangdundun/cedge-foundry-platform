import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { sendJson } from "../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithLimitAndSchema, routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { requestStrictObject } from "../http/request_schema.js";
import type { NativeWorkflowOperationProvider } from "../platform/operations/platform_operation_native_workflow_provider.js";
import type { WorkflowExecutionService } from "../workflow_orchestration/workflow_execution_service.js";
import { WorkflowRunError, workflowIdentifier } from "../workflow_orchestration/workflow_run_model.js";
import { nativeRouteAccess, workflowStatus, type WorkflowExecutionRouteContext } from "./workflow_execution.js";

const index = requestStrictObject({ kind: z.literal("native_index"), startOrdinal: z.number().int().nonnegative().max(1000000).optional(), limit: z.number().int().min(1).max(100).optional(),
  kinds: z.array(z.enum(["vector", "text", "image", "clip", "context"])).max(5).optional(), text: z.string().min(1).max(128).optional() });
const png = requestStrictObject({ kind: z.literal("png_window"), offset: z.number().int().min(0).max(6 * 1024 * 1024).optional(), limit: z.number().int().min(1).max(131072).optional() });
const projection = z.discriminatedUnion("kind", [png, index]);
export interface WorkflowNativeOperationRouteContext extends Omit<WorkflowExecutionRouteContext, "execution"> {
  execution?: WorkflowExecutionService;
  nativeOperations?: NativeWorkflowOperationProvider;
}

/** Authoring and result continuation use actual Workflow owners, with the original session retained. */
export async function handleWorkflowNativeOperationRoutes(request: IncomingMessage, response: ServerResponse, url: URL, context: WorkflowNativeOperationRouteContext): Promise<boolean> {
  const catalog = matchRoutePath(url, "/api/workflows/native-operations/catalog");
  const result = matchRoutePath(url, "/api/workflow-runs/:runId/nodes/:nodeId/native-result");
  if (!catalog && !result) return false;
  const controller = new AbortController();
  const close = () => { if (!response.writableEnded) controller.abort(new Error("Workflow native request disconnected")); };
  request.once("aborted", close); response.once("close", close);
  response.setHeader("Cache-Control", "private, no-store");
  try {
    if (request.method === "GET" && catalog) {
      const { options } = await nativeRouteAccess(request, url, context, "write", "native-catalog", controller.signal);
      if (!context.nativeOperations) throw new HttpRouteError("Workflow native operations are unavailable", 503);
      const resourceId = url.searchParams.get("sourceResourceId") ?? undefined, branchName = url.searchParams.get("branchName") ?? undefined;
      if (resourceId !== undefined && (!resourceId.trim() || resourceId.length > 512) || branchName !== undefined && (!branchName.trim() || branchName.length > 128)) throw new HttpRouteError("invalid native source selection", 400);
      const data = await context.nativeOperations.catalog(options.access, { resourceId, branchName });
      controller.signal.throwIfAborted(); sendJson(response, data);
    } else if (request.method === "POST" && result) {
      const { options, scope, actor } = await nativeRouteAccess(request, url, context, "read", "native-result", controller.signal);
      if (options.access.principal?.source !== "verified_session") throw new HttpRouteError("Workflow native results require their original verified session", 403);
      workflowIdentifier(result.runId); workflowIdentifier(result.nodeId);
      if (!context.execution?.readNativeOutput) throw new HttpRouteError("Workflow native results are unavailable", 503);
      const selected = await readJsonBodyWithLimitAndSchema(request, 4096, projection);
      const data = await context.execution.readNativeOutput(scope, actor, result.runId, result.nodeId, selected, options);
      controller.signal.throwIfAborted(); sendJson(response, data);
    } else throw new HttpRouteError("method not allowed", 405);
  } catch (error) {
    if (error instanceof WorkflowRunError) sendJson(response, { ok: false, error: error.code }, workflowStatus(error.code));
    else sendJson(response, routeErrorBody(error), routeErrorStatus(error));
  } finally { request.removeListener("aborted", close); response.removeListener("close", close); }
  return true;
}
