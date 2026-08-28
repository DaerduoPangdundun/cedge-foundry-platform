import type { DataConnectionConnectorRuntime } from "./connector_runtime.js";
import {
  isConnectorAgentTopologyMode,
  type ConnectorAgentTopologyMode
} from "./agent_topology.js";
import {
  createConnectorAgentPlatformClient,
  type ConnectorAgentPlatformClient
} from "./agent_platform_client.js";
import { startConnectorAgentSupervisor } from "./agent_supervisor.js";
import { createConnectorServiceRuntime } from "./service_dispatch.js";
import {
  startConnectorServiceServer,
  type ConnectorServiceServerOptions
} from "./service_server.js";

export interface ConnectorAgentDeploymentOptions {
  runtime: DataConnectionConnectorRuntime;
  service?: ConnectorServiceServerOptions;
  environment?: NodeJS.ProcessEnv;
  platformClient?: ConnectorAgentPlatformClient;
}

export interface StartedConnectorAgentDeployment {
  mode: "standalone_service" | "registered_agent";
  url: string;
  agentId?: string;
  leaseId?: string;
  close(): Promise<void>;
}

export async function startConnectorAgentDeployment(
  options: ConnectorAgentDeploymentOptions
): Promise<StartedConnectorAgentDeployment> {
  const environment = options.environment ?? process.env;
  const platformBaseUrl = environment.CONNECTOR_AGENT_PLATFORM_URL?.trim();
  if (!platformBaseUrl) {
    const service = await startConnectorServiceServer(
      createConnectorServiceRuntime(options.runtime),
      options.service
    );
    return {
      mode: "standalone_service",
      url: service.url,
      close: () => service.close()
    };
  }

  const topologyMode = connectorAgentTopologyMode(environment.CONNECTOR_AGENT_TOPOLOGY);
  const agentId = requiredAgentId(environment, options.runtime.manifest.id);
  const platformClient = options.platformClient ?? createConnectorAgentPlatformClient({
      platformBaseUrl,
      projectId: environment.CONNECTOR_AGENT_PLATFORM_PROJECT_ID,
      headers: connectorAgentPlatformHeaders(environment)
    });
  const supervisor = await startConnectorAgentSupervisor({
    runtime: options.runtime,
    agentId,
    displayName: environment.CONNECTOR_AGENT_DISPLAY_NAME?.trim() || agentId,
    topologyMode,
    tunnelId: environment.CONNECTOR_AGENT_TUNNEL_ID,
    claimToken: environment.CONNECTOR_AGENT_CLAIM_TOKEN,
    service: options.service,
    platformClient
  });
  if (!supervisor.registration?.ok || !supervisor.lease) {
    const detail = supervisor.registration?.diagnostics.map((diagnostic) => diagnostic.message).join("; ")
      || "Platform did not issue a connector agent lease.";
    await supervisor.close();
    throw new Error(`Connector agent registration failed: ${detail}`);
  }
  return {
    mode: "registered_agent",
    url: supervisor.service.url,
    agentId,
    leaseId: supervisor.lease.leaseId,
    close: () => supervisor.close()
  };
}

function connectorAgentTopologyMode(value: string | undefined): ConnectorAgentTopologyMode {
  const mode = value?.trim() || "local_agent";
  if (!isConnectorAgentTopologyMode(mode)) {
    throw new Error(`CONNECTOR_AGENT_TOPOLOGY must be local_agent, lan_service, or reverse_tunnel; received '${mode}'.`);
  }
  return mode;
}

function requiredAgentId(environment: NodeJS.ProcessEnv, connectorId: string): string {
  const configured = environment.CONNECTOR_AGENT_ID?.trim();
  if (configured) return configured;
  const host = environment.COMPUTERNAME?.trim() || environment.HOSTNAME?.trim();
  if (!host) throw new Error("CONNECTOR_AGENT_ID is required when CONNECTOR_AGENT_PLATFORM_URL is configured.");
  return `${connectorId}-${host}`.toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
}

function connectorAgentPlatformHeaders(environment: NodeJS.ProcessEnv): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Requested-With": "XMLHttpRequest"
  };
  const authorization = environment.CONNECTOR_AGENT_PLATFORM_AUTHORIZATION?.trim();
  const bearerToken = environment.CONNECTOR_AGENT_PLATFORM_BEARER_TOKEN?.trim();
  if (authorization) headers.Authorization = authorization;
  else if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
  const csrfToken = environment.CONNECTOR_AGENT_PLATFORM_CSRF_TOKEN?.trim();
  if (csrfToken) headers["X-Platform-CSRF-Token"] = csrfToken;
  const cookie = environment.CONNECTOR_AGENT_PLATFORM_COOKIE?.trim();
  if (cookie) headers.Cookie = cookie;
  return headers;
}
