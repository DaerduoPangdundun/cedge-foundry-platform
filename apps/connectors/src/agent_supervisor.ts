import type {
  DataConnectionConnectorAgentHeartbeatResponse,
  DataConnectionConnectorAgentLease,
  DataConnectionConnectorAgentRegistrationResponse,
  DataConnectionConnectorRuntime,
  DataConnectionStatus
} from "./connector_runtime.js";
import type { ConnectorAgentTopologyMode } from "./agent_topology.js";
import type { ConnectorAgentPlatformClient } from "./agent_platform_client.js";
import { assertLegacyAgentWorkerManifests, buildConnectorAgentRegistrationRequest } from "./agent_registration.js";
import { createConnectorServiceRuntime } from "./service_dispatch.js";
import {
  startConnectorServiceServer,
  type ConnectorServiceServerOptions,
  type StartedConnectorServiceServer
} from "./service_server.js";

export interface ConnectorAgentSupervisorOptions {
  runtime: DataConnectionConnectorRuntime;
  agentId: string;
  displayName: string;
  topologyMode: ConnectorAgentTopologyMode;
  tunnelId?: string;
  claimToken?: string;
  service?: ConnectorServiceServerOptions;
  platformClient?: ConnectorAgentPlatformClient;
  now?: () => string;
  automaticHeartbeats?: boolean;
  heartbeatScheduler?: ConnectorAgentHeartbeatScheduler;
}

export interface ConnectorAgentHeartbeatScheduler {
  setInterval(callback: () => void, intervalMs: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface StartedConnectorAgentSupervisor {
  service: StartedConnectorServiceServer;
  registration?: DataConnectionConnectorAgentRegistrationResponse;
  lease?: DataConnectionConnectorAgentLease;
  heartbeat(status?: DataConnectionStatus): Promise<DataConnectionConnectorAgentHeartbeatResponse | null>;
  close(): Promise<void>;
}

export async function startConnectorAgentSupervisor(
  options: ConnectorAgentSupervisorOptions
): Promise<StartedConnectorAgentSupervisor> {
  assertLegacyAgentWorkerManifests([options.runtime.manifest]);
  const serviceRuntime = createConnectorServiceRuntime(options.runtime);
  const service = await startConnectorServiceServer(
    serviceRuntime,
    options.service
  );
  const now = options.now ?? (() => new Date().toISOString());
  const registrationRequest = buildConnectorAgentRegistrationRequest({
    agentId: options.agentId,
    displayName: options.displayName,
    topologyMode: options.topologyMode,
    endpoint: options.topologyMode === "reverse_tunnel" ? undefined : service.url,
    tunnelId: options.tunnelId,
    connectorManifests: [options.runtime.manifest],
    claimToken: options.claimToken,
    generatedAt: now()
  });
  let registration = options.platformClient
    ? await options.platformClient.registerAgent(registrationRequest)
    : undefined;
  let lease = registration?.lease;
  let closed = false;
  const scheduler = options.heartbeatScheduler ?? defaultHeartbeatScheduler();
  let heartbeatHandle: unknown;

  const registerAgain = async () => {
    if (!options.platformClient || closed) return;
    registration = await options.platformClient.registerAgent({
      ...registrationRequest,
      generatedAt: now()
    });
    lease = registration.lease;
  };

  const heartbeat = async (status: DataConnectionStatus = "ready") => {
    if (!options.platformClient || closed) return null;
    if (!lease) await registerAgain();
    if (!lease) return null;
    const response = await options.platformClient.recordHeartbeat({
      kind: "data_connection_connector_agent_heartbeat_request",
      agentId: options.agentId,
      leaseId: lease.leaseId,
      generatedAt: now(),
      status,
      connectorIds: [options.runtime.manifest.id],
      diagnostics: []
    });
    if (!response.accepted) await registerAgain();
    return response;
  };

  if (options.platformClient && lease && options.automaticHeartbeats !== false) {
    heartbeatHandle = scheduler.setInterval(() => {
      void heartbeat("ready");
    }, Math.max(1, lease.heartbeatIntervalSeconds) * 1000);
  }

  return {
    service,
    get registration() {
      return registration;
    },
    get lease() {
      return lease;
    },
    heartbeat,
    close: async () => {
      closed = true;
      if (heartbeatHandle !== undefined) scheduler.clearInterval(heartbeatHandle);
      await service.close();
    }
  };
}

function defaultHeartbeatScheduler(): ConnectorAgentHeartbeatScheduler {
  return {
    setInterval(callback, intervalMs) {
      const handle = globalThis.setInterval(callback, intervalMs);
      handle.unref?.();
      return handle;
    },
    clearInterval(handle) {
      globalThis.clearInterval(handle as ReturnType<typeof globalThis.setInterval>);
    }
  };
}
