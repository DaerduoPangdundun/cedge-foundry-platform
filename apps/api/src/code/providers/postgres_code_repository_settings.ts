import type { CodeRequiredReviewer, CodeRepositorySettings } from "../core/domain.js";
import { CodeServiceError } from "../core/domain.js";
import { assertBranchName } from "./postgres_code_model.js";

type AdvancedApprovalPolicy = NonNullable<
  NonNullable<CodeRepositorySettings["protectedBranches"]>[number]["advancedApprovalPolicy"]
>;

export function defaultRepositorySettings(defaultBranch = "master"): CodeRepositorySettings {
  return {
    defaultBranch,
    mergeModes: ["squash", "merge", "fast-forward"],
    autoGenerateCommitMessages: true,
    protectedBranches: [{
      branch: defaultBranch,
      requireSuccessfulChecks: true,
      requireApproval: true,
      requireNoRejections: true
    }],
    fallbackBranches: []
  };
}

export function normalizedRepositorySettings(
  settings: CodeRepositorySettings | undefined,
  fallbackBranch: string
): CodeRepositorySettings {
  if (!settings) return defaultRepositorySettings(fallbackBranch);
  const defaultBranch = settings.defaultBranch?.trim();
  if (!defaultBranch) throw new CodeServiceError("default branch is required", { status: 400 });
  assertBranchName(defaultBranch);
  const requestedMergeModes = [...new Set(settings.mergeModes ?? [])];
  if (
    !requestedMergeModes.length
    || requestedMergeModes.some((mode) => !["squash", "merge", "fast-forward"].includes(mode))
  ) {
    throw new CodeServiceError("at least one valid merge mode is required", { status: 400 });
  }
  const mergeModes = (["squash", "merge", "fast-forward"] as const)
    .filter((mode) => requestedMergeModes.includes(mode));
  const protectedBranches = (settings.protectedBranches ?? []).map((rule) => {
    const branch = rule.branch?.trim();
    if (!branch) throw new CodeServiceError("protected branch name is required", { status: 400 });
    assertBranchName(branch);
    const requiredReviewers = normalizeRequiredReviewers(rule.requiredReviewers ?? [], branch);
    const advancedApprovalPolicy = rule.advancedApprovalPolicy
      ? {
        operator: normalizeApprovalOperator(rule.advancedApprovalPolicy.operator, branch),
        rules: normalizeAdvancedApprovalRules(rule.advancedApprovalPolicy.rules, branch)
      }
      : undefined;
    return {
      branch,
      requireSuccessfulChecks: Boolean(rule.requireSuccessfulChecks),
      requireApproval: Boolean(rule.requireApproval),
      requireNoRejections: Boolean(rule.requireNoRejections),
      ...(requiredReviewers.length ? { requiredReviewers } : {}),
      ...(advancedApprovalPolicy ? { advancedApprovalPolicy } : {})
    };
  });
  const seenFallbackBranches = new Set<string>();
  const fallbackBranches = (settings.fallbackBranches ?? []).map((rule) => {
    const branch = rule.branch?.trim();
    if (!branch) throw new CodeServiceError("fallback branch source is required", { status: 400 });
    assertBranchName(branch);
    if (seenFallbackBranches.has(branch)) {
      throw new CodeServiceError(`fallback branches are configured more than once for ${branch}`, { status: 400 });
    }
    seenFallbackBranches.add(branch);
    const fallbacks = [...new Set((rule.fallbackBranches ?? []).map((candidate) => candidate.trim()))];
    for (const fallback of fallbacks) {
      assertBranchName(fallback);
      if (fallback === branch) {
        throw new CodeServiceError(`branch cannot use itself as a fallback: ${branch}`, { status: 400 });
      }
    }
    return { branch, fallbackBranches: fallbacks };
  });
  return {
    defaultBranch,
    mergeModes,
    autoGenerateCommitMessages: settings.autoGenerateCommitMessages !== false,
    protectedBranches,
    fallbackBranches,
    ...(settings.restrictStableVersionTagsToProtectedBranches
      ? { restrictStableVersionTagsToProtectedBranches: true }
      : {})
  };
}

function normalizeAdvancedApprovalRules(
  rules: AdvancedApprovalPolicy["rules"],
  branch: string
) {
  if (!rules.length) {
    throw new CodeServiceError(`advanced approval policy requires at least one rule for ${branch}`, { status: 400 });
  }
  return rules.map((approvalRule, index) => {
    const ruleId = approvalRule.ruleId?.trim();
    const name = approvalRule.name?.trim();
    if (!ruleId || !name) {
      throw new CodeServiceError(`advanced approval rule ${index + 1} requires an id and name for ${branch}`, {
        status: 400
      });
    }
    const filePathRegexes = [...new Set(
      (approvalRule.filePathRegexes ?? []).map((pattern) => pattern.trim()).filter(Boolean)
    )];
    for (const pattern of filePathRegexes) {
      try {
        new RegExp(pattern);
      } catch {
        throw new CodeServiceError(`advanced approval rule has an invalid file regex: ${pattern}`, { status: 400 });
      }
    }
    const requiredReviewers = normalizeRequiredReviewers(
      approvalRule.requiredReviewers ?? [],
      `${branch}/${name}`
    );
    if (!requiredReviewers.length) {
      throw new CodeServiceError(`advanced approval rule requires at least one reviewer: ${name}`, { status: 400 });
    }
    return {
      ruleId,
      name,
      ...(approvalRule.description?.trim() ? { description: approvalRule.description.trim() } : {}),
      operator: normalizeApprovalOperator(approvalRule.operator, `${branch}/${name}`),
      requiredReviewers,
      ...(filePathRegexes.length ? { filePathRegexes } : {})
    };
  });
}

function normalizeApprovalOperator(operator: unknown, scope: string): "ALL" | "ANY" {
  if (operator !== "ALL" && operator !== "ANY") {
    throw new CodeServiceError(`approval policy operator is invalid for ${scope}`, { status: 400 });
  }
  return operator;
}

function normalizeRequiredReviewers(
  reviewers: CodeRequiredReviewer[],
  scope: string
): CodeRequiredReviewer[] {
  const seenReviewers = new Set<string>();
  return reviewers.map((reviewer) => {
    const principalId = reviewer.principalId?.trim();
    if (!principalId) {
      throw new CodeServiceError(`required reviewer principal is missing for ${scope}`, { status: 400 });
    }
    if (reviewer.principalType !== "user" && reviewer.principalType !== "group") {
      throw new CodeServiceError(`required reviewer type is invalid for ${scope}`, { status: 400 });
    }
    const key = `${reviewer.principalType}:${principalId}`;
    if (seenReviewers.has(key)) {
      throw new CodeServiceError(`required reviewer is configured more than once for ${scope}: ${principalId}`, {
        status: 400
      });
    }
    seenReviewers.add(key);
    return { principalId, principalType: reviewer.principalType };
  });
}

export function isStableSemanticVersion(value: string): boolean {
  return /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u.test(value);
}

export function resolveCodeRepositoryFallbackBranches(
  settings: CodeRepositorySettings,
  branch: string
): string[] {
  const explicit = settings.fallbackBranches?.find((rule) => rule.branch === branch);
  if (explicit) return [...explicit.fallbackBranches];
  return branch === settings.defaultBranch ? [] : [settings.defaultBranch];
}
