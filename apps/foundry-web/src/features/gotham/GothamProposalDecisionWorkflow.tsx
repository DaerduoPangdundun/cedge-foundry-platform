import { Button, Callout, Checkbox, FormGroup, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { WriteProposalApprovalReadinessResponse, WriteProposalRecord, WriteProposalWithdrawalReadinessResponse } from "#shared/actions";
import type { PlatformApplicationSummary } from "#shared/applications";
import { useI18n } from "../../i18n/context";
import {
  approveGothamProposal,
  loadGothamProposalApprovalReadiness,
  loadGothamProposalWithdrawalReadiness,
  rejectGothamProposal,
  withdrawGothamProposal
} from "./services/gothamDecisionClient";

export function GothamProposalDecisionWorkflow({
  application,
  onUpdated,
  proposal
}: {
  application: PlatformApplicationSummary;
  onUpdated: (proposal: WriteProposalRecord) => void;
  proposal: WriteProposalRecord;
}) {
  const i18n = useI18n();
  const [readiness, setReadiness] = useState<WriteProposalApprovalReadinessResponse>();
  const [withdrawalReadiness, setWithdrawalReadiness] = useState<WriteProposalWithdrawalReadinessResponse>();
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<"approve" | "reject" | "withdraw">();
  const [error, setError] = useState("");
  const [attested, setAttested] = useState(false);
  const [comment, setComment] = useState("");
  const [reason, setReason] = useState("");
  const [withdrawalReason, setWithdrawalReason] = useState("");

  useEffect(() => {
    if (proposal.status !== "draft") return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void Promise.all([
      loadGothamProposalApprovalReadiness(application, proposal.proposalId, controller.signal),
      loadGothamProposalWithdrawalReadiness(application, proposal.proposalId, controller.signal)
    ])
      .then(([decision, withdrawal]) => {
        setReadiness(decision);
        setWithdrawalReadiness(withdrawal);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : i18n.t("gotham.proposalApprovalError"));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [application, i18n, proposal.proposalId, proposal.status]);

  if (proposal.status !== "draft") return null;

  const decide = async (decision: "approve" | "reject") => {
    if (!readiness?.canDecide || !attested) return;
    setPending(decision);
    setError("");
    try {
      const updated = decision === "approve"
        ? await approveGothamProposal(application, proposal.proposalId, comment)
        : await rejectGothamProposal(application, proposal.proposalId, reason);
      onUpdated(updated);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : i18n.t("gotham.proposalApprovalError"));
    } finally {
      setPending(undefined);
    }
  };

  const withdraw = async () => {
    if (!proposalCanWithdraw(proposal, withdrawalReadiness) || !withdrawalReason.trim()) return;
    setPending("withdraw");
    setError("");
    try {
      onUpdated(await withdrawGothamProposal(application, proposal.proposalId, withdrawalReason));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : i18n.t("gotham.proposalWithdrawalError"));
    } finally {
      setPending(undefined);
    }
  };

  return (
    <Callout
      className="gotham-proposal-approval"
      icon="endorsed"
      intent={readiness?.canDecide ? "primary" : "warning"}
      title={i18n.t("gotham.proposalApprovalTitle")}
    >
      <p>{i18n.t("gotham.proposalApprovalDescription")}</p>
      {loading ? <small>{i18n.t("gotham.proposalApprovalLoading")}</small> : null}
      {readiness ? (
        <>
          <div className="gotham-proposal-approval__principal">
            <Tag icon="person" minimal>{readiness.principal.id ?? i18n.t("gotham.proposalApprovalUnknownPrincipal")}</Tag>
            <Tag intent={readiness.principal.verified ? "success" : "danger"} minimal>
              {i18n.t(readiness.principal.verified ? "gotham.proposalApprovalVerified" : "gotham.proposalApprovalUnverified")}
            </Tag>
          </div>
          <div className="gotham-proposal-approval__checks">
            {readiness.checks.map((check) => (
              <div className="gotham-proposal-approval__check" key={check.id}>
                <span>{i18n.t(`gotham.proposalApprovalCheck.${check.id}`)}</span>
                <Tag icon={check.status === "ready" ? "tick" : "lock"} intent={check.status === "ready" ? "success" : "warning"} minimal>
                  {i18n.t(check.status === "ready" ? "gotham.proposalApprovalReady" : "gotham.proposalApprovalBlocked")}
                </Tag>
                {check.required?.length ? <small>{i18n.t("gotham.proposalApprovalRequired", { values: check.required.join(", ") })}</small> : null}
              </div>
            ))}
          </div>
          {readiness.canDecide ? (
            <div className="gotham-proposal-approval__decision">
              <Checkbox
                checked={attested}
                label={i18n.t("gotham.proposalApprovalAttestation")}
                onChange={(event) => setAttested(event.currentTarget.checked)}
              />
              <FormGroup label={i18n.t("gotham.proposalApprovalComment")}>
                <TextArea fill onChange={(event) => setComment(event.currentTarget.value)} value={comment} />
              </FormGroup>
              <FormGroup label={i18n.t("gotham.proposalRejectReason")}>
                <TextArea fill onChange={(event) => setReason(event.currentTarget.value)} value={reason} />
              </FormGroup>
              <div className="gotham-proposal-approval__actions">
                <Button disabled={!attested || Boolean(pending)} intent="success" loading={pending === "approve"} onClick={() => { void decide("approve"); }} text={i18n.t("gotham.proposalApprove")} />
                <Button disabled={!attested || !reason.trim() || Boolean(pending)} intent="danger" loading={pending === "reject"} onClick={() => { void decide("reject"); }} text={i18n.t("gotham.proposalReject")} />
              </div>
            </div>
          ) : <small>{i18n.t("gotham.proposalApprovalGovernanceHint")}</small>}
          {proposalCanWithdraw(proposal, withdrawalReadiness) ? (
            <div className="gotham-proposal-approval__decision">
              <p>{i18n.t("gotham.proposalWithdrawalDescription")}</p>
              <FormGroup label={i18n.t("gotham.proposalWithdrawalReason")}>
                <TextArea fill onChange={(event) => setWithdrawalReason(event.currentTarget.value)} value={withdrawalReason} />
              </FormGroup>
              <Button
                disabled={!withdrawalReason.trim() || Boolean(pending)}
                icon="undo"
                intent="warning"
                loading={pending === "withdraw"}
                onClick={() => { void withdraw(); }}
                text={i18n.t("gotham.proposalWithdraw")}
              />
            </div>
          ) : null}
        </>
      ) : null}
      {error ? <Callout compact intent="danger">{error}</Callout> : null}
    </Callout>
  );
}

export function proposalCanWithdraw(
  proposal: Pick<WriteProposalRecord, "status">,
  readiness: Pick<WriteProposalWithdrawalReadinessResponse, "canWithdraw" | "status"> | undefined
): boolean {
  return proposal.status === "draft" && readiness?.status === "draft" && readiness.canWithdraw === true;
}
