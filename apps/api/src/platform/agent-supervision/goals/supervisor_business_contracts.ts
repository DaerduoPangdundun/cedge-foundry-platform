import type { AgentGoalBusinessMonitor, AgentGoalBusinessSource, AgentGoalScope } from "#shared/agents";
import type { PlatformOperationalApplicationSituationResponse } from "#shared/applications";
import type { PlatformAgentOperationContext } from "../../agents/platform_agent_contract.js";

/** Read-only projection using the original, freshly restored Goal credential. */
export type AgentBusinessSituationReader = (request: {
  scope: AgentGoalScope; source: AgentGoalBusinessSource;
  context: PlatformAgentOperationContext; signal: AbortSignal; cursor?: string;
}) => Promise<PlatformOperationalApplicationSituationResponse>;

/** Private source cursor persisted in the Goal JSON; contains no raw business properties. */
export interface AgentBusinessSourceCheckpoint extends AgentGoalBusinessMonitor {
  policyVersion: number; revision: number; sourceKey: string;
  members?: Array<{ key: string; digest: string }>;
  leaseToken?: string; leaseUntil?: string;
}
