import { Button, Callout, HTMLSelect, Switch, Tag } from "@blueprintjs/core";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import { lazy, Suspense, useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type {
  CodeMergeMode,
  FoundryCodeBranch,
  FoundryCodeRepo,
  PlatformProjectMemberRecord,
  PlatformProjectPrincipalRecord
} from "../../../shared/types";
import { loadCodeRepositoryReviewerDirectory } from "../clients/settings/codeRepositorySettingsClient";
import {
  readCodeEditorPreferences,
  writeCodeEditorPreferences
} from "../ide/editor/codeEditorPreferences";
import { CodeRepositorySettingsSection } from "./CodeRepositorySettingsSection";

const LazyCodeAdvancedApprovalPolicyEditor = lazy(() =>
  import("./CodeAdvancedApprovalPolicyEditor").then((module) => ({ default: module.CodeAdvancedApprovalPolicyEditor }))
);

export type CodeSettingsPageProps = {
  branches: FoundryCodeBranch[];
  currentUserGroups: string[];
  currentUserId: string | null;
  currentBranch: FoundryCodeBranch | undefined;
  deletingRepository: boolean;
  repo: FoundryCodeRepo | null;
  repoId: string;
  onDeleteRepository: () => Promise<boolean>;
  onUpdateRepository: (name: string, description: string, settings: NonNullable<FoundryCodeRepo["settings"]>) => Promise<boolean>;
};

export function CodeSettingsPage({
  branches,
  currentUserGroups,
  currentUserId,
  currentBranch,
  deletingRepository,
  repo,
  repoId,
  onDeleteRepository,
  onUpdateRepository
}: CodeSettingsPageProps) {
  const i18n = useI18n();
  const repoName = repo?.name ?? repoId;
  const [name, setName] = useState(repoName);
  const [description, setDescription] = useState(repo?.description ?? "");
  const [settings, setSettings] = useState<NonNullable<FoundryCodeRepo["settings"]>>(
    repo?.settings ?? defaultSettings(repo?.branch ?? "master")
  );
  const [reviewerOptions, setReviewerOptions] = useState<PlatformProjectPrincipalRecord[]>([]);
  const [reviewerSelections, setReviewerSelections] = useState<Record<string, string>>({});
  const [reviewerSearch, setReviewerSearch] = useState("");
  const [reviewerDirectoryError, setReviewerDirectoryError] = useState("");
  const [reviewerDirectoryLoading, setReviewerDirectoryLoading] = useState(false);
  const [projectMembers, setProjectMembers] = useState<PlatformProjectMemberRecord[]>([]);
  const [membershipResolved, setMembershipResolved] = useState(false);
  const [editorPreferences, setEditorPreferences] = useState(readCodeEditorPreferences);
  const [saving, setSaving] = useState(false);
  const projectId = repo?.projectContext?.projectId ?? repo?.projectId ?? "";
  const repositorySettingsDirty = name.trim() !== repoName
    || description.trim() !== (repo?.description ?? "")
    || JSON.stringify(settings) !== JSON.stringify(repo?.settings ?? defaultSettings(repo?.branch ?? "master"));
  const currentPrincipals = new Set([
    ...(currentUserId ? [currentUserId] : []),
    ...currentUserGroups
  ]);
  const canManageRepository = membershipResolved && projectMembers.some(
    (member) => member.role === "owner" && currentPrincipals.has(member.principalId)
  );

  useEffect(() => {
    setName(repoName);
    setDescription(repo?.description ?? "");
    setSettings(repo?.settings ?? defaultSettings(repo?.branch ?? "master"));
  }, [repo?.branch, repo?.description, repo?.settings, repoName]);

  useEffect(() => {
    let active = true;
    if (!projectId) {
      setReviewerOptions([]);
      setReviewerDirectoryError("");
      setProjectMembers([]);
      setMembershipResolved(true);
      return;
    }
    setMembershipResolved(false);
    const timer = window.setTimeout(() => {
      setReviewerDirectoryLoading(true);
      setReviewerDirectoryError("");
      void loadCodeRepositoryReviewerDirectory(projectId, reviewerSearch).then(({ directory, membership }) => {
        if (!active) return;
        setProjectMembers(membership.members);
        setMembershipResolved(true);
        const writableMembers = new Set(
          membership.members.filter((member) => member.role !== "viewer").map((member) => member.principalId)
        );
        setReviewerOptions(directory.items.filter((principal) => writableMembers.has(principal.principalId)));
      }).catch((error: unknown) => {
        if (active) {
          setReviewerOptions([]);
          setProjectMembers([]);
          setMembershipResolved(true);
          setReviewerDirectoryError(error instanceof Error ? error.message : "Failed to load reviewer directory.");
        }
      }).finally(() => {
        if (active) setReviewerDirectoryLoading(false);
      });
    }, reviewerSearch.trim() ? 250 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [projectId, reviewerSearch]);

  async function saveRepositorySettings() {
    if (!canManageRepository || !name.trim() || !repositorySettingsDirty) return;
    setSaving(true);
    try {
      await onUpdateRepository(name, description, settings);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="code-tab-page code-settings-page">
      <div className="code-tab-page-heading">
        <div>
          <h2>{i18n.t("code.tab.settings")}</h2>
          <p>{i18n.t("code.settings.description")}</p>
        </div>
      </div>

      <section className="code-settings-card">
        <h3>{i18n.t("code.settings.editorPreferences")}</h3>
        <p className="code-settings-card__description">
          {i18n.t("code.settings.editorPreferencesDescription")}
        </p>
        <label className="code-settings-field">
          <span>{i18n.t("code.settings.editorFontSize")}</span>
          <input
            aria-label={i18n.t("code.settings.editorFontSize")}
            max={24}
            min={10}
            type="number"
            value={editorPreferences.fontSize}
            onChange={(event) => {
              const fontSize = Math.min(24, Math.max(10, Number(event.currentTarget.value) || 13));
              const next = { ...editorPreferences, fontSize };
              setEditorPreferences(next);
              writeCodeEditorPreferences(next);
            }}
          />
        </label>
        <div className="code-settings-option">
          <Switch
            checked={editorPreferences.wordWrap}
            label={i18n.t("code.settings.wordWrap")}
            onChange={() => {
              const next = { ...editorPreferences, wordWrap: !editorPreferences.wordWrap };
              setEditorPreferences(next);
              writeCodeEditorPreferences(next);
            }}
          />
          <small>{i18n.t("code.settings.wordWrapDescription")}</small>
        </div>
        <div className="code-settings-option">
          <Switch
            checked={editorPreferences.minimap}
            label={i18n.t("code.settings.minimap")}
            onChange={() => {
              const next = { ...editorPreferences, minimap: !editorPreferences.minimap };
              setEditorPreferences(next);
              writeCodeEditorPreferences(next);
            }}
          />
          <small>{i18n.t("code.settings.minimapDescription")}</small>
        </div>
      </section>

      {!membershipResolved ? (
        <Callout icon="time">{i18n.t("code.settings.checkingPermissions")}</Callout>
      ) : !canManageRepository ? (
        <Callout icon="lock" title={i18n.t("code.settings.readOnlyTitle")}>
          {i18n.t("code.settings.readOnlyDescription")}
        </Callout>
      ) : (
        <>
      <section className="code-settings-card">
        <h3>{i18n.t("code.settings.repositoryDetails")}</h3>
        <label className="code-settings-field">
          <span>{i18n.t("code.settings.repositoryName")}</span>
          <input
            aria-label={i18n.t("code.settings.repositoryName")}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </label>
        <label className="code-settings-field">
          <span>{i18n.t("code.settings.repositoryDescriptionLabel")}</span>
          <textarea
            aria-label={i18n.t("code.settings.repositoryDescriptionLabel")}
            rows={3}
            value={description}
            onChange={(event) => setDescription(event.currentTarget.value)}
          />
        </label>
        <div className="code-settings-actions">
          <Button
            disabled={!name.trim() || !repositorySettingsDirty}
            intent="primary"
            loading={saving}
            onClick={() => void saveRepositorySettings()}
          >
            {i18n.t("code.settings.save")}
          </Button>
        </div>
      </section>

      <section className="code-settings-card">
        <h3>{i18n.t("code.settings.commitMessages")}</h3>
        <div className="code-settings-option">
          <Switch
            checked={settings.autoGenerateCommitMessages !== false}
            label={i18n.t("code.settings.autoCommitMessages")}
            onChange={() => setSettings((current) => ({
              ...current,
              autoGenerateCommitMessages: current.autoGenerateCommitMessages === false
            }))}
          />
          <small>
            {i18n.t("code.settings.autoCommitMessagesDescription")}
          </small>
        </div>
      </section>

      <section className="code-settings-card">
        <h3>{i18n.t("code.settings.branch")}</h3>
        <div className="code-settings-row">
          <span>
            <strong>{currentBranch?.name ?? repo?.branch ?? "master"}</strong>
            <small>{i18n.t("code.settings.defaultBranchDescription")}</small>
          </span>
          <Tag intent={currentBranch?.protected ? "success" : "none"} minimal>
            {currentBranch?.protected
              ? i18n.t("code.settings.protected")
              : i18n.t("code.settings.unprotected")}
          </Tag>
        </div>
        <label className="code-settings-field">
          <span>{i18n.t("code.settings.defaultBranch")}</span>
          <HTMLSelect
            fill
            onChange={(event) => setSettings((current) => ({ ...current, defaultBranch: event.currentTarget.value }))}
            value={settings.defaultBranch}
          >
            {branches.map((branch) => <option key={branch.name} value={branch.name}>{branch.name}</option>)}
          </HTMLSelect>
        </label>
      </section>

      <section className="code-settings-card">
        <h3>{i18n.t("code.settings.mergeModes")}</h3>
        <p className="code-settings-card__description">
          {i18n.t("code.settings.mergeModesDescription")}
        </p>
        {([
          ["squash", i18n.t("code.settings.mergeMode.squash"), i18n.t("code.settings.mergeMode.squashDescription")],
          ["merge", i18n.t("code.settings.mergeMode.merge"), i18n.t("code.settings.mergeMode.mergeDescription")],
          ["fast-forward", i18n.t("code.settings.mergeMode.fastForward"), i18n.t("code.settings.mergeMode.fastForwardDescription")]
        ] as const).map(([mode, label, description]) => (
          <div className="code-settings-option" key={mode}>
            <Switch
              checked={settings.mergeModes.includes(mode)}
              label={label}
              onChange={() => setSettings((current) => {
                const enabled = current.mergeModes.includes(mode);
                if (enabled && current.mergeModes.length === 1) return current;
                const next = enabled
                  ? current.mergeModes.filter((candidate) => candidate !== mode)
                  : [...current.mergeModes, mode];
                return {
                  ...current,
                  mergeModes: (["squash", "merge", "fast-forward"] as CodeMergeMode[])
                    .filter((candidate) => next.includes(candidate))
                };
              })}
            />
            <small>{description}</small>
          </div>
        ))}
      </section>

      <section className="code-settings-card">
        <h3>{i18n.t("code.settings.protectedBranches")}</h3>
        {branches.map((branch) => {
          const rule = settings.protectedBranches.find((candidate) => candidate.branch === branch.name);
          return (
            <div className="code-settings-protected-branch" key={branch.name}>
              <Switch
                checked={Boolean(rule)}
                label={branch.name}
                onChange={() => setSettings((current) => {
                  const protectedBranches = rule
                    ? current.protectedBranches.filter((candidate) => candidate.branch !== branch.name)
                    : [...current.protectedBranches, {
                      branch: branch.name,
                      requireSuccessfulChecks: true,
                      requireApproval: true,
                      requireNoRejections: true
                    }];
                  return {
                    ...current,
                    protectedBranches,
                    ...(protectedBranches.length
                      ? {}
                      : { restrictStableVersionTagsToProtectedBranches: false })
                  };
                })}
              />
              {rule ? (
                <div className="code-settings-protected-rules">
                  {([
                    ["requireSuccessfulChecks", i18n.t("code.settings.requireSuccessfulChecks")],
                    ["requireApproval", i18n.t("code.settings.requireApproval")],
                    ["requireNoRejections", i18n.t("code.settings.requireNoRejections")]
                  ] as const).map(([key, label]) => (
                    <Switch
                      checked={rule[key]}
                      key={key}
                      label={label}
                      onChange={() => setSettings((current) => ({
                        ...current,
                        protectedBranches: current.protectedBranches.map((candidate) => candidate.branch === branch.name
                          ? { ...candidate, [key]: !candidate[key] }
                          : candidate)
                      }))}
                    />
                  ))}
                  <div className="code-settings-required-reviewers">
                    <strong>{i18n.t("code.settings.requiredReviewers")}</strong>
                    <small>
                      {i18n.t("code.settings.requiredReviewersDescription")}
                    </small>
                    {reviewerDirectoryError ? <Callout intent="danger">{reviewerDirectoryError}</Callout> : null}
                    <label className="code-settings-required-reviewers__search">
                      <span>{i18n.t("code.settings.searchProjectMembers")}</span>
                      <input
                        aria-label={i18n.t("code.settings.searchReviewersAria", { branch: branch.name })}
                        onChange={(event) => setReviewerSearch(event.currentTarget.value)}
                        placeholder={i18n.t("code.settings.searchReviewersPlaceholder")}
                        type="search"
                        value={reviewerSearch}
                      />
                    </label>
                    <div className="code-settings-required-reviewers__add">
                      <HTMLSelect
                        aria-label={i18n.t("code.settings.reviewerAria", { branch: branch.name })}
                        disabled={reviewerDirectoryLoading || reviewerOptions.length === 0}
                        fill
                        onChange={(event) => setReviewerSelections((current) => ({
                          ...current,
                          [branch.name]: event.currentTarget.value
                        }))}
                        value={reviewerSelections[branch.name] ?? reviewerToken(reviewerOptions[0])}
                      >
                        {reviewerOptions.map((principal) => (
                          <option key={reviewerToken(principal)} value={reviewerToken(principal)}>
                            {principal.displayName} ({i18n.t(`code.settings.advancedApproval.principal.${principal.principalType}`)})
                          </option>
                        ))}
                      </HTMLSelect>
                      <Button
                        disabled={reviewerDirectoryLoading || reviewerOptions.length === 0}
                        onClick={() => {
                          const selectedToken = reviewerSelections[branch.name] ?? reviewerToken(reviewerOptions[0]);
                          const principal = reviewerOptions.find((candidate) => reviewerToken(candidate) === selectedToken);
                          if (!principal) return;
                          setSettings((current) => ({
                            ...current,
                            protectedBranches: current.protectedBranches.map((candidate) => {
                              if (candidate.branch !== branch.name) return candidate;
                              const requiredReviewers = candidate.requiredReviewers ?? [];
                              if (requiredReviewers.some((reviewer) =>
                                reviewer.principalId === principal.principalId
                                && reviewer.principalType === principal.principalType
                              )) return candidate;
                              return {
                                ...candidate,
                                requiredReviewers: [...requiredReviewers, {
                                  principalId: principal.principalId,
                                  principalType: principal.principalType
                                }]
                              };
                            })
                          }));
                        }}
                      >
                        {i18n.t("code.settings.advancedApproval.addReviewer")}
                      </Button>
                    </div>
                    <div className="code-settings-required-reviewers__list">
                      {(rule.requiredReviewers ?? []).map((reviewer) => {
                        const principal = reviewerOptions.find((candidate) =>
                          candidate.principalId === reviewer.principalId
                          && candidate.principalType === reviewer.principalType
                        );
                        return (
                          <Tag
                            interactive
                            key={`${reviewer.principalType}:${reviewer.principalId}`}
                            onRemove={() => setSettings((current) => ({
                              ...current,
                              protectedBranches: current.protectedBranches.map((candidate) =>
                                candidate.branch === branch.name
                                  ? {
                                    ...candidate,
                                    requiredReviewers: (candidate.requiredReviewers ?? []).filter((item) =>
                                      item.principalId !== reviewer.principalId
                                      || item.principalType !== reviewer.principalType
                                    )
                                  }
                                  : candidate
                              )
                            }))}
                          >
                            {principal?.displayName ?? reviewer.principalId} ({i18n.t(`code.settings.advancedApproval.principal.${reviewer.principalType}`)})
                          </Tag>
                        );
                      })}
                      {!rule.requiredReviewers?.length ? <small>{i18n.t("code.settings.noSpecificReviewers")}</small> : null}
                    </div>
                  </div>
                  <Suspense fallback={null}>
                    <LazyCodeAdvancedApprovalPolicyEditor
                      branch={branch.name}
                      policy={rule.advancedApprovalPolicy}
                      reviewerOptions={reviewerOptions}
                      onChange={(advancedApprovalPolicy) => setSettings((current) => ({
                        ...current,
                        protectedBranches: current.protectedBranches.map((candidate) =>
                          candidate.branch === branch.name
                            ? {
                              ...candidate,
                              ...(advancedApprovalPolicy
                                ? { advancedApprovalPolicy }
                                : { advancedApprovalPolicy: undefined })
                            }
                            : candidate
                        )
                      }))}
                    />
                  </Suspense>
                </div>
              ) : null}
            </div>
          );
        })}
        {repo?.kind === "function" && settings.protectedBranches.length ? (
          <div className="code-settings-option code-settings-stable-version-tags">
            <Switch
              checked={Boolean(settings.restrictStableVersionTagsToProtectedBranches)}
              label={i18n.t("code.settings.stableTagsProtectedOnly")}
              onChange={() => setSettings((current) => ({
                ...current,
                restrictStableVersionTagsToProtectedBranches:
                  !current.restrictStableVersionTagsToProtectedBranches
              }))}
            />
            <small>
              {i18n.t("code.settings.stableTagsDescription")}
            </small>
          </div>
        ) : null}
      </section>

      <section className="code-settings-card">
        <h3>{i18n.t("code.settings.fallbackBranches")}</h3>
        <p className="code-settings-card__description">
          {i18n.t("code.settings.fallbackBranchesDescription")}
        </p>
        {branches.map((branch) => {
          const explicitRule = settings.fallbackBranches?.find((candidate) => candidate.branch === branch.name);
          const effectiveFallbacks = explicitRule?.fallbackBranches
            ?? (branch.name === settings.defaultBranch ? [] : [settings.defaultBranch]);
          return (
            <div className="code-settings-fallback-branch" key={branch.name}>
              <div>
                <strong>{branch.name}</strong>
                <Tag minimal>{explicitRule ? i18n.t("code.settings.custom") : i18n.t("code.settings.automatic")}</Tag>
              </div>
              <div className="code-settings-fallback-options">
                {branches.filter((candidate) => candidate.name !== branch.name).map((candidate) => (
                  <Switch
                    checked={effectiveFallbacks.includes(candidate.name)}
                    key={candidate.name}
                    label={candidate.name}
                    onChange={() => setSettings((current) => {
                      const currentRule = current.fallbackBranches?.find((item) => item.branch === branch.name);
                      const active = currentRule?.fallbackBranches
                        ?? (branch.name === current.defaultBranch ? [] : [current.defaultBranch]);
                      const nextFallbacks = active.includes(candidate.name)
                        ? active.filter((name) => name !== candidate.name)
                        : [...active, candidate.name];
                      return {
                        ...current,
                        fallbackBranches: [
                          ...(current.fallbackBranches ?? []).filter((item) => item.branch !== branch.name),
                          { branch: branch.name, fallbackBranches: nextFallbacks }
                        ]
                      };
                    })}
                  />
                ))}
                {!branches.some((candidate) => candidate.name !== branch.name) ? (
                  <small>{i18n.t("code.settings.addBranchForFallbacks")}</small>
                ) : null}
              </div>
              {explicitRule ? (
                <Button
                  minimal
                  small
                  onClick={() => setSettings((current) => ({
                    ...current,
                    fallbackBranches: (current.fallbackBranches ?? [])
                      .filter((candidate) => candidate.branch !== branch.name)
                  }))}
                >
                  {i18n.t("code.settings.useAutomaticDefault")}
                </Button>
              ) : null}
            </div>
          );
        })}
      </section>

      <Callout title={i18n.t("code.settings.governanceTitle")}>
        {i18n.t("code.settings.governanceDescription")}
      </Callout>

      <CodeRepositorySettingsSection
        deletingRepository={deletingRepository}
        i18n={i18n}
        repoId={repoId}
        repoName={repoName}
        onDeleteRepository={onDeleteRepository}
      />
        </>
      )}
    </div>
  );
}

function defaultSettings(branch: string): NonNullable<FoundryCodeRepo["settings"]> {
  return {
    defaultBranch: branch,
    mergeModes: ["squash", "merge", "fast-forward"],
    autoGenerateCommitMessages: true,
    protectedBranches: [{
      branch,
      requireSuccessfulChecks: true,
      requireApproval: true,
      requireNoRejections: true
    }],
    fallbackBranches: []
  };
}

function reviewerToken(principal: PlatformProjectPrincipalRecord | undefined): string {
  return principal ? `${principal.principalType}:${principal.principalId}` : "";
}
