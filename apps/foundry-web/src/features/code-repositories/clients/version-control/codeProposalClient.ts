import { apiPost } from "../../../../shared/api";
import type {
  CodeMergeMode,
  CodeProposalMergeResponse,
  FoundryCodeProjectContext,
  FoundryCodeProposal
} from "../../../../shared/types";
import { withProjectQuery, type CodeProjectQueryContext } from "../../domain/codeUtils";
import { loadCodeRepositoryReviewState } from "../codeRepositoryClient";

export function createCodeProposal(
  repoId: string,
  context: CodeProjectQueryContext,
  input: {
    title: string;
    description: string;
    sourceBranch?: string;
    targetBranch?: string;
    projectContext?: FoundryCodeProjectContext;
  }
) {
  return apiPost<{ proposal: FoundryCodeProposal }>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/proposals`, context.projectContext, context.defaultPortfolio),
    input
  );
}

function proposalActionPath(repoId: string, proposalId: string, action: string, context: CodeProjectQueryContext) {
  return withProjectQuery(
    `/api/code/repos/${encodeURIComponent(repoId)}/proposals/${encodeURIComponent(proposalId)}/${action}`,
    context.projectContext,
    context.defaultPortfolio
  );
}

export function commentOnCodeProposal(
  repoId: string,
  proposalId: string,
  context: CodeProjectQueryContext,
  body: string,
  location?: { path: string; line: number; side: "old" | "new" }
) {
  return apiPost<{ proposal: FoundryCodeProposal }>(proposalActionPath(repoId, proposalId, "comments", context), { body, ...location });
}

export function reviewCodeProposal(
  repoId: string,
  proposalId: string,
  context: CodeProjectQueryContext,
  state: "approved" | "rejected",
  body?: string
) {
  return apiPost<{ proposal: FoundryCodeProposal }>(proposalActionPath(repoId, proposalId, "reviews", context), { state, body });
}

export function mergeCodeProposal(
  repoId: string,
  proposalId: string,
  context: CodeProjectQueryContext,
  mode: CodeMergeMode
) {
  return apiPost<CodeProposalMergeResponse>(proposalActionPath(repoId, proposalId, "merge", context), { mode });
}

export { loadCodeRepositoryReviewState };
