import type {PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget} from "#shared/platform-operations";
import type {PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../operations/platform_operation_registry.js";
import {platformOperationAuthorityDigest as digest} from "../../operations/platform_operation_project_authority.js";
import {readPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import type {McpOutboundBroker} from "./mcp_outbound_broker.js";
import {McpOutboundError, type McpOutboundCaller} from "./mcp_outbound_contract.js";

export const MCP_OUTBOUND_SDK_PROVIDER = "platform.mcp.outbound.tool.v1";
export interface McpOutboundOperationServices {broker(): McpOutboundBroker | undefined}
export function outboundOperationCaller(context: PlatformOperationContext): McpOutboundCaller {
  const credential = readPlatformModelAccessContext(context.access);
  if (!credential || credential.actorId !== context.actor || credential.organizationId !== context.organizationId || credential.spaceId !== context.spaceId)
    throw new PlatformOperationError("mcp_outbound_credential_required", "Original transport credential authority is required.", 403);
  return {...context, resolveCredential: () => credential.resolvePrincipal(context.actor, {organizationId: context.organizationId, spaceId: context.spaceId})};
}
export function requireOutboundBroker(services: McpOutboundOperationServices) {
  const broker = services.broker();
  if (!broker) throw new PlatformOperationError("mcp_outbound_unavailable", "Outbound MCP is not configured.", 503);
  return broker;
}
export async function outboundOperationPolicy<T>(work: () => Promise<T>): Promise<T> {
  try {return await work();} catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    throw new PlatformOperationError("mcp_outbound_unavailable", "The remote tool or its current authority is unavailable.", error instanceof McpOutboundError ? error.status : 503);
  }
}
export const outboundSdkPolicy = {target: "project_resource" as const, authority: {provider: MCP_OUTBOUND_SDK_PROVIDER},
  requestPins: {toolName: "toolName", expectedRevision: "registrationRevision", expectedToolSha256: "toolSha256",
    expectedEpoch: "registrationEpoch", expectedPolicyDigest: "policyDigest"}};
export async function resolveOutboundSdkGrant(services: McpOutboundOperationServices, target: Readonly<PlatformOperationTarget>,
  requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext): Promise<PlatformOperationSdkAuthoritySnapshot> {
  return outboundOperationPolicy(async () => {
    if (target.kind !== "project_resource" || target.resourceType !== "toolbox" || target.resourceId !== context.access.resourceId
      || target.resourceType !== context.access.resourceType) throw new PlatformOperationError("mcp_outbound_target_mismatch", "An exact current toolbox resource is required.", 403);
    const toolName = requested?.values.toolName;
    if (toolName !== undefined && typeof toolName !== "string") throw new PlatformOperationError("mcp_outbound_invalid_selection", "Invalid remote tool selection.", 400);
    const values = await requireOutboundBroker(services).resolveToolGrant(outboundOperationCaller(context), {toolName});
    const snapshot = {provider: MCP_OUTBOUND_SDK_PROVIDER, revision: digest(values), values};
    if (requested && digest(requested) !== digest(snapshot)) throw new PlatformOperationError("mcp_outbound_grant_changed", "The approved remote tool changed; issue a new SDK grant.", 409);
    return snapshot;
  });
}
