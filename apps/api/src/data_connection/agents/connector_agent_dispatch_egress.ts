import type {
  DataConnectionConnectorAgentDispatchEgress,
  DataConnectionConnectorAgentReachability,
  DataConnectionConnectorAgentTopologyMode
} from "#shared/data-connection";

export interface ConnectorAgentDispatchEgressPolicy {
  allowedHosts: string[];
  allowInsecureHttp: boolean;
}

export interface ConnectorAgentDispatchEndpoint {
  topologyMode: DataConnectionConnectorAgentTopologyMode;
  reachability: DataConnectionConnectorAgentReachability;
  endpoint?: string;
}

export function connectorAgentDispatchEgressPolicyFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env
): ConnectorAgentDispatchEgressPolicy {
  return {
    allowedHosts: uniqueHosts([
      ...splitHosts(environment.DATA_CONNECTION_CONNECTOR_AGENT_ALLOWED_HOSTS),
      ...splitHosts(environment.PLATFORM_CONNECTOR_AGENT_ALLOWED_HOSTS)
    ]),
    allowInsecureHttp: booleanEnvironmentValue(
      environment.DATA_CONNECTION_CONNECTOR_AGENT_ALLOW_INSECURE_HTTP
        ?? environment.PLATFORM_CONNECTOR_AGENT_ALLOW_INSECURE_HTTP
    )
  };
}

export function evaluateConnectorAgentDispatchEgress(
  target: ConnectorAgentDispatchEndpoint,
  policy: ConnectorAgentDispatchEgressPolicy,
  evaluatedAt = new Date().toISOString()
): DataConnectionConnectorAgentDispatchEgress {
  const expectedReachability = target.topologyMode === "reverse_tunnel"
    ? "agent_calls_platform"
    : "platform_calls_agent";
  if (target.reachability !== expectedReachability) {
    return blocked(
      "topology_mismatch",
      evaluatedAt,
      "connector.agent.dispatch_egress.topology_mismatch",
      `Connector agent topology ${target.topologyMode} requires ${expectedReachability}.`,
      target.endpoint
    );
  }

  if (target.topologyMode === "reverse_tunnel") {
    return {
      kind: "data_connection_connector_agent_dispatch_egress",
      decision: "not_applicable",
      rule: "reverse_tunnel",
      evaluatedAt,
      diagnostics: [{
        severity: "info",
        code: "connector.agent.dispatch_egress.reverse_tunnel",
        message: "Reverse tunnel agents initiate transport and are not direct platform egress targets."
      }]
    };
  }

  const parsed = parseEndpoint(target.endpoint);
  if (!parsed) {
    return blocked(
      "invalid_endpoint",
      evaluatedAt,
      "connector.agent.dispatch_egress.invalid_endpoint",
      "Direct connector agent endpoint must be an HTTP(S) URL without credentials, query parameters, or fragments.",
      target.endpoint
    );
  }

  const endpoint = parsed.toString();
  const protocol = parsed.protocol === "https:" ? "https" as const : "http" as const;
  const hostname = normalizedHostname(parsed.hostname);
  const localLoopback = isLoopbackHostname(hostname);

  if (target.topologyMode === "local_agent") {
    if (!localLoopback) {
      return blocked(
        "host_not_allowlisted",
        evaluatedAt,
        "connector.agent.dispatch_egress.local_agent_requires_loopback",
        "Local connector agents must register a loopback endpoint.",
        endpoint,
        protocol,
        hostname
      );
    }
    return allowed("local_loopback", evaluatedAt, endpoint, protocol, hostname);
  }

  if (!hostAllowed(hostname, policy.allowedHosts)) {
    return blocked(
      "host_not_allowlisted",
      evaluatedAt,
      "connector.agent.dispatch_egress.host_not_allowlisted",
      `Connector agent host '${hostname}' is not in the platform dispatch allowlist.`,
      endpoint,
      protocol,
      hostname
    );
  }
  if (protocol === "http" && !policy.allowInsecureHttp) {
    return blocked(
      "insecure_http_blocked",
      evaluatedAt,
      "connector.agent.dispatch_egress.insecure_http_blocked",
      "LAN connector agents must use HTTPS unless insecure HTTP is explicitly enabled.",
      endpoint,
      protocol,
      hostname
    );
  }
  return allowed("allowlisted_host", evaluatedAt, endpoint, protocol, hostname);
}

function allowed(
  rule: "local_loopback" | "allowlisted_host",
  evaluatedAt: string,
  endpoint: string,
  protocol: "http" | "https",
  hostname: string
): DataConnectionConnectorAgentDispatchEgress {
  return {
    kind: "data_connection_connector_agent_dispatch_egress",
    decision: "allowed",
    rule,
    evaluatedAt,
    endpoint,
    protocol,
    hostname,
    diagnostics: []
  };
}

function blocked(
  rule: Extract<DataConnectionConnectorAgentDispatchEgress["rule"],
    "invalid_endpoint" | "topology_mismatch" | "host_not_allowlisted" | "insecure_http_blocked">,
  evaluatedAt: string,
  code: string,
  message: string,
  endpoint?: string,
  protocol?: "http" | "https",
  hostname?: string
): DataConnectionConnectorAgentDispatchEgress {
  return {
    kind: "data_connection_connector_agent_dispatch_egress",
    decision: "blocked",
    rule,
    evaluatedAt,
    ...(endpoint ? { endpoint } : {}),
    ...(protocol ? { protocol } : {}),
    ...(hostname ? { hostname } : {}),
    diagnostics: [{ severity: "error", code, message }]
  };
}

function parseEndpoint(endpoint: string | undefined): URL | null {
  if (!endpoint?.trim()) return null;
  try {
    const parsed = new URL(endpoint.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
    return parsed;
  } catch {
    return null;
  }
}

function hostAllowed(hostname: string, allowedHosts: string[]): boolean {
  return allowedHosts.some((entry) => {
    const allowed = normalizedHostname(entry);
    if (!allowed) return false;
    if (!allowed.startsWith("*.")) return hostname === allowed;
    const suffix = allowed.slice(1);
    return hostname.endsWith(suffix) && hostname.length > suffix.length;
  });
}

function isLoopbackHostname(hostname: string): boolean {
  if (hostname === "localhost" || hostname === "::1") return true;
  const octets = hostname.split(".").map((part) => Number.parseInt(part, 10));
  return octets.length === 4 && octets.every((value) => Number.isInteger(value) && value >= 0 && value <= 255)
    && octets[0] === 127;
}

function normalizedHostname(value: string): string {
  return value.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

function splitHosts(value: string | undefined): string[] {
  return value?.split(",").map((item) => item.trim()).filter(Boolean) ?? [];
}

function uniqueHosts(hosts: string[]): string[] {
  return Array.from(new Set(hosts.map(normalizedHostname).filter(Boolean))).sort();
}

function booleanEnvironmentValue(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true" || value?.trim() === "1";
}
