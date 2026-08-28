import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CodeProposalRecord, CodeRepositorySettings } from "#shared/code";
import {
  assertFoundryCodeProposalMergeAllowed,
  FoundryCodeError,
  validateFoundryCodeProposalCommentLocation
} from "./foundry_code.js";

const settings: CodeRepositorySettings = {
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

function proposal(overrides: Partial<CodeProposalRecord> = {}): CodeProposalRecord {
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
      name: "ci",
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

describe("Code proposal merge governance", () => {
  it("allows enabled modes after protected branch requirements pass", () => {
    assert.doesNotThrow(() => assertFoundryCodeProposalMergeAllowed(proposal(), settings, "squash"));
  });

  it("rejects failed checks, missing approvals, rejections, and disabled modes", () => {
    const cases: Array<[CodeProposalRecord, "squash" | "fast-forward", string]> = [
      [proposal({ checks: [{ ...proposal().checks[0]!, status: "failed" }] }), "squash", "successful checks"],
      [proposal({ checks: [] }), "squash", "successful checks"],
      [proposal({ reviews: [] }), "squash", "requires an approval"],
      [proposal({ reviews: [
        proposal().reviews[0]!,
        { ...proposal().reviews[0]!, reviewId: "review-two", state: "rejected", createdBy: "reviewer-two" }
      ] }), "squash", "does not allow rejected"],
      [proposal({ reviews: [{
        ...proposal().reviews[0]!,
        createdBy: "reviewer-two",
        reviewerGroups: ["group-other"]
      }] }), "squash", "requires approval from user reviewer"],
      [proposal(), "fast-forward", "not enabled"]
    ];

    for (const [candidate, mode, message] of cases) {
      assert.throws(
        () => assertFoundryCodeProposalMergeAllowed(candidate, settings, mode),
        (error: unknown) => error instanceof FoundryCodeError && error.message.includes(message)
      );
    }
  });

  it("evaluates advanced reviewer rules only for matching changed files", () => {
    const advancedSettings: CodeRepositorySettings = {
      ...settings,
      protectedBranches: [{
        ...settings.protectedBranches[0]!,
        advancedApprovalPolicy: {
          operator: "ALL",
          rules: [{
            ruleId: "dataset-code",
            name: "Dataset code owners",
            operator: "ANY",
            filePathRegexes: ["transforms-python/src/.*/datasets/.*\\.py"],
            requiredReviewers: [
              { principalType: "user", principalId: "dataset-owner" },
              { principalType: "group", principalId: "group-data-owners" }
            ]
          }]
        }
      }]
    };
    const matching = proposal({
      changeSummary: {
        ...proposal().changeSummary,
        files: [{
          path: "transforms-python/src/project/datasets/orders.py",
          language: "python",
          status: "modified"
        }],
        summary: { changedFiles: 1 }
      }
    });
    assert.throws(
      () => assertFoundryCodeProposalMergeAllowed(matching, advancedSettings, "squash"),
      (error: unknown) => error instanceof FoundryCodeError && error.message.includes("Dataset code owners")
    );
    assert.doesNotThrow(() => assertFoundryCodeProposalMergeAllowed({
      ...matching,
      reviews: [...matching.reviews, {
        reviewId: "review-dataset-owner",
        state: "approved",
        createdAt: "2026-07-28T00:00:00.000Z",
        createdBy: "dataset-owner"
      }]
    }, advancedSettings, "squash"));
    assert.doesNotThrow(() => assertFoundryCodeProposalMergeAllowed({
      ...matching,
      changeSummary: {
        ...matching.changeSummary,
        files: [{ path: "README.md", language: "markdown", status: "modified" }]
      }
    }, advancedSettings, "squash"));
  });
});

describe("Code proposal inline comment location", () => {
  const candidate = proposal({
    changeSummary: {
      repoId: "repo-one",
      branch: "feature/review",
      dirty: true,
      generatedAt: "2026-07-28T00:00:00.000Z",
      files: [{ path: "main.py", language: "python", status: "modified" }],
      summary: { changedFiles: 1 }
    }
  });

  it("preserves a valid file, side, and line", () => {
    assert.deepEqual(
      validateFoundryCodeProposalCommentLocation(candidate, {
        path: "main.py",
        line: 7,
        side: "new"
      }),
      { path: "main.py", line: 7, side: "new" }
    );
  });

  it("rejects fabricated paths and incomplete or invalid line locations", () => {
    const requests = [
      { path: "missing.py", line: 1, side: "new" as const },
      { line: 1 },
      { path: "main.py", line: 0 },
      { path: "main.py", side: "old" as const }
    ];
    for (const request of requests) {
      assert.throws(
        () => validateFoundryCodeProposalCommentLocation(candidate, request),
        (error: unknown) => error instanceof FoundryCodeError && error.status === 400
      );
    }
  });
});
