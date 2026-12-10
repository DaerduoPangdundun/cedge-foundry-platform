import type {PlatformObjectSetPrincipal} from "#shared/objects";
import type {Tool} from "@modelcontextprotocol/client";
import type {PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import type {PlatformSecretRef} from "#shared/secrets";
import {platformOperationAuthorityDigest} from "../../operations/platform_operation_project_authority.js";

export const MCP_OUTBOUND_RESOURCE_TYPE = "toolbox";
export const MCP_OUTBOUND_SECRET_PURPOSE = "mcp_outbound_bearer";
export const mcpOutboundDigest = platformOperationAuthorityDigest;
export interface McpOutboundScope {organizationId: string; spaceId: string; projectId: string; resourceId: string}
export interface McpOutboundCaller extends PlatformOperationContext {
  /** Trusted original transport credential refresh; a fresh user alone cannot substitute for a revoked API key/session. */
  resolveCredential(): Promise<PlatformObjectSetPrincipal | null | undefined>;
}
export interface McpOutboundToolPolicy {effect: "read" | "compute"; publicResultKeys: readonly string[]}
export type McpOutboundProtocol = {mode: "legacy" | "auto"} | {mode: "pinned-modern"; version: "2026-07-28"};
export interface McpOutboundHostPolicy {
  /** Exact canonical URLs, without credentials, query or fragment. Never supplied by a request body. */
  endpoints: readonly string[];
  privateAddressCidrs?: readonly string[];
  allowLoopbackHttp?: boolean;
  tools: Readonly<Record<string, McpOutboundToolPolicy>>;
  /** Server deployment policy; never chosen by a call body or remote discovery metadata. */
  protocol?: McpOutboundProtocol;
}
export interface McpOutboundApprovedTool {definition: Tool; sha256: string; effect: "read" | "compute"; publicResultKeys: string[]}
export interface McpOutboundRegistration extends McpOutboundScope {
  schemaVersion: 1; endpoint: string; epoch: string; enabled: boolean; registeredBy: string;
  allowedPrincipalIds: string[]; allowedGroups: string[]; tools: McpOutboundApprovedTool[];
  credentialRef: PlatformSecretRef; credentialSha256: string;
  /** Captured only by explicit approval; legacy rows remain inspectable but require reapproval before use. */
  credentialRevisionSha256?: string;
  protocol: McpOutboundProtocol;
}
export interface McpOutboundRegistrationView {registration: McpOutboundRegistration; revision: number}
export class McpOutboundError extends Error {
  constructor(readonly code: string, message = "The remote MCP connection or its current authorization is unavailable.", readonly status = 404) {super(message);}
}
export const outboundUnavailable = (): never => {throw new McpOutboundError("mcp_outbound_unavailable");};
export function outboundBoundedJson<T>(value: T, max = 512 * 1024): T {
  const text = JSON.stringify(value);
  if (!text || Buffer.byteLength(text, "utf8") > max) throw new McpOutboundError("mcp_outbound_limit", "Remote MCP data exceeds its bound.", 413);
  return JSON.parse(text) as T;
}
export function outboundIdentifier(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value.length > 512 || /[\u0000-\u001f]/u.test(value)) throw new McpOutboundError("mcp_outbound_invalid_input", "Invalid remote MCP identifier.", 400);
}
export const outboundSecretRef = (scope: Pick<McpOutboundScope, "projectId" | "resourceId">) => `mcp-outbound-${mcpOutboundDigest([scope.projectId, scope.resourceId])}`;
export function outboundProtocol(value: unknown = {mode: "legacy"}): McpOutboundProtocol {
  const item = value as McpOutboundProtocol;
  if (!item || typeof item !== "object" || !["legacy", "auto", "pinned-modern"].includes(item.mode)
    || Object.keys(item).some(key => key !== "mode" && (key !== "version" || item.mode !== "pinned-modern"))
    || item.mode === "pinned-modern" && item.version !== "2026-07-28") {
    throw new McpOutboundError("mcp_outbound_protocol_policy", "Unsupported outbound MCP protocol policy.", 503);
  }
  return outboundBoundedJson(item);
}

export function assertMcpOutboundRegistration(value: McpOutboundRegistration): void {
  const invalid = () => {throw new McpOutboundError("mcp_outbound_corrupt_registration", undefined, 409);};
  if (!value?.protocol) invalid();
  outboundProtocol(value.protocol);
  if (!value || value.schemaVersion !== 1 || typeof value.enabled !== "boolean" || !Array.isArray(value.tools) || !value.tools.length || value.tools.length > 20
    || !/^[a-f0-9]{64}$/u.test(value.credentialSha256 ?? "") || value.credentialRef?.purpose !== MCP_OUTBOUND_SECRET_PURPOSE
    || value.credentialRef.scope !== "platform" || value.credentialRef.ref !== outboundSecretRef(value)
    || value.credentialRevisionSha256 !== undefined && (typeof value.credentialRevisionSha256 !== "string"
      || !/^[a-f0-9]{64}$/u.test(value.credentialRevisionSha256))) invalid();
  for (const field of [value.organizationId, value.spaceId, value.projectId, value.resourceId, value.epoch, value.registeredBy]) outboundIdentifier(field);
  for (const list of [value.allowedPrincipalIds, value.allowedGroups]) {
    if (!Array.isArray(list) || list.length > 100 || new Set(list).size !== list.length) invalid();
    for (const id of list) outboundIdentifier(id);
  }
  const names = new Set<string>();
  for (const tool of value.tools) {
    if (!tool?.definition || !["read", "compute"].includes(tool.effect) || tool.definition.inputSchema?.type !== "object"
      || tool.sha256 !== mcpOutboundDigest(tool.definition) || !Array.isArray(tool.publicResultKeys) || !tool.publicResultKeys.length
      || tool.publicResultKeys.length > 100 || tool.publicResultKeys.some(key => typeof key !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/u.test(key)
        || ["__proto__", "constructor", "prototype"].includes(key))) invalid();
    outboundIdentifier(tool.definition.name);
    if (names.has(tool.definition.name)) invalid(); names.add(tool.definition.name);
  }
}
