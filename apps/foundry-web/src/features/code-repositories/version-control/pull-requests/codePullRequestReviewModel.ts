import type {
  CodeMergeMode,
  CodeRequiredReviewer,
  FoundryCodeProposal,
  FoundryCodeRepo
} from "../../../../shared/types";

export type PullRequestReviewerRequirementStatus = {
  requirement: CodeRequiredReviewer;
  satisfied: boolean;
};

export function getPullRequestReviewerRequirements(
  proposal: FoundryCodeProposal,
  settings: FoundryCodeRepo["settings"] | undefined
): PullRequestReviewerRequirementStatus[] {
  const protection = settings?.protectedBranches.find((rule) => rule.branch === proposal.targetBranch);
  return (protection?.requiredReviewers ?? []).map((requirement) => ({
    requirement,
    satisfied: isReviewerRequirementSatisfied(proposal, requirement)
  }));
}

export function getPullRequestMergeBlockers(
  proposal: FoundryCodeProposal,
  settings: FoundryCodeRepo["settings"] | undefined,
  mergeMode: CodeMergeMode
): string[] {
  const blockers: string[] = [];
  if (proposal.status === "closed") blockers.push("This pull request is closed.");
  if (proposal.status === "merged") blockers.push("This pull request has already been merged.");

  const enabledModes = settings?.mergeModes ?? ["squash", "merge", "fast-forward"];
  if (!enabledModes.includes(mergeMode)) {
    blockers.push("The selected merge mode is not enabled for this repository.");
  }

  const protection = settings?.protectedBranches.find((rule) => rule.branch === proposal.targetBranch);
  if (!protection) return blockers;

  if (
    protection.requireSuccessfulChecks
    && (proposal.checks.length === 0 || proposal.checks.some((check) => check.status !== "passing"))
  ) {
    blockers.push("All required checks must finish successfully.");
  }
  if (protection.requireApproval && !proposal.reviews.some((review) => review.state === "approved")) {
    blockers.push("At least one approving review is required.");
  }
  if (protection.requireNoRejections && proposal.reviews.some((review) => review.state === "rejected")) {
    blockers.push("Rejected reviews must be resolved.");
  }
  for (const { requirement, satisfied } of getPullRequestReviewerRequirements(proposal, settings)) {
    if (!satisfied) {
      blockers.push(`Approval required from ${requirement.principalType} ${requirement.principalId}.`);
    }
  }
  const policy = protection.advancedApprovalPolicy;
  if (policy) {
    const paths = proposal.changeSummary.files.map((file) => file.path);
    const applicableRules = policy.rules.filter((rule) => advancedRuleApplies(rule.filePathRegexes, paths));
    const results = applicableRules.map((rule) => ({
      name: rule.name,
      passed: combineResults(
        rule.operator,
        rule.requiredReviewers.map((requirement) => isReviewerRequirementSatisfied(proposal, requirement))
      )
    }));
    if (results.length && !combineResults(policy.operator, results.map((result) => result.passed))) {
      blockers.push(
        policy.operator === "ANY"
          ? "One matching advanced approval rule must pass."
          : `Advanced approval required: ${results.filter((result) => !result.passed).map((result) => result.name).join(", ")}.`
      );
    }
  }
  return blockers;
}

function isReviewerRequirementSatisfied(
  proposal: FoundryCodeProposal,
  requirement: CodeRequiredReviewer
): boolean {
  return proposal.reviews.some((review) => (
    review.state === "approved"
    && (
      (requirement.principalType === "user" && review.createdBy === requirement.principalId)
      || (
        requirement.principalType === "group"
        && review.reviewerGroups?.includes(requirement.principalId)
      )
    )
  ));
}

function advancedRuleApplies(patterns: string[] | undefined, paths: string[]): boolean {
  if (!patterns?.length) return true;
  try {
    return patterns.some((pattern) => {
      const matcher = new RegExp(pattern);
      return paths.some((path) => matcher.test(path));
    });
  } catch {
    return true;
  }
}

function combineResults(operator: "ALL" | "ANY", results: boolean[]): boolean {
  if (!results.length) return true;
  return operator === "ALL" ? results.every(Boolean) : results.some(Boolean);
}
