import { describe, expect, it } from "vitest";
import type { FoundryCodeProposal, FoundryCodeRepo } from "../../../../shared/types";
import { getPullRequestMergeBlockers } from "./codePullRequestReviewModel";

const settings: FoundryCodeRepo["settings"] = {
  defaultBranch: "main",
  mergeModes: ["squash", "merge"],
  protectedBranches: [{
    branch: "main",
    requireSuccessfulChecks: true,
    requireApproval: true,
    requireNoRejections: true,
    requiredReviewers: [
      { principalType: "user", principalId: "reviewer" },
      { principalType: "group", principalId: "group-ops" }
    ]
  }]
};

function proposal(overrides: Partial<FoundryCodeProposal> = {}): FoundryCodeProposal {
  return {
    proposalId: "proposal-one",
    repoId: "repo-one",
    branch: "feature/review",
    targetBranch: "main",
    title: "Review transform",
    description: "Review the transform change.",
    status: "open",
    createdAt: "2026-07-28T00:00:00.000Z",
    createdBy: "author",
    changeSummary: {
      repoId: "repo-one",
      branch: "feature/review",
      dirty: true,
      generatedAt: "2026-07-28T00:00:00.000Z",
      files: [],
      summary: { changedFiles: 0 }
    },
    checks: [{
      checkId: "check-one",
      name: "ci/foundry-publish",
      status: "passing",
      category: "repository",
      description: "CI",
      target: "repo-one",
      updatedAt: "2026-07-28T00:00:00.000Z",
      diagnostics: []
    }],
    comments: [],
    reviews: [{
      reviewId: "review-one",
      state: "approved",
      createdAt: "2026-07-28T00:00:00.000Z",
      createdBy: "reviewer",
      reviewerGroups: ["group-ops"]
    }],
    ...overrides
  };
}

describe("getPullRequestMergeBlockers", () => {
  it("allows a protected branch merge only after its requirements pass", () => {
    expect(getPullRequestMergeBlockers(proposal(), settings, "squash")).toEqual([]);
  });

  it("explains missing checks, approval, unresolved rejection, and disabled modes", () => {
    const candidate = proposal({
      checks: [],
      reviews: [{
        reviewId: "review-two",
        state: "rejected",
        createdAt: "2026-07-28T00:00:00.000Z",
        createdBy: "reviewer"
      }]
    });
    expect(getPullRequestMergeBlockers(candidate, settings, "fast-forward")).toEqual([
      "The selected merge mode is not enabled for this repository.",
      "All required checks must finish successfully.",
      "At least one approving review is required.",
      "Rejected reviews must be resolved.",
      "Approval required from user reviewer.",
      "Approval required from group group-ops."
    ]);
  });

  it("applies advanced approvals by changed-file regular expression", () => {
    const advancedSettings: FoundryCodeRepo["settings"] = {
      ...settings,
      protectedBranches: [{
        ...settings.protectedBranches[0]!,
        advancedApprovalPolicy: {
          operator: "ALL",
          rules: [{
            ruleId: "dataset-code",
            name: "Dataset code owners",
            operator: "ALL",
            filePathRegexes: ["datasets/.*\\.py"],
            requiredReviewers: [{ principalType: "group", principalId: "group-dataset-owners" }]
          }]
        }
      }]
    };
    const matching = proposal({
      changeSummary: {
        ...proposal().changeSummary,
        files: [{ path: "datasets/orders.py", language: "python", status: "modified" }],
        summary: { changedFiles: 1 }
      }
    });
    expect(getPullRequestMergeBlockers(matching, advancedSettings, "squash")).toContain(
      "Advanced approval required: Dataset code owners."
    );
    expect(getPullRequestMergeBlockers({
      ...matching,
      reviews: [...matching.reviews, {
        reviewId: "review-dataset-owner",
        state: "approved",
        createdAt: "2026-07-28T00:00:00.000Z",
        createdBy: "dataset-owner",
        reviewerGroups: ["group-dataset-owners"]
      }]
    }, advancedSettings, "squash")).toEqual([]);
    expect(getPullRequestMergeBlockers({
      ...matching,
      changeSummary: {
        ...matching.changeSummary,
        files: [{ path: "README.md", language: "markdown", status: "modified" }]
      }
    }, advancedSettings, "squash")).toEqual([]);
  });
});
