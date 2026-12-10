import { Button, Callout, HTMLSelect } from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import type { ActionType } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import { loadObjectExplorerActionTypes, ActionParameterField, objectExplorerActionParameters } from "../../object-explorer/public/objectExplorerPublic";
import { projectApprovalRoute } from "../../control-panel/shared/projectApprovalRoute";
import { contourBatchActions, loadContourBatchPreview, createContourPreviewedBatch } from "../services/contourBatchPreview";
import type { ContourProposalBatchResult } from "../services/contourProposalBatch";
import { saveContourBatchCheckpoint } from "../services/contourBatchPersistence";
import { refreshContourBatchStatus } from "../services/contourBatchStatus";
import { ContourBatchStatus } from "./ContourBatchStatus";

export function ContourBatchActions({ projectId, objectTypeId, objectIds, collectionName, onBusyChange }: { projectId: string; objectTypeId: string; objectIds: string[]; collectionName: string; onBusyChange: (busy: boolean) => void }) {
  const i18n = useI18n();
  const [actions, setActions] = useState<ActionType[]>([]);
  const [actionId, setActionId] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [records, setRecords] = useState<Awaited<ReturnType<typeof loadContourBatchPreview>>>([]);
  const [results, setResults] = useState<ContourProposalBatchResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const batch = useRef<Awaited<ReturnType<typeof createContourPreviewedBatch>> | null>(null);
  const active = useRef<AbortController | null>(null);
  const checkpointResource = useRef<string | null>(null);
  const identity = JSON.stringify(objectIds);
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => {
    const controller = new AbortController();
    void loadObjectExplorerActionTypes(projectId, controller.signal).then(response => {
      if (!controller.signal.aborted) setActions(contourBatchActions(response.actionTypes, projectId, objectTypeId));
    }).catch(e => { if (!controller.signal.aborted) setError(String(e)); });
    return () => { controller.abort(); active.current?.abort(); };
  }, [projectId, objectTypeId, identity]);
  const action = actions.find(item => item.id === actionId);
  const parameters = (action?.parameters ?? []).filter(p => p.visibility !== "hidden" && p.id !== action?.effects[0]?.objectParameterId);
  async function preview() {
    setBusy(true); setError(""); const controller = new AbortController(); active.current = controller;
    try {
      objectExplorerActionParameters(parameters, values);
      const next = await loadContourBatchPreview(projectId, objectTypeId, objectIds, controller.signal);
      if (!controller.signal.aborted) setRecords(next);
    } catch (e) { if (!controller.signal.aborted) setError(String(e)); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function submit() {
    if (!action || busy) return;
    setBusy(true); setError(""); const controller = new AbortController(); active.current = controller;
    try {
      batch.current ??= await createContourPreviewedBatch({ projectId, objectTypeId, action, records, parameters: objectExplorerActionParameters(parameters, values), signal: controller.signal });
      if (!checkpointResource.current) {
        const resource = await saveContourBatchCheckpoint(batch.current.checkpoint(), `${collectionName} · ${action.title || action.id} · ${records.length}`);
        checkpointResource.current = resource.resourceId;
      }
      await batch.current.submit({ signal: controller.signal, onProgress: result => {
        if (!controller.signal.aborted) setResults(current => [...current.filter(row => row.objectId !== result.objectId), result]);
      } });
    } catch (e) { if (!controller.signal.aborted) setError(String(e)); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function refresh() {
    if (!batch.current || busy) return;
    setBusy(true);
    try { setResults(await refreshContourBatchStatus(projectId, batch.current.checkpoint().items, results)); }
    finally { setBusy(false); }
  }
  return <section style={{ display: "grid", gap: 12 }}>
    <p>{i18n.t("contourAnalysis.batchExplain")}</p>
    <HTMLSelect aria-label={i18n.t("contourAnalysis.batchAction")} value={actionId} disabled={busy || records.length > 0} onChange={event => {
      setActionId(event.currentTarget.value); setValues({});
    }} options={[{ label: i18n.t("contourAnalysis.batchAction"), value: "" }, ...actions.map(a => ({ label: a.title || a.id, value: a.id }))]} />
    {!records.length ? parameters.map(p => <ActionParameterField key={p.id} parameter={p} value={values[p.id] ?? ""} onChange={value => setValues(current => ({ ...current, [p.id]: value }))} />) : null}
    {error ? <Callout intent="danger">{error}</Callout> : null}
    {!records.length ? <Button loading={busy} disabled={!action} onClick={() => void preview()}>{i18n.t("contourAnalysis.batchPreview")}</Button> : <>
      <div style={{ maxHeight: 260, overflow: "auto" }}><table style={{ width: "100%" }}><tbody>{records.map(record => {
        const result = results.find(row => row.objectId === record.objectId);
        return <tr key={record.objectId}><td>{record.displayName || record.objectId}<small style={{ display: "block" }}>{String(record.properties.status ?? "")}</small></td><td>{action?.title}</td><td><ContourBatchStatus result={result} />{result?.proposalId ? <a href={projectApprovalRoute(window.location.href, projectId, result.proposalId)} target="_blank" rel="noopener noreferrer">{i18n.t("controlPanel.approvals.title")}</a> : null}</td></tr>;
      })}</tbody></table></div>
      <Button intent="primary" loading={busy} disabled={results.filter(r => r.proposalId).length === records.length} onClick={() => void submit()}>{i18n.t("contourAnalysis.batchSubmit")}</Button>
      {results.some(row => row.proposalId) ? <Button disabled={busy} icon="refresh" onClick={() => void refresh()}>{i18n.t("controlPanel.approvals.inbox.refresh")}</Button> : null}
    </>}
  </section>;
}
