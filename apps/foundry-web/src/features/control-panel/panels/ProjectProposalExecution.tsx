import { Button, Callout, Intent } from "@blueprintjs/core";
import { useState } from "react";
import type { WriteDryRunResponse, WriteExecutionResponse, WriteProposalDetailResponse, WriteProposalRecord } from "#shared/actions";
import { apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";

/** Execution remains an explicit operation after a verified proposal decision. */
export function ProjectProposalExecution({ projectId, proposal, onChanged }: {
  projectId: string; proposal: WriteProposalRecord; onChanged: () => void;
}) {
  const i18n = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [ready, setReady] = useState(false);
  const scoped = (path: string) => `${path}?projectId=${encodeURIComponent(projectId)}`;
  async function run(operation: "dry-run" | "execute" | "refresh") {
    if (busy || proposal.projectId !== projectId) return;
    if (operation === "execute" && (!ready || proposal.status !== "approved")) return;
    setBusy(true); setError(""); setReady(false); setResult("");
    try {
      if (operation === "dry-run") {
        const checked = await apiPost<WriteDryRunResponse>(scoped(`/api/proposals/${encodeURIComponent(proposal.proposalId)}/dry-run`), {});
        setReady(checked.ok);
        setResult(checked.ok ? i18n.t("dataConnection.dryRunReady") : checked.blockedReason ?? checked.validation.summary ?? i18n.t("dataConnection.dryRunBlocked"));
      } else if (operation === "execute") {
        const executed = await apiPost<WriteExecutionResponse>(scoped(`/api/proposals/${encodeURIComponent(proposal.proposalId)}/execute`), {
          attestation: "execute_as_current_principal", confirmRealWrite: true
        });
        const outbox = executed.result?.outbox;
        setResult(outbox?.status === "waiting_executor" ? i18n.status(outbox.status) : executed.blockedReason ?? i18n.status(outbox?.status ?? "pending"));
      } else {
        const { proposal: current } = await apiGet<WriteProposalDetailResponse>(scoped(`/api/proposals/${encodeURIComponent(proposal.proposalId)}`));
        if (current.proposalId !== proposal.proposalId || current.projectId !== projectId) throw new Error("Proposal response does not match the selected project and proposal");
        setResult(i18n.status(current.status));
        onChanged();
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); }
    finally { setBusy(false); }
  }
  return <section aria-busy={busy}>
    {error && <Callout intent={Intent.DANGER}>{error}</Callout>}
    {result && <Callout>{result}</Callout>}
    <Button disabled={busy} icon="predictive-analysis" onClick={() => void run("dry-run")}>{i18n.t("dataConnection.operationDryRunBadge")}</Button>{" "}
    <Button disabled={busy || !ready || proposal.status !== "approved"} intent={Intent.PRIMARY} icon="play" onClick={() => void run("execute")}>{i18n.t("dataConnection.writebackExecute")}</Button>{" "}
    <Button disabled={busy} icon="refresh" onClick={() => void run("refresh")}>{i18n.t("controlPanel.approvals.inbox.refresh")}</Button>
  </section>;
}
