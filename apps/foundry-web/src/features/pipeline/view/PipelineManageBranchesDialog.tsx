import {
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogFooter,
  HTMLSelect,
  Icon,
  InputGroup,
  Tab,
  Tabs,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  PipelineBranchFallbackRule,
  PipelineBranchRecord
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import "./PipelineManageBranchesDialog.css";

export function PipelineManageBranchesDialog({
  approvalRequired,
  branches,
  fallbackBranches,
  i18n,
  isOpen,
  mutating,
  proposalTemplate,
  onArchive,
  onClose,
  onRestore,
  onSave
}: {
  approvalRequired: boolean;
  branches: PipelineBranchRecord[];
  fallbackBranches: PipelineBranchFallbackRule[];
  i18n: I18nApi;
  isOpen: boolean;
  mutating: boolean;
  proposalTemplate: string;
  onArchive: (branchName: string) => Promise<boolean>;
  onClose: () => void;
  onRestore: (branchName: string) => Promise<boolean>;
  onSave: (settings: {
    protectedBranches: string[];
    fallbackBranches: PipelineBranchFallbackRule[];
    approvalRequired: boolean;
    proposalTemplate: string;
  }) => Promise<boolean>;
}) {
  const activeBranches = useMemo(
    () => branches.filter((branch) => branch.status === "active"),
    [branches]
  );
  const archivedBranches = useMemo(
    () => branches.filter((branch) => branch.status === "archived"),
    [branches]
  );
  const [protectedBranches, setProtectedBranches] = useState<string[]>([]);
  const [fallbackRules, setFallbackRules] = useState<PipelineBranchFallbackRule[]>([]);
  const [requireApproval, setRequireApproval] = useState(false);
  const [template, setTemplate] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setProtectedBranches(branches.filter((branch) => branch.protected).map((branch) => branch.name));
    setFallbackRules(fallbackBranches.map((rule) => ({
      branchName: rule.branchName,
      fallbackBranchNames: [...rule.fallbackBranchNames]
    })));
    setRequireApproval(approvalRequired);
    setTemplate(proposalTemplate);
  }, [approvalRequired, branches, fallbackBranches, isOpen, proposalTemplate]);

  const save = async () => {
    setSaving(true);
    const saved = await onSave({
      protectedBranches,
      fallbackBranches: fallbackRules,
      approvalRequired: requireApproval,
      proposalTemplate: template
    });
    setSaving(false);
    if (saved) onClose();
  };

  return (
    <Dialog
      className="pipeline-manage-branches-dialog"
      isOpen={isOpen}
      onClose={onClose}
      title={i18n.t("pipeline.branch.manage.title")}
    >
      <DialogBody>
        <Tabs id="pipeline-branch-management">
          <Tab
            id="active"
            panel={(
              <BranchList
                branches={activeBranches}
                emptyLabel={i18n.t("pipeline.branch.manage.noActive")}
                i18n={i18n}
                mutating={mutating}
                onAction={onArchive}
                action="archive"
              />
            )}
            title={i18n.t("pipeline.branch.manage.active")}
          />
          <Tab
            id="archived"
            panel={(
              <BranchList
                branches={archivedBranches}
                emptyLabel={i18n.t("pipeline.branch.manage.noArchived")}
                i18n={i18n}
                mutating={mutating}
                onAction={onRestore}
                action="restore"
              />
            )}
            title={i18n.t("pipeline.branch.manage.archived")}
          />
          <Tab
            id="fallbacks"
            panel={(
              <FallbackBranchSettings
                branches={activeBranches}
                i18n={i18n}
                rules={fallbackRules}
                onChange={setFallbackRules}
              />
            )}
            title={i18n.t("pipeline.branch.manage.fallbacks")}
          />
          <Tab
            id="protection"
            panel={(
              <section className="pipeline-manage-branches-dialog__settings">
                <h3>{i18n.t("pipeline.branch.manage.protectionTitle")}</h3>
                <p>{i18n.t("pipeline.branch.manage.protectionDescription")}</p>
                <div className="pipeline-manage-branches-dialog__branch-checks">
                  {activeBranches.map((branch) => (
                    <Checkbox
                      checked={protectedBranches.includes(branch.name)}
                      key={branch.name}
                      label={branch.name}
                      onChange={() => setProtectedBranches((current) =>
                        current.includes(branch.name)
                          ? current.filter((name) => name !== branch.name)
                          : [...current, branch.name])}
                    />
                  ))}
                </div>
                <Checkbox
                  checked={requireApproval}
                  disabled={!protectedBranches.length}
                  label={i18n.t("pipeline.branch.manage.requireApproval")}
                  onChange={(event) => setRequireApproval(event.currentTarget.checked)}
                />
                <p className="pipeline-manage-branches-dialog__hint">
                  {i18n.t("pipeline.branch.manage.approvalHint")}
                </p>
              </section>
            )}
            title={i18n.t("pipeline.branch.manage.protection")}
          />
          <Tab
            id="template"
            panel={(
              <section className="pipeline-manage-branches-dialog__settings">
                <h3>{i18n.t("pipeline.branch.manage.templateTitle")}</h3>
                <p>{i18n.t("pipeline.branch.manage.templateDescription")}</p>
                <TextArea
                  fill
                  onChange={(event) => setTemplate(event.currentTarget.value)}
                  placeholder="## Summary"
                  rows={10}
                  value={template}
                />
              </section>
            )}
            title={i18n.t("pipeline.branch.manage.template")}
          />
        </Tabs>
      </DialogBody>
      <DialogFooter
        actions={(
          <>
            <Button disabled={saving} onClick={onClose}>{i18n.t("common.cancel")}</Button>
            <Button intent="primary" loading={saving} onClick={() => void save()}>
              {i18n.t("common.save")}
            </Button>
          </>
        )}
      />
    </Dialog>
  );
}

function FallbackBranchSettings({
  branches,
  i18n,
  onChange,
  rules
}: {
  branches: PipelineBranchRecord[];
  i18n: I18nApi;
  onChange: (rules: PipelineBranchFallbackRule[]) => void;
  rules: PipelineBranchFallbackRule[];
}) {
  const availableSources = branches.filter((branch) =>
    !rules.some((rule) => rule.branchName === branch.name));

  const updateFallbacks = (branchName: string, fallbackBranchNames: string[]) => {
    onChange(rules.map((rule) =>
      rule.branchName === branchName ? { ...rule, fallbackBranchNames } : rule));
  };

  return (
    <section className="pipeline-manage-branches-dialog__settings">
      <h3>{i18n.t("pipeline.branch.manage.fallbackTitle")}</h3>
      <p>{i18n.t("pipeline.branch.manage.fallbackDescription")}</p>
      <div className="pipeline-manage-branches-dialog__fallback-list">
        {rules.map((rule) => {
          const targetOptions = branches.filter((branch) =>
            branch.name !== rule.branchName
            && !rule.fallbackBranchNames.includes(branch.name));
          return (
            <article key={rule.branchName}>
              <header>
                <div>
                  <strong>{rule.branchName}</strong>
                  <small>{i18n.t("pipeline.branch.manage.fallbackOrder")}</small>
                </div>
                <Button
                  aria-label={i18n.t("pipeline.branch.manage.removeFallbackConfig", {
                    branch: rule.branchName
                  })}
                  icon="trash"
                  minimal
                  onClick={() => onChange(rules.filter((candidate) =>
                    candidate.branchName !== rule.branchName))}
                  small
                />
              </header>
              <div className="pipeline-manage-branches-dialog__fallback-order">
                {rule.fallbackBranchNames.length ? rule.fallbackBranchNames.map((name, index) => (
                  <div key={name}>
                    <span className="pipeline-manage-branches-dialog__fallback-index">{index + 1}</span>
                    <span>{name}</span>
                    <Button
                      aria-label={i18n.t("pipeline.branch.manage.moveFallbackUp", { branch: name })}
                      disabled={index === 0}
                      icon="chevron-up"
                      minimal
                      onClick={() => updateFallbacks(
                        rule.branchName,
                        moveFallback(rule.fallbackBranchNames, index, index - 1)
                      )}
                      small
                    />
                    <Button
                      aria-label={i18n.t("pipeline.branch.manage.moveFallbackDown", { branch: name })}
                      disabled={index === rule.fallbackBranchNames.length - 1}
                      icon="chevron-down"
                      minimal
                      onClick={() => updateFallbacks(
                        rule.branchName,
                        moveFallback(rule.fallbackBranchNames, index, index + 1)
                      )}
                      small
                    />
                    <Button
                      aria-label={i18n.t("pipeline.branch.manage.removeFallback", { branch: name })}
                      icon="cross"
                      minimal
                      onClick={() => updateFallbacks(
                        rule.branchName,
                        rule.fallbackBranchNames.filter((candidate) => candidate !== name)
                      )}
                      small
                    />
                  </div>
                )) : (
                  <p>{i18n.t("pipeline.branch.manage.noFallbacks")}</p>
                )}
              </div>
              <HTMLSelect
                aria-label={i18n.t("pipeline.branch.manage.addFallback")}
                disabled={!targetOptions.length}
                fill
                onChange={(event) => {
                  const next = event.currentTarget.value;
                  if (next) updateFallbacks(rule.branchName, [...rule.fallbackBranchNames, next]);
                }}
                value=""
              >
                <option value="">{i18n.t("pipeline.branch.manage.addFallback")}</option>
                {targetOptions.map((branch) => (
                  <option key={branch.name} value={branch.name}>{branch.name}</option>
                ))}
              </HTMLSelect>
              <FallbackBranchNameInput
                i18n={i18n}
                onAdd={(name) => updateFallbacks(
                  rule.branchName,
                  [...rule.fallbackBranchNames, name]
                )}
                unavailableNames={[
                  rule.branchName,
                  branches.find((branch) => branch.name === rule.branchName)?.globalBranchName ?? "",
                  ...rule.fallbackBranchNames
                ]}
              />
            </article>
          );
        })}
      </div>
      {availableSources.length ? (
        <HTMLSelect
          aria-label={i18n.t("pipeline.branch.manage.addFallbackConfig")}
          fill
          onChange={(event) => {
            const branchName = event.currentTarget.value;
            if (!branchName) return;
            onChange([...rules, pipelineDefaultFallbackConfiguration(
              branchName,
              branches.map((branch) => branch.name)
            )]);
          }}
          value=""
        >
          <option value="">{i18n.t("pipeline.branch.manage.addFallbackConfig")}</option>
          {availableSources.map((branch) => (
            <option key={branch.name} value={branch.name}>{branch.name}</option>
          ))}
        </HTMLSelect>
      ) : null}
      <p className="pipeline-manage-branches-dialog__hint pipeline-manage-branches-dialog__fallback-hint">
        {i18n.t("pipeline.branch.manage.defaultFallbackHint")}
      </p>
    </section>
  );
}

function FallbackBranchNameInput({
  i18n,
  onAdd,
  unavailableNames
}: {
  i18n: I18nApi;
  onAdd: (name: string) => void;
  unavailableNames: string[];
}) {
  const [name, setName] = useState("");
  const normalizedName = name.trim();
  const add = () => {
    if (!normalizedName || unavailableNames.includes(normalizedName)) return;
    onAdd(normalizedName);
    setName("");
  };
  return (
    <div className="pipeline-manage-branches-dialog__fallback-add">
      <InputGroup
        aria-label={i18n.t("pipeline.branch.manage.addExternalFallback")}
        leftIcon="git-branch"
        onChange={(event) => setName(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") add();
        }}
        placeholder={i18n.t("pipeline.branch.manage.addExternalFallbackPlaceholder")}
        value={name}
      />
      <Button
        disabled={!normalizedName || unavailableNames.includes(normalizedName)}
        icon="plus"
        onClick={add}
      >
        {i18n.t("pipeline.branch.manage.addFallback")}
      </Button>
    </div>
  );
}

export function pipelineDefaultFallbackConfiguration(
  branchName: string,
  activeBranchNames: string[]
): PipelineBranchFallbackRule {
  return {
    branchName,
    fallbackBranchNames: branchName !== "main" && activeBranchNames.includes("main")
      ? ["main"]
      : []
  };
}

export function moveFallback(values: string[], from: number, to: number): string[] {
  if (to < 0 || to >= values.length || from === to) return values;
  const next = [...values];
  const [value] = next.splice(from, 1);
  if (value === undefined) return values;
  next.splice(to, 0, value);
  return next;
}

function BranchList({
  action,
  branches,
  emptyLabel,
  i18n,
  mutating,
  onAction
}: {
  action: "archive" | "restore";
  branches: PipelineBranchRecord[];
  emptyLabel: string;
  i18n: I18nApi;
  mutating: boolean;
  onAction: (branchName: string) => Promise<boolean>;
}) {
  if (!branches.length) {
    return (
      <div className="pipeline-manage-branches-dialog__empty">
        <Icon icon="git-branch" size={26} />
        <span>{emptyLabel}</span>
      </div>
    );
  }
  return (
    <div className="pipeline-manage-branches-dialog__list">
      {branches.map((branch) => (
        <article key={branch.name}>
          <div>
            <strong>{branch.name}</strong>
            <small>{i18n.t("pipeline.branch.globalBranchValue", {
              branch: branch.globalBranchName
            })}</small>
          </div>
          {branch.protected ? <Tag icon="lock" minimal>{i18n.t("pipeline.branch.protected")}</Tag> : null}
          <Button
            disabled={mutating || (action === "archive" && branch.name === "main")}
            icon={action === "archive" ? "archive" : "history"}
            minimal
            onClick={() => void onAction(branch.name)}
            small
          >
            {i18n.t(action === "archive"
              ? "pipeline.branch.manage.archive"
              : "pipeline.branch.manage.restore")}
          </Button>
        </article>
      ))}
    </div>
  );
}
