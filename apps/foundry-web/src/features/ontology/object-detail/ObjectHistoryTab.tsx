import { Button, Callout, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type { OntologyWorkingState } from "#shared/ontology";
import { EmptyState } from "../../../components/common";
import { useI18n } from "../../../i18n/context";
import type { ObjectType } from "../../../shared/types";
import { OntologyVersionRestoreConfirmation } from "../history/OntologyVersionRestoreConfirmation";
import { useOntologyVersionHistory } from "../history/useOntologyVersionHistory";
import { useOntologyVersionRestore } from "../history/useOntologyVersionRestore";
import { formatHistoryTimestamp } from "../overview/OntologyOverviewModel";
import {
  objectTypeHistoryVersions,
  objectTypeVersionCanRestore,
  objectTypeVersionNeedsBinding,
  objectTypeVersionResource
} from "./ObjectHistoryModel";
import { ObjectProposalGovernance } from "./ObjectProposalGovernance";
import "./ObjectHistoryTab.css";

export function ObjectHistoryTab({
  branchId,
  canEdit,
  objectType,
  projectId,
  workingStates,
  onRefreshDrafts,
  onOpenReviewDraft
}: {
  branchId: string;
  canEdit: boolean;
  objectType: ObjectType;
  projectId: string | null;
  workingStates: OntologyWorkingState[];
  onRefreshDrafts: () => Promise<void>;
  onOpenReviewDraft: (draftId: string) => void;
}) {
  const i18n = useI18n();
  const [expandedVersionIds, setExpandedVersionIds] = useState<string[]>([]);
  const resourceId = objectType.resourceId ?? objectType.projectBinding?.resourceId;
  const resourceType = objectType.resourceType ?? objectType.projectBinding?.resourceType;
  const binding = useMemo(() => ({ resourceId, resourceType }), [resourceId, resourceType]);
  const restore = useOntologyVersionRestore({ projectId, branchId, objectTypeId: objectType.id,
    objectResourceId: resourceId, objectResourceType: resourceType, canEdit, onRefreshDrafts, onOpenReviewDraft });
  const history = useOntologyVersionHistory({ projectId, kind: "object_type", resourceId: objectType.id });
  const objectVersions = useMemo(
    () => objectTypeHistoryVersions(history.response ?? null, objectType.id, binding),
    [objectType.id, history.response, binding]
  );
  useEffect(() => setExpandedVersionIds([]), [objectType.id, projectId, binding]);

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
        {history.error ? (
          <Callout intent="warning">
            <p>{history.error instanceof Error ? history.error.message : i18n.t("ontology.history.unavailable")}</p>
            {!history.response ? <Button small onClick={history.retry} text={i18n.t("app.errorBoundary.tryAgain")} /> : null}
          </Callout>
        ) : null}
        {history.loading ? <div className="object-history-tab__loading"><Spinner size={24} aria-label={i18n.t("common.loading")} /></div> : null}
        {objectVersions.length ? (
          <div className="object-history-tab__timeline">
            {objectVersions.map((version) => {
              const expanded = expandedVersionIds.includes(version.versionId);
              const resource = objectTypeVersionResource(version, objectType.id, binding);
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
                          <dd>
                            {resource?.label ?? resource?.id ?? objectType.name ?? objectType.id}
                            {resource?.deleted ? ` · ${i18n.t("reviewChanges.deleted")}` : null}
                          </dd>
                        </div>
                      </dl>
                      {canEdit && objectTypeVersionCanRestore(version, objectType.id, binding) ? (
                        <div className="object-history-event__actions">
                          <span>{i18n.t("ontology.history.restoreHint")}</span>
                          <Button
                            disabled={restore.busy}
                            icon="history"
                            small
                            text={i18n.t("ontology.history.restoreObjectType")}
                            onClick={() => restore.select({
                              objectTypeId: objectType.id,
                              versionId: version.versionId,
                              label: resource?.label ?? objectType.name ?? objectType.id,
                              resourceBinding: binding,
                              exactBindingRequired: Boolean(history.response?.supportsExactResourceBindingRestore)
                                || objectTypeVersionNeedsBinding(version, objectType.id)
                            })}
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
        {history.response && !objectVersions.length ? (
          <EmptyState title={i18n.t("ontology.history.emptyTitle")} description={i18n.t("ontology.history.emptyDescription")} />
        ) : null}
        {history.response?.nextCursor ? (
          <Button
            className="object-history-tab__load-more"
            icon="more"
            loading={history.loadingMore}
            onClick={() => void history.loadMore()}
            text={i18n.t("ontology.history.loadMore")}
          />
        ) : null}
      </div>
      <OntologyVersionRestoreConfirmation
        target={restore.target}
        branchId={branchId}
        busy={restore.busy}
        error={restore.error}
        onCancel={restore.cancel}
        onConfirm={() => void restore.confirm()}
      />
    </div>
  );
}
