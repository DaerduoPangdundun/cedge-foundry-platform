import {Button, Callout} from "@blueprintjs/core";
import {useEffect, useRef, useState} from "react";
import type {MachineryRetainedHistoryResponse, MachineryObjectEditHistoryResponse} from "#shared/machinery";
import {apiPost} from "../../../shared/api";
import {useI18n} from "../../../i18n/context";

export function MachineryRetainedHistory({projectId, objectTypeId, statePropertyId, editHistory = false}: {
  projectId:string; objectTypeId:string; statePropertyId:string; editHistory?:boolean;
}) {
  const i18n = useI18n();
  const prefix = editHistory ? "machinery.objectEditHistory" : "machinery.retainedHistory";
  const [result, setResult] = useState<MachineryRetainedHistoryResponse | MachineryObjectEditHistoryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    generation.current++; setResult(null); setError(null); setLoading(false);
    return () => {generation.current++;};
  }, [projectId, objectTypeId, statePropertyId, editHistory]);
  async function inspect() {
    const current = ++generation.current;
    setLoading(true); setResult(null); setError(null);
    try {
      const response = await apiPost<MachineryRetainedHistoryResponse | MachineryObjectEditHistoryResponse>(
        `/api/machinery/process-log/${editHistory ? "object-edit-history" : "retained-history"}?projectId=${encodeURIComponent(projectId)}`,
        {processObjectTypeId:objectTypeId, statePropertyId}
      );
      if (generation.current === current) setResult(response);
    } catch (cause) {
      if (generation.current === current) setError(cause instanceof Error ? cause.message : i18n.t("machinery.retainedHistory.failed"));
    } finally {if (generation.current === current) setLoading(false);}
  }
  function download() {
    if (!result) return;
    const journal = result.kind === "machinery_object_edit_history";
    const columns = journal
      ? ["evidenceId", "processId", "kind", "oldState", "newState", "committedAt", "transactionId", "previousTransactionId", "sequence", "actor", "actionTypeId", "actionTypeVersion"]
      : ["evidenceId", "processId", "kind", "oldState", "newState", "observedAt", "transactionId", "previousTransactionId"];
    const cell = (value: unknown) => {
      const text = String(value ?? "");
      // Evidence identifiers/states may be user-controlled; make spreadsheet export inert.
      const safe = /^\s*[=+\-@]/.test(text) || /^[\t\r]/.test(text) ? `'${text}` : text;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    const rows:Record<string,unknown>[] = result.rows.map(row => ({...row}));
    const extraColumns = journal ? ["initialHistoryUnknown", "gapCount"] : [];
    const extras = journal ? [true, result.coverage.gapCount] : [];
    const lines = [[...columns, "completeProcessHistory", "accessFiltered", ...extraColumns].map(cell).join(","),
      ...rows.map(row => [...columns.map(key => row[key]), false, result.coverage.accessFiltered, ...extras].map(cell).join(","))];
    const url = URL.createObjectURL(new Blob(["\uFEFF", lines.join("\r\n")], {type:"text/csv;charset=utf-8"}));
    const link = document.createElement("a"); link.href = url; link.download = journal ? "object-edit-transitions.csv" : "retained-process-observations.csv";
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <Callout icon="history" title={i18n.t(`${prefix}.title`)}>
    <p>{i18n.t(`${prefix}.boundary`)}</p>
    <Button icon="search" loading={loading} onClick={() => void inspect()}>{i18n.t(`${prefix}.inspect`)}</Button>
    {error ? <p role="alert">{error}</p> : null}
    {result ? <>
      <p>{result.kind === "machinery_object_edit_history"
        ? i18n.t("machinery.objectEditHistory.summary", {transactions:result.coverage.transactionCount, rows:result.rows.length, gaps:result.coverage.gapCount})
        : i18n.t("machinery.retainedHistory.summary", {transactions:result.coverage.transactionCount, rows:result.rows.length})}</p>
      {result.coverage.from && result.coverage.through ? <p>
        {i18n.dateTime(result.coverage.from, {dateStyle:"medium",timeStyle:"medium"})} — {i18n.dateTime(result.coverage.through, {dateStyle:"medium",timeStyle:"medium"})}
      </p> : null}
      {result.coverage.accessFiltered ? <p>{i18n.t("machinery.retainedHistory.filtered")}</p> : null}
      <Button icon="download" disabled={!result.rows.length} onClick={download}>{i18n.t(`${prefix}.export`)}</Button>
    </> : null}
  </Callout>;
}
