import { Button, Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { apiGet } from "../../../shared/api";
import type {
  OntologyWorkingState,
  OntologyWorkingStateHistoryEvent,
  OntologyWorkingStateHistoryResponse,
  OntologyWorkingStatesResponse
} from "#shared/ontology";
import { useOntologyVersionHistory } from "../history/useOntologyVersionHistory";
import { formatHistoryTimestamp } from "../overview/OntologyOverviewModel";
import {
  buildLinkTypeGovernanceModel,
  type LinkTypeGovernanceModel
} from "./LinkTypeGovernanceModel";

type WorkingStateLoad = {
  key: string;
  data?: { publishedStates: OntologyWorkingState[]; publishedHistory?: OntologyWorkingStateHistoryEvent[] };
  error?: string;
};

export function LinkTypeGovernancePanel({
  linkTypeId,
  projectId,
  refreshKey,
  workingStates,
  onOpenReviewDraft
}: {
  linkTypeId: string;
  projectId: string | null;
  refreshKey?: string;
  workingStates: OntologyWorkingState[];
  onOpenReviewDraft?: (draftId: string) => void;
}) {
  const i18n = useI18n();
  const history = useOntologyVersionHistory({ projectId, kind: "link_type", resourceId: linkTypeId, refreshKey });
  const [workingStateLoad, setWorkingStateLoad] = useState<WorkingStateLoad>();
  const [attempt, setAttempt] = useState(0);
  const workingStateKey = JSON.stringify([projectId, linkTypeId, refreshKey, attempt]);
  const workingState = workingStateLoad?.key === workingStateKey ? workingStateLoad : undefined;
  const model = workingState?.data
    ? buildLinkTypeGovernanceModel({
        linkTypeId,
        workingStates: [...workingStates.filter(state => state.phase !== "published"), ...workingState.data.publishedStates],
        publishedHistory: workingState.data.publishedHistory,
        versions: history.response
      })
    : undefined;

  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    const projectQuery = `projectId=${encodeURIComponent(projectId)}`;
    void apiGet<OntologyWorkingStatesResponse>(
      `/api/ontology/working-states?${projectQuery}&limit=500`, { signal: controller.signal }
    ).then(async (states) => {
      const publishedStates = states.workingStates.filter(state => state.phase === "published");
      const initial = buildLinkTypeGovernanceModel({
        linkTypeId,
        workingStates: publishedStates
      });
      const publishedHistory = initial.published
        ? await apiGet<OntologyWorkingStateHistoryResponse>(
            `/api/ontology/working-states/${encodeURIComponent(initial.published.workingStateId)}/history?${projectQuery}&limit=200`,
            { signal: controller.signal }
          )
        : null;
      if (controller.signal.aborted) return;
      setWorkingStateLoad({ key: workingStateKey, data: {
        publishedStates,
        publishedHistory: publishedHistory?.events
      } });
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return;
      setWorkingStateLoad({ key: workingStateKey, error: reason instanceof Error ? reason.message : String(reason) });
    });
    return () => controller.abort();
  }, [linkTypeId, projectId, workingStateKey]);

  return (
    <section className="link-governance-card">
      <header>
        <span><Icon icon="endorsed" /><strong>{i18n.t("ontology.linkGovernance.title")}</strong></span>
        {model?.pending ? <Tag minimal>{i18n.status(model.pending.phase)}</Tag> : null}
      </header>
      {!projectId ? (
        <Callout intent="warning">{i18n.t("ontology.linkGovernance.projectRequired")}</Callout>
      ) : (
        <>
          {!workingState ? <div className="link-governance-loading"><Spinner size={18} />{i18n.t("ontology.linkGovernance.loading")}</div> : null}
          {workingState?.error ? (
            <Callout intent="danger" title={i18n.t("ontology.linkGovernance.unavailable")}>
              <p>{workingState.error}</p>
              <Button small onClick={() => setAttempt((previous) => previous + 1)} text={i18n.t("app.errorBoundary.tryAgain")} />
            </Callout>
          ) : null}
          {model ? (
            <div className="link-governance-sections">
              <GovernanceWorkingState model={model} onOpenReviewDraft={onOpenReviewDraft} />
              {history.response ? <PublicationEvidence model={model} /> : null}
            </div>
          ) : null}
          <section className="link-governance-section" aria-label={i18n.t("ontology.history.publishedVersions")}>
            <strong>{i18n.t("ontology.history.publishedVersions")}</strong>
            {history.error ? (
              <Callout intent="warning">
                <p>{history.error instanceof Error ? history.error.message : i18n.t("ontology.history.unavailable")}</p>
                {!history.response ? <Button small onClick={history.retry} text={i18n.t("app.errorBoundary.tryAgain")} /> : null}
              </Callout>
            ) : null}
            {history.loading ? <Spinner size={18} aria-label={i18n.t("common.loading")} /> : null}
            {history.response?.versions.length ? (
              <ul className="link-governance-versions">
                {history.response.versions.map((version) => {
                  const change = version.affectedResources.find(({ kind, id }) => kind === "link_type" && id === linkTypeId);
                  return (
                    <li key={version.versionId}>
                      <span>
                        <code>{version.versionId}</code>
                        <small>{formatHistoryTimestamp(version.publishedAt, i18n)} · {version.publishedBy}</small>
                      </span>
                      {change?.deleted ? <Tag minimal icon="trash">{i18n.t("reviewChanges.deleted")}</Tag> : null}
                      <Tag minimal intent={version.state === "active" ? "success" : "none"}>
                        {i18n.t(`ontology.history.state.${version.state}`)}
                      </Tag>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {history.response && !history.response.versions.length ? <p>{i18n.t("ontology.history.emptyDescription")}</p> : null}
            {history.response?.nextCursor ? (
              <Button
                className="link-governance-load-more"
                icon="more"
                loading={history.loadingMore}
                onClick={() => void history.loadMore()}
                text={i18n.t("ontology.history.loadMore")}
              />
            ) : null}
          </section>
        </>
      )}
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
