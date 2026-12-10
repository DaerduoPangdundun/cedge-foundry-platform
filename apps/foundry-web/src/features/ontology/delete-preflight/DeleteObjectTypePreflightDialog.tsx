import { Button, Callout, Icon, Intent, Spinner, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { ObjectType, ObjectTypeDeletePolicyItem, ObjectTypeDeletePreflightResponse } from "../../../shared/types";
import { objectTypeName } from "../../../shared/foundry-model";
import {
  buildDeleteObjectTypePreflightSummary,
  iconForPolicyItem,
  policyItemLabel
} from "./DeleteObjectTypePreflightModel";
import "./DeleteObjectTypePreflightDialog.css";

type DeleteObjectTypePreflightDialogProps = {
  error: string | null;
  loading: boolean;
  objectType: ObjectType | null;
  open: boolean;
  preflight: ObjectTypeDeletePreflightResponse | null;
  saving: boolean;
  onClose: () => void;
  onCreateDraft: () => void;
  onOpenDependency: (item: ObjectTypeDeletePolicyItem) => void;
};

export function DeleteObjectTypePreflightDialog({
  error,
  loading,
  objectType,
  open,
  preflight,
  saving,
  onClose,
  onCreateDraft,
  onOpenDependency
}: DeleteObjectTypePreflightDialogProps) {
  const i18n = useI18n();
  if (!open || !objectType) return null;

  const summary = buildDeleteObjectTypePreflightSummary(preflight);
  const validationErrors = summary.blockers.length ? [] : preflight?.validation?.errors ?? [];

  return (
    <div className="delete-preflight-backdrop" role="presentation" onMouseDown={saving ? undefined : onClose}>
      <section className="delete-preflight-dialog" aria-label={i18n.t("deletePreflight.title")} aria-modal="true" role="dialog" onMouseDown={(event) => event.stopPropagation()}>
        <header className="delete-preflight-header">
          <span className="delete-preflight-header__icon">
            <Icon icon="trash" />
          </span>
          <div>
            <h2>{i18n.t("deletePreflight.title")}</h2>
            <p>{objectTypeName(objectType)}</p>
          </div>
          <Button aria-label={i18n.t("common.cancel")} disabled={saving} icon="cross" minimal onClick={onClose} />
        </header>

        <div className="delete-preflight-body">
          {error ? <Callout intent="danger" icon="error" role="alert">{error}</Callout> : null}
          {loading ? (
            <div className="delete-preflight-loading">
              <Spinner size={20} />
              <span>{i18n.t("status.loading")}</span>
            </div>
          ) : preflight ? (
            <>
              {validationErrors.length ? (
                <Callout intent="danger" icon="error" role="alert">
                  <ul>{validationErrors.map((message) => <li key={message}>{message}</li>)}</ul>
                </Callout>
              ) : null}
              <div className="delete-preflight-summary">
                <Metric icon="error" intent={summary.counts.blockers ? Intent.DANGER : Intent.SUCCESS} label={i18n.t("deletePreflight.blockers")} value={i18n.number(summary.counts.blockers)} />
                <Metric icon="warning-sign" intent={summary.counts.transitions ? Intent.WARNING : Intent.NONE} label={i18n.t("deletePreflight.transitions")} value={i18n.number(summary.counts.transitions)} />
                <Metric icon="database" label={i18n.t("deletePreflight.objects")} value={i18n.number(summary.counts.objects)} />
                <Metric icon="git-merge" label={i18n.t("deletePreflight.autoRemove")} value={i18n.number(summary.counts.autoRemove)} />
              </div>

              <PreflightSection
                emptyText={i18n.t("deletePreflight.noBlockers")}
                intent={Intent.DANGER}
                items={summary.blockers}
                title={i18n.t("deletePreflight.blockingDependencies")}
                onOpenDependency={onOpenDependency}
              />
              <PreflightSection
                emptyText={i18n.t("deletePreflight.noTransitions")}
                intent={Intent.WARNING}
                items={summary.transitionTasks}
                title={i18n.t("deletePreflight.transitionTasks")}
              />
              <section className="delete-preflight-section">
                <header>
                  <Icon icon="diagram-tree" />
                  <strong>{i18n.t("deletePreflight.ontologyImpact")}</strong>
                </header>
                <div className="delete-preflight-impact-grid">
                  <span><b>{i18n.number(summary.counts.dataSources)}</b><small>{i18n.t("ontology.datasources")}</small></span>
                  <span><b>{i18n.number(summary.counts.links)}</b><small>{i18n.t("managerNav.linkTypes")}</small></span>
                  <span><b>{i18n.number(summary.counts.queryPatterns)}</b><small>{i18n.t("reviewChanges.impactedQueryPatterns", { count: i18n.number(summary.counts.queryPatterns) })}</small></span>
                </div>
              </section>
            </>
          ) : null}
        </div>

        <footer className="delete-preflight-footer">
          <Button disabled={saving} onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <Button disabled={!summary.canCreateDraft || loading || saving} icon="git-merge" intent="danger" loading={saving} onClick={onCreateDraft}>
            {i18n.t("deletePreflight.createDraft")}
          </Button>
        </footer>
      </section>
    </div>
  );
}

function Metric({ icon, intent, label, value }: { icon: string; intent?: Intent; label: string; value: string }) {
  return (
    <span className="delete-preflight-metric">
      <Icon icon={icon as never} intent={intent} />
      <b>{value}</b>
      <small>{label}</small>
    </span>
  );
}

function PreflightSection({
  emptyText,
  intent,
  items,
  title,
  onOpenDependency
}: {
  emptyText: string;
  intent: Intent;
  items: ObjectTypeDeletePolicyItem[];
  title: string;
  onOpenDependency?: (item: ObjectTypeDeletePolicyItem) => void;
}) {
  return (
    <section className="delete-preflight-section">
      <header>
        <Icon icon={intent === Intent.DANGER ? "error" : "warning-sign"} intent={items.length ? intent : Intent.SUCCESS} />
        <strong>{title}</strong>
        <Tag minimal intent={items.length ? intent : Intent.SUCCESS}>{items.length}</Tag>
      </header>
      <div className="delete-preflight-list">
        {items.length ? items.map((item) => (
          <div className="delete-preflight-row" key={`${item.kind ?? "item"}:${item.id ?? item.label}`}>
            <Icon icon={iconForPolicyItem(item) as never} />
            <span>
              <b>{policyItemLabel(item)}</b>
              <small>{item.reason ?? item.action ?? item.id}</small>
            </span>
            {onOpenDependency ? (
              <Button minimal small icon="share" onClick={() => onOpenDependency(item)} />
            ) : null}
          </div>
        )) : (
          <div className="delete-preflight-row is-empty">
            <Icon icon="tick-circle" />
            <span>{emptyText}</span>
          </div>
        )}
      </div>
    </section>
  );
}
