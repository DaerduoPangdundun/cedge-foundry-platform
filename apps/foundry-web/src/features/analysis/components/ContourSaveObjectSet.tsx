import { Button, Callout, Dialog, InputGroup } from "@blueprintjs/core";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { saveContourObjectSetSnapshot } from "../services/contourObjectSetSnapshot";
import { useContourObjectBinding } from "./ContourObjectNavigation";

const ContourBatchActions = lazy(() =>
  import("./ContourBatchActions").then(module => ({ default: module.ContourBatchActions }))
);

export function ContourSaveObjectSet({ table, title }: { table: DatasetPreviewTable; title: string }) {
  const binding = useContourObjectBinding();
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState<{ total: number; objectSetId: string } | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    generation.current += 1;
    setOpen(false); setSaved(null); setError(false); setBusy(false); setName(title);
    return () => { generation.current += 1; };
  }, [table, title]);
  const values = binding && table.columns.some(c => c.id === binding.columnId)
    ? table.rows.map(row => row[binding.columnId]) : [];
  if (!binding || !values.length || values.some(value => typeof value !== "string" || !value.trim() || value.length > 2048)) return null;
  const objectIds = [...new Set(values as string[])];
  async function save() {
    if (!binding || busy) return;
    const current = generation.current;
    setBusy(true); setError(false);
    try {
      const result = await saveContourObjectSetSnapshot({ ...binding, name, objectIds });
      if (generation.current === current) setSaved(result);
    } catch {
      if (generation.current === current) setError(true);
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }
  return <>
    <Button icon="database" minimal small onClick={() => setOpen(true)}>{i18n.t("contourAnalysis.saveObjectSet")}</Button>
    <Dialog isOpen={open} title={i18n.t("contourAnalysis.saveObjectSet")} onClose={() => setOpen(false)} canEscapeKeyClose={!busy} canOutsideClickClose={!busy} isCloseButtonShown={!busy}>
      <div style={{ padding: 20, display: "grid", gap: 12, color: "#1c2127" }}>
        <p>{i18n.t("contourAnalysis.objectSetSelection", { count: objectIds.length })}</p>
        <InputGroup aria-label={i18n.t("contourAnalysis.objectSetName")} value={name} disabled={busy || !!saved} onChange={event => setName(event.currentTarget.value)} />
        {error ? <Callout intent="danger">{i18n.t("contourAnalysis.objectSetSaveFailed")}</Callout> : null}
        {saved ? <Callout intent="success" role="status">{i18n.t("contourAnalysis.objectSetSaved", { count: saved.total })}<p><code>{saved.objectSetId}</code></p></Callout> :
          <Button intent="primary" loading={busy} disabled={!name.trim()} onClick={() => void save()}>{i18n.t("contourAnalysis.saveObjectSet")}</Button>}
        {saved ? (
          <Suspense fallback={<span role="status">{i18n.t("common.loading")}</span>}>
            <ContourBatchActions projectId={binding.projectId} objectTypeId={binding.objectTypeId} objectIds={objectIds} collectionName={name} onBusyChange={setBusy} />
          </Suspense>
        ) : null}
      </div>
    </Dialog>
  </>;
}
