import { Button, Callout, Checkbox, Dialog, DialogBody, DialogFooter, Icon, Tag } from "@blueprintjs/core";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { I18nApi } from "../../../i18n";

export type WorkflowLineageFunctionUpgradeState = "latest" | "ready" | "creating" | "created" | "failed";

export type WorkflowLineageFunctionUpgradeCandidate = {
  actionTypeId: string;
  autoUpgrade: boolean;
  createdDraft?: FoundryConfigDraftRecord;
  currentVersion: string;
  error?: string;
  functionId: string;
  functionTitle: string;
  latestVersion: string;
  projectId: string;
  resourceId?: string;
  resourceName?: string;
  resourceType?: string;
  selected: boolean;
  sourceDraftId: string;
  sourcePayload: Record<string, unknown>;
  state: WorkflowLineageFunctionUpgradeState;
  title: string;
};

export function WorkflowLineageBulkFunctionUpgradeDialog({
  busy,
  candidates,
  i18n,
  open,
  onClose,
  onOpenDraft,
  onToggle,
  onUpgrade
}: {
  busy: boolean;
  candidates: WorkflowLineageFunctionUpgradeCandidate[];
  i18n: I18nApi;
  open: boolean;
  onClose: () => void;
  onOpenDraft: (candidate: WorkflowLineageFunctionUpgradeCandidate) => void;
  onToggle: (actionTypeId: string, selected: boolean) => void;
  onUpgrade: () => void;
}) {
  const targets = candidates.filter((candidate) => candidate.selected && (candidate.state === "ready" || candidate.state === "failed"));
  const failed = candidates.filter((candidate) => candidate.state === "failed");
  const completed = candidates.some((candidate) => candidate.state === "created") && !busy;

  return (
    <Dialog
      className="workflow-lineage-bulk-function-upgrade-dialog"
      isCloseButtonShown={!busy}
      isOpen={open}
      onClose={onClose}
      title={i18n.t("workflowLineage.bulkFunctionUpgrade.title")}
    >
      <DialogBody>
        <p>{i18n.t("workflowLineage.bulkFunctionUpgrade.intro")}</p>
        <Callout icon="git-branch" intent="primary">
          {i18n.t("workflowLineage.bulkFunctionUpgrade.governanceNotice")}
        </Callout>
        <section className="workflow-lineage-bulk-function-upgrade-list">
          {candidates.map((candidate) => (
            <article className={candidate.state} key={candidate.actionTypeId}>
              <Checkbox
                checked={candidate.selected}
                disabled={busy || candidate.state === "latest" || candidate.state === "creating" || candidate.state === "created"}
                onChange={(event) => onToggle(candidate.actionTypeId, event.currentTarget.checked)}
              />
              <Icon icon="function" />
              <span>
                <strong>{candidate.title}</strong>
                <small>{candidate.functionTitle} · {candidate.currentVersion} → {candidate.latestVersion}</small>
                {candidate.error ? <em>{candidate.error}</em> : null}
              </span>
              <Tag
                intent={candidate.state === "failed" ? "danger" : candidate.state === "created" ? "success" : candidate.state === "ready" ? "primary" : "none"}
                minimal
              >
                {i18n.t(`workflowLineage.bulkFunctionUpgrade.state.${candidate.state}` as never)}
              </Tag>
              {candidate.createdDraft ? (
                <Button icon="share" minimal onClick={() => onOpenDraft(candidate)} small>
                  {i18n.t("workflowLineage.bulkFunctionUpgrade.openDraft")}
                </Button>
              ) : null}
            </article>
          ))}
        </section>
        {failed.length ? (
          <Callout intent="warning">{i18n.t("workflowLineage.bulkFunctionUpgrade.partialFailure", { count: i18n.number(failed.length) })}</Callout>
        ) : null}
        {!targets.length && !completed && !busy ? (
          <Callout>{i18n.t("workflowLineage.bulkFunctionUpgrade.nothingToUpgrade")}</Callout>
        ) : null}
      </DialogBody>
      <DialogFooter actions={<>
        <Button disabled={busy} onClick={onClose}>{completed ? i18n.t("common.done") : i18n.t("common.cancel")}</Button>
        <Button
          disabled={!targets.length || busy}
          icon="refresh"
          intent="primary"
          loading={busy}
          onClick={onUpgrade}
        >
          {i18n.t("workflowLineage.bulkFunctionUpgrade.createCount", { count: i18n.number(targets.length) })}
        </Button>
      </>}/>
    </Dialog>
  );
}
