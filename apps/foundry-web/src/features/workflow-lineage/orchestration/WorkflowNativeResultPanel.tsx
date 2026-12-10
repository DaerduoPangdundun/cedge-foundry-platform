import { useEffect, useRef, useState } from "react";
import type { WorkflowNativeOutputRead, WorkflowNode, WorkflowOperationProjection, WorkflowRunSummary } from "#shared/workflow-orchestration";
import type { I18nApi } from "../../../i18n";
import { workflowObject, workflowText } from "./WorkflowEditorModel";
import { readWorkflowNativeOutput } from "./workflowNativeClient";
import { readVerifiedWorkflowImage } from "./WorkflowNativeResultModel";

export function WorkflowNativeResultPanel({ projectId, run, node, i18n }: { projectId: string; run: WorkflowRunSummary; node: Extract<WorkflowNode, { kind: "operation" }>; i18n: I18nApi }) {
  const t = (key: string) => i18n.t(`workflowLineage.run.${key}` as never);
  const [data, setData] = useState<WorkflowNativeOutputRead | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(false);
  const [image, setImage] = useState<string | null>(null), [progress, setProgress] = useState<{ bytes: number; total: number } | null>(null);
  const active = useRef<AbortController | null>(null), imageUrl = useRef<string | null>(null);
  const scope = JSON.stringify([projectId, run.runId, run.workflowVersion, run.attempt, node.id]);
  const mountedScope = useRef(scope); mountedScope.current = scope;
  const awaitingReceipt = run.nodeId === node.id && ["ready", "invoking", "waiting_native", "cancel_requested"].includes(run.status)
    && !(run.progress?.entries ?? []).some(entry => entry.nodeId === node.id && entry.kind === "native_completed");
  function clearImage() { if (imageUrl.current) URL.revokeObjectURL(imageUrl.current); imageUrl.current = null; setImage(null); }
  useEffect(() => {
    active.current?.abort(); clearImage(); setData(null); setError(false); setBusy(false); setProgress(null);
    return () => { active.current?.abort(); if (imageUrl.current) URL.revokeObjectURL(imageUrl.current); imageUrl.current = null; };
  }, [scope]);
  async function read(selection: WorkflowOperationProjection, signal: AbortSignal) {
    const response = await readWorkflowNativeOutput(projectId, run.runId, node.id, selection, signal);
    signal.throwIfAborted();
    if (mountedScope.current !== scope || response.runId !== run.runId || response.nodeId !== node.id) throw new Error("native_result_scope_changed");
    return response;
  }
  async function load(selection = node.output) {
    active.current?.abort(); const controller = new AbortController(); active.current = controller; setBusy(true); setError(false); setData(null); clearImage();
    try { const result = await read(selection, controller.signal); if (!controller.signal.aborted) setData(result); }
    catch { if (!controller.signal.aborted) { setError(true); clearImage(); } }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function loadImage() {
    active.current?.abort(); const controller = new AbortController(); active.current = controller; setBusy(true); setError(false); clearImage(); setProgress(null);
    try {
      const bytes = await readVerifiedWorkflowImage(offset => read({ kind: "png_window", offset, limit: 131072 }, controller.signal), controller.signal,
        (bytes, total) => { if (!controller.signal.aborted && mountedScope.current === scope) setProgress({ bytes, total }); });
      controller.signal.throwIfAborted();
      if (mountedScope.current !== scope) throw new Error("native_result_scope_changed");
      const url = URL.createObjectURL(new Blob([bytes.buffer], { type: "image/png" })); imageUrl.current = url; setImage(url);
    } catch { if (!controller.signal.aborted) { setError(true); setData(null); clearImage(); } }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  const output = workflowObject(data?.output), result = workflowObject(output.result), projection = workflowObject(result.projection);
  const records = Array.isArray(projection.records) ? projection.records.map(workflowObject) : [];
  const nextOrdinal = Number.isSafeInteger(projection.nextOrdinal) ? Number(projection.nextOrdinal) : null;
  return <section className="workflow-native-result" aria-label={t("nativeResult")}>
    <h4>{t("nativeResult")} · {node.label}</h4>
    <button type="button" disabled={busy || awaitingReceipt} onClick={() => void load()}>{t("nativeRead")}</button>
    {node.output.kind === "png_window" ? <button type="button" disabled={busy || awaitingReceipt} onClick={() => void loadImage()}>{t("nativeViewImage")}</button> : null}
    {awaitingReceipt ? <p role="status">{i18n.t("workflowLineage.run.status.waiting_native")}</p> : null}
    {busy ? <p role="status">{t("loading")}{progress ? ` · ${i18n.number(progress.bytes)} / ${i18n.number(progress.total)} ${t("nativeBytes")}` : ""}</p> : null}
    {error ? <p role="alert">{t("nativeUnavailable")}</p> : null}
    {data?.status === "working" ? <p role="status">{i18n.t("workflowLineage.run.status.waiting_native")}</p> : null}
    {data?.isError ? <p role="alert">{t("nativeFailed")}</p> : null}
    {result.kind === "png_byte_window" ? <p>{t("nativeImageWindow")} · {i18n.number(Number(result.returnedBytes))} / {i18n.number(Number(result.totalBytes))} {t("nativeBytes")}</p> : null}
    {result.kind === "native_index_projection" ? <>
      <p>{t("nativeIndexCount")} {i18n.number(records.length)}</p>
      <div className="workflow-native-result-table"><table><thead><tr><th>{t("nativeKind")}</th><th>{t("nativeText")}</th></tr></thead>
        <tbody>{records.map((row, index) => <tr key={workflowText(row.id) || index}><td>{workflowText(row.kind)}</td><td>{workflowText(row.text) || "—"}</td></tr>)}</tbody></table></div>
      {nextOrdinal !== null && node.output.kind === "native_index" ? <button disabled={busy} type="button" onClick={() => void load({ ...node.output, kind: "native_index", startOrdinal: nextOrdinal })}>{t("nativeNextPage")}</button> : null}
    </> : null}
    {image ? <><img src={image} alt={node.label} /><a href={image} download={`${node.label.replace(/[\\/:*?"<>|]/g, "_") || "workflow-result"}.png`}>{t("nativeDownload")}</a></> : null}
  </section>;
}
