import { Button, Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { apiGet } from "../../../shared/api";
import type {
  OntologyVersionsResponse,
  OntologyWorkingStateHistoryResponse,
  OntologyWorkingStatesResponse
} from "#shared/ontology";
import {
  buildLinkTypeGovernanceModel,
  type LinkTypeGovernanceModel
} from "./LinkTypeGovernanceModel";

export function LinkTypeGovernancePanel({
  linkTypeId,
  projectId,
  refreshKey,
  onOpenReviewDraft
}: {
  linkTypeId: string;
  projectId: string | null;
  refreshKey?: string;
  onOpenReviewDraft?: (draftId: string) => void;
}) {
  const i18n = useI18n();
  const [model, setModel] = useState<LinkTypeGovernanceModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(projectId));

  useEffect(() => {
    if (!projectId) {
      setModel(null);
      setError(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    const projectQuery = `projectId=${encodeURIComponent(projectId)}`;
    setLoading(true);
    setError(null);
    void Promise.all([
      apiGet<OntologyWorkingStatesResponse>(
        `/api/ontology/working-states?${projectQuery}&limit=500`,
        { signal: controller.signal }
      ),
      apiGet<OntologyVersionsResponse>(
        `/api/ontology/versions?${projectQuery}&limit=100`,
        { signal: controller.signal }
      )
    ]).then(async ([states, versions]) => {
      const initial = buildLinkTypeGovernanceModel({
        linkTypeId,
        workingStates: states.workingStates,
        versions
      });
      const publishedHistory = initial.published
        ? await apiGet<OntologyWorkingStateHistoryResponse>(
            `/api/ontology/working-states/${encodeURIComponent(initial.published.workingStateId)}/history?${projectQuery}&limit=200`,
            { signal: controller.signal }
          )
        : null;
      if (controller.signal.aborted) return;
      setModel(buildLinkTypeGovernanceModel({
        linkTypeId,
        workingStates: states.workingStates,
        versions,
        ...(publishedHistory ? { publishedHistory: publishedHistory.events } : {})
      }));
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return;
      setModel(null);
      setError(reason instanceof Error ? reason.message : String(reason));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [linkTypeId, projectId, refreshKey]);

  return (
    <section className="link-governance-card">
      <header>
        <span><Icon icon="endorsed" /><strong>{i18n.t("ontology.linkGovernance.title")}</strong></span>
        {model?.pending ? <Tag minimal>{i18n.status(model.pending.phase)}</Tag> : null}
      </header>
      {!projectId ? (
        <Callout intent="warning">{i18n.t("ontology.linkGovernance.projectRequired")}</Callout>
      ) : loading ? (
        <div className="link-governance-loading"><Spinner size={18} />{i18n.t("ontology.linkGovernance.loading")}</div>
      ) : error ? (
        <Callout intent="danger" title={i18n.t("ontology.linkGovernance.unavailable")}>{error}</Callout>
      ) : model ? (
        <div className="link-governance-sections">
          <GovernanceWorkingState
            model={model}
            onOpenReviewDraft={onOpenReviewDraft}
          />
          <PublicationEvidence model={model} />
        </div>
      ) : null}
    </section>
  );
}

function GovernanceWorkingState({
  model,
  onOpenReviewDraft
}: {
  model: LinkTypeGovernanceModel;
  onOpenReviewDraft?: (draftId: string) => void;
}) {
  const i18n = useI18n();
  const pending = model.pending;
  if (!pending) {
    return (
      <div className="link-governance-section">
        <strong>{i18n.t("ontology.linkGovernance.approvalTitle")}</strong>
        <p>{i18n.t("ontology.linkGovernance.noPendingDraft")}</p>
      </div>
    );
  }
  const approval = model.approval!;
  return (
    <div className="link-governance-section">
      <div className="link-governance-section__heading">
        <strong>{i18n.t("ontology.linkGovernance.approvalTitle")}</strong>
        <Tag minimal intent={approval.rejected ? "danger" : approval.mergeReady ? "success" : "warning"}>
          {i18n.t(`ontology.linkGovernance.approval.${approval.state}` as never)}
        </Tag>
      </div>
      <dl>
        <div><dt>{i18n.t("table.status")}</dt><dd>{i18n.status(pending.phase)}</dd></div>
        <div><dt>{i18n.t("ontology.linkGovernance.approvals")}</dt><dd>{approval.approved} / {approval.required}</dd></div>
        <div><dt>{i18n.t("ontology.linkGovernance.mergeChecks")}</dt><dd>{i18n.t(approval.mergeReady ? "ontology.linkGovernance.ready" : "ontology.linkGovernance.blocked")}</dd></div>
        <div><dt>{i18n.t("ontology.linkGovernance.revision")}</dt><dd>{pending.revision}</dd></div>
      </dl>
      {onOpenReviewDraft ? (
        <Button
          icon="changes"
          onClick={() => onOpenReviewDraft(pending.workingStateId)}
          text={i18n.t("ontology.linkGovernance.openReview")}
        />
      ) : null}
    </div>
  );
}

function PublicationEvidence({ model }: { model: LinkTypeGovernanceModel }) {
  const i18n = useI18n();
  const evidence = model.publication;
  const published = model.published;
  return (
    <div className="link-governance-section">
      <div className="link-governance-section__heading">
        <strong>{i18n.t("ontology.linkGovernance.publicationTitle")}</strong>
        <Tag
          minimal
          intent={evidence.state === "verified" ? "success" : evidence.state === "incomplete" ? "danger" : "none"}
        >
          {i18n.t(`ontology.linkGovernance.publication.${evidence.state}` as never)}
        </Tag>
      </div>
      {evidence.state === "unavailable" ? (
        <p>{i18n.t("ontology.linkGovernance.noPublication")}</p>
      ) : (
        <>
          <dl>
            <div><dt>{i18n.t("ontology.linkGovernance.version")}</dt><dd><code>{evidence.version?.versionId ?? "—"}</code></dd></div>
            <div><dt>{i18n.t("ontology.linkGovernance.activeVersion")}</dt><dd>{i18n.t(evidence.active ? "bool.yes" : "bool.no")}</dd></div>
            <div><dt>{i18n.t("ontology.linkGovernance.publishedBy")}</dt><dd>{published?.publishedBy ?? "—"}</dd></div>
            <div><dt>{i18n.t("ontology.linkGovernance.contentHash")}</dt><dd><code>{evidence.version?.contentHash ?? "—"}</code></dd></div>
          </dl>
          {evidence.issues.length ? (
            <Callout intent="danger">
              {i18n.t("ontology.linkGovernance.evidenceIssues", { count: evidence.issues.length })}
              <ul>{evidence.issues.map((issue) => <li key={issue}><code>{issue}</code></li>)}</ul>
            </Callout>
          ) : (
            <p className="link-governance-verified"><Icon icon="tick-circle" />{i18n.t("ontology.linkGovernance.verifiedDescription")}</p>
          )}
        </>
      )}
    </div>
  );
}
