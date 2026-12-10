import type { PlatformOperationOwner } from "#shared/platform-operations";
import type { WorkflowOperationProjection } from "#shared/workflow-orchestration";
import type { NativeWorkflowOperationProvider } from "../../platform/operations/platform_operation_native_workflow_provider.js";
import { PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution } from "../../platform/operations/platform_operation_registry.js";
import { platformModelAccessHasAdditionalAuthority } from "../../platform/model-resources/platform_model_access_context.js";
import { drawingPinsSchema, drawingJobReferenceSchema } from "../../platform/drawing-documents/operations/drawing_document_operation_contract.js";
import { drawingWorkflowTaskCompletionSchema } from "../../platform/drawing-documents/operations/drawing_document_workflow_contract.js";
import { WorkflowRunError } from "../workflow_run_model.js";
import { workflowOperationAuthority, workflowOperationHash as hash, type WorkflowOperationServices } from "./workflow_operation_authority.js";

const id = { type: "string", minLength: 1, maxLength: 128 }, sha = { type: "string", pattern: "^[a-f0-9]{64}$" };
const closed = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({ type: "object", additionalProperties: false, properties, required });
const target = closed({ kind: { const: "project_resource" }, resourceId: { type: "string", minLength: 1, maxLength: 512 }, resourceType: { const: "upload-files" } });
const stable = closed({ operationId: { type: "string", minLength: 1, maxLength: 256 }, apiName: { type: "string", minLength: 1, maxLength: 256 }, version: id,
  owner: closed({ kind: { const: "platform" }, id, version: id }), contractDigest: sha });
const png = closed({ kind: { const: "png_window" }, offset: { type: "integer", minimum: 0, maximum: 6 * 1024 * 1024 }, limit: { type: "integer", minimum: 1, maximum: 131072 } }, ["kind"]);
const index = closed({ kind: { const: "native_index" }, startOrdinal: { type: "integer", minimum: 0, maximum: 1000000 }, limit: { type: "integer", minimum: 1, maximum: 100 },
  kinds: { type: "array", maxItems: 5, items: { enum: ["vector", "text", "image", "clip", "context"] } }, text: { type: "string", minLength: 1, maxLength: 128 } }, ["kind"]);
const projection = { oneOf: [png, index] };
const catalogOutput = closed({ items: { type: "array", maxItems: 100, items: closed({ title: { type: "string", minLength: 1, maxLength: 512 }, operation: stable, target,
  requestPins: closed(drawingPinsSchema), businessInputSchema: { type: "object" }, files: { type: "array", maxItems: 100, items: closed({ fileId: { type: "string", minLength: 1, maxLength: 256 }, name: { type: "string", maxLength: 512 }, sourceSha256: sha }) } }) } });
const resultOutput = { oneOf: [closed({ runId: id, nodeId: id, job: drawingJobReferenceSchema, status: { const: "completed" }, output: drawingWorkflowTaskCompletionSchema, outputSha256: sha, isError: { type: "boolean" } }, ["runId", "nodeId", "job", "status", "output", "outputSha256"]),
  closed({ runId: id, nodeId: id, job: drawingJobReferenceSchema, status: { enum: ["working", "cancelled"] }, isError: { type: "boolean" } }, ["runId", "nodeId", "job", "status"]) ] };
type Services = WorkflowOperationServices & { nativeOperations(): NativeWorkflowOperationProvider | undefined };

/** New identities keep the original eight Workflow contracts intact. */
export function workflowNativeOperationContributions(services: Services, owner: PlatformOperationOwner): PlatformOperationContribution[] {
  async function access(context: PlatformOperationContext, write: boolean) {
    if (context.access.principal?.source !== "verified_session" || platformModelAccessHasAdditionalAuthority(context.access))
      throw new PlatformOperationError("workflow_native_forbidden", "Workflow native operations require their original verified session.", 403);
    return workflowOperationAuthority(services, context, write, false);
  }
  async function execute(action: "catalog" | "read-result", input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    const authority = await access(context, action === "catalog");
    if (action === "catalog") {
      const native = services.nativeOperations();
      if (!native) throw new PlatformOperationError("workflow_native_unavailable", "Workflow native operations are unavailable.", 503);
      return native.catalog(authority.access, { resourceId: input.sourceResourceId as string | undefined, branchName: input.branchName as string | undefined });
    }
    const execution = services.execution();
    if (!execution?.readNativeOutput || !authority.nativeOptions) throw new PlatformOperationError("workflow_native_unavailable", "Workflow native result reads are unavailable.", 503);
    return execution.readNativeOutput(authority.scope, authority.actor, input.runId as string, input.nodeId as string, input.projection as WorkflowOperationProjection, authority.nativeOptions);
  }
  return (["catalog", "read-result"] as const).map(action => ({ definition: {
    operationId: `platform.workflow.native.${action}`, apiName: `platform.workflow.native.${action}.v1`, version: "1.0.0", owner,
    title: action === "catalog" ? "Workflow business operations" : "Read a Workflow native result window",
    description: action === "catalog" ? "Discover actual permitted PDF sources and exact native operation bindings for a Workflow step." : "Read an actual child result through its original Workflow receipt, publication, session and current source authority.",
    scope: "project", projectAccess: action === "catalog" ? "write" : "read", resultAccess: "custom", effect: "read", execution: "sync", requiredPermissions: [], allowedPrincipalSources: ["verified_session"], surfaces: ["http", "mcp"],
    inputSchema: action === "catalog" ? closed({ sourceResourceId: { type: "string", minLength: 1, maxLength: 512 }, branchName: { type: "string", minLength: 1, maxLength: 128 } }, []) : closed({ runId: id, nodeId: id, projection }),
    outputSchema: action === "catalog" ? catalogOutput : resultOutput },
    isReady: () => Boolean(services.nativeOperations() && services.catalog() && services.auth() && services.projects() && (action === "catalog" || services.execution()?.readNativeOutput)),
    authorize: async (_input, context) => { await access(context, action === "catalog"); },
    execute: (input, context) => policy(() => execute(action, input, context)),
    authorizeResult: (input, data, context) => policy(async () => {
      const current = await execute(action, input, context);
      if (hash(current) !== hash(data)) throw new PlatformOperationError("workflow_native_result_changed", "The native Workflow result or source binding changed.", 409);
    }) }));
}

async function policy<T>(run: () => Promise<T>): Promise<T> {
  try { return await run(); }
  catch (error) {
    if (error instanceof WorkflowRunError) {
      const status = ["original_credential_forbidden", "result_forbidden", "run_forbidden", "project_forbidden", "requester_unavailable"].includes(error.code) ? 403
        : ["run_not_found", "result_node_unavailable", "workflow_version_unavailable"].includes(error.code) ? 404
        : error.code === "result_payload_limit" ? 413 : ["execution_authority_unavailable", "result_authority_unavailable"].includes(error.code) ? 503 : 409;
      throw new PlatformOperationError(error.code, "Workflow native result authority is unavailable or changed.", status);
    }
    throw error;
  }
}
