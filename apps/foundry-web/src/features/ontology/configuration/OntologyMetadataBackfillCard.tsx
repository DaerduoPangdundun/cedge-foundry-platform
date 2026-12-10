import { Button, Callout, Card, HTMLTable, Tag } from "@blueprintjs/core";
import { useCallback, useEffect, useRef, useState } from "react";
import type { OntologyMetadataBackfillPreviewResponse } from "#shared/ontology";
import { useI18n } from "../../../i18n/context";
import { apiGet, apiPost } from "../../../shared/api";
import { localizedText } from "../../../shared/localized-text";
import { withProjectIdQuery } from "../../../shared/project-query";

export function OntologyMetadataBackfillCard({
  branchId,
  canEdit,
  projectId,
  onOpenReviewDraft,
  onRefresh
}: {
  branchId: string;
  canEdit: boolean;
  projectId: string | null;
  onOpenReviewDraft: (draftId: string) => void;
  onRefresh: () => void;
}) {
  const i18n = useI18n();
  const [preview, setPreview] = useState<OntologyMetadataBackfillPreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [staging, setStaging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previewRequest = useRef<AbortController | null>(null);
  const stageRequest = useRef<AbortController | null>(null);
  const path = withProjectIdQuery("/api/ontology/metadata-backfill", projectId, branchId === "main" ? undefined : branchId);
  const hasChanges = Boolean(preview?.objectPlans.length || preview?.linkPlans.length);
  const operationFailed = i18n.t("ontology.configuration.metadataBackfillOperationFailed");

  const loadPreview = useCallback(async () => {
    if (!projectId) return;
    previewRequest.current?.abort();
    const controller = new AbortController();
    previewRequest.current = controller;
    setLoading(true);
    setError(null);
    try {
      const result = await apiGet<OntologyMetadataBackfillPreviewResponse>(path, { signal: controller.signal });
      if (!controller.signal.aborted) setPreview(result);
    } catch (loadError) {
      if (controller.signal.aborted) return;
      setPreview(null);
      setError(loadError instanceof Error ? loadError.message : operationFailed);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [operationFailed, path, projectId]);

  useEffect(() => {
    void loadPreview();
    return () => previewRequest.current?.abort();
  }, [loadPreview]);

  useEffect(() => () => stageRequest.current?.abort(), []);

  async function stageBackfill() {
    if (!canEdit || !projectId || !preview?.publishable || !hasChanges || loading || stageRequest.current) return;
    const controller = new AbortController();
    stageRequest.current = controller;
    setStaging(true);
    setError(null);
    try {
      const result = await apiPost<{ draft: { draftId: string } }>(path, {
        objectTypeIds: preview.objectPlans.map((plan) => plan.objectType.id),
        linkTypeIds: preview.linkPlans.map((plan) => plan.link.id)
      }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      onOpenReviewDraft(result.draft.draftId);
      onRefresh();
      void loadPreview();
    } catch (stageError) {
      if (!controller.signal.aborted) setError(stageError instanceof Error ? stageError.message : operationFailed);
    } finally {
      stageRequest.current = null;
      if (!controller.signal.aborted) setStaging(false);
    }
  }

  return (
    <Card className="ontology-configuration-metadata-backfill" elevation={0}>
      <div className="ontology-configuration-state__heading">
        <div>
          <h3>{i18n.t("ontology.configuration.metadataBackfillTitle")}</h3>
          <p>{i18n.t("ontology.configuration.metadataBackfillDescription")}</p>
        </div>
        <Tag intent={preview?.publishable ? "success" : "warning"}>
          {loading
            ? i18n.t("status.loading")
            : preview
              ? i18n.t(preview.publishable
                ? "ontology.configuration.metadataBackfillReady"
                : "ontology.configuration.metadataBackfillBlocked")
              : i18n.t("ontology.configuration.metadataBackfillUnavailable")}
        </Tag>
      </div>
      {!projectId ? (
        <Callout intent="warning">
          {i18n.t("ontology.configuration.metadataBackfillProjectRequired")}
        </Callout>
      ) : preview ? (
        <>
          <div className="ontology-configuration-metadata-backfill__summary">
            <Tag minimal>{i18n.t("ontology.configuration.metadataBackfillObjects", {
              count: i18n.number(preview.summary.changedObjectTypes)
            })}</Tag>
            <Tag minimal>{i18n.t("ontology.configuration.metadataBackfillLinks", {
              count: i18n.number(preview.summary.changedLinks)
            })}</Tag>
            <Tag intent={preview.issues.length ? "warning" : "success"} minimal>
              {i18n.t("ontology.configuration.metadataBackfillIssues", { count: i18n.number(preview.issues.length) })}
            </Tag>
          </div>
          {preview.issues.length ? (
            <Callout intent="warning">
              <ul className="ontology-configuration-diagnostics">
                {preview.issues.slice(0, 5).map((issue, index) => (
                  <li key={`${issue.linkId}-${issue.field}-${index}`}><span>{issue.detail}</span></li>
                ))}
              </ul>
              {preview.issues.length > 5 ? (
                <small>{i18n.t("ontology.configuration.metadataBackfillMoreIssues", {
                  count: i18n.number(preview.issues.length - 5)
                })}</small>
              ) : null}
            </Callout>
          ) : null}
          {hasChanges ? (
            <HTMLTable className="ontology-configuration-metadata-backfill__table" compact>
              <thead>
                <tr>
                  <th>{i18n.t("ontology.configuration.metadataBackfillResource")}</th>
                  <th>{i18n.t("ontology.configuration.metadataBackfillChanges")}</th>
                </tr>
              </thead>
              <tbody>
                {preview.objectPlans.slice(0, 5).map((plan) => (
                  <tr key={`object-${plan.objectType.id}`}>
                    <td>{localizedText(plan.objectType.label, i18n.locale) ?? plan.objectType.id}</td>
                    <td>{plan.changedFields.join(", ")}</td>
                  </tr>
                ))}
                {preview.linkPlans.slice(0, 5).map((plan) => (
                  <tr key={`link-${plan.link.id}`}>
                    <td>{localizedText(plan.link.label, i18n.locale) ?? plan.link.id}</td>
                    <td>{plan.changedFields.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          ) : (
            <Callout intent="success">
              {i18n.t("ontology.configuration.metadataBackfillNoChanges")}
            </Callout>
          )}
        </>
      ) : null}
      {error ? <Callout intent="danger">{error}</Callout> : null}
      {projectId ? (
        <div className="row-actions">
          {preview && canEdit ? (
            <Button
              disabled={staging || loading || !preview.publishable || !hasChanges}
              icon="changes"
              loading={staging}
              text={i18n.t("ontology.configuration.metadataBackfillCreateDraft")}
              onClick={() => void stageBackfill()}
            />
          ) : null}
          <Button
            disabled={staging || loading}
            icon="refresh"
            minimal
            text={i18n.t("ontology.configuration.metadataBackfillRefresh")}
            onClick={() => void loadPreview()}
          />
        </div>
      ) : null}
    </Card>
  );
}
