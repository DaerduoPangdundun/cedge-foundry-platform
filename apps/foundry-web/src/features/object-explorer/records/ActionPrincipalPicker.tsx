import {Button, Callout, FormGroup, HTMLSelect, Spinner} from "@blueprintjs/core";
import {useEffect, useId, useRef, useState} from "react";
import {loadObjectExplorerActionPrincipals, type ObjectExplorerActionPrincipal, type ObjectExplorerPrincipalCursor} from "../client/objectExplorerClient";
import {useI18n} from "../../../i18n/context";

export function ActionPrincipalPicker({projectId, actionTypeId, parameterId, objectId, label, value, onChange}: {
  projectId: string; actionTypeId: string; parameterId: string; objectId: string; label: string; value: string; onChange: (value: string) => void;
}) {
  const {t} = useI18n(); const id = useId();
  const [items, setItems] = useState<ObjectExplorerActionPrincipal[]>([]);
  const [cursor, setCursor] = useState<ObjectExplorerPrincipalCursor | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    generation.current++;
    const controller = new AbortController();
    setItems([]); setCursor(null); setError(null); setLoading(true);
    void fetchPage(undefined, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setItems(result.items); setCursor(result.page.nextCursor ?? null);
    }).catch(error => {if (!controller.signal.aborted) setError(String(error));})
      .finally(() => {if (!controller.signal.aborted) setLoading(false);});
    return () => {generation.current++; controller.abort();};
  }, [projectId, actionTypeId, parameterId, objectId, reload]);
  function fetchPage(next?: ObjectExplorerPrincipalCursor, signal?: AbortSignal) {
    return loadObjectExplorerActionPrincipals({projectId, actionTypeId, parameterId, objectId, cursor: next, signal});
  }
  async function more() {
    if (!cursor || loading) return; const current = generation.current; setLoading(true); setError(null);
    try {const result = await fetchPage(cursor); if (current !== generation.current) return; setItems(previous => [...new Map([...previous, ...result.items].map(item => [item.userId, item])).values()]); setCursor(result.page.nextCursor ?? null);}
    catch (error) {if (current === generation.current) setError(String(error));} finally {if (current === generation.current) setLoading(false);}
  }
  return <FormGroup label={label} labelFor={id}>
    <HTMLSelect id={id} fill value={value} disabled={loading} onChange={event => onChange(event.currentTarget.value)}>
      <option value="">{t("ontology.objectExplorer.select")}</option>
      {items.map(item => <option key={item.userId} value={item.userId}>{item.displayName}</option>)}
    </HTMLSelect>
    {loading ? <Spinner size={16}/> : null}
    {error ? <Callout intent="danger">{error}<Button icon="refresh" onClick={() => {onChange(""); setReload(value => value + 1);}}/></Callout> : null}
    {cursor ? <Button minimal disabled={loading} rightIcon="chevron-right" text={t("common.next")} onClick={() => void more()}/> : null}
  </FormGroup>;
}
