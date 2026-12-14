import { Alert, Button, HTMLSelect, Icon, Intent, Overlay2, Tag } from "@blueprintjs/core";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { MouseEvent } from "react";
import type {
  OntologySchemaMigrationInstruction,
  OntologyWorkingState,
  OntologyWorkingStateConflictResolutionStrategy,
  OntologyWorkingStateResourceRef,
  OntologyWorkingStateReviewDecision
} from "#shared/ontology";
import { useI18n } from "../../../i18n/context";
import type { FoundryConfigDraftAction, FoundryConfigDraftRecord } from "../../../shared/types";
import { ontologyResourceKindLabelKey } from "../../files/project/ontologyAccessPresentation";
import {
  countFoundryReviewEdits,
  pendingReviewDrafts,
  resourcesAwaitingOntologyApproval,
  scopedPendingReviewDrafts
} from "../../../shared/ontology-review-model";
import {
  deletionImpactRows,
  deletionPolicyRows,
  generalFields,
  isDeleteDraft,
  isDeletePayload,
  recordArray,
  ontologyWorkingStateConflictMessage,
  reviewBaseSnapshot,
  reviewObjectPropertyChanges,
  reviewResourceEntries,
  reviewResourceIdentity,
  reviewResourceScope,
  reviewValidationWarningProjection,
  stringArray,
  stringValue,
  type ReviewImpactRow,
  type ReviewTab
} from "./ReviewChangesModel";
import {
  ProposalWorkspaceNavigation,
  ProposalWorkspacePanel
} from "./ProposalWorkspacePanels";
import type { ProposalWorkspaceTab } from "./ProposalWorkspaceModel";
import "./ReviewChangesDialog.css";
import type { OntologyProjectCapabilities } from "../../../shared/ontology-authorization-model";

export function ReviewChangesDialog({
  capabilities,
  canUseAdministrativeSelfApproval,
  drafts,
  error,
  focusDraftIds,
  open,
  projectId,
  saving,
  onClose,
  onAdministrativeApproveAll,
  onDraftAction,
  onRebase,
  onResourceReview,
  onResolveConflicts,
  onSaveMigrationPlan,
  workingStates,
  onSaveToOntology
}: {
  capabilities: OntologyProjectCapabilities;
  canUseAdministrativeSelfApproval: boolean;
  drafts: FoundryConfigDraftRecord[];
  error?: string | null;
  focusDraftIds?: string[];
  open: boolean;
  projectId?: string;
  saving: boolean;
  onClose: () => void;
  onAdministrativeApproveAll: (workingState: OntologyWorkingState) => void;
  onDraftAction: (draft: FoundryConfigDraftRecord, action: FoundryConfigDraftAction, workingState?: OntologyWorkingState) => void;
  onRebase: (workingState: OntologyWorkingState) => void;
  onResourceReview: (
    workingState: OntologyWorkingState,
    resource: OntologyWorkingStateResourceRef,
    decision: OntologyWorkingStateReviewDecision
  ) => void;
  onResolveConflicts: (
    workingState: OntologyWorkingState,
    strategy: Extract<OntologyWorkingStateConflictResolutionStrategy, "use_main" | "keep_working">
  ) => void;
  onSaveMigrationPlan: (
    workingState: OntologyWorkingState,
    instructions: OntologySchemaMigrationInstruction[]
  ) => void;
  workingStates: OntologyWorkingState[];
  onSaveToOntology: (draftIds: string[]) => void;
}) {
  const i18n = useI18n();
  const [workspaceTab, setWorkspaceTab] = useState<ProposalWorkspaceTab>("overview");
  const [activeTab, setActiveTab] = useState<ReviewTab>("all");
  const [scope, setScope] = useState<"current" | "all">("current");
  const [expandedDraftId, setExpandedDraftId] = useState<string | null | undefined>(undefined);
  const [pendingRejectedDraft, setPendingRejectedDraft] = useState<FoundryConfigDraftRecord | null>(null);
  const [pendingAdministrativeApproval, setPendingAdministrativeApproval] = useState<OntologyWorkingState | null>(null);
  const allPendingDrafts = useMemo(() => pendingReviewDrafts(drafts), [drafts]);
  const currentPendingDrafts = useMemo(
    () => scopedPendingReviewDrafts(drafts, { projectId, focusDraftIds }),
    [drafts, focusDraftIds, projectId]
  );
  const pendingDrafts = scope === "all" ? allPendingDrafts : currentPendingDrafts;
  const completedDraft = focusDraftIds?.length === 1 ? drafts.find((draft) =>
    draft.draftId === focusDraftIds[0] && (draft.status === "published" || draft.status === "rejected")
  ) : undefined;
  const editCount = useMemo(() => countFoundryReviewEdits(pendingDrafts), [pendingDrafts]);
  const unvalidatedCount = pendingDrafts.filter((draft) => !draft.validation).length;
  const hasActionTypeDrafts = pendingDrafts.some((draft) => draft.kind === "action_type");
  const draftsToSubmitCount = pendingDrafts.filter((draft) => draft.status !== "in_review").length;
  const pendingDraftIds = useMemo(() => new Set(pendingDrafts.map((draft) => draft.draftId)), [pendingDrafts]);
  const relevantWorkingStates = useMemo(
    () => workingStates.filter((workingState) => pendingDraftIds.has(workingState.workingStateId)),
    [pendingDraftIds, workingStates]
  );
  const workingStateById = useMemo(
    () => new Map(relevantWorkingStates.map((workingState) => [workingState.workingStateId, workingState])),
    [relevantWorkingStates]
  );
  const errorsByDraftId = useMemo(
    () => new Map(pendingDrafts.map((draft) => {
      const validationErrors = draft.validation?.errors ?? [];
      const publicationErrors = workingStateById.get(draft.draftId)?.publicationErrors ?? [];
      return [draft.draftId, [...new Set([...validationErrors, ...publicationErrors])]];
    })),
    [pendingDrafts, workingStateById]
  );
  const errorCount = [...errorsByDraftId.values()].reduce((sum, errors) => sum + errors.length, 0);
  const awaitingApprovals = relevantWorkingStates.some((workingState) =>
    workingState.policyIssues.some((issue) => issue.code === "resource_approval_required")
  );
  const affectedResourcesByDraft = useMemo(
    () => new Map(relevantWorkingStates.map((workingState) => [
      workingState.workingStateId,
      workingState.affectedResources
    ])),
    [relevantWorkingStates]
  );
  const warningProjection = useMemo(
    () => reviewValidationWarningProjection(pendingDrafts, affectedResourcesByDraft, allPendingDrafts),
    [affectedResourcesByDraft, allPendingDrafts, pendingDrafts]
  );
  const warningCount = warningProjection.warningCount;
  const conflictCount = relevantWorkingStates.reduce((sum, workingState) => sum + workingState.conflicts.length, 0);
  const migrationCount = relevantWorkingStates.reduce((sum, workingState) => sum + workingState.breakingChanges.length, 0);
  const migrationBlockCount = relevantWorkingStates.reduce((sum, workingState) => sum + workingState.schemaMigrationIssues.length, 0);
  const transitionCount = relevantWorkingStates.filter((workingState) => workingState.stale || workingState.rebaseRequired).length;
  const missingWorkingStateCount = pendingDrafts.filter((draft) =>
    (draft.kind === "ontology" || draft.kind === "ontology_object_type" || draft.kind === "action_type")
      && !workingStateById.has(draft.draftId)
  ).length;
  const projectPermissionBlockCount = relevantWorkingStates.reduce(
    (sum, workingState) => sum + workingState.policyIssues.filter((issue) => issue.code === "project_permissioning_required").length,
    0
  );
  const hasWorkingStateBlocks = conflictCount > 0 || migrationBlockCount > 0 || missingWorkingStateCount > 0 || projectPermissionBlockCount > 0;
  const hasBlockingValidationErrors = pendingDrafts.some((draft) =>
    draft.validation && (!draft.validation.ok || draft.validation.errors.length > 0)
  );
  const hasBlockedDrafts = hasBlockingValidationErrors || unvalidatedCount > 0 || hasWorkingStateBlocks;
  const visibleDrafts = activeTab === "warnings"
    ? pendingDrafts.filter((draft) => warningProjection.byDraftId.get(draft.draftId)?.length)
    : activeTab === "errors"
      ? pendingDrafts.filter((draft) => errorsByDraftId.get(draft.draftId)?.length)
      : activeTab === "migrations"
        ? pendingDrafts.filter((draft) => (workingStateById.get(draft.draftId)?.breakingChanges.length ?? 0) > 0)
      : activeTab === "transitions"
        ? pendingDrafts.filter((draft) => {
            const workingState = workingStateById.get(draft.draftId);
            return workingState?.stale || workingState?.rebaseRequired;
          })
        : activeTab === "conflicts"
          ? pendingDrafts.filter((draft) => (workingStateById.get(draft.draftId)?.conflicts.length ?? 0) > 0)
          : activeTab === "all"
            ? pendingDrafts
            : [];
  const resolvedExpandedDraftId = expandedDraftId === undefined
    || (expandedDraftId !== null && !visibleDrafts.some((draft) => draft.draftId === expandedDraftId))
    ? visibleDrafts[0]?.draftId ?? null
    : expandedDraftId;

  useEffect(() => {
    if (open) {
      setWorkspaceTab(completedDraft ? "changelog" : "overview");
      setActiveTab("all");
      setScope("current");
      setExpandedDraftId(undefined);
    }
  }, [open, completedDraft?.draftId]);

  useLayoutEffect(() => {
    if (!open) return;
    const opener = document.activeElement;
    if (!(opener instanceof HTMLElement) || opener === document.body) return;
    // The review workspace unmounts on close, before an overlay exit transition can restore focus.
    return () => {
      requestAnimationFrame(() => {
        if (opener.isConnected && document.activeElement === document.body) opener.focus({ preventScroll: true });
      });
    };
  }, [open]);

  if (!open) return null;

  return (
    <>
    <Overlay2
      backdropClassName="review-changes-backdrop"
      canEscapeKeyClose={!saving}
      canOutsideClickClose={false}
      className="review-changes-overlay"
      isOpen={open}
      onClose={onClose}
      shouldReturnFocusOnClose={false}
    >
      <section aria-label={i18n.t("reviewChanges.title")} className="review-changes-dialog" role="dialog" aria-modal="true">
        <header className="review-changes-header">
          <h2>{i18n.t("reviewChanges.title")}</h2>
          {/* Overlay2 otherwise defers focus to the next frame, leaving Escape on the opener. */}
          <Button aria-label={i18n.t("common.close")} autoFocus disabled={saving} icon="cross" minimal onClick={onClose} />
        </header>
        <ProposalWorkspaceNavigation
          activeTab={workspaceTab}
          completed={Boolean(completedDraft)}
          disabled={saving}
          onTabChange={setWorkspaceTab}
        />
        {workspaceTab === "review" ? (
        <div className="review-changes-review-workspace">
        <div className="review-changes-scope-wrap">
          <div className="review-changes-scope" role="group" aria-label={i18n.t("reviewChanges.scopeLabel")}>
            <span>{i18n.t(focusDraftIds?.length ? "reviewChanges.focusScopeDescription" : "reviewChanges.projectScopeDescription")}</span>
            <div>
              <Button active={scope === "current"} disabled={saving} small onClick={() => setScope("current")}
                text={i18n.t(
                  focusDraftIds?.length ? "reviewChanges.currentScope" : "reviewChanges.currentProjectScope",
                  { count: i18n.number(currentPendingDrafts.length) }
                )} />
              <Button active={scope === "all"} disabled={saving} small onClick={() => setScope("all")}
                text={i18n.t("reviewChanges.allPendingScope", { count: i18n.number(allPendingDrafts.length) })} />
            </div>
          </div>
          {scope === "all" && allPendingDrafts.length > currentPendingDrafts.length ? (
            <div className="review-changes-history-warning" role="alert">
              <Icon icon="warning-sign" />
              <span>{i18n.t("reviewChanges.allPendingWarning")}</span>
            </div>
          ) : null}
        </div>
        <nav className="review-changes-tabs" aria-label={i18n.t("reviewChanges.tabs")}>
          <ReviewTabButton active={activeTab === "all"} disabled={saving} icon="changes" label={i18n.t("reviewChanges.allChanges")} count={editCount} onClick={() => setActiveTab("all")} />
          <ReviewTabButton active={activeTab === "warnings"} disabled={saving} icon="warning-sign" label={i18n.t("reviewChanges.warnings")} count={warningCount} onClick={() => setActiveTab("warnings")} />
          <ReviewTabButton active={activeTab === "errors"} disabled={saving} icon="error" label={i18n.t("reviewChanges.errors")} count={errorCount} onClick={() => setActiveTab("errors")} />
          <ReviewTabButton active={activeTab === "migrations"} disabled={saving} icon="flows" label={i18n.t("reviewChanges.migrations")} count={migrationCount} onClick={() => setActiveTab("migrations")} />
          <ReviewTabButton active={activeTab === "transitions"} disabled={saving} icon="exchange" label={i18n.t("reviewChanges.transitions")} count={transitionCount} onClick={() => setActiveTab("transitions")} />
          <ReviewTabButton active={activeTab === "conflicts"} disabled={saving} icon="layout-grid" label={i18n.t("reviewChanges.conflicts")} count={conflictCount} onClick={() => setActiveTab("conflicts")} />
        </nav>
        <div className="review-changes-body">
          {error ? (
            <div className="review-changes-error">
              <Icon icon="error" />
              <span>{error}</span>
            </div>
          ) : null}
          {!error && missingWorkingStateCount ? (
            <div className="review-changes-notice" role="status">
              <Icon icon="time" />
              <span>{i18n.t("reviewChanges.workingStateLoading")}</span>
            </div>
          ) : null}
          {hasBlockingValidationErrors ? (
            <div className="review-changes-error" role="alert">
              <Icon icon="error" />
              <span>{i18n.t("reviewChanges.validationErrorsBlockSave")}</span>
            </div>
          ) : null}
          {unvalidatedCount ? (
            <div className="review-changes-error" role="alert">
              <Icon icon="warning-sign" />
              <span>{i18n.t("reviewChanges.validationRequired", { count: i18n.number(unvalidatedCount) })}</span>
            </div>
          ) : null}
          {hasActionTypeDrafts ? (
            <div className="review-changes-notice" role="note">
              <Icon icon="info-sign" />
              <span>{i18n.t("reviewChanges.actionTypePublishNotice")}</span>
            </div>
          ) : null}
          {draftsToSubmitCount === 0 && awaitingApprovals ? (
            <div className="review-changes-notice" role="status">
              <Icon icon="time" />
              <span>{i18n.t("reviewChanges.awaitingApprovalDescription")}</span>
            </div>
          ) : null}
          {(activeTab === "all" || activeTab === "warnings") && warningProjection.globalWarnings.length ? (
            <section className="review-changes-global-warnings">
              <header>
                <Icon icon="warning-sign" />
                <strong>{i18n.t("reviewChanges.projectWarningsTitle")}</strong>
                <Tag minimal intent={Intent.WARNING}>{warningProjection.globalWarnings.length}</Tag>
              </header>
              <p>{i18n.t("reviewChanges.projectWarningsDescription")}</p>
              <IssueList intent={Intent.WARNING} issues={warningProjection.globalWarnings} />
            </section>
          ) : null}
          {visibleDrafts.length ? (
            visibleDrafts.map((draft) => (
              <ReviewDraftCard
                capabilities={capabilities}
                canUseAdministrativeSelfApproval={canUseAdministrativeSelfApproval}
                draft={draft}
                errors={errorsByDraftId.get(draft.draftId) ?? []}
                expanded={resolvedExpandedDraftId === draft.draftId}
                key={draft.draftId}
                saving={saving}
                validationWarnings={warningProjection.byDraftId.get(draft.draftId) ?? []}
                workingState={workingStateById.get(draft.draftId)}
                onReject={() => setPendingRejectedDraft(draft)}
                onPublish={() => onDraftAction(draft, "publish", workingStateById.get(draft.draftId))}
                onAdministrativeApproveAll={() => {
                  const workingState = workingStateById.get(draft.draftId);
                  if (workingState) setPendingAdministrativeApproval(workingState);
                }}
                onRebase={() => {
                  const workingState = workingStateById.get(draft.draftId);
                  if (workingState) onRebase(workingState);
                }}
                onResourceReview={(resource, decision) => {
                  const workingState = workingStateById.get(draft.draftId);
                  if (workingState) onResourceReview(workingState, resource, decision);
                }}
                onResolveConflicts={(strategy) => {
                  const workingState = workingStateById.get(draft.draftId);
                  if (workingState) onResolveConflicts(workingState, strategy);
                }}
                onSaveMigrationPlan={(instructions) => {
                  const workingState = workingStateById.get(draft.draftId);
                  if (workingState) onSaveMigrationPlan(workingState, instructions);
                }}
                onToggle={() => setExpandedDraftId(
                  resolvedExpandedDraftId === draft.draftId ? null : draft.draftId
                )}
                onValidate={() => onDraftAction(draft, "validate")}
              />
            ))
          ) : activeTab === "warnings" && warningProjection.globalWarnings.length ? null : (
            <div className="review-changes-empty">
              <strong>{emptyTitle(activeTab, i18n)}</strong>
              <span>{emptyDescription(activeTab, i18n)}</span>
            </div>
          )}
        </div>
        <footer className="review-changes-footer">
          <Button disabled={saving} onClick={onClose}>
            {i18n.t("common.close")}
          </Button>
          {capabilities.edit ? <Button
            className="review-save-action"
            intent={Intent.SUCCESS}
            loading={saving}
            disabled={saving || !pendingDrafts.some((draft) => draft.status !== "in_review") || hasBlockedDrafts}
            onClick={() => onSaveToOntology(pendingDrafts.map((draft) => draft.draftId))}
          >
            {i18n.t(hasActionTypeDrafts ? "reviewChanges.saveToOntologyWithActionOverlays" : "reviewChanges.saveToOntology")}
          </Button> : null}
        </footer>
        </div>
        ) : (
          <ProposalWorkspacePanel
            activeTab={workspaceTab}
            drafts={completedDraft ? [completedDraft] : pendingDrafts}
            projectId={projectId}
            workingStates={completedDraft
              ? workingStates.filter((state) => state.workingStateId === completedDraft.draftId)
              : relevantWorkingStates}
          />
        )}
      </section>
    </Overlay2>
    <Alert
      cancelButtonText={i18n.t("common.cancel")}
      canEscapeKeyCancel={!saving}
      className="review-changes-admin-alert"
      confirmButtonText={i18n.t("reviewChanges.confirmAdministrativeApproveAll")}
      icon="endorsed"
      intent={Intent.WARNING}
      isOpen={capabilities.review && Boolean(pendingAdministrativeApproval)}
      loading={saving}
      onCancel={() => {
        if (!saving) setPendingAdministrativeApproval(null);
      }}
      onConfirm={() => {
        if (saving) return;
        const workingState = pendingAdministrativeApproval;
        setPendingAdministrativeApproval(null);
        if (workingState) onAdministrativeApproveAll(workingState);
      }}
    >
      <p>{i18n.t("reviewChanges.administrativeApprovalWarning", {
        count: pendingAdministrativeApproval ? resourcesAwaitingOntologyApproval(pendingAdministrativeApproval).length : 0
      })}</p>
    </Alert>
    <Alert
      cancelButtonText={i18n.t("common.cancel")}
      canEscapeKeyCancel={!saving}
      className="review-changes-reject-alert"
      confirmButtonText={i18n.t("reviewChanges.confirmRemoveChange")}
      icon="trash"
      intent={Intent.DANGER}
      isOpen={capabilities.review && Boolean(pendingRejectedDraft)}
      loading={saving}
      onCancel={() => {
        if (!saving) setPendingRejectedDraft(null);
      }}
      onConfirm={() => {
        if (saving) return;
        if (pendingRejectedDraft) onDraftAction(pendingRejectedDraft, "reject");
        setPendingRejectedDraft(null);
      }}
    >
      {i18n.t("reviewChanges.removeChangeConfirm", { title: pendingRejectedDraft?.title ?? "" })}
    </Alert>
    </>
  );
}

function ReviewTabButton({
  active,
  count,
  disabled,
  icon,
  label,
  onClick
}: {
  active: boolean;
  count: number;
  disabled?: boolean;
  icon: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button className={active ? "review-tab active" : "review-tab"} disabled={disabled} onClick={onClick} type="button">
      <Icon icon={icon as never} />
      <span>{label}</span>
      <b>{count}</b>
    </button>
  );
}

function ReviewDraftCard({
  capabilities,
  canUseAdministrativeSelfApproval,
  draft,
  errors,
  expanded,
  saving,
  validationWarnings,
  onReject,
  onPublish,
  onAdministrativeApproveAll,
  onRebase,
  onResourceReview,
  onResolveConflicts,
  onSaveMigrationPlan,
  onToggle,
  workingState,
  onValidate
}: {
  capabilities: OntologyProjectCapabilities;
  canUseAdministrativeSelfApproval: boolean;
  draft: FoundryConfigDraftRecord;
  errors: string[];
  expanded: boolean;
  saving: boolean;
  validationWarnings: string[];
  onReject: () => void;
  onPublish: () => void;
  onAdministrativeApproveAll: () => void;
  onRebase: () => void;
  onResourceReview: (resource: OntologyWorkingStateResourceRef, decision: OntologyWorkingStateReviewDecision) => void;
  onResolveConflicts: (strategy: Extract<OntologyWorkingStateConflictResolutionStrategy, "use_main" | "keep_working">) => void;
  onSaveMigrationPlan: (instructions: OntologySchemaMigrationInstruction[]) => void;
  onToggle: () => void;
  workingState?: OntologyWorkingState;
  onValidate: () => void;
}) {
  const i18n = useI18n();
  const [selectedResource, setSelectedResource] = useState<string>();
  const resources = reviewResourceEntries(draft).map((entry) => ({
    entry,
    key: reviewResourceIdentity(draft, entry),
    snapshot: reviewBaseSnapshot(draft, workingState?.baseSnapshots, entry)
  }));
  const { entry, key: selectedKey, snapshot: baseSnapshot } = resources.find(({ key }) => key === selectedResource) ?? resources[0]!;
  const { payload, kind } = entry;
  const hasMultipleResources = resources.length > 1;
  const basePayload = baseSnapshot?.exists && baseSnapshot.value ? baseSnapshot.value : undefined;
  const deleteDraft = isDeleteDraft(draft);
  const detailDeleted = hasMultipleResources ? isDeletePayload(payload) : deleteDraft;
  const changeStatus = detailDeleted ? "deleted" : baseSnapshot?.exists ? "edited" : "created";
  const changeStatusLabel = changeStatus === "deleted"
    ? "reviewChanges.deleted"
    : changeStatus === "edited" ? "reviewChanges.edited" : "reviewChanges.created";
  const fields = generalFields(
    draft,
    (value) => i18n.t(value ? "bool.yes" : "bool.no"),
    i18n.t("reviewChanges.operation.delete"),
    basePayload,
    i18n.t("detail.notConfigured"),
    hasMultipleResources ? entry : undefined
  );
  const visibleFields = kind === "action_type"
    ? [
      ...fields,
      {
        labelKey: "reviewChanges.field.publishTarget" as const,
        value: i18n.t("reviewChanges.publishTarget.configOverlay")
      }
    ]
    : fields;
  const properties = reviewObjectPropertyChanges(payload, kind === "object_type" && !detailDeleted ? basePayload : undefined);
  const actionTypeParameters = kind === "action_type" ? recordArray(payload.parameters) : [];
  const actionKinds = stringArray(payload.generatedActionKinds);
  const impactRows = deleteDraft ? deletionImpactRows(draft, i18n) : [];
  const policyRows = deleteDraft ? deletionPolicyRows(draft, i18n) : [];
  const canValidate = capabilities.edit && (
    !draft.validation || draft.validation.errors.length > 0 || draft.validation.warnings.length > 0
  );
  const blockingPolicyIssueMessages = (workingState?.policyIssues ?? [])
    .filter((issue) => issue.code !== "resource_approval_required")
    .map((issue) => i18n.t(
      issue.code === "project_permissioning_required"
        ? "reviewChanges.projectPermissioningRequired"
        : "reviewChanges.resourceReviewRejected",
      { resource: issue.resource.label ?? issue.resource.id }
    ));

  return (
    <article className={`review-change-card${expanded ? "" : " is-collapsed"}`}>
      <div className="review-change-card__title">
        <span className="review-change-card__object">
          <span className="review-change-card__icon">
            <Icon icon={iconForDraft(draft)} />
          </span>
          <strong>{draft.title}</strong>
        </span>
        <span className="review-change-card__tools">
          {errors.length ? (
            <Tag icon="error" minimal intent={Intent.DANGER}>
              {i18n.t("reviewChanges.errorBadge", { count: i18n.number(errors.length) })}
            </Tag>
          ) : null}
          {workingState?.conflicts.length ? (
            <Tag icon="layout-grid" minimal intent={Intent.DANGER}>
              {i18n.t("reviewChanges.conflictBadge", { count: i18n.number(workingState.conflicts.length) })}
            </Tag>
          ) : null}
          {workingState?.breakingChanges.length ? (
            <Tag icon="flows" minimal intent={Intent.WARNING}>
              {i18n.t("reviewChanges.migrationBadge", { count: i18n.number(workingState.breakingChanges.length) })}
            </Tag>
          ) : null}
          {hasMultipleResources ? (
            <Tag minimal>{i18n.t("reviewChanges.workspace.affectedResources")} {i18n.number(resources.length)}</Tag>
          ) : (
            <Tag minimal intent={changeStatus === "deleted" ? Intent.DANGER : changeStatus === "edited" ? Intent.PRIMARY : Intent.SUCCESS}>
              {i18n.t(changeStatusLabel)}
            </Tag>
          )}
          {canValidate ? (
            <Button
              aria-label={i18n.t("common.validate")}
              title={i18n.t("common.validate")}
              disabled={saving}
              icon={draft.validation ? "refresh" : "tick-circle"}
              minimal
              onClick={onValidate}
              text={i18n.t("common.validate")}
            />
          ) : null}
          {capabilities.edit && workingState?.rebaseRequired ? (
            <Button disabled={saving} icon="exchange" minimal onClick={onRebase} text={i18n.t("reviewChanges.rebase")} />
          ) : null}
          {capabilities.publish && workingState?.canPublish ? (
            <Button
              disabled={saving}
              icon="cloud-upload"
              intent={Intent.SUCCESS}
              onClick={onPublish}
              text={i18n.t("reviewChanges.publishApprovedWorkingState")}
            />
          ) : null}
          {capabilities.review ? (
            <Button aria-label={i18n.t("reviewChanges.removeChange")} disabled={saving} icon="minus" minimal onClick={onReject} />
          ) : null}
          <Button
            aria-expanded={expanded}
            aria-label={i18n.t(expanded ? "reviewChanges.collapseChange" : "reviewChanges.expandChange")}
            disabled={saving}
            icon={expanded ? "caret-up" : "caret-down"}
            minimal
            onClick={onToggle}
          />
        </span>
      </div>
      {errors.length ? <IssueList intent={Intent.DANGER} issues={errors} /> : null}
      {validationWarnings.length ? <IssueList intent={Intent.WARNING} issues={validationWarnings} /> : null}
      {workingState?.conflicts.length ? (
        <>
          <IssueList
            intent={Intent.DANGER}
            issues={workingState.conflicts.map((conflict) => ontologyWorkingStateConflictMessage(conflict, i18n))}
          />
          {capabilities.edit && workingState.conflicts.every((conflict) =>
            conflict.code === "resource_created" || conflict.code === "resource_modified" || conflict.code === "resource_deleted"
          ) ? (
            <div className="review-change-card__tools">
              <Button
                disabled={saving}
                icon="git-branch"
                onClick={() => onResolveConflicts("keep_working")}
                text={i18n.t("reviewChanges.resolveKeepWorking")}
              />
              <Button
                disabled={saving}
                icon="git-merge"
                onClick={() => onResolveConflicts("use_main")}
                text={i18n.t("reviewChanges.resolveUseMain")}
              />
            </div>
          ) : null}
        </>
      ) : null}
      {blockingPolicyIssueMessages.length ? (
        <IssueList
          intent={Intent.DANGER}
          issues={blockingPolicyIssueMessages}
        />
      ) : null}
      {workingState?.breakingChanges.length ? (
        <OntologySchemaMigrationSection
          canEdit={capabilities.edit}
          onSaveMigrationPlan={onSaveMigrationPlan}
          saving={saving}
          workingState={workingState}
        />
      ) : null}
      {workingState ? (
        <OntologyProtectionPolicySection
          canReview={capabilities.review}
          authorId={draft.createdBy}
          canUseAdministrativeSelfApproval={capabilities.review && canUseAdministrativeSelfApproval}
          onAdministrativeApproveAll={onAdministrativeApproveAll}
          saving={saving}
          workingState={workingState}
          onResourceReview={onResourceReview}
        />
      ) : null}
      {hasMultipleResources ? (
        <div className="review-resource-picker">
          <HTMLSelect
            aria-label={i18n.t("reviewChanges.workspace.affectedResources")}
            value={selectedKey}
            onChange={(event) => setSelectedResource(event.currentTarget.value)}
            options={resources.map(({ entry: item, key, snapshot }) => {
              const label = stringValue(item.payload.label) ?? stringValue(item.payload.name)
                ?? snapshot?.resource.label ?? stringValue(item.payload.id) ?? draft.title;
              const binding = reviewResourceScope(draft, item);
              return {
                value: key,
                label: [item.kind && i18n.t(ontologyResourceKindLabelKey(item.kind)), label, binding.projectId, binding.resourceId, binding.resourceType]
                  .filter(Boolean).join(" · ")
              };
            })}
          />
          <Tag minimal>{i18n.t(changeStatusLabel)}</Tag>
        </div>
      ) : null}
      <section className="review-change-section">
        <button aria-expanded="true" className="review-change-section__header" onClick={toggleReviewSection} type="button">
          <span>{i18n.t("reviewChanges.generalInformation")}</span>
          <span>{i18n.t("common.edits", { count: fields.length })}</span>
          <Icon icon="caret-down" />
        </button>
        <div className="review-change-fields">
          {visibleFields.map((field) => (
            <div className="review-change-field" key={field.labelKey}>
              <span>{i18n.t(field.labelKey)}</span>
              <p>
                {field.previous ? <em>{field.previous}</em> : null}
                <b>{field.value}</b>
              </p>
            </div>
          ))}
        </div>
      </section>
      {deleteDraft ? <DeletionPolicySection rows={policyRows} /> : null}
      {deleteDraft ? <DeletionImpactSection rows={impactRows} /> : null}
      {actionTypeParameters.length ? (
        <section className="review-change-section">
          <button aria-expanded="true" className="review-change-section__header" onClick={toggleReviewSection} type="button">
            <span>{i18n.t("reviewChanges.parameters")}</span>
            <span>{i18n.t("common.edits", { count: actionTypeParameters.length })}</span>
            <Icon icon="caret-down" />
          </button>
          <div className="review-change-list">
            {actionTypeParameters.map((parameter) => (
              <span key={stringValue(parameter.id) ?? JSON.stringify(parameter)}>
                <Icon icon="variable" />
                <b>{stringValue(parameter.label) ?? stringValue(parameter.id) ?? i18n.t("reviewChanges.parameter")}</b>
                <small>{parameterDetail(parameter)}</small>
              </span>
            ))}
          </div>
        </section>
      ) : null}
      {properties.length ? (
        <section className="review-change-section">
          <button aria-expanded="true" className="review-change-section__header" onClick={toggleReviewSection} type="button">
            <span>{i18n.t("reviewChanges.properties")}</span>
            <span>{i18n.t("common.edits", { count: properties.length })}</span>
            <Icon icon="caret-down" />
          </button>
          <div className="review-change-list">
            {properties.map(({ property, deleted }) => (
              <span key={stringValue(property.id) ?? JSON.stringify(property)}>
                <Icon icon={deleted ? "trash" : "citation"} />
                <b>{stringValue(property.label) ?? stringValue(property.id) ?? i18n.t("reviewChanges.property")}</b>
                <small>{deleted ? i18n.t("reviewChanges.deleted") : (stringValue(property.type) ?? "string")}</small>
              </span>
            ))}
          </div>
        </section>
      ) : null}
      {actionKinds.length ? (
        <section className="review-change-section">
          <button aria-expanded="true" className="review-change-section__header" onClick={toggleReviewSection} type="button">
            <span>{i18n.t("reviewChanges.actions")}</span>
            <span>{i18n.t("common.edits", { count: actionKinds.length })}</span>
            <Icon icon="caret-down" />
          </button>
          <div className="review-change-list">
            {actionKinds.map((action) => (
              <span key={action}>
                <Icon icon="endorsed" />
                <b>{action}</b>
                <small>{i18n.t("reviewChanges.generatedAction")}</small>
              </span>
            ))}
          </div>
        </section>
      ) : null}
    </article>
  );
}

function OntologyProtectionPolicySection({
  canReview,
  authorId,
  canUseAdministrativeSelfApproval,
  onAdministrativeApproveAll,
  onResourceReview,
  saving,
  workingState
}: {
  canReview: boolean;
  authorId: string;
  canUseAdministrativeSelfApproval: boolean;
  onAdministrativeApproveAll: () => void;
  onResourceReview: (resource: OntologyWorkingStateResourceRef, decision: OntologyWorkingStateReviewDecision) => void;
  saving: boolean;
  workingState: OntologyWorkingState;
}) {
  const i18n = useI18n();
  const { mergeChecks, policyIssues } = workingState;
  const onlyApprovalPending = mergeChecks.projectPermissioning === "passed"
    && mergeChecks.validation === "passed"
    && mergeChecks.conflicts === "passed"
    && mergeChecks.schemaMigrations === "passed"
    && policyIssues.length > 0
    && policyIssues.every((issue) => issue.code === "resource_approval_required");
  const mergeStatus = mergeChecks.ready
    ? "reviewChanges.mergeReady"
    : onlyApprovalPending
      ? workingState.phase === "in_review" ? "reviewChanges.awaitingApproval" : "ontology.configuration.approvalRequired"
      : "reviewChanges.mergeBlocked";
  return (
    <section className="review-change-section">
      <button aria-expanded="true" className="review-change-section__header" onClick={toggleReviewSection} type="button">
        <span>{i18n.t("reviewChanges.approvalPolicies")}</span>
        <span>{i18n.t(mergeStatus)}</span>
        <Icon icon={mergeChecks.ready ? "endorsed" : onlyApprovalPending ? "time" : "shield"} />
      </button>
      <div className="review-change-list">
        {canUseAdministrativeSelfApproval
          && workingState.phase === "in_review"
          && workingState.policyIssues.some((issue) => issue.code === "resource_approval_required") ? (
            <span className="review-change-policy-row is-warning">
              <Icon icon="endorsed" />
              <b>{i18n.t("reviewChanges.administrativeApprovalTitle")}</b>
              <small>{i18n.t("reviewChanges.administrativeApprovalDescription")}</small>
              <span className="review-change-card__tools">
                <Button
                  disabled={saving}
                  icon="endorsed"
                  intent={Intent.WARNING}
                  onClick={onAdministrativeApproveAll}
                  text={i18n.t("reviewChanges.administrativeApproveAll")}
                />
              </span>
            </span>
          ) : null}
        {workingState.protectionPolicies.map((policy) => {
          const decisions = workingState.resourceReviews.filter((review) => sameOntologyResource(review.resource, policy.resource));
          const approvals = new Set(decisions.filter((review) => review.decision === "approved" && (
            !policy.requireDistinctApprover || review.reviewer !== authorId || review.administrativeOverride
          )).map((review) => review.reviewer)).size;
          const rejected = decisions.some((review) => review.decision === "rejected");
          const { resource } = policy;
          const identity = [
            i18n.t(ontologyResourceKindLabelKey(resource.kind)),
            resource.label && resource.label !== resource.id ? resource.id : undefined,
            resource.projectId,
            resource.resourceId,
            resource.resourceType
          ].filter(Boolean).join(" · ");
          return (
            <span className={`review-change-policy-row ${rejected ? "is-danger" : approvals >= policy.requiredApprovals ? "is-success" : "is-warning"}`} key={policy.policyId}>
              <Icon icon={policy.protected ? "lock" : "shield"} />
              <span className="review-change-policy-row__identity">
                <b>{resource.label ?? resource.id}</b>
                <small>{identity}</small>
              </span>
              <small>
                {i18n.t(policy.protected ? "reviewChanges.protectedResource" : "reviewChanges.standardResource")}
                {" · "}
                {i18n.t("reviewChanges.approvalProgress", { approved: approvals, required: policy.requiredApprovals })}
                {rejected ? ` · ${i18n.t("status.rejected")}` : null}
              </small>
              {canReview && workingState.phase === "in_review" ? (
                <span className="review-change-card__tools">
                  <Button
                    disabled={saving}
                    icon="tick"
                    intent={Intent.SUCCESS}
                    minimal
                    onClick={() => onResourceReview(policy.resource, "approved")}
                    text={i18n.t("reviewChanges.approveResource")}
                  />
                  <Button
                    disabled={saving}
                    icon="cross"
                    intent={Intent.DANGER}
                    minimal
                    onClick={() => onResourceReview(policy.resource, "rejected")}
                    text={i18n.t("reviewChanges.rejectResource")}
                  />
                </span>
              ) : null}
            </span>
          );
        })}
      </div>
    </section>
  );
}

function OntologySchemaMigrationSection({
  canEdit,
  onSaveMigrationPlan,
  saving,
  workingState
}: {
  canEdit: boolean;
  onSaveMigrationPlan: (instructions: OntologySchemaMigrationInstruction[]) => void;
  saving: boolean;
  workingState: OntologyWorkingState;
}) {
  const i18n = useI18n();
  const [confirmingDestructivePlan, setConfirmingDestructivePlan] = useState(false);
  const unsupported = workingState.breakingChanges.some((change) => !change.migrationSupported || !change.recommendedStrategy);
  const destructive = workingState.breakingChanges.some((change) => change.recommendedStrategy?.startsWith("drop_"));
  const ready = Boolean(workingState.schemaMigrationPlan) && workingState.schemaMigrationIssues.length === 0;
  const saveRecommendedPlan = () => onSaveMigrationPlan(workingState.breakingChanges.map((change) => ({
    changeId: change.changeId,
    strategy: change.recommendedStrategy!,
    ...(change.targetPropertyId ? { targetPropertyId: change.targetPropertyId } : {}),
    ...(change.recommendedStrategy!.startsWith("drop_")
      ? { justification: `Explicitly accepted in Ontology Manager for ${change.code}: ${change.detail}` }
      : {})
  })));
  return (
    <section className="review-change-section review-schema-migrations">
      <button aria-expanded="true" className="review-change-section__header" onClick={toggleReviewSection} type="button">
        <span>{i18n.t("reviewChanges.schemaMigrations")}</span>
        <span>{i18n.t(ready ? "reviewChanges.migrationReady" : unsupported ? "reviewChanges.migrationUnsupported" : "reviewChanges.migrationRequired")}</span>
        <Icon icon={ready ? "endorsed" : "flows"} />
      </button>
      {workingState.schemaMigrationIssues.length ? (
        <IssueList intent={Intent.DANGER} issues={workingState.schemaMigrationIssues} />
      ) : null}
      <div className="review-schema-migration-list">
        {workingState.breakingChanges.map((change) => (
          <div className={change.migrationSupported ? "is-warning" : "is-danger"} key={change.changeId}>
            <Icon icon={change.migrationSupported ? "warning-sign" : "error"} />
            <span>
              <b>{migrationChangeLabel(change.code, i18n)}</b>
              <small>{change.detail}</small>
            </span>
            <Tag intent={change.migrationSupported ? Intent.WARNING : Intent.DANGER} minimal>
              {change.recommendedStrategy ?? i18n.t("reviewChanges.noSupportedMigration")}
            </Tag>
          </div>
        ))}
      </div>
      <div className="review-schema-migration-actions">
        <span>{i18n.t("reviewChanges.migrationFailClosedNotice")}</span>
        {canEdit && !ready && confirmingDestructivePlan ? (
          <span className="review-schema-migration-confirmation">
            <Button disabled={saving} minimal onClick={() => setConfirmingDestructivePlan(false)} text={i18n.t("common.cancel")} />
            <Button
              disabled={saving}
              icon="trash"
              intent={Intent.DANGER}
              onClick={saveRecommendedPlan}
              text={i18n.t("reviewChanges.confirmDestructiveMigrations")}
            />
          </span>
        ) : canEdit && !ready ? (
          <Button
            disabled={saving || unsupported}
            icon="build"
            intent={Intent.WARNING}
            onClick={() => destructive ? setConfirmingDestructivePlan(true) : saveRecommendedPlan()}
            text={i18n.t("reviewChanges.applyRecommendedMigrations")}
          />
        ) : (
          <Tag icon="tick" intent={Intent.SUCCESS}>{i18n.t("reviewChanges.migrationPlanReady")}</Tag>
        )}
      </div>
    </section>
  );
}

function migrationChangeLabel(
  code: OntologyWorkingState["breakingChanges"][number]["code"],
  i18n: ReturnType<typeof useI18n>
): string {
  if (code === "object_type_deleted") return i18n.t("reviewChanges.migrationChange.objectTypeDeleted");
  if (code === "input_data_sources_changed") return i18n.t("reviewChanges.migrationChange.inputDataSourcesChanged");
  if (code === "primary_key_changed") return i18n.t("reviewChanges.migrationChange.primaryKeyChanged");
  if (code === "property_id_changed") return i18n.t("reviewChanges.migrationChange.propertyIdChanged");
  if (code === "property_removed") return i18n.t("reviewChanges.migrationChange.propertyRemoved");
  if (code === "property_type_changed") return i18n.t("reviewChanges.migrationChange.propertyTypeChanged");
  if (code === "struct_field_removed") return i18n.t("reviewChanges.migrationChange.structFieldRemoved");
  return i18n.t("reviewChanges.migrationChange.structFieldTypeChanged");
}

function sameOntologyResource(left: OntologyWorkingStateResourceRef, right: OntologyWorkingStateResourceRef): boolean {
  return left.kind === right.kind
    && left.id === right.id
    && (left.projectId ?? "") === (right.projectId ?? "")
    && (left.resourceId ?? "") === (right.resourceId ?? "")
    && (left.resourceType ?? "") === (right.resourceType ?? "");
}

function DeletionPolicySection({ rows }: { rows: ReviewImpactRow[] }) {
  const i18n = useI18n();
  return (
    <section className="review-change-section">
      <button aria-expanded="true" className="review-change-section__header" onClick={toggleReviewSection} type="button">
        <span>{i18n.t("reviewChanges.deletePolicy")}</span>
        <span>{i18n.t("common.edits", { count: rows.length || 1 })}</span>
        <Icon icon="caret-down" />
      </button>
      <div className="review-change-list">
        {rows.length ? rows.map((row) => (
          <span className={impactRowClassName(row)} key={`${row.label}:${row.detail}`}>
            <Icon icon={row.icon as never} />
            <b>{row.label}</b>
            <small>{row.detail}</small>
          </span>
        )) : (
          <span className="is-success">
            <Icon icon="tick-circle" />
            <b>{i18n.t("reviewChanges.deletePolicyReady")}</b>
            <small>{i18n.t("reviewChanges.deletePolicyReadyDescription")}</small>
          </span>
        )}
      </div>
    </section>
  );
}

function DeletionImpactSection({ rows }: { rows: ReviewImpactRow[] }) {
  const i18n = useI18n();
  return (
    <section className="review-change-section">
      <button aria-expanded="true" className="review-change-section__header" onClick={toggleReviewSection} type="button">
        <span>{i18n.t("reviewChanges.deleteImpact")}</span>
        <span>{i18n.t("common.edits", { count: rows.length || 1 })}</span>
        <Icon icon="caret-down" />
      </button>
      <div className="review-change-list">
        {rows.length ? rows.map((row) => (
          <span className={impactRowClassName(row)} key={`${row.label}:${row.detail}`}>
            <Icon icon={row.icon as never} />
            <b>{row.label}</b>
            <small>{row.detail}</small>
          </span>
        )) : (
          <span>
            <Icon icon="tick-circle" />
            <b>{i18n.t("reviewChanges.noDeleteImpact")}</b>
            <small>{i18n.t("reviewChanges.noDeleteImpactDescription")}</small>
          </span>
        )}
      </div>
    </section>
  );
}

function impactRowClassName(row: ReviewImpactRow): string | undefined {
  if (row.intent === "danger") return "is-danger";
  if (row.intent === "warning") return "is-warning";
  if (row.intent === "success") return "is-success";
  return undefined;
}

function toggleReviewSection(event: MouseEvent<HTMLButtonElement>): void {
  const section = event.currentTarget.closest(".review-change-section");
  if (!(section instanceof HTMLElement)) return;
  const collapsed = section.classList.toggle("is-collapsed");
  event.currentTarget.setAttribute("aria-expanded", String(!collapsed));
}

function parameterDetail(parameter: Record<string, unknown>): string {
  return [
    stringValue(parameter.id),
    stringValue(parameter.type),
    parameter.required === true ? "required" : ""
  ].filter(Boolean).join(" - ");
}

function IssueList({ intent, issues }: { intent: Intent; issues: string[] }) {
  return (
    <div className={intent === Intent.DANGER ? "review-issues danger" : "review-issues warning"}>
      {issues.map((issue) => (
        <span key={issue}>
          <Icon icon={intent === Intent.DANGER ? "error" : "warning-sign"} />
          {issue}
        </span>
      ))}
    </div>
  );
}

function emptyTitle(activeTab: ReviewTab, i18n: ReturnType<typeof useI18n>): string {
  if (activeTab === "warnings") return i18n.t("reviewChanges.noWarnings");
  if (activeTab === "errors") return i18n.t("reviewChanges.noErrors");
  if (activeTab === "migrations") return i18n.t("reviewChanges.noMigrations");
  if (activeTab === "transitions") return i18n.t("reviewChanges.noTransitions");
  if (activeTab === "conflicts") return i18n.t("reviewChanges.noConflicts");
  return i18n.t("reviewChanges.noChanges");
}

function emptyDescription(activeTab: ReviewTab, i18n: ReturnType<typeof useI18n>): string {
  if (activeTab === "all") return i18n.t("reviewChanges.noChangesDescription");
  return i18n.t("reviewChanges.emptyTabDescription");
}

function iconForDraft(draft: FoundryConfigDraftRecord): "cube" | "diagram-tree" | "endorsed" | "trash" {
  if (isDeleteDraft(draft)) return "trash" as never;
  if (draft.kind === "action_type") return "endorsed";
  return draft.kind === "ontology_object_type" ? "cube" : "diagram-tree";
}
