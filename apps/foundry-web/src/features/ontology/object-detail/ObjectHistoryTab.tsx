import { Alert, Button, Callout, Intent, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type { OntologyVersionsResponse, OntologyWorkingState } from "#shared/ontology";
import { EmptyState } from "../../../components/common";
import { useI18n } from "../../../i18n/context";
import { apiGet, apiPost } from "../../../shared/api";
import type { FoundryConfigDraftResponse, ObjectType } from "../../../shared/types";
import { formatHistoryTimestamp } from "../overview/OntologyOverviewModel";
import {
  objectTypeHistoryVersions,
  objectTypeVersionCanRestore,
  objectTypeVersionResource
} from "./ObjectHistoryModel";
import { ObjectProposalGovernance } from "./ObjectProposalGovernance";
import "./ObjectHistoryTab.css";

export function ObjectHistoryTab({
  canEdit,
  objectType,
  projectId,
  workingStates,
  onOpenReviewDraft
}: {
  canEdit: boolean;
  objectType: ObjectType;
  projectId: string | null;
  workingStates: OntologyWorkingState[];
  onOpenReviewDraft: (draftId: string) => void;
}) {
  const i18n = useI18n();
  const [versions, setVersions] = useState<OntologyVersionsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedVersionIds, setExpandedVersionIds] = useState<string[]>([]);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<OntologyVersionsResponse["versions"][number] | null>(null);
  const objectVersions = useMemo(
    () => objectTypeHistoryVersions(versions, objectType.id),
    [objectType.id, versions]
  );

  useEffect(() => {
    let cancelled = false;
    setVersions(null);
    setError(null);
    setExpandedVersionIds([]);
    if (!projectId) return;
    setLoading(true);
    void apiGet<OntologyVersionsResponse>(
      `/api/ontology/versions?projectId=${encodeURIComponent(projectId)}&limit=100`
    ).then((response) => {
      if (!cancelled) setVersions(response);
    }).catch((loadError: unknown) => {
      if (!cancelled) setError(loadError instanceof Error ? loadError.message : i18n.t("ontology.history.unavailable"));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [objectType.id, projectId]);

  async function restoreVersion() {
    if (!canEdit || !projectId || !restoreTarget) return;
    setRestoreBusy(true);
    setError(null);
    try {
      const result = await apiPost<{ draft: FoundryConfigDraftResponse["draft"] }>(
        `/api/ontology/history/restore-object-type?projectId=${encodeURIComponent(projectId)}`,
        { projectId, objectTypeId: objectType.id, at: restoreTarget.publishedAt }
      );
      setRestoreTarget(null);
      onOpenReviewDraft(result.draft.draftId);
    } catch (restoreError) {
      setError(restoreError instanceof Error ? restoreError.message : i18n.t("ontology.history.restoreFailed"));
    } finally {
      setRestoreBusy(false);
    }
  }

  if (!projectId) {
    return <div className="object-history-tab"><Callout intent="warning">{i18n.t("ontology.history.unavailable")}</Callout></div>;
  }

  return (
    <div className="object-history-tab">
      <div className="object-history-tab__content">
        <ObjectProposalGovernance
          i18n={i18n}
          objectTypeId={objectType.id}
          projectId={projectId}
          workingStates={workingStates}
          onOpenReviewDraft={onOpenReviewDraft}
        />
        <header className="object-history-tab__header">
          <span>
            <h3>{i18n.t("ontology.history.publishedVersions")}</h3>
            <p>{i18n.t("ontology.history.subtitle")}</p>
          </span>
          <Tag minimal>{objectVersions.length}</Tag>
        </header>
        {error ? <Callout intent="warning">{error}</Callout> : null}
        {loading ? <div className="object-history-tab__loading"><Spinner size={24} /></div> : null}
        {!loading && objectVersions.length ? (
          <div className="object-history-tab__timeline">
            {objectVersions.map((version) => {
              const expanded = expandedVersionIds.includes(version.versionId);
              const resource = objectTypeVersionResource(version, objectType.id);
              return (
                <article className={`object-history-event${expanded ? " object-history-event--expanded" : ""}`} key={version.versionId}>
                  <div className="object-history-event__summary">
                    <Button
                      aria-expanded={expanded}
                      aria-label={i18n.t(expanded ? "ontology.history.collapse" : "ontology.history.expand")}
                      className="object-history-event__toggle"
                      icon={expanded ? "chevron-down" : "chevron-right"}
                      minimal
                      small
                      onClick={() => setExpandedVersionIds((current) => expanded
                        ? current.filter((id) => id !== version.versionId)
                        : [...current, version.versionId])}
                    />
                    <div className="object-history-event__identity">
                      <strong>{formatHistoryTimestamp(version.publishedAt, i18n)}</strong>
                      <span>
                        <code>{version.publishedBy}</code>
                        <span aria-hidden="true"> · </span>
                        <code>{version.versionId}</code>
                      </span>
                    </div>
                    <Tag intent={version.state === "active" ? "success" : "none"} minimal>
                      {i18n.t(`ontology.history.state.${version.state}`)}
                    </Tag>
                  </div>
                  {expanded ? (
                    <div className="object-history-event__details">
                      <dl>
                        <div>
                          <dt>{i18n.t("ontology.history.version")}</dt>
                          <dd><code>{version.versionId}</code></dd>
                        </div>
                        <div>
                          <dt>{i18n.t("ontology.history.contentHash")}</dt>
                          <dd><code>{version.contentHash}</code></dd>
                        </div>
                        <div>
                          <dt>{i18n.t("ontology.history.actor")}</dt>
                          <dd>{version.publishedBy}</dd>
                        </div>
                        <div>
                          <dt>{i18n.t("ontology.history.changedResources")}</dt>
                          <dd>{resource?.label ?? resource?.id ?? objectType.name ?? objectType.id}</dd>
                        </div>
                      </dl>
                      {canEdit && objectTypeVersionCanRestore(version) ? (
                        <div className="object-history-event__actions">
                          <span>{i18n.t("ontology.history.restoreHint")}</span>
                          <Button
                            disabled={restoreBusy}
                            icon="history"
                            small
                            text={i18n.t("ontology.history.restoreObjectType")}
                            onClick={() => setRestoreTarget(version)}
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        ) : null}
        {!loading && versions !== null && !objectVersions.length ? (
          <EmptyState title={i18n.t("ontology.history.emptyTitle")} description={i18n.t("ontology.history.emptyDescription")} />
        ) : null}
      </div>
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("ontology.history.restoreObjectType")}
        icon="history"
        intent={Intent.WARNING}
        isOpen={canEdit && restoreTarget !== null}
        loading={restoreBusy}
        onCancel={() => { if (!restoreBusy) setRestoreTarget(null); }}
        onConfirm={() => void restoreVersion()}
      >
        <strong>{i18n.t("ontology.history.restoreConfirmTitle")}</strong>
        <p>{i18n.t("ontology.history.restoreDescription", { name: objectType.name ?? objectType.id })}</p>
      </Alert>
    </div>
  );
}
