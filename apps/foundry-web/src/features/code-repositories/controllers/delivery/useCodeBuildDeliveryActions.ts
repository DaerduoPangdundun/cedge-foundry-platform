import { useState } from "react";
import type { FoundryCodeProposal } from "../../../../shared/types";
import {
  commentOnCodeProposal,
  createCodeProposal,
  mergeCodeProposal,
  reviewCodeProposal
} from "../../clients/version-control/codeProposalClient";
import { loadCodePreview, runCodeBuild } from "../../clients/delivery/codeBuildClient";
import { loadCodeFileLineage } from "../../clients/codeFileClient";
import type { UseCodeBuildActionsOptions } from "./codeBuildActionTypes";

export function useCodeBuildDeliveryActions({
  activeFile,
  codeProjectContext,
  currentBranch,
  defaultPortfolio,
  i18n,
  projectContext,
  repo,
  repoId,
  refreshChecksAndChanges,
  setBuilds,
  setLineage,
  setMode,
  setNotice,
  setPreview,
  setProposals,
  setWorkspaceProposals,
  onSelect
}: UseCodeBuildActionsOptions) {
  const [building, setBuilding] = useState(false);
  const [proposal, setProposal] = useState<FoundryCodeProposal | null>(null);

  async function handleBuild() {
    if (!repoId) return;
    setBuilding(true);
    setNotice(null);
    try {
      const result = await runCodeBuild(repoId, { defaultPortfolio, projectContext });
      setBuilds((current) => [result.build, ...current.filter((build) => build.buildId !== result.build.buildId)]);
      setLineage(result.build.lineage);
      await refreshChecksAndChanges(repoId);
      setNotice(i18n.t("code.buildCompleted", { status: i18n.status(result.build.status) }));
      onSelect({ type: "foundryCodeBuild", id: result.build.buildId, payload: result.build });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : i18n.t("code.buildFailed"));
    } finally {
      setBuilding(false);
    }
  }

  async function handlePreview(dataset?: string) {
    if (!repoId) return;
    const result = await loadCodePreview(repoId, { defaultPortfolio, projectContext }, dataset);
    setPreview(result);
    onSelect({ type: "foundryCodePreview", id: result.dataset, payload: result });
  }

  async function handleDataLineage() {
    if (!repoId) return;
    setNotice(null);
    try {
      const result = await loadCodeFileLineage(repoId, { defaultPortfolio, projectContext });
      setLineage(result);
      setMode("lineage");
      onSelect({ type: "foundryCodeLineage", id: repoId, payload: result });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to load data lineage.");
    }
  }

  async function handleProposeChanges(options: { sourceBranch?: string; targetBranch?: string } = {}) {
    if (!repoId || !repo) return false;
    setNotice(null);
    try {
      const sourceBranch = options.sourceBranch || currentBranch?.name || repo.branch;
      const targetBranch = options.targetBranch || repo.settings?.defaultBranch || "master";
      if (sourceBranch === targetBranch) {
        setNotice("Select a target branch different from the source branch.");
        return false;
      }
      const result = await createCodeProposal(repoId, { defaultPortfolio, projectContext }, {
        title: `Propose changes for ${repo.name}`,
        description: activeFile ? `Changes include ${activeFile.path}.` : "Workspace changes prepared for review.",
        sourceBranch,
        targetBranch,
        projectContext: codeProjectContext
      });
      setProposal(result.proposal);
      setProposals((current) => [result.proposal, ...current.filter((item) => item.proposalId !== result.proposal.proposalId)]);
      setWorkspaceProposals((current) => [result.proposal, ...current.filter((item) => item.proposalId !== result.proposal.proposalId)]);
      setMode("pullRequests");
      setNotice(`Proposal ${result.proposal.proposalId.slice(0, 8)} is ${result.proposal.status}.`);
      onSelect({ type: "foundryCodeProposal", id: result.proposal.proposalId, payload: result.proposal });
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to create proposal.");
      return false;
    }
  }

  function storeProposal(next: FoundryCodeProposal) {
    setProposal(next);
    setProposals((current) => [next, ...current.filter((item) => item.proposalId !== next.proposalId)]);
    setWorkspaceProposals((current) => [next, ...current.filter((item) => item.proposalId !== next.proposalId)]);
    onSelect({ type: "foundryCodeProposal", id: next.proposalId, payload: next });
  }

  function handleOpenProposal(next: FoundryCodeProposal) {
    storeProposal(next);
    setMode("pullRequests");
  }

  async function handleProposalComment(
    proposalId: string,
    body: string,
    location?: { path: string; line: number; side: "old" | "new" }
  ) {
    if (!repoId) return false;
    setNotice(null);
    try {
      const result = await commentOnCodeProposal(
        repoId,
        proposalId,
        { defaultPortfolio, projectContext },
        body,
        location
      );
      storeProposal(result.proposal);
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to add pull request comment.");
      return false;
    }
  }

  async function handleProposalReview(proposalId: string, state: "approved" | "rejected", body?: string) {
    if (!repoId) return false;
    setNotice(null);
    try {
      const result = await reviewCodeProposal(repoId, proposalId, { defaultPortfolio, projectContext }, state, body);
      storeProposal(result.proposal);
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to submit pull request review.");
      return false;
    }
  }

  async function handleProposalMerge(proposalId: string, mode: "squash" | "merge" | "fast-forward") {
    if (!repoId) return false;
    setNotice(null);
    try {
      const result = await mergeCodeProposal(repoId, proposalId, { defaultPortfolio, projectContext }, mode);
      storeProposal(result.proposal);
      setNotice(`Pull request ${proposalId.slice(0, 8)} merged into ${result.proposal.targetBranch}.`);
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to merge pull request.");
      return false;
    }
  }

  return {
    building,
    handleBuild,
    handleDataLineage,
    handlePreview,
    handleOpenProposal,
    handleProposeChanges,
    handleProposalComment,
    handleProposalMerge,
    handleProposalReview,
    proposal
  };
}
