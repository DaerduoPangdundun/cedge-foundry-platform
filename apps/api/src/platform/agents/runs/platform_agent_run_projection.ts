import type { PlatformAgentRunRecord } from "#shared/agents";

export function publicAgentRunRecord(run:PlatformAgentRunRecord):PlatformAgentRunRecord {
  const {supervisionOwner:_private,...visible}=run;
  return visible;
}
