import { Button, Callout, Dialog, DialogBody, DialogFooter, Icon, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type {
  FoundryConfigDraftRecord,
  FoundryConfigDraftResponse,
  FoundryConfigOntologyResourcesDeletePreflightResponse
} from "#shared/foundry-config";
import { useI18n } from "../../../i18n/context";
import { ApiError, apiPost } from "../../../shared/api";
import "./ActionTypeDeleteDialog.css";

export function ActionTypeDeleteDialog({
  actionTypeId,
  displayName,
  isOpen,
  projectId,
  onClose,
  onCreated
}: {
  actionTypeId: string;
  displayName: string;
  isOpen: boolean;
  projectId: string | null;
  onClose: () => void;
  onCreated: (draft: FoundryConfigDraftRecord) => void | Promise<void>;
}) {
  const i18n = useI18n();
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preflight, setPreflight] = useState<FoundryConfigOntologyResourcesDeletePreflightResponse | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setPreflight(null);
    setError(null);
    if (!projectId) {
      setError(i18n.t("actionDetail.delete.unavailable"));
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    void apiPost<FoundryConfigOntologyResourcesDeletePreflightResponse>(
      "/api/foundry-config/drafts/ontology-resources/delete/preflight",
      {
        projectId,
        objectTypeIds: [],
        actionTypeIds: [actionTypeId],
        linkTypeIds: []
      },
      { signal: controller.signal }
    ).then(setPreflight).catch((preflightError: unknown) => {
      if (controller.signal.aborted) return;
      setError(preflightError instanceof ApiError
        ? preflightError.message
        : i18n.t("actionDetail.delete.preflightFailed"));
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => controller.abort();
  }, [actionTypeId, isOpen, projectId]);

  const policy = preflight?.deletionImpact.deletionPolicy;
  const blockers = policy?.blockingDependencies ?? [];
  const transitionTasks = policy?.transitionTasks ?? [];
  const validationErrors = preflight?.validation.errors ?? [];

  async function createProposal() {
    if (!projectId || !preflight?.canCreateDraft) return;
    setBusy(true);
    setCreating(true);
    setError(null);
    try {
      const response = await apiPost<FoundryConfigDraftResponse>(
        "/api/foundry-config/drafts/ontology-resources/delete",
        {
          projectId,
          objectTypeIds: [],
          actionTypeIds: [actionTypeId],
          linkTypeIds: [],
          title: i18n.t("actionDetail.delete.proposalTitle", { name: displayName }),
          notes: [i18n.t("actionDetail.delete.proposalNote")]
        }
      );
      await onCreated(response.draft);
    } catch (proposalError) {
      setError(proposalError instanceof ApiError
        ? proposalError.message
        : i18n.t("actionDetail.delete.createFailed"));
    } finally {
      setCreating(false);
      setBusy(false);
    }
  }

  return (
    <Dialog
      className="action-type-delete-dialog"
      isCloseButtonShown={!creating}
      isOpen={isOpen}
      onClose={() => !creating && onClose()}
      title={i18n.t("actionDetail.delete.title")}
    >
      <DialogBody>
        <p className="action-type-delete-dialog__intro">
          {i18n.t("actionDetail.delete.intro", { name: displayName })}
        </p>
        {error ? (
          <Callout intent="danger" title={i18n.t("actionDetail.delete.preflightFailed")}>{error}</Callout>
        ) : null}
        {!preflight && !error ? (
          <div className="action-type-delete-dialog__loading">
            <Icon icon="refresh" />
            <span>{i18n.t("actionDetail.delete.loading")}</span>
          </div>
        ) : null}
        {preflight ? (
          <>
            <section className="action-type-delete-dialog__summary" aria-label={i18n.t("actionDetail.delete.impact")}>
              <span><strong>{i18n.number(preflight.deletionImpact.objectTypeCount)}</strong><small>{i18n.t("actionDetail.delete.objects")}</small></span>
              <span><strong>{i18n.number(preflight.deletionImpact.actionTypeCount)}</strong><small>{i18n.t("actionDetail.delete.actions")}</small></span>
              <span><strong>{i18n.number(preflight.deletionImpact.linkTypeCount)}</strong><small>{i18n.t("actionDetail.delete.links")}</small></span>
              <span><strong>{i18n.number(preflight.deletionImpact.queryPatternCount)}</strong><small>{i18n.t("actionDetail.delete.queries")}</small></span>
              <span><strong>{i18n.number(blockers.length)}</strong><small>{i18n.t("actionDetail.delete.blockers")}</small></span>
            </section>
            <section className="action-type-delete-dialog__resources">
              <header>
                <strong>{i18n.t("actionDetail.delete.resources")}</strong>
                <Tag minimal>{i18n.number(preflight.deletionImpact.resourceCount)}</Tag>
              </header>
              <article>
                <Icon icon="form" />
                <span><strong>{displayName}</strong><code>{actionTypeId}</code></span>
              </article>
            </section>
            {blockers.length || validationErrors.length ? (
              <Callout intent="danger" title={i18n.t("actionDetail.delete.blockedTitle")}>
                <ul>
                  {blockers.map((item, index) => (
                    <li key={`${String(item.id ?? item.label ?? "blocker")}-${index}`}>{policyItemLabel(item)}</li>
                  ))}
                  {validationErrors.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}
                </ul>
              </Callout>
            ) : null}
            {transitionTasks.length ? (
              <Callout intent="warning" title={i18n.t("actionDetail.delete.transitionTitle")}>
                <ul>{transitionTasks.map((item, index) => (
                  <li key={`${String(item.id ?? item.label ?? "task")}-${index}`}>{policyItemLabel(item)}</li>
                ))}</ul>
              </Callout>
            ) : null}
            {!blockers.length && !validationErrors.length ? (
              <Callout intent="primary">{i18n.t("actionDetail.delete.proposalNotice")}</Callout>
            ) : null}
          </>
        ) : null}
      </DialogBody>
      <DialogFooter actions={(
        <>
          <Button disabled={creating} onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <Button
            disabled={!preflight?.canCreateDraft || busy}
            icon="trash"
            intent="danger"
            loading={creating}
            onClick={() => void createProposal()}
          >
            {i18n.t("actionDetail.delete.createProposal")}
          </Button>
        </>
      )} />
    </Dialog>
  );
}

function policyItemLabel(item: { id?: string; label?: unknown; reason?: string }): string {
  if (typeof item.label === "string" && item.label.trim()) return item.label;
  if (item.reason?.trim()) return item.reason;
  if (item.id?.trim()) return item.id;
  return "Dependency";
}
