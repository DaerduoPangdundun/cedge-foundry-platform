import type { UseCodeBuildActionsOptions } from "./codeBuildActionTypes";
import { useCodeBuildDeliveryActions } from "./useCodeBuildDeliveryActions";
import { useCodeChecksRunnerActions } from "./useCodeChecksRunnerActions";

export function useCodeBuildActions(options: UseCodeBuildActionsOptions) {
  const checks = useCodeChecksRunnerActions(options);
  const delivery = useCodeBuildDeliveryActions(options);

  return {
    building: checks.checking || delivery.building,
    checksRunnerBuild: checks.checksRunnerBuild,
    checksRunnerPreview: checks.checksRunnerPreview,
    checksRunnerStatus: checks.checksRunnerStatus,
    checksRunnerSummary: checks.checksRunnerSummary,
    checksRunnerTab: checks.checksRunnerTab,
    handleBuild: delivery.handleBuild,
    handleDataLineage: delivery.handleDataLineage,
    handleOpenProposal: delivery.handleOpenProposal,
    handleOpenChecksRunnerDatasetPreview: checks.handleOpenChecksRunnerDatasetPreview,
    handlePreview: delivery.handlePreview,
    handleProposalComment: delivery.handleProposalComment,
    handleProposalMerge: delivery.handleProposalMerge,
    handleProposalReview: delivery.handleProposalReview,
    handleProposeChanges: delivery.handleProposeChanges,
    handleRunChecks: checks.handleRunChecks,
    proposal: delivery.proposal,
    setChecksRunnerTab: checks.setChecksRunnerTab
  };
}
