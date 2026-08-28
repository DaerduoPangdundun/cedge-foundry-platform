import type { DataConnectionNetworkEgressPolicy } from "#shared/data-connection";
import { dataConnectionNetworkEgressPolicyFromJson } from "./source_network_route.js";

export function dataConnectionNetworkEgressPoliciesFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env
): DataConnectionNetworkEgressPolicy[] {
  const raw = environment.DATA_CONNECTION_NETWORK_EGRESS_POLICIES_JSON?.trim();
  if (!raw) return [];
  try {
    const values = JSON.parse(raw) as unknown;
    if (!Array.isArray(values)) return [];
    return values.flatMap((value) => {
      const policy = dataConnectionNetworkEgressPolicyFromJson(JSON.stringify(value));
      return policy ? [policy] : [];
    });
  } catch {
    return [];
  }
}

export function dataConnectionNetworkEgressPolicyById(
  policyId: string | undefined,
  environment: NodeJS.ProcessEnv = process.env
): DataConnectionNetworkEgressPolicy | undefined {
  const normalized = policyId?.trim();
  if (!normalized) return undefined;
  return dataConnectionNetworkEgressPoliciesFromEnvironment(environment)
    .find((policy) => policy.policyId === normalized);
}

