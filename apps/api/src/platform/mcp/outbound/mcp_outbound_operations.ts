import type {PlatformOperationContribution, PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../operations/platform_operation_registry.js";
import {platformOperationAuthorityDigest as digest} from "../../operations/platform_operation_project_authority.js";
import {outboundOperationCaller, outboundOperationPolicy, requireOutboundBroker, outboundSdkPolicy, resolveOutboundSdkGrant,
  type McpOutboundOperationServices} from "./mcp_outbound_sdk_authority.js";
export const MCP_OUTBOUND_OPERATIONS = {inspect: "platform.mcp-outbound.inspect.v1", call: "platform.mcp-outbound.call.v1"} as const;
const owner = {kind: "platform" as const, id: "mcp-outbound", version: "1.0.0"};
const pins = {toolName: {type: "string", minLength: 1, maxLength: 512}, expectedRevision: {type: "integer", minimum: 1},
  expectedToolSha256: {type: "string", pattern: "^[a-f0-9]{64}$"}, expectedEpoch: {type: "string", minLength: 1, maxLength: 512},
  expectedPolicyDigest: {type: "string", pattern: "^[a-f0-9]{64}$"}};
/** Remote records have no generic row/source reauthorization proof: these operations return only non-retained, bounded responses. */
export function outboundMcpOperationContributions(services: McpOutboundOperationServices) {
  async function prepare(input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    const broker = requireOutboundBroker(services), caller = outboundOperationCaller(context);
    const grant = await broker.resolveToolGrant(caller, {toolName: input.toolName as string | undefined});
    for (const [field, current] of Object.entries({toolName: grant.toolName, expectedRevision: grant.registrationRevision,
      expectedToolSha256: grant.toolSha256, expectedEpoch: grant.registrationEpoch, expectedPolicyDigest: grant.policyDigest})) {
      if (input[field] !== undefined && input[field] !== current) throw new PlatformOperationError("mcp_outbound_grant_changed", "Remote tool authorization changed; inspect again.", 409);
    }
    return {broker, caller, grant};
  }
  const operations = (Object.keys(MCP_OUTBOUND_OPERATIONS) as (keyof typeof MCP_OUTBOUND_OPERATIONS)[]).map((action): PlatformOperationContribution => ({
    definition: {operationId: MCP_OUTBOUND_OPERATIONS[action].replace(/\.v1$/u, ""), apiName: MCP_OUTBOUND_OPERATIONS[action], version: "1.0.0", owner,
      title: action === "inspect" ? "Inspect an approved remote MCP tool" : "Call an approved remote MCP tool",
      description: "Use the exact current toolbox, approved tool and original caller credential. Returns bounded immediate content without retained result resources.",
      scope: "project", effect: action === "inspect" ? "read" : "compute", execution: "sync", resultRetention: "ephemeral", externalInteraction: action === "call",
      projectAccess: "read", resultAccess: "custom", resourceRequired: true, requiredPermissions: [], allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"],
      surfaces: ["http", "mcp"], sdk: outboundSdkPolicy,
      inputSchema: {type: "object", additionalProperties: false, properties: {...pins, ...(action === "call" ? {arguments: {type: "object", additionalProperties: true}} : {})},
        required: action === "call" ? [...Object.keys(pins), "arguments"] : []},
      outputSchema: {type: "object", additionalProperties: false, required: ["grant", "value"], properties: {
        grant: {type: "object", additionalProperties: false, required: ["resourceId", "toolName", "registrationRevision", "registrationEpoch", "toolSha256", "policyDigest"],
          properties: {resourceId: {type: "string"}, toolName: {type: "string"}, registrationRevision: {type: "integer"}, registrationEpoch: {type: "string"}, toolSha256: {type: "string"}, policyDigest: {type: "string"}}},
        value: {type: "object", additionalProperties: true}}}},
    isReady: () => Boolean(services.broker()),
    authorize: (input, context) => outboundOperationPolicy(async () => {await prepare(input, context);}),
    authorizeTarget: (target, context) => outboundOperationPolicy(async () => {
      if (target.kind !== "project_resource" || target.resourceType !== "toolbox" || target.resourceId !== context.access.resourceId || target.resourceType !== context.access.resourceType)
        throw new PlatformOperationError("mcp_outbound_target_mismatch", "An exact current toolbox resource is required.", 403);
      await requireOutboundBroker(services).inspect(outboundOperationCaller(context));
    }),
    resolveSdkGrant: (target, requested, context) => resolveOutboundSdkGrant(services, target, requested, context),
    execute: (input, context) => outboundOperationPolicy(async () => {
      const {broker, caller, grant} = await prepare(input, context);
      const value = action === "call" ? (await broker.call(caller, {toolName: grant.toolName, arguments: input.arguments as Record<string, unknown>,
        expectedRevision: grant.registrationRevision, expectedToolSha256: grant.toolSha256})).value : {name: grant.toolName, sha256: grant.toolSha256};
      const current = await broker.resolveToolGrant(caller, {toolName: grant.toolName});
      if (digest(current) !== digest(grant)) throw new PlatformOperationError("mcp_outbound_grant_changed", "Remote tool authorization changed during this call.", 409);
      return {grant, value};
    }),
    authorizeResult: (input, data, context) => outboundOperationPolicy(async () => {
      const {grant} = await prepare(input, context);
      if (digest((data as {grant?: unknown})?.grant) !== digest(grant)) throw new PlatformOperationError("mcp_outbound_grant_changed", "Remote tool authorization changed.", 409);
    })
  }));
  return {owner, operations};
}
