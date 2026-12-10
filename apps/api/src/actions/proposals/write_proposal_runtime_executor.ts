import {authorizeProposalActionRuntime} from "../registry/action_runtime_authority.js";
import type {PlatformGovernedWriteExecutor, PlatformGovernedWriteExecutorBinding, PlatformWriteProposalServicesOptions} from "./write_proposal_service.js";

/** Fence provider callbacks at the native broker boundary, including readiness callbacks that may read a supplier. */
export function runtimeAuthorizedExecutor(binding: PlatformGovernedWriteExecutorBinding, options: PlatformWriteProposalServicesOptions): PlatformGovernedWriteExecutorBinding {
  const provider = binding.executor;
  const executor: PlatformGovernedWriteExecutor = {name: provider.name,
    ...(provider.parameterValue ? {parameterValue: (proposal, id) => provider.parameterValue!(proposal, id)} : {}),
    ...(provider.readiness ? {readiness: async proposal => {
      await authorizeProposalActionRuntime(proposal, options); const result = await provider.readiness!(proposal);
      await authorizeProposalActionRuntime(proposal, options); return result;
    }} : {}),
    dryRun: async (proposal, executionOptions) => {
      await authorizeProposalActionRuntime(proposal, options); const result = await provider.dryRun(proposal, executionOptions);
      await authorizeProposalActionRuntime(proposal, options); return result;
    },
    ...(provider.execute ? {execute: async (outbox, executionOptions) => {
      await authorizeProposalActionRuntime(outbox, options);
      // The pipeline persists the actual outcome and handles post-dispatch revocation without replaying an unknown effect.
      return provider.execute!(outbox, executionOptions);
    }} : {}),
    ...(provider.revert ? {revert: async (outbox, executionOptions) => {
      await authorizeProposalActionRuntime(outbox, options); return provider.revert!(outbox, executionOptions);
    }} : {})};
  return {...binding, executor};
}
