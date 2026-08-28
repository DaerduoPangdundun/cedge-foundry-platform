import type { PlatformAgentRuntimeKernelPlugin } from "./platform_agent_runtime_kernel.js";
import { isGovernedAgentProposalTool } from "./platform_agent_runtime_tools.js";
import type { RegisteredToolDescriptor } from "#shared";
import type { PlatformAgentDraftRecord } from "#shared/agents";

export const PLATFORM_AGENT_GOVERNED_WRITE_POLICY_PLUGIN_ID = "foundry.governed-write-policy";

export function platformAgentGovernedWritePolicyReason(input: {
  draft: PlatformAgentDraftRecord;
  toolName: string;
  descriptor: RegisteredToolDescriptor;
}): string | undefined {
  if (input.descriptor.permission !== "write") return undefined;
  if (isGovernedAgentProposalTool(input.toolName, input.descriptor)) return undefined;
  return input.draft.governance.approvalRequiredForWrites
    ? "write tool requires approval"
    : "write tools are not executed by the model loop";
}

export function createPlatformAgentGovernedWritePolicyPlugin(): PlatformAgentRuntimeKernelPlugin {
  return {
    id: PLATFORM_AGENT_GOVERNED_WRITE_POLICY_PLUGIN_ID,
    setup: (context) => {
      context.guardTool(platformAgentGovernedWritePolicyReason);
    }
  };
}
