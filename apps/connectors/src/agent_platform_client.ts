import type {
  DataConnectionConnectorAgentHeartbeatRequest,
  DataConnectionConnectorAgentHeartbeatResponse,
  DataConnectionConnectorAgentCursor,
  DataConnectionConnectorAgentRegistrationRequest,
  DataConnectionConnectorAgentRegistrationResponse,
  DataConnectionConnectorAgentsResponse
} from "./connector_runtime.js";
import {
  CONNECTOR_CONTROL_RESPONSE_MAX_BYTES,
  readBoundedConnectorResponseJson
} from "./bounded_http_response.js";

export interface ConnectorAgentPlatformClientOptions {
  platformBaseUrl: string;
  projectId?: string;
  fetchImpl?: typeof fetch;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface ConnectorAgentPlatformClient {
  listAgents(options?: { limit?: number; cursor?: DataConnectionConnectorAgentCursor }): Promise<DataConnectionConnectorAgentsResponse>;
  registerAgent(
    request: DataConnectionConnectorAgentRegistrationRequest
  ): Promise<DataConnectionConnectorAgentRegistrationResponse>;
  recordHeartbeat(
    request: DataConnectionConnectorAgentHeartbeatRequest
  ): Promise<DataConnectionConnectorAgentHeartbeatResponse>;
}

export function createConnectorAgentPlatformClient(
  options: ConnectorAgentPlatformClientOptions
): ConnectorAgentPlatformClient {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const headers = {
    "content-type": "application/json",
    ...(options.headers ?? {})
  };

  return {
    async listAgents(listOptions = {}) {
      if (!fetchImpl) return failedAgentsResponse("connector.agent.platform.fetch_unavailable", "Global fetch is not available.");
      try {
        const { response, body } = await connectorAgentPlatformJson(fetchImpl, connectorAgentPlatformUrl(
          options,
          "/api/v1/data-connection/agents",
          listOptions
        ), {
          method: "GET",
          headers
        }, options.timeoutMs, "Connector agent list");
        if (!response.ok || !isConnectorAgentsResponse(body)) {
          return failedAgentsResponse("connector.agent.platform.invalid_agents_response", "Platform returned an invalid connector agent list.");
        }
        return body;
      } catch (err) {
        return failedAgentsResponse(
          "connector.agent.platform.request_failed",
          err instanceof Error ? err.message : "Platform connector agent list request failed."
        );
      }
    },
    async registerAgent(request) {
      if (!fetchImpl) {
        return failedRegistrationResponse("connector.agent.platform.fetch_unavailable", "Global fetch is not available.");
      }
      try {
        const { response, body } = await connectorAgentPlatformJson(fetchImpl, connectorAgentPlatformUrl(options, "/api/v1/data-connection/agents/register"), {
          method: "POST",
          headers,
          body: JSON.stringify(request)
        }, options.timeoutMs, "Connector agent registration");
        if (!response.ok || !isRegistrationResponse(body)) {
          return failedRegistrationResponse(
            "connector.agent.platform.invalid_registration_response",
            "Platform returned an invalid connector agent registration response."
          );
        }
        return body;
      } catch (err) {
        return failedRegistrationResponse(
          "connector.agent.platform.request_failed",
          err instanceof Error ? err.message : "Platform connector agent registration request failed."
        );
      }
    },
    async recordHeartbeat(request) {
      if (!fetchImpl) return failedHeartbeatResponse("connector.agent.platform.fetch_unavailable", "Global fetch is not available.");
      try {
        const { response, body } = await connectorAgentPlatformJson(fetchImpl, connectorAgentPlatformUrl(options, "/api/v1/data-connection/agents/heartbeat"), {
          method: "POST",
          headers,
          body: JSON.stringify(request)
        }, options.timeoutMs, "Connector agent heartbeat");
        if (!response.ok || !isHeartbeatResponse(body)) {
          return failedHeartbeatResponse(
            "connector.agent.platform.invalid_heartbeat_response",
            "Platform returned an invalid connector agent heartbeat response."
          );
        }
        return body;
      } catch (err) {
        return failedHeartbeatResponse(
          "connector.agent.platform.request_failed",
          err instanceof Error ? err.message : "Platform connector agent heartbeat request failed."
        );
      }
    }
  };
}

async function connectorAgentPlatformJson(
  fetchImpl: typeof fetch,
  input: string,
  init: RequestInit,
  configuredTimeoutMs: number | undefined,
  label: string
): Promise<{ response: Response; body: unknown }> {
  const timeoutMs = Math.max(1, Math.min(Math.floor(configuredTimeoutMs ?? 10_000), 120_000));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  timeout.unref?.();
  try {
    const response = await fetchImpl(input, { ...init, signal: controller.signal });
    let body: unknown;
    try {
      body = await readBoundedConnectorResponseJson(
        response,
        CONNECTOR_CONTROL_RESPONSE_MAX_BYTES,
        label
      );
    } catch (error) {
      if (controller.signal.aborted || (error instanceof Error && error.message.includes("response exceeded"))) {
        throw error;
      }
      body = null;
    }
    return { response, body };
  } finally {
    clearTimeout(timeout);
  }
}

export function connectorAgentPlatformUrl(
  options: Pick<ConnectorAgentPlatformClientOptions, "platformBaseUrl" | "projectId">,
  path: "/api/v1/data-connection/agents" | "/api/v1/data-connection/agents/register" | "/api/v1/data-connection/agents/heartbeat",
  page?: { limit?: number; cursor?: DataConnectionConnectorAgentCursor }
): string {
  const base = options.platformBaseUrl.trim();
  if (!base) throw new Error("Platform base URL is required.");
  const url = new URL(path, `${base.replace(/\/+$/, "")}/`);
  if (options.projectId?.trim()) url.searchParams.set("projectId", options.projectId.trim());
  if (path === "/api/v1/data-connection/agents") {
    if (page?.limit !== undefined) url.searchParams.set("limit", String(page.limit));
    if (page?.cursor?.agentId.trim()) url.searchParams.set("cursor", page.cursor.agentId.trim());
  }
  return url.toString();
}

function isConnectorAgentsResponse(value: unknown): value is DataConnectionConnectorAgentsResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as Partial<DataConnectionConnectorAgentsResponse>;
  return response.kind === "data_connection_connector_agents"
    && typeof response.ok === "boolean"
    && typeof response.generatedAt === "string"
    && Array.isArray(response.items)
    && Boolean(response.page)
    && typeof response.page?.limit === "number";
}

function isRegistrationResponse(value: unknown): value is DataConnectionConnectorAgentRegistrationResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as Partial<DataConnectionConnectorAgentRegistrationResponse>;
  return response.kind === "data_connection_connector_agent_registration_response"
    && typeof response.ok === "boolean"
    && typeof response.generatedAt === "string"
    && Array.isArray(response.diagnostics);
}

function isHeartbeatResponse(value: unknown): value is DataConnectionConnectorAgentHeartbeatResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as Partial<DataConnectionConnectorAgentHeartbeatResponse>;
  return response.kind === "data_connection_connector_agent_heartbeat_response"
    && typeof response.ok === "boolean"
    && typeof response.generatedAt === "string"
    && typeof response.accepted === "boolean"
    && typeof response.nextHeartbeatIntervalSeconds === "number"
    && Array.isArray(response.diagnostics);
}

function failedAgentsResponse(code: string, message: string): DataConnectionConnectorAgentsResponse {
  return {
    ok: false,
    kind: "data_connection_connector_agents",
    generatedAt: new Date().toISOString(),
    page: { limit: 100, nextCursor: null },
    items: [{
            agentId: "platform-client",
            displayName: "Platform connector agent client",
            topologyMode: "reverse_tunnel",
            reachability: "agent_calls_platform",
            connectorIds: [],
            status: "blocked",
            registeredAt: new Date().toISOString(),
            diagnostics: [{ severity: "error", code, message }]
        }]
};
}

function failedRegistrationResponse(code: string, message: string): DataConnectionConnectorAgentRegistrationResponse {
  return {
    ok: false,
    kind: "data_connection_connector_agent_registration_response",
    generatedAt: new Date().toISOString(),
    diagnostics: [{ severity: "error", code, message }]
  };
}

function failedHeartbeatResponse(code: string, message: string): DataConnectionConnectorAgentHeartbeatResponse {
  return {
    ok: false,
    kind: "data_connection_connector_agent_heartbeat_response",
    generatedAt: new Date().toISOString(),
    accepted: false,
    nextHeartbeatIntervalSeconds: 30,
    diagnostics: [{ severity: "error", code, message }]
  };
}
