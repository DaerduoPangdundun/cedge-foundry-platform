import { Button, Callout, HTMLSelect, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { parse, stringify } from "yaml";
import type {
  CodeAdvancedApprovalPolicy,
  CodeAdvancedApprovalRule,
  CodeRequiredReviewer,
  PlatformProjectPrincipalRecord
} from "../../../shared/types";

export type CodeAdvancedApprovalPolicyEditorProps = {
  branch: string;
  policy: CodeAdvancedApprovalPolicy | undefined;
  reviewerOptions: PlatformProjectPrincipalRecord[];
  onChange: (policy: CodeAdvancedApprovalPolicy | undefined) => void;
};

export function CodeAdvancedApprovalPolicyEditor({
  branch,
  policy,
  reviewerOptions,
  onChange
}: CodeAdvancedApprovalPolicyEditorProps) {
  const [tab, setTab] = useState<"form" | "yaml">("form");
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [yamlDraft, setYamlDraft] = useState("");
  const [yamlError, setYamlError] = useState("");

  if (!policy) {
    return (
      <div className="code-advanced-approval-policy">
        <div>
          <strong>Advanced approval policy</strong>
          <small>Require users or groups when modified file paths match a regular expression.</small>
        </div>
        <Button onClick={() => onChange({ operator: "ALL", rules: [newApprovalRule()] })}>
          Configure advanced approval policy
        </Button>
      </div>
    );
  }

  return (
    <div className="code-advanced-approval-policy">
      <div className="code-advanced-approval-policy__header">
        <div>
          <strong>Advanced approval policy</strong>
          <small>Rules are evaluated only when their file conditions match this pull request.</small>
        </div>
        <Button minimal onClick={() => onChange(undefined)}>Remove policy</Button>
      </div>
      <div className="code-advanced-approval-policy__tabs" role="tablist" aria-label={`Advanced approval policy for ${branch}`}>
        <button aria-selected={tab === "form"} onClick={() => setTab("form")} role="tab" type="button">Edit policy</button>
        <button
          aria-selected={tab === "yaml"}
          onClick={() => {
            setYamlDraft(stringify(policy, { indent: 2, lineWidth: 0 }));
            setYamlError("");
            setTab("yaml");
          }}
          role="tab"
          type="button"
        >
          View YAML
        </button>
      </div>
      {tab === "yaml" ? (
        <div className="code-advanced-approval-policy__yaml-editor">
          {yamlError ? <Callout intent="danger">{yamlError}</Callout> : null}
          <textarea
            aria-label={`Advanced approval policy YAML for ${branch}`}
            className="code-advanced-approval-policy__yaml"
            onChange={(event) => setYamlDraft(event.currentTarget.value)}
            rows={Math.max(12, policy.rules.length * 10)}
            value={yamlDraft}
          />
          <Button
            intent="primary"
            onClick={() => {
              try {
                const parsed = parse(yamlDraft);
                const validated = validateApprovalPolicyYaml(parsed);
                onChange(validated);
                setYamlDraft(stringify(validated, { indent: 2, lineWidth: 0 }));
                setYamlError("");
              } catch (error) {
                setYamlError(error instanceof Error ? error.message : "Invalid advanced approval policy YAML.");
              }
            }}
          >
            Apply YAML
          </Button>
        </div>
      ) : (
        <>
          <label className="code-settings-field">
            <span>Combine policy rules</span>
            <HTMLSelect
              aria-label={`Advanced policy operator for ${branch}`}
              onChange={(event) => onChange({ ...policy, operator: event.currentTarget.value as "ALL" | "ANY" })}
              value={policy.operator}
            >
              <option value="ALL">ALL — every matching rule must pass</option>
              <option value="ANY">ANY — one matching rule must pass</option>
            </HTMLSelect>
          </label>
          <div className="code-advanced-approval-policy__rules">
            {policy.rules.map((rule) => (
              <article key={rule.ruleId}>
                <div className="code-advanced-approval-policy__rule-heading">
                  <strong>{rule.name || "Untitled rule"}</strong>
                  <Button
                    minimal
                    onClick={() => {
                      const rules = policy.rules.filter((candidate) => candidate.ruleId !== rule.ruleId);
                      onChange(rules.length ? { ...policy, rules } : undefined);
                    }}
                  >
                    Remove
                  </Button>
                </div>
                <label className="code-settings-field">
                  <span>Rule name</span>
                  <input
                    aria-label={`Advanced approval rule name ${rule.ruleId}`}
                    onChange={(event) => updateRule(policy, rule.ruleId, onChange, {
                      name: event.currentTarget.value
                    })}
                    value={rule.name}
                  />
                </label>
                <label className="code-settings-field">
                  <span>Description</span>
                  <input
                    aria-label={`Advanced approval rule description ${rule.ruleId}`}
                    onChange={(event) => updateRule(policy, rule.ruleId, onChange, {
                      description: event.currentTarget.value
                    })}
                    value={rule.description ?? ""}
                  />
                </label>
                <label className="code-settings-field">
                  <span>Rule applies conditionally (one file regular expression per line)</span>
                  <textarea
                    aria-label={`Advanced approval file conditions ${rule.ruleId}`}
                    onChange={(event) => updateRule(policy, rule.ruleId, onChange, {
                      filePathRegexes: event.currentTarget.value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean)
                    })}
                    placeholder="transforms-python/src/myproject/datasets/.*\\.py"
                    rows={3}
                    value={(rule.filePathRegexes ?? []).join("\n")}
                  />
                </label>
                <label className="code-settings-field">
                  <span>Combine required reviewers</span>
                  <HTMLSelect
                    aria-label={`Advanced approval reviewer operator ${rule.ruleId}`}
                    onChange={(event) => updateRule(policy, rule.ruleId, onChange, {
                      operator: event.currentTarget.value as "ALL" | "ANY"
                    })}
                    value={rule.operator}
                  >
                    <option value="ALL">ALL reviewers</option>
                    <option value="ANY">ANY reviewer</option>
                  </HTMLSelect>
                </label>
                <div className="code-settings-required-reviewers__add">
                  <HTMLSelect
                    aria-label={`Advanced approval reviewer ${rule.ruleId}`}
                    disabled={!reviewerOptions.length}
                    onChange={(event) => setSelections((current) => ({
                      ...current,
                      [rule.ruleId]: event.currentTarget.value
                    }))}
                    value={selections[rule.ruleId] ?? reviewerToken(reviewerOptions[0])}
                  >
                    {reviewerOptions.map((principal) => (
                      <option key={reviewerToken(principal)} value={reviewerToken(principal)}>
                        {principal.displayName} ({principal.principalType})
                      </option>
                    ))}
                  </HTMLSelect>
                  <Button
                    disabled={!reviewerOptions.length}
                    onClick={() => {
                      const token = selections[rule.ruleId] ?? reviewerToken(reviewerOptions[0]);
                      const principal = reviewerOptions.find((candidate) => reviewerToken(candidate) === token);
                      if (!principal || rule.requiredReviewers.some((reviewer) =>
                        reviewer.principalId === principal.principalId
                        && reviewer.principalType === principal.principalType
                      )) return;
                      updateRule(policy, rule.ruleId, onChange, {
                        requiredReviewers: [...rule.requiredReviewers, {
                          principalId: principal.principalId,
                          principalType: principal.principalType
                        }]
                      });
                    }}
                  >
                    Add reviewer
                  </Button>
                </div>
                <div className="code-settings-required-reviewers__list">
                  {rule.requiredReviewers.map((reviewer) => (
                    <Tag
                      interactive
                      key={`${reviewer.principalType}:${reviewer.principalId}`}
                      onRemove={() => updateRule(policy, rule.ruleId, onChange, {
                        requiredReviewers: rule.requiredReviewers.filter((candidate) =>
                          candidate.principalId !== reviewer.principalId
                          || candidate.principalType !== reviewer.principalType
                        )
                      })}
                    >
                      {reviewer.principalId} ({reviewer.principalType})
                    </Tag>
                  ))}
                </div>
              </article>
            ))}
          </div>
          <Button onClick={() => onChange({ ...policy, rules: [...policy.rules, newApprovalRule()] })}>
            Add rule
          </Button>
        </>
      )}
    </div>
  );
}

function updateRule(
  policy: CodeAdvancedApprovalPolicy,
  ruleId: string,
  onChange: (policy: CodeAdvancedApprovalPolicy) => void,
  update: Partial<CodeAdvancedApprovalRule>
) {
  onChange({
    ...policy,
    rules: policy.rules.map((rule) => rule.ruleId === ruleId ? { ...rule, ...update } : rule)
  });
}

function newApprovalRule(): CodeAdvancedApprovalRule {
  return {
    ruleId: `approval-rule-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: "Approval rule",
    operator: "ALL",
    requiredReviewers: []
  };
}

function reviewerToken(principal: PlatformProjectPrincipalRecord | undefined): string {
  return principal ? `${principal.principalType}:${principal.principalId}` : "";
}

export function validateApprovalPolicyYaml(value: unknown): CodeAdvancedApprovalPolicy {
  if (!isRecord(value) || (value.operator !== "ALL" && value.operator !== "ANY")) {
    throw new Error("Policy operator must be ALL or ANY.");
  }
  if (!Array.isArray(value.rules) || value.rules.length === 0) {
    throw new Error("Policy must contain at least one rule.");
  }
  return {
    operator: value.operator,
    rules: value.rules.map((candidate, index) => validateApprovalRule(candidate, index))
  };
}

function validateApprovalRule(value: unknown, index: number): CodeAdvancedApprovalRule {
  if (!isRecord(value)) throw new Error(`Rule ${index + 1} must be an object.`);
  const ruleId = requiredYamlString(value.ruleId, `Rule ${index + 1} ruleId`);
  const name = requiredYamlString(value.name, `Rule ${index + 1} name`);
  if (value.operator !== "ALL" && value.operator !== "ANY") {
    throw new Error(`Rule ${index + 1} operator must be ALL or ANY.`);
  }
  if (!Array.isArray(value.requiredReviewers) || value.requiredReviewers.length === 0) {
    throw new Error(`Rule ${index + 1} must contain at least one required reviewer.`);
  }
  const requiredReviewers = value.requiredReviewers.map<CodeRequiredReviewer>((candidate, reviewerIndex) => {
    if (!isRecord(candidate)) {
      throw new Error(`Rule ${index + 1} reviewer ${reviewerIndex + 1} must be an object.`);
    }
    const principalId = requiredYamlString(
      candidate.principalId,
      `Rule ${index + 1} reviewer ${reviewerIndex + 1} principalId`
    );
    if (candidate.principalType !== "user" && candidate.principalType !== "group") {
      throw new Error(`Rule ${index + 1} reviewer ${reviewerIndex + 1} principalType must be user or group.`);
    }
    return { principalId, principalType: candidate.principalType };
  });
  const filePathRegexes = value.filePathRegexes === undefined
    ? []
    : Array.isArray(value.filePathRegexes)
      ? value.filePathRegexes.map((pattern, patternIndex) => {
        const regex = requiredYamlString(pattern, `Rule ${index + 1} file regex ${patternIndex + 1}`);
        try {
          new RegExp(regex);
        } catch {
          throw new Error(`Rule ${index + 1} file regex ${patternIndex + 1} is invalid.`);
        }
        return regex;
      })
      : (() => {
        throw new Error(`Rule ${index + 1} filePathRegexes must be a list.`);
      })();
  const description = typeof value.description === "string" ? value.description.trim() : "";
  return {
    ruleId,
    name,
    ...(description ? { description } : {}),
    operator: value.operator,
    requiredReviewers,
    ...(filePathRegexes.length ? { filePathRegexes } : {})
  };
}

function requiredYamlString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required.`);
  return value.trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
