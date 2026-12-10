import type {
  PlatformAgentResourceScope,
  PlatformAgentRunRequest,
  PlatformAgentRunResponse,
  PlatformAgentSessionCreateRequest,
  PlatformAgentSessionGetRequest,
  PlatformAgentSessionResponse
} from "#shared/agents";

export type AgentSessionTransport = <T>(path: string, options?: {
  method?: string;
  body?: unknown;
}) => Promise<T>;

function sessionPath(agentId: string, sessionId?: string): string {
  for (const id of [agentId, ...(sessionId === undefined ? [] : [sessionId])]) {
    if (!id.trim() || id.length > 200) throw new Error("Agent and session identifiers must be non-empty and bounded");
  }
  return `/api/agents/${encodeURIComponent(agentId)}/sessions${sessionId === undefined ? "" : `/${encodeURIComponent(sessionId)}`}`;
}

function scoped(path: string, scope: PlatformAgentResourceScope): string {
  const query = new URLSearchParams();
  for (const key of ["projectId", "resourceId", "resourceType", "organizationId", "spaceId"] as const) {
    const value = scope[key];
    if (value) query.set(key, value);
  }
  return `${path}?${query}`;
}

/** Uses normal Foundry authorization; this client does not confer Agent access. */
export class PlatformAgentSessions {
  constructor(private readonly request: AgentSessionTransport) {}

  create(agentId: string, request: PlatformAgentSessionCreateRequest): Promise<PlatformAgentSessionResponse> {
    return this.request(scoped(sessionPath(agentId), request), { method: "POST", body: request });
  }

  get(agentId: string, sessionId: string, scope: PlatformAgentSessionGetRequest): Promise<PlatformAgentSessionResponse> {
    return this.request(scoped(sessionPath(agentId, sessionId), scope));
  }

  run(agentId: string, sessionId: string, request: PlatformAgentRunRequest): Promise<PlatformAgentRunResponse> {
    return this.request(scoped(`${sessionPath(agentId, sessionId)}/runs`, request), { method: "POST", body: request });
  }

  close(agentId: string, sessionId: string, scope: PlatformAgentSessionGetRequest): Promise<PlatformAgentSessionResponse> {
    return this.request(scoped(sessionPath(agentId, sessionId), scope), { method: "DELETE" });
  }
}
