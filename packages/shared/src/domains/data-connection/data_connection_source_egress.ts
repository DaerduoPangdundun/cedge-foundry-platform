export type DataConnectionSourceEgressProtocol =
  | "http"
  | "https"
  | "postgres"
  | "postgresql"
  | "redis"
  | "rediss";

export interface DataConnectionSourceEgressDestination {
  protocol: DataConnectionSourceEgressProtocol;
  hostname: string;
  port: number;
}

export type DataConnectionNetworkEgressPolicyStatus = "pending" | "active" | "paused" | "revoked";

export interface DataConnectionNetworkEgressPolicy {
  kind: "data_connection_network_egress_policy";
  policyId: string;
  name: string;
  mode: "direct_egress" | "agent_proxy";
  status: DataConnectionNetworkEgressPolicyStatus;
  address: {
    type: "dns" | "ip" | "cidr";
    value: string;
  };
  ports: {
    from: number;
    to: number;
  };
  protocols: DataConnectionSourceEgressProtocol[];
  agentIds: string[];
  tcpLevelAllowlisting: boolean;
  markings: string[];
  importers: {
    actors: string[];
    groups: string[];
  };
  createdAt: string;
  createdBy?: string;
}

export interface DataConnectionSourceEgressBinding {
  kind: "data_connection_source_egress_binding";
  sourceId: string;
  policyId: string;
  destination: DataConnectionSourceEgressDestination;
  attachedAt: string;
  attachedBy?: string;
}

export interface DataConnectionNetworkEgressDecision {
  kind: "data_connection_network_egress_decision";
  decision: "allowed" | "blocked";
  rule:
    | "active_policy_exact_source_destination"
    | "policy_not_active"
    | "policy_binding_mismatch"
    | "destination_outside_policy"
    | "agent_not_assigned";
  policyId: string;
  sourceId: string;
  evaluatedAt: string;
  message: string;
}

export function evaluateDataConnectionNetworkEgress(input: {
  policy: DataConnectionNetworkEgressPolicy;
  binding: DataConnectionSourceEgressBinding;
  destination: DataConnectionSourceEgressDestination;
  agentId?: string;
  evaluatedAt?: string;
}): DataConnectionNetworkEgressDecision {
  const evaluatedAt = input.evaluatedAt ?? new Date().toISOString();
  const base = {
    kind: "data_connection_network_egress_decision" as const,
    policyId: input.policy.policyId,
    sourceId: input.binding.sourceId,
    evaluatedAt
  };
  if (input.policy.status !== "active") {
    return { ...base, decision: "blocked", rule: "policy_not_active", message: `Egress policy ${input.policy.policyId} is ${input.policy.status}.` };
  }
  if (input.binding.policyId !== input.policy.policyId || !sameDestination(input.binding.destination, input.destination)) {
    return { ...base, decision: "blocked", rule: "policy_binding_mismatch", message: "The source binding does not authorize this exact destination." };
  }
  if (!destinationAllowedByPolicy(input.destination, input.policy)) {
    return { ...base, decision: "blocked", rule: "destination_outside_policy", message: "The source destination is outside the policy address, port, or protocol scope." };
  }
  if (input.policy.mode === "agent_proxy" && input.agentId && !input.policy.agentIds.includes(input.agentId)) {
    return { ...base, decision: "blocked", rule: "agent_not_assigned", message: `Agent ${input.agentId} is not assigned to egress policy ${input.policy.policyId}.` };
  }
  return {
    ...base,
    decision: "allowed",
    rule: "active_policy_exact_source_destination",
    message: `Egress is restricted to source ${input.binding.sourceId} through policy ${input.policy.policyId}.`
  };
}

export function assertDataConnectionNetworkEgress(input: Parameters<typeof evaluateDataConnectionNetworkEgress>[0]): DataConnectionNetworkEgressDecision {
  const decision = evaluateDataConnectionNetworkEgress(input);
  if (decision.decision === "blocked") throw new Error(`Source egress blocked: ${decision.message}`);
  return decision;
}

export interface DataConnectionSourceEgressApproval {
  kind: "data_connection_source_egress_approval";
  approvalId: string;
  approvedVia: "project_source_configuration" | "runtime_environment";
  destination: DataConnectionSourceEgressDestination;
}

export interface DataConnectionSourceEgressDecision {
  kind: "data_connection_source_egress_decision";
  decision: "allowed" | "blocked";
  rule: "exact_approved_destination" | "invalid_destination" | "destination_not_approved";
  evaluatedAt: string;
  destination?: DataConnectionSourceEgressDestination;
  approvalId?: string;
  message: string;
}

export function dataConnectionSourceEgressApprovalFromUrl(input: {
  approvalId: string;
  approvedVia: DataConnectionSourceEgressApproval["approvedVia"];
  url: string | undefined;
  allowedProtocols: DataConnectionSourceEgressProtocol[];
}): DataConnectionSourceEgressApproval | null {
  const destination = dataConnectionSourceEgressDestination(input.url, input.allowedProtocols);
  if (!destination) return null;
  return {
    kind: "data_connection_source_egress_approval",
    approvalId: input.approvalId,
    approvedVia: input.approvedVia,
    destination
  };
}

export function evaluateDataConnectionSourceEgress(input: {
  url: string | undefined;
  approval: DataConnectionSourceEgressApproval | null | undefined;
  allowedProtocols: DataConnectionSourceEgressProtocol[];
  evaluatedAt?: string;
}): DataConnectionSourceEgressDecision {
  const evaluatedAt = input.evaluatedAt ?? new Date().toISOString();
  const destination = dataConnectionSourceEgressDestination(input.url, input.allowedProtocols);
  if (!destination) {
    return {
      kind: "data_connection_source_egress_decision",
      decision: "blocked",
      rule: "invalid_destination",
      evaluatedAt,
      message: "Source destination must use an approved connector protocol and include a valid host and port."
    };
  }
  if (!input.approval || !sameDestination(destination, input.approval.destination)) {
    return {
      kind: "data_connection_source_egress_decision",
      decision: "blocked",
      rule: "destination_not_approved",
      evaluatedAt,
      destination,
      message: `Source egress to ${destination.protocol}://${destination.hostname}:${destination.port} is not approved.`
    };
  }
  return {
    kind: "data_connection_source_egress_decision",
    decision: "allowed",
    rule: "exact_approved_destination",
    evaluatedAt,
    destination,
    approvalId: input.approval.approvalId,
    message: `Source egress is limited to approval ${input.approval.approvalId}.`
  };
}

export function assertDataConnectionSourceEgress(input: {
  url: string | undefined;
  approval: DataConnectionSourceEgressApproval | null | undefined;
  allowedProtocols: DataConnectionSourceEgressProtocol[];
}): DataConnectionSourceEgressDecision {
  const decision = evaluateDataConnectionSourceEgress(input);
  if (decision.decision === "blocked") {
    throw new Error(`Source egress blocked: ${decision.message}`);
  }
  return decision;
}

function dataConnectionSourceEgressDestination(
  value: string | undefined,
  allowedProtocols: DataConnectionSourceEgressProtocol[]
): DataConnectionSourceEgressDestination | null {
  if (!value?.trim()) return null;
  try {
    const parsed = new URL(value.trim());
    const protocol = parsed.protocol.replace(/:$/, "") as DataConnectionSourceEgressProtocol;
    if (!allowedProtocols.includes(protocol) || !parsed.hostname) return null;
    const port = parsed.port ? Number.parseInt(parsed.port, 10) : defaultPort(protocol);
    if (!Number.isInteger(port) || port < 1 || port > 65_535) return null;
    return {
      protocol,
      hostname: parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, ""),
      port
    };
  } catch {
    return null;
  }
}

function defaultPort(protocol: DataConnectionSourceEgressProtocol): number {
  if (protocol === "http") return 80;
  if (protocol === "https") return 443;
  if (protocol === "redis" || protocol === "rediss") return 6379;
  return 5432;
}

function sameDestination(
  left: DataConnectionSourceEgressDestination,
  right: DataConnectionSourceEgressDestination
): boolean {
  return left.protocol === right.protocol
    && left.hostname === right.hostname
    && left.port === right.port;
}

function destinationAllowedByPolicy(
  destination: DataConnectionSourceEgressDestination,
  policy: DataConnectionNetworkEgressPolicy
): boolean {
  if (!policy.protocols.includes(destination.protocol)) return false;
  if (destination.port < policy.ports.from || destination.port > policy.ports.to) return false;
  const configured = policy.address.value.trim().toLowerCase().replace(/\.$/, "");
  const hostname = destination.hostname.toLowerCase().replace(/\.$/, "");
  if (policy.address.type === "ip") return hostname === configured;
  if (policy.address.type === "cidr") return ipv4InCidr(hostname, configured);
  if (!configured.startsWith("*.")) return hostname === configured;
  const suffix = configured.slice(2);
  if (!suffix || !hostname.endsWith(`.${suffix}`)) return false;
  const prefix = hostname.slice(0, -(suffix.length + 1));
  return Boolean(prefix) && !prefix.includes(".");
}

function ipv4InCidr(hostname: string, cidr: string): boolean {
  const [networkText, prefixText, ...rest] = cidr.split("/");
  if (rest.length || prefixText === undefined) return false;
  const address = ipv4Number(hostname);
  const network = ipv4Number(networkText ?? "");
  const prefix = Number.parseInt(prefixText, 10);
  if (address === null || network === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (address & mask) === (network & mask);
}

function ipv4Number(value: string): number | null {
  const octets = value.split(".");
  if (octets.length !== 4) return null;
  const values = octets.map((part) => Number.parseInt(part, 10));
  if (values.some((part, index) => !Number.isInteger(part) || part < 0 || part > 255 || String(part) !== octets[index])) return null;
  return (((values[0]! << 24) >>> 0) + (values[1]! << 16) + (values[2]! << 8) + values[3]!) >>> 0;
}
