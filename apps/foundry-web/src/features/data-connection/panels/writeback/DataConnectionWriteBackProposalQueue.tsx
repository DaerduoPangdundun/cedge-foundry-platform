import { Button, Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import type {
  DataConnectionConnectorWriteBackResult,
  DataConnectionWriteBackProposalFieldReconciliation,
  DataConnectionWriteBackProposalQueueSummary,
  DataConnectionWriteBackProposalRecord
} from "#shared/data-connection";
import type { I18nApi, MessageKey } from "../../../../i18n";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";

export type WriteBackProposalDecisionInput = {
  changeTicket?: string;
  reason?: string;
};

export type WriteBackProposalReconcileInput = {
  fieldResolutions?: DataConnectionWriteBackProposalFieldReconciliation[];
  reason?: string;
};

export function DataConnectionWriteBackProposalQueue({
  i18n,
  loading,
  onApprove,
  onDrain,
  onDrainWorker,
  onExecute,
  onReconcile,
  onRefresh,
  onReject,
  pendingIds,
  proposals,
  summary
}: {
  i18n: I18nApi;
  loading: boolean;
  onApprove: (proposalId: string, input?: WriteBackProposalDecisionInput) => void;
  onDrain: () => void;
  onDrainWorker?: () => void;
  onExecute: (proposalId: string) => void;
  onReconcile: (proposalId: string, input?: WriteBackProposalReconcileInput) => void;
  onRefresh: () => void;
  onReject: (proposalId: string, input?: WriteBackProposalDecisionInput) => void;
  pendingIds: Set<string>;
  proposals: DataConnectionWriteBackProposalRecord[];
  summary?: DataConnectionWriteBackProposalQueueSummary;
}) {
  const [decisionInputs, setDecisionInputs] = useState<Record<string, WriteBackProposalDecisionInput>>({});
  const [fieldEdits, setFieldEdits] = useState<Record<string, Record<string, string>>>({});
  const [filter, setFilter] = useState<WriteBackProposalFilter>("all");
  const [view, setView] = useState<WriteBackProposalView>("queue");
  const proposalMetrics = proposalQueueMetrics(proposals);
  const outboxSummary = summary ?? proposalSummaryFromMetrics(proposalMetrics);
  const filteredProposals = proposals.filter((proposal) => proposalMatchesFilter(proposal, filter));
  const auditExportHref = writeBackProposalAuditDownloadHref(proposals, outboxSummary);
  function updateDecisionInput(proposalId: string, patch: WriteBackProposalDecisionInput) {
    setDecisionInputs((current) => ({
      ...current,
      [proposalId]: {
        ...(current[proposalId] ?? {}),
        ...patch
      }
    }));
  }
  function updateFieldEdit(proposalId: string, fieldKey: string, value: string) {
    setFieldEdits((current) => ({
      ...current,
      [proposalId]: {
        ...(current[proposalId] ?? {}),
        [fieldKey]: value
      }
    }));
  }
  const hasProposalActivity = proposals.length > 0 || outboxSummary.total > 0;
  if (!hasProposalActivity) {
    return (
      <aside
        aria-busy={loading || undefined}
        aria-label={i18n.t("dataConnection.writebackProposals")}
        className={`dc-writeback-proposal-queue empty${loading ? " loading" : ""}`}
      >
        <div className="dc-writeback-proposal-heading">
          <Icon icon="changes" />
          <strong>{i18n.t("dataConnection.writebackProposals")}</strong>
          <Button disabled={loading} icon="refresh" minimal onClick={onRefresh} small title={i18n.t("common.refresh")} />
        </div>
        <div className="dc-writeback-proposal-empty" role={loading ? "status" : undefined}>
          <Icon icon={loading ? "time" : "inbox"} />
          <span className="dc-writeback-proposal-empty-copy">
            <strong>
              {loading
                ? i18n.t("dataConnection.writebackLoadingProposals")
                : i18n.t("dataConnection.writebackNoProposals")}
            </strong>
            {!loading ? <small>{i18n.t("dataConnection.writebackEmptyHint")}</small> : null}
          </span>
        </div>
      </aside>
    );
  }
  return (
    <aside className="dc-writeback-proposal-queue" aria-label={i18n.t("dataConnection.writebackProposals")}>
      <div className="dc-writeback-proposal-heading">
        <Icon icon="changes" />
        <strong>{i18n.t("dataConnection.writebackProposals")}</strong>
        <Tag minimal>{proposals.length}</Tag>
        <Button disabled={loading} icon="refresh" minimal onClick={onRefresh} small title={i18n.t("common.refresh")} />
        <a
          aria-disabled={proposals.length === 0}
          className="dc-writeback-proposal-export"
          download="data-connection-writeback-proposals-audit.json"
          href={auditExportHref}
        >
          {i18n.t("dataConnection.writebackExportAudit")}
        </a>
        <Button
          aria-label={i18n.t("dataConnection.writebackDrain")}
          disabled={loading || proposalMetrics.runnable === 0}
          icon="play"
          intent="primary"
          onClick={onDrain}
          small
          text={i18n.t("dataConnection.writebackDrain")}
        />
        <Button
          aria-label={i18n.t("dataConnection.writebackDrainProjectionWorker")}
          disabled={loading || proposalMetrics.runnable === 0 || !onDrainWorker}
          icon="flows"
          minimal
          onClick={onDrainWorker}
          small
          title={i18n.t("dataConnection.writebackDrainProjectionWorker")}
        />
      </div>
      <div className="dc-writeback-proposal-view-tabs" aria-label={i18n.t("dataConnection.writebackProposalQueueViews")}>
        {proposalViewOptions().map((option) => (
          <Button
            active={view === option.view}
            key={option.view}
            minimal
            onClick={() => setView(option.view)}
            small
            text={i18n.t(option.labelKey)}
          />
        ))}
      </div>
      {view === "analytics" ? (
        <div className="dc-writeback-proposal-analytics" aria-label={i18n.t("dataConnection.writebackProposalAnalytics")}>
          <strong className="dc-writeback-proposal-analytics-title">
            {i18n.t("dataConnection.writebackProposalAnalytics")}
          </strong>
          <div className="dc-writeback-proposal-analytics-grid">
            {proposalAnalyticsCards(outboxSummary, i18n).map((card) => (
              <div key={card.labelKey}>
                <span>{i18n.t(card.labelKey)}</span>
                <strong>{card.value}</strong>
                <small>{card.detail}</small>
              </div>
            ))}
          </div>
          <div className="dc-writeback-proposal-analytics-section">
            <strong>{i18n.t("dataConnection.writebackOutboxTiming")}</strong>
            {proposalTimingRows(outboxSummary, i18n).map((row) => (
              <small key={row.labelKey}>
                <span>{i18n.t(row.labelKey)}</span>
                <b>{row.value}</b>
              </small>
            ))}
          </div>
          <div className="dc-writeback-proposal-analytics-section">
            <strong>{i18n.t("dataConnection.writebackSevenDayActivity")}</strong>
            {outboxSummary.activity?.length ? outboxSummary.activity.map((bucket) => (
              <small key={bucket.date}>
                <span>{bucket.date}</span>
                <b>{proposalActivityLabel(bucket, i18n).replace(/^ - /, "")}</b>
              </small>
            )) : <small>{i18n.t("dataConnection.writebackNoProposalActivity")}</small>}
          </div>
        </div>
      ) : (
        <>
      <div className="dc-writeback-proposal-dashboard" aria-label={i18n.t("dataConnection.writebackProposalStatusFilters")}>
        {proposalFilterOptions(proposalMetrics).map((option) => (
          <Button
            active={filter === option.filter}
            key={option.filter}
            minimal
            onClick={() => setFilter(option.filter)}
            small
            text={`${i18n.t(option.labelKey)} ${option.count}`}
          />
        ))}
      </div>
      <div className="dc-writeback-proposal-outbox" aria-label={i18n.t("dataConnection.writebackProposalOutboxHealth")}>
        {proposalOutboxCards(outboxSummary, i18n).map((card) => (
          <div key={card.labelKey}>
            <span>{i18n.t(card.labelKey)}</span>
            <strong>{card.value}</strong>
          </div>
        ))}
      </div>
      {outboxSummary.activity?.length ? (
        <div className="dc-writeback-proposal-activity" aria-label={i18n.t("dataConnection.writebackProposalActivity")}>
          {outboxSummary.activity.map((bucket) => (
            <small key={bucket.date}>
              <strong>{bucket.date}</strong>
              {proposalActivityLabel(bucket, i18n)}
            </small>
          ))}
        </div>
      ) : null}
      <div className="dc-writeback-proposal-list">
        {filteredProposals.map((proposal) => {
          const hold = proposalExecutionHold(proposal);
          const holdDetail = hold ? i18n.t(executionHoldDetailKeys[hold]) : undefined;
          const actionsHeld = proposal.executionDispatch != null || hold === "previous_completion";
          const actionsDisabled = loading || pendingIds.has(proposal.proposalId) || actionsHeld;
          const latestAttempt = latestExecutionAttempt(proposal);
          const expectedRevision = expectedProposalRevision(proposal);
          const reconciliable = canReconcileProposal(proposal);
          const currentFieldResolutions = acceptCurrentFieldResolutions(proposal);
          const proposedFieldResolutions = keepProposedFieldResolutions(proposal);
          const editedFieldResolutions = editedFieldValueResolutions(proposal, fieldEdits[proposal.proposalId] ?? {});
          return (
            <div className="dc-writeback-proposal-row" key={proposal.proposalId}>
              <Icon icon={proposalIcon(proposal)} />
              <span>
                <strong>{dataConnectionText(i18n, proposal.title)}</strong>
                <small>{proposal.objectRef} - {proposal.action} - {proposal.recordCount} {i18n.t("dataConnection.writebackRecords")}</small>
                {expectedRevision ? <small>{i18n.t("dataConnection.writebackExpectedRevision")} {expectedRevision}</small> : null}
                <small>{proposal.proposalId}</small>
              </span>
              <div className="dc-writeback-proposal-tags">
                <Tag minimal intent={proposalStatusIntent(proposal)}>{proposalStatusLabel(proposal, i18n)}</Tag>
                {hold ? (
                  <Tag minimal intent="warning">
                    {i18n.t(hold === "dispatching" ? "dataConnection.writebackDispatchStarted" : "dataConnection.writebackHoldForReview")}
                  </Tag>
                ) : null}
                {proposal.executionAttempts?.length ? <Tag minimal>{proposal.executionAttempts.length} {i18n.t("dataConnection.writebackAttempts")}</Tag> : null}
                {proposal.reconciledAt ? <Tag minimal intent="primary">{i18n.t("dataConnection.writebackReconciled")}</Tag> : null}
              </div>
              <div className="dc-writeback-proposal-actions">
                <Button
                  aria-label={`${i18n.t("dataConnection.writebackApprove")} ${proposal.proposalId}`}
                  disabled={actionsDisabled || proposal.status !== "dry_run_ready"}
                  icon="tick"
                  minimal
                  onClick={() => onApprove(proposal.proposalId, decisionInputs[proposal.proposalId])}
                  small
                  title={i18n.t("dataConnection.writebackApprove")}
                />
                <Button
                  aria-label={`${i18n.t("dataConnection.writebackReject")} ${proposal.proposalId}`}
                  disabled={actionsDisabled || proposal.status !== "dry_run_ready"}
                  icon="cross"
                  minimal
                  onClick={() => onReject(proposal.proposalId, decisionInputs[proposal.proposalId])}
                  small
                  title={i18n.t("dataConnection.writebackReject")}
                />
                <Button
                  aria-label={`${i18n.t("dataConnection.writebackExecute")} ${proposal.proposalId}`}
                  disabled={actionsDisabled || !isRunnableProposal(proposal)}
                  icon="play"
                  minimal
                  onClick={() => onExecute(proposal.proposalId)}
                  small
                  title={i18n.t("dataConnection.writebackExecute")}
                />
                <Button
                  aria-label={`${i18n.t("dataConnection.writebackReconcileRevision")} ${proposal.proposalId}`}
                  disabled={actionsDisabled || !reconciliable}
                  icon="refresh"
                  minimal
                  onClick={() => onReconcile(proposal.proposalId)}
                  small
                  title={i18n.t("dataConnection.writebackReconcileRevision")}
                />
                <Button
                  disabled={actionsDisabled || !currentFieldResolutions.length}
                  icon="changes"
                  minimal
                  onClick={() => onReconcile(proposal.proposalId, {
                    fieldResolutions: currentFieldResolutions,
                    reason: i18n.t("dataConnection.writebackAcceptCurrentCodebeamerFieldValues")
                  })}
                  small
                  text={i18n.t("dataConnection.writebackAcceptCurrentFields")}
                />
                <Button
                  disabled={actionsDisabled || !proposedFieldResolutions.length}
                  icon="arrow-right"
                  minimal
                  onClick={() => onReconcile(proposal.proposalId, {
                    fieldResolutions: proposedFieldResolutions,
                    reason: i18n.t("dataConnection.writebackKeepProposedCodebeamerFieldValues")
                  })}
                  small
                  text={i18n.t("dataConnection.writebackKeepProposedFields")}
                />
                <Button
                  disabled={actionsDisabled || !editedFieldResolutions.length}
                  icon="edit"
                  minimal
                  onClick={() => onReconcile(proposal.proposalId, {
                    fieldResolutions: editedFieldResolutions,
                    reason: i18n.t("dataConnection.writebackUseEditedCodebeamerFieldValues")
                  })}
                  small
                  text={i18n.t("dataConnection.writebackUseEditedFields")}
                />
              </div>
              {holdDetail ? (
                <div className="dc-writeback-proposal-attempt">
                  <small title={holdDetail}>{holdDetail}</small>
                </div>
              ) : null}
              {proposal.status === "dry_run_ready" && !actionsHeld ? (
                <div className="dc-writeback-proposal-review">
                  <label>
                    <span>{i18n.t("dataConnection.writebackReviewReason")}</span>
                    <input
                      onChange={(event) => updateDecisionInput(proposal.proposalId, { reason: event.currentTarget.value })}
                      value={decisionInputs[proposal.proposalId]?.reason ?? ""}
                    />
                  </label>
                  <label>
                    <span>{i18n.t("dataConnection.changeTicket")}</span>
                    <input
                      onChange={(event) => updateDecisionInput(proposal.proposalId, { changeTicket: event.currentTarget.value })}
                      value={decisionInputs[proposal.proposalId]?.changeTicket ?? ""}
                    />
                  </label>
                </div>
              ) : null}
              <div className="dc-writeback-proposal-attempt">
                <strong>{i18n.t("dataConnection.writebackProposedFields")}</strong>
                {proposalRecordSummaries(proposal, i18n).map((summary) => (
                  <small key={summary}>{summary}</small>
                ))}
              </div>
              {proposal.decisionReason || proposal.changeTicket ? (
                <div className="dc-writeback-proposal-attempt">
                  <strong>{i18n.t("dataConnection.writebackReviewDecision")}</strong>
                  {proposal.decisionReason ? <small>{proposal.decisionReason}</small> : null}
                  {proposal.changeTicket ? <small>{i18n.t("dataConnection.changeTicket")} {proposal.changeTicket}</small> : null}
                </div>
              ) : null}
              {latestAttempt ? (
                <div className="dc-writeback-proposal-attempt">
                  <strong>{i18n.t(latestAttempt.status === "blocked" ? "dataConnection.writebackLatestBlocker" : "dataConnection.writebackLatestResult")}</strong>
                  <span>{latestAttempt.detail}</span>
                  {latestAttempt.writes?.map((write, index) => (
                    <small key={`${write.recordId ?? write.objectRef ?? index}:${index}`}>
                      {write.objectRef ?? write.recordId ?? i18n.t("dataConnection.writebackRecord")} - {write.status}{writeRevisionLabel(write, i18n)}
                    </small>
                  ))}
                  {latestAttempt.writes?.flatMap((write, writeIndex) =>
                    write.fieldConflicts?.map((conflict) => (
                      <label
                        className="dc-writeback-proposal-field-edit"
                        key={`${write.recordId ?? write.objectRef ?? writeIndex}:${conflict.field}`}
                      >
                        <small>{fieldConflictLabel(conflict, i18n)}</small>
                        <input
                          aria-label={`${i18n.t("dataConnection.writebackEditedFieldValue")} ${conflict.field}`}
                          disabled={actionsHeld}
                          onChange={(event) => updateFieldEdit(
                            proposal.proposalId,
                            fieldResolutionKey(write.recordId, conflict.field),
                            event.currentTarget.value
                          )}
                          value={
                            fieldEdits[proposal.proposalId]?.[fieldResolutionKey(write.recordId, conflict.field)]
                              ?? formatFieldEditInputValue(conflict.proposedValue)
                          }
                        />
                      </label>
                    )) ?? []
                  )}
                  {latestAttempt.blockers.map((blocker) => (
                    <small key={blocker}>{blocker}</small>
                  ))}
                </div>
              ) : null}
              {proposal.reconciledAt ? (
                <div className="dc-writeback-proposal-attempt">
                  <strong>{i18n.t("dataConnection.writebackReconciledRevision")}</strong>
                  <span>{reconciliationLabel(proposal, i18n)}</span>
                  {proposal.reconciliationReason ? <small>{proposal.reconciliationReason}</small> : null}
                  {proposal.fieldReconciliations?.map((reconciliation) => (
                    <small key={`${reconciliation.recordId ?? ""}:${reconciliation.field}:${reconciliation.action}`}>
                      {fieldReconciliationLabel(reconciliation, i18n)}
                    </small>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
        {!filteredProposals.length ? (
          <div className="dc-writeback-proposal-empty">
            {loading ? i18n.t("dataConnection.writebackLoadingProposals") : i18n.t("dataConnection.writebackNoProposals")}
          </div>
        ) : null}
      </div>
        </>
      )}
    </aside>
  );
}

export function writeBackProposalAuditExport(
  proposals: DataConnectionWriteBackProposalRecord[],
  summary: DataConnectionWriteBackProposalQueueSummary
): string {
  return JSON.stringify({
    kind: "data_connection_writeback_proposal_audit_export",
    generatedAt: new Date().toISOString(),
    summary,
    proposals: proposals.map((proposal) => ({
      proposalId: proposal.proposalId,
      status: proposal.status,
      projectId: proposal.projectId,
      resourceId: proposal.resourceId,
      sourceTypeId: proposal.sourceTypeId,
      objectRef: proposal.objectRef,
      action: proposal.action,
      requestedBy: proposal.requestedBy,
      createdAt: proposal.createdAt,
      decidedAt: proposal.decidedAt,
      approvedBy: proposal.approvedBy,
      rejectedBy: proposal.rejectedBy,
      executedAt: proposal.executedAt,
      executedBy: proposal.executedBy,
      reconciledAt: proposal.reconciledAt,
      reconciledBy: proposal.reconciledBy,
      changeTicket: proposal.changeTicket,
      recordCount: proposal.recordCount,
      completedCount: proposal.completedCount,
      blockedCount: proposal.blockedCount,
      executionAttempts: proposal.executionAttempts ?? [],
      fieldReconciliations: proposal.fieldReconciliations ?? []
    }))
  }, null, 2);
}

function writeBackProposalAuditDownloadHref(
  proposals: DataConnectionWriteBackProposalRecord[],
  summary: DataConnectionWriteBackProposalQueueSummary
): string {
  return `data:application/json;charset=utf-8,${encodeURIComponent(writeBackProposalAuditExport(proposals, summary))}`;
}

type WriteBackProposalFilter = "all" | "review" | "runnable" | "failed" | "executed";
type WriteBackProposalView = "queue" | "analytics";

interface WriteBackProposalMetrics {
  all: number;
  executed: number;
  failed: number;
  review: number;
  runnable: number;
}

function proposalQueueMetrics(proposals: DataConnectionWriteBackProposalRecord[]): WriteBackProposalMetrics {
  return {
    all: proposals.length,
    executed: proposals.filter((proposal) => proposal.status === "execution_recorded").length,
    failed: proposals.filter((proposal) => proposal.status === "execution_failed" || proposal.status === "blocked").length,
    review: proposals.filter((proposal) => proposal.status === "dry_run_ready").length,
    runnable: proposals.filter(isRunnableProposal).length
  };
}

function proposalFilterOptions(metrics: WriteBackProposalMetrics): Array<{
  count: number;
  filter: WriteBackProposalFilter;
  labelKey: MessageKey;
}> {
  return [
    { count: metrics.all, filter: "all", labelKey: "dataConnection.all" },
    { count: metrics.review, filter: "review", labelKey: "dataConnection.writebackReviewFilter" },
    { count: metrics.runnable, filter: "runnable", labelKey: "dataConnection.writebackRunnable" },
    { count: metrics.failed, filter: "failed", labelKey: "dataConnection.writebackFailed" },
    { count: metrics.executed, filter: "executed", labelKey: "dataConnection.writebackExecuted" }
  ];
}

function proposalViewOptions(): Array<{ labelKey: MessageKey; view: WriteBackProposalView }> {
  return [
    { labelKey: "dataConnection.writebackQueueView", view: "queue" },
    { labelKey: "dataConnection.writebackAnalyticsView", view: "analytics" }
  ];
}

function proposalSummaryFromMetrics(metrics: WriteBackProposalMetrics): DataConnectionWriteBackProposalQueueSummary {
  return {
    total: metrics.all,
    review: metrics.review,
    approved: 0,
    runnable: metrics.runnable,
    waitingRetry: 0,
    failed: metrics.failed,
    executed: metrics.executed,
    rejected: 0,
    fieldConflicts: 0,
    editedResolutions: 0
  };
}

function proposalAnalyticsCards(
  summary: DataConnectionWriteBackProposalQueueSummary,
  i18n: I18nApi
): Array<{ detail: string; labelKey: MessageKey; value: string | number }> {
  const total = Math.max(summary.total, 1);
  return [
    {
      detail: i18n.t("dataConnection.writebackReadyForOperatorAction"),
      labelKey: "dataConnection.writebackRunnableNow",
      value: summary.runnable
    },
    {
      detail: i18n.t("dataConnection.writebackWaitingOnApproval"),
      labelKey: "dataConnection.writebackNeedsApproval",
      value: summary.review
    },
    {
      detail: i18n.t("dataConnection.writebackNeedsConflictReview"),
      labelKey: "dataConnection.writebackFieldConflicts",
      value: summary.fieldConflicts
    },
    {
      detail: `${Math.round((summary.executed / total) * 100)}% ${i18n.t("dataConnection.writebackExecuted")}`,
      labelKey: "dataConnection.writebackExecutionRate",
      value: `${summary.executed}/${summary.total}`
    }
  ];
}

function proposalTimingRows(
  summary: DataConnectionWriteBackProposalQueueSummary,
  i18n: I18nApi
): Array<{ labelKey: MessageKey; value: string }> {
  return [
    { labelKey: "dataConnection.writebackOldestReview", value: summary.oldestReviewAt ? formatProposalTimestamp(summary.oldestReviewAt, i18n.locale) : i18n.t("dataConnection.none") },
    { labelKey: "dataConnection.writebackNextRetry", value: summary.nextRetryAt ? formatProposalTimestamp(summary.nextRetryAt, i18n.locale) : i18n.t("dataConnection.none") },
    { labelKey: "dataConnection.writebackLatestFailure", value: summary.latestFailureAt ? formatProposalTimestamp(summary.latestFailureAt, i18n.locale) : i18n.t("dataConnection.none") },
    { labelKey: "dataConnection.writebackLatestExecuted", value: summary.latestExecutedAt ? formatProposalTimestamp(summary.latestExecutedAt, i18n.locale) : i18n.t("dataConnection.none") }
  ];
}

function proposalOutboxCards(
  summary: DataConnectionWriteBackProposalQueueSummary,
  i18n: I18nApi
): Array<{
  labelKey: MessageKey;
  value: string | number;
}> {
  const cards: Array<{ labelKey: MessageKey; value: string | number }> = [
    { labelKey: "dataConnection.writebackRunnableNow", value: summary.runnable },
    { labelKey: "dataConnection.writebackWaitingRetry", value: summary.waitingRetry },
    { labelKey: "dataConnection.writebackNeedsApproval", value: summary.review },
    { labelKey: "dataConnection.writebackFieldConflicts", value: summary.fieldConflicts },
    { labelKey: "dataConnection.writebackEditedMerges", value: summary.editedResolutions },
    { labelKey: "dataConnection.rejected", value: summary.rejected }
  ];
  if (summary.nextRetryAt) cards.push({ labelKey: "dataConnection.writebackNextRetry", value: formatProposalTimestamp(summary.nextRetryAt, i18n.locale) });
  if (summary.oldestReviewAt) cards.push({ labelKey: "dataConnection.writebackOldestReview", value: formatProposalTimestamp(summary.oldestReviewAt, i18n.locale) });
  if (summary.latestFailureAt) cards.push({ labelKey: "dataConnection.writebackLatestFailure", value: formatProposalTimestamp(summary.latestFailureAt, i18n.locale) });
  if (summary.latestExecutedAt) cards.push({ labelKey: "dataConnection.writebackLatestExecuted", value: formatProposalTimestamp(summary.latestExecutedAt, i18n.locale) });
  return cards;
}

function proposalActivityLabel(
  bucket: NonNullable<DataConnectionWriteBackProposalQueueSummary["activity"]>[number],
  i18n: I18nApi
): string {
  const parts = [
    bucket.created ? `${i18n.t("dataConnection.created")} ${bucket.created}` : undefined,
    bucket.approved ? `${i18n.t("dataConnection.approved")} ${bucket.approved}` : undefined,
    bucket.rejected ? `${i18n.t("dataConnection.rejected")} ${bucket.rejected}` : undefined,
    bucket.executed ? `${i18n.t("dataConnection.writebackExecuted")} ${bucket.executed}` : undefined,
    bucket.failed ? `${i18n.t("dataConnection.writebackFailed")} ${bucket.failed}` : undefined,
    bucket.reconciled ? `${i18n.t("dataConnection.writebackReconciled")} ${bucket.reconciled}` : undefined
  ].filter(Boolean);
  return parts.length ? ` - ${parts.join(", ")}` : "";
}

function proposalMatchesFilter(
  proposal: DataConnectionWriteBackProposalRecord,
  filter: WriteBackProposalFilter
): boolean {
  if (filter === "all") return true;
  if (filter === "review") return proposal.status === "dry_run_ready";
  if (filter === "runnable") return isRunnableProposal(proposal);
  if (filter === "failed") return proposal.status === "execution_failed" || proposal.status === "blocked";
  return proposal.status === "execution_recorded";
}

function reconciliationLabel(
  proposal: DataConnectionWriteBackProposalRecord,
  i18n: I18nApi
): string {
  const parts = [
    proposal.reconciledBy ? `${i18n.t("dataConnection.writebackBy")} ${proposal.reconciledBy}` : undefined,
    proposal.reconciledAt ? `${i18n.t("dataConnection.writebackAt")} ${formatProposalTimestamp(proposal.reconciledAt, i18n.locale)}` : undefined
  ].filter(Boolean);
  return parts.length ? parts.join(" - ") : i18n.t("dataConnection.writebackRevisionConflictReconciled");
}

function formatProposalTimestamp(value: string, locale: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(locale, { month: "short", day: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" });
}

type ExecutionHold = "dispatching" | "uncertain" | "partial_completion" | "previous_completion";

const executionHoldDetailKeys: Record<ExecutionHold, MessageKey> = {
  dispatching: "dataConnection.writebackDispatchStartedHelp",
  uncertain: "dataConnection.writebackUncertainHoldHelp",
  partial_completion: "dataConnection.writebackPartialHoldHelp",
  previous_completion: "dataConnection.writebackPartialHoldHelp"
};

function proposalExecutionHold(proposal: DataConnectionWriteBackProposalRecord): ExecutionHold | undefined {
  const dispatch = proposal.executionDispatch;
  if (dispatch != null) {
    if (dispatch.state === "dispatching") return "dispatching";
    return dispatch.reason === "partial_completion" ? "partial_completion" : "uncertain";
  }
  if (proposal.status !== "execution_recorded" && proposal.status !== "rejected"
    && proposal.executionAttempts?.some((attempt) => attempt.status === "completed")) {
    return "previous_completion";
  }
  if (proposal.executionAttempts?.some((attempt) => attempt.status === "blocked" && attempt.completedCount > 0)) {
    return "partial_completion";
  }
  return undefined;
}

function isRunnableProposal(proposal: DataConnectionWriteBackProposalRecord): boolean {
  return (proposal.status === "approved" || proposal.status === "execution_failed") && !proposalExecutionHold(proposal);
}

function canReconcileProposal(proposal: DataConnectionWriteBackProposalRecord): boolean {
  const latestAttempt = latestExecutionAttempt(proposal);
  return proposal.status === "execution_failed"
    && Boolean(latestAttempt?.writes?.some((write) => write.status === "blocked" && write.currentRevision !== undefined));
}

function acceptCurrentFieldResolutions(
  proposal: DataConnectionWriteBackProposalRecord
): DataConnectionWriteBackProposalFieldReconciliation[] {
  return fieldResolutionsForAction(proposal, "accept_current");
}

function keepProposedFieldResolutions(
  proposal: DataConnectionWriteBackProposalRecord
): DataConnectionWriteBackProposalFieldReconciliation[] {
  return fieldResolutionsForAction(proposal, "keep_proposed");
}

function editedFieldValueResolutions(
  proposal: DataConnectionWriteBackProposalRecord,
  edits: Record<string, string>
): DataConnectionWriteBackProposalFieldReconciliation[] {
  return fieldResolutionsForAction(proposal, "use_value")
    .flatMap((resolution) => {
      const fieldKey = fieldResolutionKey(resolution.recordId, resolution.field);
      if (!Object.prototype.hasOwnProperty.call(edits, fieldKey)) return [];
      return [{
        ...resolution,
        resolvedValue: edits[fieldKey]
      }];
    });
}

function fieldResolutionsForAction(
  proposal: DataConnectionWriteBackProposalRecord,
  action: DataConnectionWriteBackProposalFieldReconciliation["action"]
): DataConnectionWriteBackProposalFieldReconciliation[] {
  const latestAttempt = latestExecutionAttempt(proposal);
  if (proposal.status !== "execution_failed") return [];
  return latestAttempt?.writes?.flatMap((write) =>
    write.fieldConflicts?.map((conflict) => ({
      ...(write.recordId ? { recordId: write.recordId } : {}),
      field: conflict.field,
      action,
      ...(conflict.proposedValue !== undefined ? { proposedValue: conflict.proposedValue } : {}),
      ...(conflict.currentValue !== undefined ? { currentValue: conflict.currentValue } : {}),
      ...(conflict.baselineValue !== undefined ? { baselineValue: conflict.baselineValue } : {})
    })) ?? []
  ) ?? [];
}

function latestExecutionAttempt(proposal: DataConnectionWriteBackProposalRecord) {
  const attempts = proposal.executionAttempts ?? [];
  return attempts[attempts.length - 1];
}

function expectedProposalRevision(proposal: DataConnectionWriteBackProposalRecord): string | undefined {
  const revisions = proposal.records
    .map((record) => record.expectedRevision)
    .filter((revision): revision is string => typeof revision === "string" && revision.length > 0);
  return revisions.length ? Array.from(new Set(revisions)).join(", ") : undefined;
}

function proposalRecordSummaries(
  proposal: DataConnectionWriteBackProposalRecord,
  i18n: I18nApi
): string[] {
  const maxRecords = 3;
  const maxFields = 4;
  const summaries = proposal.records.slice(0, maxRecords).map((record, index) => {
    const fieldEntries = Object.entries(record.fields ?? {}).slice(0, maxFields);
    const fields = fieldEntries.length
      ? fieldEntries.map(([field, value]) => proposedFieldSummary(field, value, record.currentFields?.[field])).join(", ")
      : i18n.t("dataConnection.writebackNoFieldChanges");
    const overflow = Object.keys(record.fields ?? {}).length > maxFields ? ", ..." : "";
    return `${record.recordId ?? `${i18n.t("dataConnection.writebackRecord")} ${index + 1}`}: ${fields}${overflow}`;
  });
  if (proposal.records.length > maxRecords) {
    summaries.push(`${proposal.records.length - maxRecords} ${i18n.t("dataConnection.writebackMoreRecords")}`);
  }
  return summaries.length ? summaries : [i18n.t("dataConnection.writebackNoFieldChanges")];
}

function proposedFieldSummary(field: string, proposedValue: unknown, currentValue: unknown): string {
  const proposed = formatProposedFieldValue(proposedValue);
  return currentValue === undefined
    ? `${field}=${proposed}`
    : `${field}: ${formatProposedFieldValue(currentValue)} -> ${proposed}`;
}

function fieldConflictLabel(
  conflict: NonNullable<DataConnectionConnectorWriteBackResult["fieldConflicts"]>[number],
  i18n: I18nApi
): string {
  const proposed = formatProposedFieldValue(conflict.proposedValue);
  const current = conflict.currentValue === undefined
    ? i18n.t("dataConnection.writebackUnknown")
    : formatProposedFieldValue(conflict.currentValue);
  const baseline = conflict.baselineValue === undefined
    ? undefined
    : formatProposedFieldValue(conflict.baselineValue);
  return baseline
    ? `${conflict.field}: ${baseline} -> ${current} -> ${proposed}`
    : `${conflict.field}: ${current} -> ${proposed}`;
}

function fieldReconciliationLabel(
  reconciliation: DataConnectionWriteBackProposalFieldReconciliation,
  i18n: I18nApi
): string {
  const action = reconciliation.action === "accept_current"
    ? i18n.t("dataConnection.writebackAcceptedCurrent")
    : reconciliation.action === "use_value"
      ? i18n.t("dataConnection.writebackUsedEdited")
      : i18n.t("dataConnection.writebackKeptProposed");
  const current = reconciliation.currentValue === undefined
    ? i18n.t("dataConnection.writebackUnknown")
    : formatProposedFieldValue(reconciliation.currentValue);
  const proposed = reconciliation.proposedValue === undefined
    ? i18n.t("dataConnection.writebackUnknown")
    : formatProposedFieldValue(reconciliation.proposedValue);
  const resolved = reconciliation.resolvedValue === undefined
    ? undefined
    : ` / ${formatProposedFieldValue(reconciliation.resolvedValue)}`;
  return `${reconciliation.field}: ${action} (${current} / ${proposed}${resolved ?? ""})`;
}

function formatProposedFieldValue(value: unknown): string {
  const rendered = typeof value === "string"
    ? value
    : value === null || value === undefined
      ? String(value)
      : JSON.stringify(value) ?? String(value);
  const normalized = rendered.length ? rendered : "\"\"";
  return normalized.length > 80 ? `${normalized.slice(0, 77)}...` : normalized;
}

function formatFieldEditInputValue(value: unknown): string {
  return typeof value === "string" ? value : value === undefined || value === null ? "" : JSON.stringify(value) ?? String(value);
}

function fieldResolutionKey(recordId: string | undefined, field: string): string {
  return `${recordId ?? ""}:${field}`;
}

function writeRevisionLabel(
  write: DataConnectionConnectorWriteBackResult,
  i18n: I18nApi
): string {
  const expected = write.expectedRevision;
  const current = write.currentRevision;
  if (expected === undefined && current === undefined) return "";
  const parts = [
    expected !== undefined ? `${i18n.t("dataConnection.writebackExpectedRevision")} ${String(expected)}` : undefined,
    current !== undefined ? `${i18n.t("dataConnection.writebackCurrentRevision")} ${String(current)}` : undefined
  ].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")})` : "";
}

function proposalIcon(proposal: DataConnectionWriteBackProposalRecord): "clipboard" | "tick-circle" | "error" | "disable" {
  if (proposal.status === "approved" || proposal.status === "execution_recorded") return "tick-circle";
  if (proposal.status === "blocked" || proposal.status === "execution_failed") return "error";
  if (proposal.status === "rejected") return "disable";
  return "clipboard";
}

function proposalStatusIntent(
  proposal: DataConnectionWriteBackProposalRecord
): "none" | "primary" | "success" | "warning" | "danger" {
  if (proposal.status === "execution_recorded") return "success";
  if (proposal.status === "approved") return "primary";
  if (proposal.status === "rejected") return "none";
  if (proposal.status === "blocked" || proposal.status === "execution_failed") return "danger";
  return "warning";
}

function proposalStatusLabel(proposal: DataConnectionWriteBackProposalRecord, i18n: I18nApi): string {
  const labels: Record<DataConnectionWriteBackProposalRecord["status"], MessageKey> = {
    approved: "dataConnection.approved",
    blocked: "dataConnection.operationBlocked",
    dry_run_ready: "dataConnection.writebackReadyForApproval",
    execution_failed: "dataConnection.writebackExecutionFailed",
    execution_recorded: "dataConnection.writebackExecuted",
    rejected: "dataConnection.rejected"
  };
  return i18n.t(labels[proposal.status]);
}
