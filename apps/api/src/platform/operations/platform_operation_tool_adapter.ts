import type { PlatformOperationInvocation, PlatformOperationRegistry, PlatformOperationResultAuthorization } from "./platform_operation_registry.js";
import { PlatformOperationError } from "./platform_operation_registry.js";
import type { PlatformOperationDefinition, PlatformOperationResult, PlatformOperationGovernanceReceipt, PlatformOperationNativeCommandReceipt } from "#shared/platform-operations";
import { platformOperationPermission } from "#shared/platform-operations";
import type { RegisteredToolDescriptor, ToolboxDescriptor, ToolResultRecord } from "#shared";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import { verifiedPlatformObjectAccess } from "../identity/access/platform_verified_object_access.js";
import {agentOperationArguments} from "./platform_operation_agent_arguments.js";
import {readPlatformModelAccessContext,capturePlatformModelAuthorityCredential} from "../model-resources/platform_model_access_context.js";

export function operationToolDescriptor(definition: PlatformOperationDefinition): RegisteredToolDescriptor {
  return {
    name: definition.apiName, description: definition.description, permission: platformOperationPermission(definition), category: "operation",
    toolboxId: `${definition.owner.kind}.${definition.owner.id}.operations`,
    inputSchema: definition.inputSchema, outputHint: definition.title
  };
}

export function operationToolboxes(definitions: PlatformOperationDefinition[]): ToolboxDescriptor[] {
  const groups = new Map<string, ToolboxDescriptor>();
  for (const definition of definitions) {
    const tool = operationToolDescriptor(definition);
    const toolbox = groups.get(tool.toolboxId) ?? {
      id: tool.toolboxId, title: `${definition.owner.id} operations`, summary: "Registered business operations.",
      permission: "read" as const, categories: ["operation"], toolCount: 0, toolNames: [], keywords: [definition.owner.id]
    };
    toolbox.toolNames.push(tool.name);
    if (tool.permission === "write") toolbox.permission = "write";
    toolbox.toolCount++;
    groups.set(tool.toolboxId, toolbox);
  }
  return [...groups.values()];
}

export async function runOperationTool(
  registry: PlatformOperationRegistry, name: string, input: unknown,
  invocation: PlatformOperationInvocation
): Promise<PlatformToolRun | null> {
  const definition = registry.describe(name);
  if (!definition) return null;
  const access = verifiedPlatformObjectAccess(input);
  const record = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  if (!access?.principal?.id || access.principal.id !== record.actor) {
    throw new PlatformOperationError("unauthenticated_operation", "Operation requires a server-verified actor.", 401);
  }
  // Actor is injected by the shared server runner, never a business argument.
  const { actor: _actor, ...legacyArgs } = record;
  const sealed=agentOperationArguments(input,name,access),args=sealed??legacyArgs;
  const original=sealed?readPlatformModelAccessContext(access):undefined;
  async function currentOriginal(){
    if(!original||!await original.resolvePrincipal(original.actorId,{organizationId:original.organizationId,spaceId:original.spaceId}))throw new PlatformOperationError("agent_credential_unavailable","Original Agent credential is unavailable.",403);
    await capturePlatformModelAuthorityCredential(access!);
  }
  if(sealed)await currentOriginal();
  const result = await registry.invoke(name, args, access, invocation);
  if(sealed&&definition.effect==="read")await currentOriginal();
  const status = result.ok && definition.governance ? (result.data as PlatformOperationGovernanceReceipt).governance.status
    : result.ok && definition.nativeCommand ? (result.data as PlatformOperationNativeCommandReceipt).command.status
    : definition.execution === "job" ? "admitted" : "completed";
  const summary = result.ok ? `${definition.title} ${status}.` : result.error.message;
  return { tool: operationToolDescriptor(definition), result, call: {
    name, permission: platformOperationPermission(definition), input: { ...args, actor: access.principal.id }, resultSummary: summary
  } };
}

/** Reauthorize the original operation and its domain inputs before returning saved output. */
export async function authorizeOperationToolResult(
  registry: PlatformOperationRegistry | undefined, record: ToolResultRecord, access: PlatformObjectSetAccessRequest, options: PlatformOperationResultAuthorization = {}
): Promise<void> {
  const result = record.result as Partial<PlatformOperationResult> | undefined;
  if (result?.kind !== "platform_operation_result") return;
  if (!registry || !result.operation || typeof result.operation !== "object") {
    throw new PlatformOperationError("operation_unavailable", "Operation result is no longer available.", 404);
  }
  const original = record.input && typeof record.input === "object" && !Array.isArray(record.input)
    ? record.input as Record<string, unknown> : {};
  // Being allowed to rerun a query does not grant another actor's personalized saved output.
  if (!original.actor || original.actor !== access.principal?.id) {
    throw new PlatformOperationError("operation_result_forbidden", "Operation result is not available to this actor.", 404);
  }
  const { actor: _actor, ...args } = original;
  if (record.tool.name === "platform.files.upload.chunk.v1" && Object.hasOwn(args, "nativeUploadReceiptInputSha256")) {
    const { nativeUploadReceiptInputSha256, ...pins } = args;
    if (typeof nativeUploadReceiptInputSha256 !== "string") {
      throw new PlatformOperationError("invalid_result", "Saved native upload receipt is invalid.", 404);
    }
    await registry.authorizeResult(record.tool.name, pins, result as PlatformOperationResult, access, {
      ...options, nativeUploadReceiptInputSha256
    });
    return;
  }
  await registry.authorizeResult(record.tool.name, args, result as PlatformOperationResult, access, options);
}
