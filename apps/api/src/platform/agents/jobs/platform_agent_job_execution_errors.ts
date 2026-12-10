import type { PlatformAgentJobRecord } from "#shared/agents";

export class AgentJobCanceledError extends Error {
  constructor(readonly job: PlatformAgentJobRecord) {
    super("agent job canceled");
  }
}
