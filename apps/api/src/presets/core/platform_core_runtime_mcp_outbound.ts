import type {PlatformRuntimeServices} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import {platformMcpOutboundConfig} from "../../core/runtime/config/platform_mcp_outbound_config.js";
import {createMcpOutboundBroker} from "../../platform/mcp/outbound/mcp_outbound_broker.js";
import {McpOutboundRegistrationStore} from "../../platform/mcp/outbound/mcp_outbound_store.js";
import {outboundMcpOperationContributions} from "../../platform/mcp/outbound/mcp_outbound_operations.js";
import {createPlatformSecretStore} from "../../platform/secrets/platform_secret_store.js";

interface OutboundComposition {
  services: PlatformRuntimeServices;
  auth?: PlatformAuthService;
  namespace: string;
  appRoot?: string;
}
/** Native broker ownership follows the real operation registry across composition clones. */
const brokers = new WeakMap<object, NonNullable<PlatformRuntimeServices["mcpOutbound"]>>();
export function attachPlatformCoreOutboundMcp(state: OutboundComposition): void {
  const services = state.services, registry = services.tools?.operations;
  if (!registry) return;
  const existing = brokers.get(registry);
  if (existing && services.mcpOutbound && existing !== services.mcpOutbound) throw new Error("Outbound MCP registry already has a different native broker");
  services.mcpOutbound ??= existing;
  if (!services.mcpOutbound) {
    const policy = platformMcpOutboundConfig();
    if (policy) {
      if (!state.appRoot || !services.persistence?.executions || !services.projects) throw new Error("Outbound MCP requires native Project, Vault and execution persistence composition");
      services.mcpOutbound = createMcpOutboundBroker({namespace: state.namespace, persistence: services.persistence,
        store: new McpOutboundRegistrationStore(services.persistence.executions, state.namespace),
        secrets: createPlatformSecretStore(state.appRoot, {namespace: state.namespace}, services.persistence), policy,
        projects: () => state.services.projects, auth: () => state.auth});
    }
  }
  if (services.mcpOutbound) {
    brokers.set(registry, services.mcpOutbound);
    const family = outboundMcpOperationContributions({broker: () => state.services.mcpOutbound});
    registry.replaceOwner(family.owner, family.operations);
  }
}
