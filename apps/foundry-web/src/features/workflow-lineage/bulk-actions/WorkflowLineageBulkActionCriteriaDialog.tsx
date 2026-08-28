import {
  Button,
  ButtonGroup,
  Callout,
  Checkbox,
  Dialog,
  DialogBody,
  DialogFooter,
  HTMLSelect,
  Icon,
  Tag
} from "@blueprintjs/core";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { I18nApi } from "../../../i18n";

export type WorkflowLineageSubmissionScope = "organization" | "group" | "user";
export type WorkflowLineageSubmitterMode = "everyone_in_scope" | "specific_submitters" | "object_collaborators";
export type WorkflowLineageActionCriteriaState = "ready" | "creating" | "created" | "failed";

export type WorkflowLineageActionCriteriaCandidate = {
  actionTypeId: string;
  createdDraft?: FoundryConfigDraftRecord;
  error?: string;
  projectId: string;
  resourceId?: string;
  resourceName?: string;
  resourceType?: string;
  selected: boolean;
  sourceDraftId: string;
  sourcePayload: Record<string, unknown>;
  state: WorkflowLineageActionCriteriaState;
  title: string;
};

export function WorkflowLineageBulkActionCriteriaDialog({
  busy,
  candidates,
  i18n,
  open,
  scope,
  submitterMode,
  onApply,
  onClose,
  onOpenDraft,
  onScopeChange,
  onSubmitterModeChange,
  onToggle
}: {
  busy: boolean;
  candidates: WorkflowLineageActionCriteriaCandidate[];
  i18n: I18nApi;
  open: boolean;
  scope: WorkflowLineageSubmissionScope;
  submitterMode: WorkflowLineageSubmitterMode;
  onApply: () => void;
  onClose: () => void;
  onOpenDraft: (candidate: WorkflowLineageActionCriteriaCandidate) => void;
  onScopeChange: (scope: WorkflowLineageSubmissionScope) => void;
  onSubmitterModeChange: (mode: WorkflowLineageSubmitterMode) => void;
  onToggle: (actionTypeId: string, selected: boolean) => void;
}) {
  const targets = candidates.filter((candidate) => candidate.selected && (candidate.state === "ready" || candidate.state === "failed"));
  const failed = candidates.filter((candidate) => candidate.state === "failed");
  const completed = candidates.some((candidate) => candidate.state === "created") && !busy;

  return (
    <Dialog
      className="workflow-lineage-bulk-action-criteria-dialog"
      isCloseButtonShown={!busy}
      isOpen={open}
      onClose={onClose}
      title={i18n.t("workflowLineage.bulkActionCriteria.title")}
    >
      <DialogBody>
        <p>{i18n.t("workflowLineage.bulkActionCriteria.intro")}</p>
        <Callout icon="git-branch" intent="primary">
          {i18n.t("workflowLineage.bulkActionCriteria.governanceNotice")}
        </Callout>
        <section className="workflow-lineage-bulk-action-criteria-controls">
          <label>
            <span>{i18n.t("workflowLineage.bulkActionCriteria.scope")}</span>
            <ButtonGroup fill>
              {(["organization", "group", "user"] as const).map((value) => (
                <Button
                  active={scope === value}
                  disabled={busy}
                  icon={value === "organization" ? "office" : value === "group" ? "people" : "user"}
                  key={value}
                  onClick={() => onScopeChange(value)}
                  small
                >
                  {i18n.t(`actionTypeWizard.submitterScope.${value}` as never)}
                </Button>
              ))}
            </ButtonGroup>
          </label>
          <label>
            <span>{i18n.t("workflowLineage.bulkActionCriteria.submitters")}</span>
            <HTMLSelect
              disabled={busy}
              fill
              onChange={(event) => onSubmitterModeChange(event.currentTarget.value as WorkflowLineageSubmitterMode)}
              value={submitterMode}
            >
              <option value="everyone_in_scope">{i18n.t("actionTypeWizard.submitterModeEveryone")}</option>
              <option value="specific_submitters">{i18n.t("actionTypeWizard.submitterModeSpecific")}</option>
              <option value="object_collaborators">{i18n.t("actionTypeWizard.submitterModeCollaborators")}</option>
            </HTMLSelect>
          </label>
        </section>
        <section className="workflow-lineage-bulk-action-criteria-list">
          {candidates.map((candidate) => (
            <article className={candidate.state} key={candidate.actionTypeId}>
              <Checkbox
                checked={candidate.selected}
                disabled={busy || candidate.state === "creating" || candidate.state === "created"}
                onChange={(event) => onToggle(candidate.actionTypeId, event.currentTarget.checked)}
              />
              <Icon icon="endorsed" />
              <span>
                <strong>{candidate.title}</strong>
                <small>{candidate.actionTypeId}</small>
                {candidate.error ? <em>{candidate.error}</em> : null}
              </span>
              <Tag
                intent={candidate.state === "failed" ? "danger" : candidate.state === "created" ? "success" : candidate.state === "ready" ? "primary" : "none"}
                minimal
              >
                {i18n.t(`workflowLineage.bulkActionCriteria.state.${candidate.state}` as never)}
              </Tag>
              {candidate.createdDraft ? (
                <Button icon="share" minimal onClick={() => onOpenDraft(candidate)} small>
                  {i18n.t("workflowLineage.bulkActionCriteria.openDraft")}
                </Button>
              ) : null}
            </article>
          ))}
        </section>
        {failed.length ? (
          <Callout intent="warning">{i18n.t("workflowLineage.bulkActionCriteria.partialFailure", { count: i18n.number(failed.length) })}</Callout>
        ) : null}
      </DialogBody>
      <DialogFooter actions={<>
        <Button disabled={busy} onClick={onClose}>{completed ? i18n.t("common.done") : i18n.t("common.cancel")}</Button>
        <Button
          disabled={!targets.length || busy}
          icon="git-new-branch"
          intent="primary"
          loading={busy}
          onClick={onApply}
        >
          {i18n.t("workflowLineage.bulkActionCriteria.createCount", { count: i18n.number(targets.length) })}
        </Button>
      </>}/>
    </Dialog>
  );
}
