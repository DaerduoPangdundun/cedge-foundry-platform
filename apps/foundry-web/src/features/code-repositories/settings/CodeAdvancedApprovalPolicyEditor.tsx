import { Button, Callout, HTMLSelect, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { parse, stringify } from "yaml";
import { useI18n } from "../../../i18n/context";
import type { I18nApi } from "../../../i18n/core";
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
  const i18n = useI18n();
  const copy = advancedApprovalPolicyCopy(i18n);
  const [tab, setTab] = useState<"form" | "yaml">("form");
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [yamlDraft, setYamlDraft] = useState("");
  const [yamlError, setYamlError] = useState("");

  if (!policy) {
    return (
      <div className="code-advanced-approval-policy">
        <div>
          <strong>{copy.title}</strong>
          <small>{copy.description}</small>
        </div>
        <Button onClick={() => onChange({ operator: "ALL", rules: [newApprovalRule(copy.defaultRuleName)] })}>
          {copy.configure}
        </Button>
      </div>
    );
  }

  return (
    <div className="code-advanced-approval-policy">
      <div className="code-advanced-approval-policy__header">
        <div>
          <strong>{copy.title}</strong>
          <small>{copy.evaluationDescription}</small>
        </div>
        <Button minimal onClick={() => onChange(undefined)}>{copy.removePolicy}</Button>
      </div>
      <div className="code-advanced-approval-policy__tabs" role="tablist" aria-label={copy.policyAria(branch)}>
        <button aria-selected={tab === "form"} onClick={() => setTab("form")} role="tab" type="button">{copy.editPolicy}</button>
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
          {copy.viewYaml}
        </button>
      </div>
      {tab === "yaml" ? (
        <div className="code-advanced-approval-policy__yaml-editor">
          {yamlError ? <Callout intent="danger">{yamlError}</Callout> : null}
          <textarea
            aria-label={copy.yamlAria(branch)}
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
                const validated = validateApprovalPolicyYaml(parsed, copy.validation);
                onChange(validated);
                setYamlDraft(stringify(validated, { indent: 2, lineWidth: 0 }));
                setYamlError("");
              } catch (error) {
                setYamlError(error instanceof Error ? error.message : copy.invalidYaml);
              }
            }}
          >
            {copy.applyYaml}
          </Button>
        </div>
      ) : (
        <>
          <label className="code-settings-field">
            <span>{copy.combinePolicyRules}</span>
            <HTMLSelect
              aria-label={copy.policyOperatorAria(branch)}
              onChange={(event) => onChange({ ...policy, operator: event.currentTarget.value as "ALL" | "ANY" })}
              value={policy.operator}
            >
              <option value="ALL">{copy.allRules}</option>
              <option value="ANY">{copy.anyRule}</option>
            </HTMLSelect>
          </label>
          <div className="code-advanced-approval-policy__rules">
            {policy.rules.map((rule) => (
              <article key={rule.ruleId}>
                <div className="code-advanced-approval-policy__rule-heading">
                  <strong>{rule.name || copy.untitledRule}</strong>
                  <Button
                    minimal
                    onClick={() => {
                      const rules = policy.rules.filter((candidate) => candidate.ruleId !== rule.ruleId);
                      onChange(rules.length ? { ...policy, rules } : undefined);
                    }}
                  >
                    {copy.remove}
                  </Button>
                </div>
                <label className="code-settings-field">
                  <span>{copy.ruleName}</span>
                  <input
                    aria-label={copy.ruleNameAria(rule.ruleId)}
                    onChange={(event) => updateRule(policy, rule.ruleId, onChange, {
                      name: event.currentTarget.value
                    })}
                    value={rule.name}
                  />
                </label>
                <label className="code-settings-field">
                  <span>{copy.ruleDescription}</span>
                  <input
                    aria-label={copy.ruleDescriptionAria(rule.ruleId)}
                    onChange={(event) => updateRule(policy, rule.ruleId, onChange, {
                      description: event.currentTarget.value
                    })}
                    value={rule.description ?? ""}
                  />
                </label>
                <label className="code-settings-field">
                  <span>{copy.fileConditions}</span>
                  <textarea
                    aria-label={copy.fileConditionsAria(rule.ruleId)}
                    onChange={(event) => updateRule(policy, rule.ruleId, onChange, {
                      filePathRegexes: event.currentTarget.value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean)
                    })}
                    placeholder="transforms-python/src/myproject/datasets/.*\\.py"
                    rows={3}
                    value={(rule.filePathRegexes ?? []).join("\n")}
                  />
                </label>
                <label className="code-settings-field">
                  <span>{copy.combineReviewers}</span>
                  <HTMLSelect
                    aria-label={copy.reviewerOperatorAria(rule.ruleId)}
                    onChange={(event) => updateRule(policy, rule.ruleId, onChange, {
                      operator: event.currentTarget.value as "ALL" | "ANY"
                    })}
                    value={rule.operator}
                  >
                    <option value="ALL">{copy.allReviewers}</option>
                    <option value="ANY">{copy.anyReviewer}</option>
                  </HTMLSelect>
                </label>
                <div className="code-settings-required-reviewers__add">
                  <HTMLSelect
                    aria-label={copy.reviewerAria(rule.ruleId)}
                    disabled={!reviewerOptions.length}
                    onChange={(event) => setSelections((current) => ({
                      ...current,
                      [rule.ruleId]: event.currentTarget.value
                    }))}
                    value={selections[rule.ruleId] ?? reviewerToken(reviewerOptions[0])}
                  >
                    {reviewerOptions.map((principal) => (
                      <option key={reviewerToken(principal)} value={reviewerToken(principal)}>
                        {principal.displayName} ({copy.principalType(principal.principalType)})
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
                    {copy.addReviewer}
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
                      {reviewer.principalId} ({copy.principalType(reviewer.principalType)})
                    </Tag>
                  ))}
                </div>
              </article>
            ))}
          </div>
          <Button onClick={() => onChange({ ...policy, rules: [...policy.rules, newApprovalRule(copy.defaultRuleName)] })}>
            {copy.addRule}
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

function newApprovalRule(name = "Approval rule"): CodeAdvancedApprovalRule {
  return {
    ruleId: `approval-rule-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    operator: "ALL",
    requiredReviewers: []
  };
}

function reviewerToken(principal: PlatformProjectPrincipalRecord | undefined): string {
  return principal ? `${principal.principalType}:${principal.principalId}` : "";
}

export type ApprovalPolicyValidationMessages = {
  policyOperator: string;
  policyRules: string;
  ruleObject: (rule: number) => string;
  ruleField: (rule: number, field: string) => string;
  ruleOperator: (rule: number) => string;
  ruleReviewers: (rule: number) => string;
  reviewerObject: (rule: number, reviewer: number) => string;
  reviewerField: (rule: number, reviewer: number, field: string) => string;
  reviewerPrincipalType: (rule: number, reviewer: number) => string;
  fileRegexField: (rule: number, pattern: number) => string;
  fileRegexInvalid: (rule: number, pattern: number) => string;
  fileRegexList: (rule: number) => string;
  required: (label: string) => string;
};

const defaultValidationMessages: ApprovalPolicyValidationMessages = {
  policyOperator: "Policy operator must be ALL or ANY.",
  policyRules: "Policy must contain at least one rule.",
  ruleObject: (rule) => `Rule ${rule} must be an object.`,
  ruleField: (rule, field) => `Rule ${rule} ${field}`,
  ruleOperator: (rule) => `Rule ${rule} operator must be ALL or ANY.`,
  ruleReviewers: (rule) => `Rule ${rule} must contain at least one required reviewer.`,
  reviewerObject: (rule, reviewer) => `Rule ${rule} reviewer ${reviewer} must be an object.`,
  reviewerField: (rule, reviewer, field) => `Rule ${rule} reviewer ${reviewer} ${field}`,
  reviewerPrincipalType: (rule, reviewer) => `Rule ${rule} reviewer ${reviewer} principalType must be user or group.`,
  fileRegexField: (rule, pattern) => `Rule ${rule} file regex ${pattern}`,
  fileRegexInvalid: (rule, pattern) => `Rule ${rule} file regex ${pattern} is invalid.`,
  fileRegexList: (rule) => `Rule ${rule} filePathRegexes must be a list.`,
  required: (label) => `${label} is required.`
};

export function validateApprovalPolicyYaml(
  value: unknown,
  messages: ApprovalPolicyValidationMessages = defaultValidationMessages
): CodeAdvancedApprovalPolicy {
  if (!isRecord(value) || (value.operator !== "ALL" && value.operator !== "ANY")) {
    throw new Error(messages.policyOperator);
  }
  if (!Array.isArray(value.rules) || value.rules.length === 0) {
    throw new Error(messages.policyRules);
  }
  return {
    operator: value.operator,
    rules: value.rules.map((candidate, index) => validateApprovalRule(candidate, index, messages))
  };
}

function validateApprovalRule(value: unknown, index: number, messages: ApprovalPolicyValidationMessages): CodeAdvancedApprovalRule {
  const ruleNumber = index + 1;
  if (!isRecord(value)) throw new Error(messages.ruleObject(ruleNumber));
  const ruleId = requiredYamlString(value.ruleId, messages.ruleField(ruleNumber, "ruleId"), messages);
  const name = requiredYamlString(value.name, messages.ruleField(ruleNumber, "name"), messages);
  if (value.operator !== "ALL" && value.operator !== "ANY") {
    throw new Error(messages.ruleOperator(ruleNumber));
  }
  if (!Array.isArray(value.requiredReviewers) || value.requiredReviewers.length === 0) {
    throw new Error(messages.ruleReviewers(ruleNumber));
  }
  const requiredReviewers = value.requiredReviewers.map<CodeRequiredReviewer>((candidate, reviewerIndex) => {
    if (!isRecord(candidate)) {
      throw new Error(messages.reviewerObject(ruleNumber, reviewerIndex + 1));
    }
    const principalId = requiredYamlString(
      candidate.principalId,
      messages.reviewerField(ruleNumber, reviewerIndex + 1, "principalId"),
      messages
    );
    if (candidate.principalType !== "user" && candidate.principalType !== "group") {
      throw new Error(messages.reviewerPrincipalType(ruleNumber, reviewerIndex + 1));
    }
    return { principalId, principalType: candidate.principalType };
  });
  const filePathRegexes = value.filePathRegexes === undefined
    ? []
    : Array.isArray(value.filePathRegexes)
      ? value.filePathRegexes.map((pattern, patternIndex) => {
        const regex = requiredYamlString(pattern, messages.fileRegexField(ruleNumber, patternIndex + 1), messages);
        try {
          new RegExp(regex);
        } catch {
          throw new Error(messages.fileRegexInvalid(ruleNumber, patternIndex + 1));
        }
        return regex;
      })
      : (() => {
        throw new Error(messages.fileRegexList(ruleNumber));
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

function requiredYamlString(value: unknown, label: string, messages: ApprovalPolicyValidationMessages): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(messages.required(label));
  return value.trim();
}

export function advancedApprovalPolicyCopy(i18n: I18nApi) {
  const principalType = (type: string) => type === "group"
    ? i18n.t("code.settings.advancedApproval.principal.group")
    : i18n.t("code.settings.advancedApproval.principal.user");
  return {
    title: i18n.t("code.settings.advancedApproval.title"),
    description: i18n.t("code.settings.advancedApproval.description"),
    configure: i18n.t("code.settings.advancedApproval.configure"),
    evaluationDescription: i18n.t("code.settings.advancedApproval.evaluationDescription"),
    removePolicy: i18n.t("code.settings.advancedApproval.removePolicy"),
    policyAria: (branch: string) => i18n.t("code.settings.advancedApproval.policyAria", { branch }),
    editPolicy: i18n.t("code.settings.advancedApproval.editPolicy"),
    viewYaml: i18n.t("code.settings.advancedApproval.viewYaml"),
    yamlAria: (branch: string) => i18n.t("code.settings.advancedApproval.yamlAria", { branch }),
    invalidYaml: i18n.t("code.settings.advancedApproval.invalidYaml"),
    applyYaml: i18n.t("code.settings.advancedApproval.applyYaml"),
    combinePolicyRules: i18n.t("code.settings.advancedApproval.combinePolicyRules"),
    policyOperatorAria: (branch: string) => i18n.t("code.settings.advancedApproval.policyOperatorAria", { branch }),
    allRules: i18n.t("code.settings.advancedApproval.allRules"),
    anyRule: i18n.t("code.settings.advancedApproval.anyRule"),
    untitledRule: i18n.t("code.settings.advancedApproval.untitledRule"),
    remove: i18n.t("code.settings.advancedApproval.remove"),
    ruleName: i18n.t("code.settings.advancedApproval.ruleName"),
    ruleNameAria: (ruleId: string) => i18n.t("code.settings.advancedApproval.ruleNameAria", { ruleId }),
    ruleDescription: i18n.t("code.settings.advancedApproval.ruleDescription"),
    ruleDescriptionAria: (ruleId: string) => i18n.t("code.settings.advancedApproval.ruleDescriptionAria", { ruleId }),
    fileConditions: i18n.t("code.settings.advancedApproval.fileConditions"),
    fileConditionsAria: (ruleId: string) => i18n.t("code.settings.advancedApproval.fileConditionsAria", { ruleId }),
    combineReviewers: i18n.t("code.settings.advancedApproval.combineReviewers"),
    reviewerOperatorAria: (ruleId: string) => i18n.t("code.settings.advancedApproval.reviewerOperatorAria", { ruleId }),
    allReviewers: i18n.t("code.settings.advancedApproval.allReviewers"),
    anyReviewer: i18n.t("code.settings.advancedApproval.anyReviewer"),
    reviewerAria: (ruleId: string) => i18n.t("code.settings.advancedApproval.reviewerAria", { ruleId }),
    principalType,
    addReviewer: i18n.t("code.settings.advancedApproval.addReviewer"),
    addRule: i18n.t("code.settings.advancedApproval.addRule"),
    defaultRuleName: i18n.t("code.settings.advancedApproval.defaultRuleName"),
    validation: {
      policyOperator: i18n.t("code.settings.advancedApproval.validation.policyOperator"),
      policyRules: i18n.t("code.settings.advancedApproval.validation.policyRules"),
      ruleObject: (rule: number) => i18n.t("code.settings.advancedApproval.validation.ruleObject", { rule }),
      ruleField: (rule: number, field: string) => i18n.t("code.settings.advancedApproval.validation.ruleField", { rule, field }),
      ruleOperator: (rule: number) => i18n.t("code.settings.advancedApproval.validation.ruleOperator", { rule }),
      ruleReviewers: (rule: number) => i18n.t("code.settings.advancedApproval.validation.ruleReviewers", { rule }),
      reviewerObject: (rule: number, reviewer: number) => i18n.t("code.settings.advancedApproval.validation.reviewerObject", { rule, reviewer }),
      reviewerField: (rule: number, reviewer: number, field: string) => i18n.t("code.settings.advancedApproval.validation.reviewerField", { rule, reviewer, field }),
      reviewerPrincipalType: (rule: number, reviewer: number) => i18n.t("code.settings.advancedApproval.validation.reviewerPrincipalType", { rule, reviewer }),
      fileRegexField: (rule: number, pattern: number) => i18n.t("code.settings.advancedApproval.validation.fileRegexField", { rule, pattern }),
      fileRegexInvalid: (rule: number, pattern: number) => i18n.t("code.settings.advancedApproval.validation.fileRegexInvalid", { rule, pattern }),
      fileRegexList: (rule: number) => i18n.t("code.settings.advancedApproval.validation.fileRegexList", { rule }),
      required: (label: string) => i18n.t("code.settings.advancedApproval.validation.required", { label })
    }
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
