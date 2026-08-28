import { Button, Callout, Checkbox, Dialog, DialogBody, DialogFooter, Icon, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";

export type WorkflowLineageWorkshopPublishState = "latest" | "ready" | "publishing" | "published" | "failed";

export type WorkflowLineageWorkshopPublishCandidate = {
  draftId: string;
  draftVersion: number;
  error?: string;
  projectId: string;
  publishedDraftVersion?: number;
  resourceId: string;
  selected: boolean;
  state: WorkflowLineageWorkshopPublishState;
  title: string;
};

export function WorkflowLineageBulkPublishDialog({
  busy,
  candidates,
  i18n,
  open,
  onClose,
  onOpenWorkshop,
  onPublish,
  onToggle
}: {
  busy: boolean;
  candidates: WorkflowLineageWorkshopPublishCandidate[];
  i18n: I18nApi;
  open: boolean;
  onClose: () => void;
  onOpenWorkshop: (candidate: WorkflowLineageWorkshopPublishCandidate) => void;
  onPublish: () => void;
  onToggle: (draftId: string, selected: boolean) => void;
}) {
  const publishable = candidates.filter((candidate) => candidate.selected && (candidate.state === "ready" || candidate.state === "failed"));
  const failed = candidates.filter((candidate) => candidate.state === "failed");
  const completed = candidates.some((candidate) => candidate.state === "published") && !busy;

  return (
    <Dialog
      className="workflow-lineage-bulk-publish-dialog"
      isCloseButtonShown={!busy}
      isOpen={open}
      onClose={onClose}
      title={i18n.t("workflowLineage.bulkPublish.title")}
    >
      <DialogBody>
        <p>{i18n.t("workflowLineage.bulkPublish.intro")}</p>
        <section className="workflow-lineage-bulk-publish-list">
          {candidates.map((candidate) => (
            <article className={candidate.state} key={candidate.draftId}>
              <Checkbox
                checked={candidate.selected}
                disabled={busy || candidate.state === "latest" || candidate.state === "published" || candidate.state === "publishing"}
                onChange={(event) => onToggle(candidate.draftId, event.currentTarget.checked)}
              />
              <Icon icon="layout" />
              <span>
                <strong>{candidate.title}</strong>
                <small>{i18n.t("workflowLineage.bulkPublish.version", {
                  draft: i18n.number(candidate.draftVersion),
                  published: i18n.number(candidate.publishedDraftVersion ?? 0)
                })}</small>
                {candidate.error ? <em>{candidate.error}</em> : null}
              </span>
              <Tag
                intent={candidate.state === "failed" ? "danger" : candidate.state === "published" ? "success" : candidate.state === "ready" ? "primary" : "none"}
                minimal
              >
                {i18n.t(`workflowLineage.bulkPublish.state.${candidate.state}` as never)}
              </Tag>
              {candidate.state === "failed" ? (
                <Button icon="share" minimal onClick={() => onOpenWorkshop(candidate)} small>
                  {i18n.t("workflowLineage.bulkPublish.openWorkshop")}
                </Button>
              ) : null}
            </article>
          ))}
        </section>
        {failed.length ? <Callout intent="warning">{i18n.t("workflowLineage.bulkPublish.partialFailure", { count: i18n.number(failed.length) })}</Callout> : null}
        {!publishable.length && !completed && !busy ? <Callout>{i18n.t("workflowLineage.bulkPublish.nothingToPublish")}</Callout> : null}
      </DialogBody>
      <DialogFooter actions={<>
        <Button disabled={busy} onClick={onClose}>{completed ? i18n.t("common.done") : i18n.t("common.cancel")}</Button>
        <Button
          disabled={!publishable.length || busy}
          icon="cloud-upload"
          intent="primary"
          loading={busy}
          onClick={onPublish}
        >
          {i18n.t("workflowLineage.bulkPublish.publishCount", { count: i18n.number(publishable.length) })}
        </Button>
      </>}/>
    </Dialog>
  );
}
