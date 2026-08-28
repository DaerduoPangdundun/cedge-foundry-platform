import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  WriteDryRunResponse,
  WriteExecutionOutboxRecord,
  WriteExecutionResponse,
  WriteProposalRecord
} from "#shared/actions";
import type { I18nApi } from "../../../../i18n";
import { useI18n } from "../../../../i18n/context";
import {
  approveGovernedWriteProposal,
  drainGovernedWriteExecutionOutbox,
  dryRunGovernedWriteProposal,
  executeGovernedWriteProposal,
  loadGovernedWriteExecutionOutbox,
  loadGovernedWriteProposals,
  revertGovernedWriteExecutionOutbox,
  retryGovernedWriteExecutionOutbox
} from "../../shared/services/dataConnectionClient";

const WINDCHILL_ACTION_IDS = new Set(["create_part", "update_document", "update_bom"]);

export function GovernedWriteProposalReview({
  projectId
}: {
  projectId: string | null;
}) {
  const i18n = useI18n();
  const [approvalSecret, setApprovalSecret] = useState("");
  const [retryReason, setRetryReason] = useState("");
  const [externalReviewConfirmed, setExternalReviewConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<string | null>(null);
  const [successUndoOutboxId, setSuccessUndoOutboxId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [outboxRecords, setOutboxRecords] = useState<WriteExecutionOutboxRecord[]>([]);
  const [proposals, setProposals] = useState<WriteProposalRecord[]>([]);
  const windchillProposals = useMemo(
    () => proposals.filter((proposal) => WINDCHILL_ACTION_IDS.has(proposal.actionTypeId ?? proposal.operation)),
    [proposals]
  );
  const summary = useMemo(() => proposalReviewSummary(windchillProposals), [windchillProposals]);
  const outboxByProposalId = useMemo(() => latestOutboxByProposal(outboxRecords), [outboxRecords]);
  const windchillProposalIds = useMemo(
    () => new Set(windchillProposals.map((proposal) => proposal.proposalId)),
    [windchillProposals]
  );
  const windchillOutboxRecords = useMemo(
    () => outboxRecords.filter((record) => windchillProposalIds.has(record.proposalId)),
    [outboxRecords, windchillProposalIds]
  );

  const refresh = useCallback(() => {
    setLoading(true);
    setError(null);
    void Promise.all([
      loadGovernedWriteProposals(projectId, 30),
      loadGovernedWriteExecutionOutbox(projectId, 30)
    ])
      .then(([proposalResponse, outboxResponse]) => {
        setProposals(proposalResponse.proposals ?? []);
        setOutboxRecords(outboxResponse.outbox ?? []);
      })
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : String(caught));
      })
      .finally(() => setLoading(false));
  }, [projectId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const withPending = useCallback((recordId: string, task: () => Promise<void>) => {
    setPendingIds((current) => new Set(current).add(recordId));
    setError(null);
    void task()
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : String(caught));
      })
      .finally(() => {
        setPendingIds((current) => {
          const next = new Set(current);
          next.delete(recordId);
          return next;
        });
      });
  }, []);

  const approve = useCallback((proposalId: string) => {
    withPending(proposalId, async () => {
      const response = await approveGovernedWriteProposal({
        projectId,
        proposalId,
        approvalSecret,
        comment: "Approved from Data Connection governed proposal review"
      });
      setProposals((current) => replaceProposal(current, response.proposal));
      setLastResult(`${i18n.t("dataConnection.approved")} ${proposalId}`);
    });
  }, [approvalSecret, i18n, projectId, withPending]);

  const dryRun = useCallback((proposalId: string) => {
    withPending(proposalId, async () => {
      const response = await dryRunGovernedWriteProposal({ projectId, proposalId });
      setLastResult(governedDryRunLabel(response, i18n));
    });
  }, [i18n, projectId, withPending]);

  const execute = useCallback((proposalId: string) => {
    withPending(proposalId, async () => {
      const response = await executeGovernedWriteProposal({
        projectId,
        proposalId,
        approvalSecret,
        confirmRealWrite: true
      });
      setOutboxRecords((current) => upsertOutboxRecord(current, response.result?.outbox));
      setLastResult(governedExecutionLabel(response, i18n));
      setSuccessUndoOutboxId(executedActionUndoOutboxId(response));
    });
  }, [approvalSecret, i18n, projectId, withPending]);

  const retryOutbox = useCallback((outboxId: string) => {
    withPending(outboxId, async () => {
      const response = await retryGovernedWriteExecutionOutbox({
        outboxId,
        projectId,
        reason: retryReason.trim(),
        externalReviewConfirmed
      });
      setOutboxRecords((current) => upsertOutboxRecord(current, response.outbox));
      setLastResult(`${i18n.t("dataConnection.retryQueued")} ${outboxId}`);
    });
  }, [externalReviewConfirmed, i18n, projectId, retryReason, withPending]);

  const revertOutbox = useCallback((outboxId: string) => {
    withPending(outboxId, async () => {
      const response = await revertGovernedWriteExecutionOutbox({ outboxId, projectId });
      setOutboxRecords((current) => upsertOutboxRecord(current, response.outbox));
      setProposals((current) => replaceProposal(current, response.proposal));
      setLastResult(i18n.t("dataConnection.revertedProposal", {
        proposalId: response.proposal.proposalId
      }));
      setSuccessUndoOutboxId((current) => current === outboxId ? null : current);
    });
  }, [i18n, projectId, withPending]);

  const drainOutbox = useCallback(() => {
    withPending("execution-outbox-drain", async () => {
      const response = await drainGovernedWriteExecutionOutbox({ projectId, limit: 5, force: true });
      setOutboxRecords((current) => upsertOutboxRecords(current, response.outbox ?? []));
      setLastResult(i18n.t("dataConnection.outboxDrainResult", {
        executed: response.summary.executed,
        failed: response.summary.failed,
        rescheduled: response.summary.rescheduled
      }));
    });
  }, [i18n, projectId, withPending]);

  const drainPending = pendingIds.has("execution-outbox-drain");
  const hasProposalActivity = windchillProposals.length > 0
    || windchillOutboxRecords.length > 0
    || Boolean(error)
    || Boolean(lastResult);

  if (!hasProposalActivity) {
    return (
      <aside
        aria-busy={loading || undefined}
        aria-label={i18n.t("dataConnection.governedProposals")}
        className="dc-governed-proposal-review empty"
      >
        <header className="dc-governed-proposal-heading">
          <Icon icon="endorsed" />
          <strong>{i18n.t("dataConnection.governedWriteback")}</strong>
          <Button disabled={loading} icon="refresh" minimal onClick={refresh} small title={i18n.t("common.refresh")} />
        </header>
        <div className="dc-governed-proposal-empty" role={loading ? "status" : undefined}>
          <Icon icon={loading ? "time" : "inbox"} />
          <span className="dc-governed-proposal-empty-copy">
            <strong>
              {loading
                ? i18n.t("dataConnection.writebackLoadingProposals")
                : i18n.t("dataConnection.noGovernedProposals")}
            </strong>
            {!loading ? <small>{i18n.t("dataConnection.writebackEmptyHint")}</small> : null}
          </span>
        </div>
      </aside>
    );
  }

  return (
    <aside className="dc-governed-proposal-review" aria-label={i18n.t("dataConnection.governedWriteback")}>
      <header className="dc-governed-proposal-heading">
        <Icon icon="endorsed" />
        <strong>{i18n.t("dataConnection.governedWriteback")}</strong>
        <Tag minimal>{windchillProposals.length}</Tag>
        <Button disabled={loading} icon="refresh" minimal onClick={refresh} small title={i18n.t("common.refresh")} />
        <Button disabled={loading || drainPending} icon="clean" minimal onClick={drainOutbox} small text={i18n.t("dataConnection.writebackDrain")} />
      </header>
      <div className="dc-governed-proposal-summary" aria-label={i18n.t("dataConnection.proposalReviewSummary")}>
        <div><span>{i18n.t("status.draft")}</span><strong>{summary.draft}</strong></div>
        <div><span>{i18n.t("dataConnection.approved")}</span><strong>{summary.approved}</strong></div>
        <div><span>{i18n.t("dataConnection.blockedExecute")}</span><strong>{summary.blocked}</strong></div>
      </div>
      <label className="dc-governed-proposal-secret">
        <span>{i18n.t("dataConnection.approvalSecret")}</span>
        <InputGroup
          aria-label={i18n.t("dataConnection.approvalSecret")}
          onChange={(event) => setApprovalSecret(event.currentTarget.value)}
          placeholder={i18n.t("dataConnection.approvalSecretPlaceholder")}
          small
          type="password"
          value={approvalSecret}
        />
      </label>
      <label className="dc-governed-proposal-secret">
        <span>{i18n.t("dataConnection.manualRetryReason")}</span>
        <InputGroup
          aria-label={i18n.t("dataConnection.manualRetryReason")}
          onChange={(event) => setRetryReason(event.currentTarget.value)}
          placeholder={i18n.t("dataConnection.manualRetryReasonPlaceholder")}
          small
          value={retryReason}
        />
      </label>
      <label className="dc-governed-proposal-secret">
        <span>{i18n.t("dataConnection.externalWindchillReviewConfirmed")}</span>
        <input
          aria-label={i18n.t("dataConnection.externalWindchillReviewConfirmed")}
          checked={externalReviewConfirmed}
          onChange={(event) => setExternalReviewConfirmed(event.currentTarget.checked)}
          type="checkbox"
        />
      </label>
      {error ? <div className="dc-governed-proposal-error" role="alert">{error}</div> : null}
      {lastResult ? (
        <div className="dc-governed-proposal-result" role="status">
          <span>{lastResult}</span>
          {successUndoOutboxId ? (
            <Button
              disabled={pendingIds.has(successUndoOutboxId)}
              icon="undo"
              intent="primary"
              minimal
              onClick={() => revertOutbox(successUndoOutboxId)}
              small
              text={i18n.t("dataConnection.revertAction")}
              title="Reverts only the latest object edit; notifications and webhooks are not reverted."
            />
          ) : null}
        </div>
      ) : null}
      <div className="dc-governed-proposal-list">
        {windchillProposals.map((proposal) => {
          const pending = pendingIds.has(proposal.proposalId);
          const outbox = outboxByProposalId.get(proposal.proposalId);
          const outboxPending = outbox ? pendingIds.has(outbox.outboxId) : false;
          return (
            <article className="dc-governed-proposal-row" key={proposal.proposalId}>
              <Icon icon={proposal.status === "approved" ? "tick-circle" : "document"} />
              <div>
                <strong>{proposal.title}</strong>
                <small>{proposal.target}</small>
                <small>{proposal.proposalId}</small>
                <small>{proposal.actionTypeId ?? proposal.operation} - {proposal.riskLevel}</small>
              </div>
              <div className="dc-governed-proposal-tags">
                <Tag minimal intent={proposalStatusIntent(proposal.status)}>{i18n.status(proposal.status)}</Tag>
                {proposal.approvalRequired ? <Tag minimal>{i18n.t("dataConnection.approvalRequired")}</Tag> : null}
              </div>
              {outbox ? <GovernedWriteOutboxEvidence outbox={outbox} /> : null}
              <div className="dc-governed-proposal-actions">
                <Button
                  disabled={loading || pending || !approvalSecret || proposal.status !== "draft"}
                  icon="tick"
                  minimal
                  onClick={() => approve(proposal.proposalId)}
                  small
                  text={i18n.t("dataConnection.writebackApprove")}
                />
                <Button
                  disabled={loading || pending}
                  icon="predictive-analysis"
                  minimal
                  onClick={() => dryRun(proposal.proposalId)}
                  small
                  text={i18n.t("dataConnection.operationDryRunBadge")}
                />
                <Button
                  disabled={loading || pending || !approvalSecret || proposal.status !== "approved"}
                  icon="play"
                  minimal
                  onClick={() => execute(proposal.proposalId)}
                  small
                  text={i18n.t("dataConnection.writebackExecute")}
                />
                {outbox?.status === "failed" ? (
                  <Button
                    disabled={loading || outboxPending || !retryReason.trim() || (outboxRequiresExternalReview(outbox) && !externalReviewConfirmed)}
                    icon="repeat"
                    minimal
                    onClick={() => retryOutbox(outbox.outboxId)}
                    small
                    text={i18n.t("dataConnection.retryOutbox")}
                  />
                ) : null}
                {outbox?.status === "executed"
                  && outbox.revertPolicy?.enabledAtSubmission === true
                  && outbox.revertPolicy.executorSupportedAtExecution === true ? (
                    <Button
                      disabled={loading || outboxPending}
                      icon="undo"
                      minimal
                      onClick={() => revertOutbox(outbox.outboxId)}
                      small
                      text={i18n.t("dataConnection.revertAction")}
                    />
                  ) : null}
              </div>
            </article>
          );
        })}
        {!windchillProposals.length ? (
          <div className="dc-governed-proposal-empty">
            {loading ? i18n.t("dataConnection.writebackLoadingProposals") : i18n.t("dataConnection.noGovernedProposals")}
          </div>
        ) : null}
      </div>
    </aside>
  );
}

function outboxRequiresExternalReview(outbox: WriteExecutionOutboxRecord): boolean {
  return outbox.executorExecution?.mutationSubmitted === true
    && outbox.executorExecution.mutationAudit?.rollback.status === "manual_review_required";
}

function replaceProposal(proposals: WriteProposalRecord[], next: WriteProposalRecord): WriteProposalRecord[] {
  const found = proposals.some((proposal) => proposal.proposalId === next.proposalId);
  return found
    ? proposals.map((proposal) => proposal.proposalId === next.proposalId ? next : proposal)
    : [next, ...proposals];
}

function GovernedWriteOutboxEvidence({ outbox }: { outbox: WriteExecutionOutboxRecord }) {
  const i18n = useI18n();
  const execution = outbox.executorExecution;
  const audit = execution?.mutationAudit;
  const rollback = audit?.rollback;
  return (
    <div className="dc-governed-proposal-evidence" aria-label={i18n.t("dataConnection.executionAudit")}>
      <span>{i18n.t("dataConnection.outbox")} {i18n.status(outbox.status)}</span>
      <span>{i18n.t("dataConnection.attempt")} {outbox.attempt}/{outbox.maxAttempts}</span>
      {execution ? <span>{i18n.t("dataConnection.executor")} {i18n.status(execution.ok ? "ok" : "blocked")}</span> : null}
      {audit ? <span>{i18n.t("dataConnection.audit")} {audit.outcome}{audit.responseStatus ? ` HTTP ${audit.responseStatus}` : ""}</span> : null}
      {audit?.failureKind ? <span>{i18n.t("dataConnection.failure")} {audit.failureKind}</span> : null}
      {rollback ? <span>{i18n.t("dataConnection.rollback")} {i18n.status(rollback.status)}</span> : null}
      {outbox.sideEffectExecutions?.map((sideEffect) => (
        <span key={`${sideEffect.phase}:${sideEffect.effectId}`}>
          {i18n.t("actionDetail.sideEffects.nav")} {sideEffect.effectId}: {i18n.status(sideEffect.status)}
        </span>
      ))}
      {outbox.blockedReason ? <small>{outbox.blockedReason}</small> : null}
      {execution?.blockers?.length ? <small>{execution.blockers.join("; ")}</small> : null}
      {rollback?.suggestedAction ? <small>{rollback.suggestedAction}</small> : null}
      {audit?.retryGuidance?.length ? <small>{audit.retryGuidance.join(" ")}</small> : null}
      {outbox.sideEffectExecutions?.flatMap((sideEffect) => sideEffect.blockers).map((blocker, index) => (
        <small key={`side-effect-blocker-${index}`}>{blocker}</small>
      ))}
    </div>
  );
}

function upsertOutboxRecord(
  records: WriteExecutionOutboxRecord[],
  next: WriteExecutionOutboxRecord | undefined
): WriteExecutionOutboxRecord[] {
  if (!next) return records;
  const found = records.some((record) => record.outboxId === next.outboxId);
  return found
    ? records.map((record) => record.outboxId === next.outboxId ? next : record)
    : [next, ...records];
}

function upsertOutboxRecords(
  records: WriteExecutionOutboxRecord[],
  nextRecords: WriteExecutionOutboxRecord[]
): WriteExecutionOutboxRecord[] {
  return nextRecords.reduce((current, next) => upsertOutboxRecord(current, next), records);
}

function latestOutboxByProposal(records: WriteExecutionOutboxRecord[]): Map<string, WriteExecutionOutboxRecord> {
  const latest = new Map<string, WriteExecutionOutboxRecord>();
  for (const record of records) {
    const current = latest.get(record.proposalId);
    if (!current || record.updatedAt.localeCompare(current.updatedAt) > 0) {
      latest.set(record.proposalId, record);
    }
  }
  return latest;
}

function proposalReviewSummary(proposals: WriteProposalRecord[]) {
  return proposals.reduce((summary, proposal) => ({
    draft: summary.draft + (proposal.status === "draft" ? 1 : 0),
    approved: summary.approved + (proposal.status === "approved" ? 1 : 0),
    blocked: summary.blocked + (proposal.status === "approved" && proposal.blockedReason ? 1 : 0)
  }), { draft: 0, approved: 0, blocked: 0 });
}

function governedDryRunLabel(response: WriteDryRunResponse, i18n: I18nApi): string {
  const state = response.ok ? i18n.t("dataConnection.dryRunReady") : i18n.t("dataConnection.dryRunBlocked");
  return `${state}: ${response.validation.summary}`;
}

function governedExecutionLabel(response: WriteExecutionResponse, i18n: I18nApi): string {
  return response.executed
    ? i18n.t("dataConnection.executedProposal", { proposalId: response.proposalId })
    : i18n.t("dataConnection.executionBlocked", { reason: response.blockedReason ?? response.validation.summary });
}

export function executedActionUndoOutboxId(response: WriteExecutionResponse): string | null {
  const outbox = response.result?.outbox;
  return response.executed
    && outbox?.status === "executed"
    && outbox.revertPolicy?.enabledAtSubmission === true
    && outbox.revertPolicy.executorSupportedAtExecution === true
    ? outbox.outboxId
    : null;
}

function proposalStatusIntent(status: WriteProposalRecord["status"]) {
  switch (status) {
    case "approved":
      return "success";
    case "rejected":
    case "failed":
      return "danger";
    case "executed":
      return "primary";
    case "reverted":
      return "none";
    default:
      return "warning";
  }
}
