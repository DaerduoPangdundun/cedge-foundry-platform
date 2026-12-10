import { Button, Callout, Dialog } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import { projectApprovalRoute } from "../../control-panel/shared/projectApprovalRoute";
import { listContourRecoverableBatches, inspectContourRecoverableBatch, resumeContourBatch } from "../services/contourBatchRecovery";
import type { ContourProposalBatchResult } from "../services/contourProposalBatch";
import { useContourObjectBinding } from "./ContourObjectNavigation";
import { refreshContourBatchStatus } from "../services/contourBatchStatus";
import { ContourBatchStatus } from "./ContourBatchStatus";
import { lookupContourBatchProposals } from "../services/contourBatchLookup";

export function ContourBatchRecovery() {
  const binding = useContourObjectBinding(); const i18n = useI18n();
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [resources, setResources] = useState<Awaited<ReturnType<typeof listContourRecoverableBatches>>>([]);
  const [selected, setSelected] = useState<Awaited<ReturnType<typeof inspectContourRecoverableBatch>> | null>(null);
  const [results, setResults] = useState<ContourProposalBatchResult[]>([]);
  if (!binding) return null;
  const { projectId } = binding;
  async function start() {
    setOpen(true); setBusy(true); setError(""); setSelected(null); setResults([]);
    try { setResources(await listContourRecoverableBatches(projectId)); }
    catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  async function select(resourceId: string) {
    setBusy(true); setError(""); setResults([]);
    try {
      const stored = await inspectContourRecoverableBatch(projectId, resourceId);
      setSelected(stored);
      setResults(await lookupContourBatchProposals(stored.checkpoint, stored.resource.createdBy));
    }
    catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  async function resume() {
    if (!selected || busy) return;
    setBusy(true); setError("");
    try { await resumeContourBatch(projectId, selected.resource.resourceId, row => setResults(current => [...current.filter(item => item.objectId !== row.objectId), row])); }
    catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  async function refresh() {
    if (!selected || busy) return;
    setBusy(true);
    try { setResults(await refreshContourBatchStatus(projectId, selected.checkpoint.items, results)); }
    finally { setBusy(false); }
  }
  return <>
    <Button minimal small icon="history" onClick={() => void start()}>{i18n.t("contourAnalysis.batchRecovery")}</Button>
    <Dialog isOpen={open} title={i18n.t("contourAnalysis.batchRecovery")} onClose={() => !busy && setOpen(false)} isCloseButtonShown={!busy} canOutsideClickClose={!busy} canEscapeKeyClose={!busy}>
      <div style={{ padding: 20, color: "#1c2127", display: "grid", gap: 12 }}>
        <p>{i18n.t("contourAnalysis.batchRecoveryExplain")}</p>
        {error ? <Callout intent="danger">{error}</Callout> : null}
        {!selected ? <div style={{ maxHeight: 320, overflow: "auto" }}>{resources.map(resource => <Button key={resource.resourceId} fill disabled={busy} onClick={() => void select(resource.resourceId)}>{resource.name} · {i18n.dateTime(resource.createdAt, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</Button>)}</div> : <>
          <strong>{selected.resource.name}</strong>
          <div style={{ maxHeight: 320, overflow: "auto" }}>{selected.checkpoint.items.map(item => {
            const result = results.find(row => row.objectId === item.objectId);
            return <p key={item.objectId}>{item.request.question}<br /><ContourBatchStatus result={result} />{result?.proposalId ? <a href={projectApprovalRoute(window.location.href, projectId, result.proposalId)} target="_blank" rel="noopener noreferrer">{i18n.t("controlPanel.approvals.title")}</a> : null}</p>;
          })}</div>
          <Button intent="primary" loading={busy} disabled={results.filter(row => row.proposalId).length === selected.checkpoint.items.length} onClick={() => void resume()}>{i18n.t("contourAnalysis.batchSubmit")}</Button>
          {results.some(row => row.proposalId) ? <Button disabled={busy} icon="refresh" onClick={() => void refresh()}>{i18n.t("controlPanel.approvals.inbox.refresh")}</Button> : null}
        </>}
      </div>
    </Dialog>
  </>;
}
