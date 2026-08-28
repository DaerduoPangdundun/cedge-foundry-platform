import { Button, Callout, Dialog, DialogBody, DialogFooter, Icon, Tag } from "@blueprintjs/core";
import type { FoundryConfigOntologyResourcesDeletePreflightResponse } from "#shared/foundry-config";
import type { I18nApi } from "../../../i18n";

export function WorkflowLineageBulkDeleteDialog({
  busy,
  error,
  i18n,
  open,
  preflight,
  onCancel,
  onConfirm
}: {
  busy: boolean;
  error: string | null;
  i18n: I18nApi;
  open: boolean;
  preflight: FoundryConfigOntologyResourcesDeletePreflightResponse | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const policy = preflight?.deletionImpact.deletionPolicy;
  const blockers = policy?.blockingDependencies ?? [];
  const transitionTasks = policy?.transitionTasks ?? [];

  return (
    <Dialog
      className="workflow-lineage-bulk-delete-dialog"
      isCloseButtonShown={!busy}
      isOpen={open}
      onClose={onCancel}
      title={i18n.t("workflowLineage.bulkDelete.title")}
    >
      <DialogBody>
        <p className="workflow-lineage-bulk-delete-intro">{i18n.t("workflowLineage.bulkDelete.intro")}</p>
        {error ? <Callout intent="danger" title={i18n.t("workflowLineage.bulkDelete.preflightFailed")}>{error}</Callout> : null}
        {!preflight && !error ? (
          <div className="workflow-lineage-bulk-delete-loading">
            <Icon icon="refresh" />
            <span>{i18n.t("workflowLineage.bulkDelete.loading")}</span>
          </div>
        ) : null}
        {preflight ? (
          <>
            <section className="workflow-lineage-bulk-delete-summary" aria-label={i18n.t("workflowLineage.bulkDelete.impact") }>
              <span><strong>{i18n.number(preflight.deletionImpact.objectTypeCount)}</strong><small>{i18n.t("workflowLineage.bulkDelete.objects")}</small></span>
              <span><strong>{i18n.number(preflight.deletionImpact.actionTypeCount)}</strong><small>{i18n.t("workflowLineage.bulkDelete.actions")}</small></span>
              <span><strong>{i18n.number(preflight.deletionImpact.linkTypeCount)}</strong><small>{i18n.t("workflowLineage.bulkDelete.links")}</small></span>
              <span><strong>{i18n.number(preflight.deletionImpact.queryPatternCount)}</strong><small>{i18n.t("workflowLineage.bulkDelete.queries")}</small></span>
              <span><strong>{i18n.number(blockers.length)}</strong><small>{i18n.t("workflowLineage.bulkDelete.blockers")}</small></span>
            </section>
            <section className="workflow-lineage-bulk-delete-resources">
              <header><strong>{i18n.t("workflowLineage.bulkDelete.resources")}</strong><Tag minimal>{i18n.number(preflight.deletionImpact.resourceCount)}</Tag></header>
              <div>
                {preflight.objectTypes.map((item) => (
                  <article key={item.objectTypeId}>
                    <Icon icon="cube" />
                    <span><strong>{item.objectTypeLabel}</strong><code>{item.objectTypeId}</code></span>
                  </article>
                ))}
                {preflight.actionTypes.map((item) => (
                  <article key={item.actionTypeId}>
                    <Icon icon="form" />
                    <span><strong>{item.actionTypeLabel}</strong><code>{item.actionTypeId}</code></span>
                  </article>
                ))}
              </div>
            </section>
            {blockers.length ? (
              <Callout intent="danger" title={i18n.t("workflowLineage.bulkDelete.blockedTitle")}>
                <ul>{blockers.map((item, index) => <li key={`${String(item.id ?? item.label ?? "blocker")}-${index}`}>{String(item.label ?? item.id ?? item.reason ?? "Dependency")}</li>)}</ul>
              </Callout>
            ) : null}
            {transitionTasks.length ? (
              <Callout intent="warning" title={i18n.t("workflowLineage.bulkDelete.transitionTitle")}>
                <ul>{transitionTasks.map((item, index) => <li key={`${String(item.id ?? item.label ?? "task")}-${index}`}>{String(item.label ?? item.id ?? item.reason ?? "Review dependency")}</li>)}</ul>
              </Callout>
            ) : null}
            {!blockers.length ? <Callout intent="primary">{i18n.t("workflowLineage.bulkDelete.proposalNotice")}</Callout> : null}
          </>
        ) : null}
      </DialogBody>
      <DialogFooter
        actions={<>
          <Button disabled={busy} onClick={onCancel}>{i18n.t("common.cancel")}</Button>
          <Button
            disabled={!preflight?.canCreateDraft || busy}
            icon="trash"
            intent="danger"
            loading={busy}
            onClick={onConfirm}
          >
            {i18n.t("workflowLineage.bulkDelete.createProposal")}
          </Button>
        </>}
      />
    </Dialog>
  );
}
