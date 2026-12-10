import {Button, Callout, Card, Spinner} from "@blueprintjs/core";
import {useEffect, useRef, useState} from "react";
import {apiGet, apiPost} from "../../../shared/api";
import {useI18n} from "../../../i18n/context";
import {objectExplorerRecordRoute} from "../../object-explorer/public/objectExplorerPublic";

type Reminder = {reminderId: string; objectTypeId: string; objectId: string; dueAt: string; subject: string; body: string};
export function ProjectReminders({projectId}: {projectId: string}) {
  const {t,dateTime} = useI18n();
  const generation = useRef(0);
  const [items, setItems] = useState<Reminder[]>([]), [cursor, setCursor] = useState<string | null>(null);
  const [revision, setRevision] = useState(0), [error, setError] = useState<string | null>(null), [loading, setLoading] = useState(false);
  useEffect(() => {const timer = setInterval(() => setRevision(value => value + 1), 30_000); return () => clearInterval(timer);}, []);
  useEffect(() => {
    const controller = new AbortController(); generation.current++; setLoading(true); setError(null);
    void apiGet<{items: Reminder[]; page: {nextCursor: string | null}}>(`/api/proposals/reminders?projectId=${encodeURIComponent(projectId)}`, {signal: controller.signal})
      .then(result => {if (!controller.signal.aborted) {setItems(result.items); setCursor(result.page.nextCursor);}})
      .catch(error => {if (!controller.signal.aborted) {setItems([]); setError(String(error));}})
      .finally(() => {if (!controller.signal.aborted) setLoading(false);});
    return () => {generation.current++; controller.abort();};
  }, [projectId, revision]);
  async function acknowledge(reminderId: string) {
    try {await apiPost(`/api/proposals/reminders/${encodeURIComponent(reminderId)}/acknowledge?projectId=${encodeURIComponent(projectId)}`, {}); setRevision(value => value + 1);}
    catch (error) {setError(String(error));}
  }
  async function more() {
    if (!cursor || loading) return;
    const requestGeneration = generation.current;
    setLoading(true);
    try {const result = await apiGet<{items: Reminder[]; page: {nextCursor: string | null}}>(`/api/proposals/reminders?projectId=${encodeURIComponent(projectId)}&cursor=${encodeURIComponent(cursor)}`);
      if (generation.current !== requestGeneration) return;
      setItems(previous => [...new Map([...previous, ...result.items].map(item => [item.reminderId, item])).values()]); setCursor(result.page.nextCursor);
    } catch (error) {if (generation.current === requestGeneration) setError(String(error));}
    finally {if (generation.current === requestGeneration) setLoading(false);}
  }
  return <Card>
    <h3>{t("projectReminders.title")}</h3><p>{t("projectReminders.description")}</p>
    {loading ? <Spinner size={16}/> : null}
    {error ? <Callout intent="danger">{error}</Callout> : null}
    {!loading && !error && !items.length ? <p>{t("projectReminders.empty")}</p> : null}
    {items.map(item => <Callout key={item.reminderId} icon="time" style={{marginTop: 8}}>
      <strong>{item.subject}</strong><p>{item.body}</p><p>{dateTime(item.dueAt)}</p>
      <a href={objectExplorerRecordRoute(window.location.origin + "/foundry", {...item, projectId})}>{t("projectReminders.open")}</a>
      <Button minimal onClick={() => void acknowledge(item.reminderId)} text={t("projectReminders.acknowledge")}/>
    </Callout>)}
    {cursor ? <Button minimal disabled={loading} text={t("common.next")} onClick={() => void more()}/> : null}
  </Card>;
}
