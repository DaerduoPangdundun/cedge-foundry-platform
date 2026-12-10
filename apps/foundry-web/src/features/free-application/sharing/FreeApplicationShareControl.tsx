import {Button} from "@blueprintjs/core";
import {useEffect, useRef, useState} from "react";
import type {PlatformApplicationLaunchResponse} from "#shared/applications";
import {apiGet, apiPost} from "../../../shared/api";
import {useI18n} from "../../../i18n/context";
import {FreeApplicationShareDialog, type FreeApplicationShareLink} from "./FreeApplicationShareDialog";
import {freeApplicationShareCopy} from "./freeApplicationShareCopy";

export function FreeApplicationShareControl({launch, triggerHidden = false, openRequest = 0}: {launch: PlatformApplicationLaunchResponse; triggerHidden?: boolean; openRequest?: number}) {
  const i18n = useI18n(), copy = freeApplicationShareCopy(i18n.locale);
  const [open, setOpen] = useState(false), [links, setLinks] = useState<FreeApplicationShareLink[]>([]);
  const [url, setUrl] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState<string | null>(null);
  const [days, setDays] = useState(7), [consent, setConsent] = useState(false), [copied, setCopied] = useState(false), [listFailed, setListFailed] = useState(false);
  const generation = useRef(0);
  const lastOpenRequest = useRef(openRequest);
  const path = `/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/application-shares`;
  const query = new URLSearchParams({projectId: launch.binding.projectId, version: String(launch.binding.applicationVersion)});
  useEffect(() => {
    generation.current += 1; setOpen(false); setUrl(""); setError(""); setBusy(null); setLinks([]);
    return () => { generation.current += 1; };
  }, [launch.binding.resourceId, launch.binding.projectId, launch.binding.applicationVersion]);

  async function refresh(current: number) {
    const response = await apiGet<{shares: FreeApplicationShareLink[]}>(`${path}?${query}`, {retry: false, dedupe: false});
    if (generation.current === current) { setLinks(response.shares); setListFailed(false); }
  }
  async function perform(operation: string, work: (current: number) => Promise<void>) {
    const current = generation.current; setBusy(operation); setError("");
    try { await work(current); }
    catch (e) { if (generation.current === current) { setError(e instanceof Error ? e.message : copy.failed); if (operation === "load") setListFailed(true); } }
    finally { if (generation.current === current) setBusy(null); }
  }
  function show() {
    generation.current += 1; setOpen(true); setUrl(""); setError(""); setConsent(false); setCopied(false); setLinks([]); setListFailed(false);
    void perform("load", refresh);
  }
  useEffect(() => {
    if (lastOpenRequest.current === openRequest) return;
    lastOpenRequest.current = openRequest;
    show();
  }, [openRequest, show]);
  function close() { generation.current += 1; setOpen(false); setBusy(null); }
  async function create(current: number) {
    const value = await apiPost<{url: string}>(`${path}?${query}`, {title: launch.application.title, expiresAt: new Date(Date.now() + days * 86400000).toISOString()});
    if (generation.current !== current) return;
    const link = new URL(value.url, window.location.origin);
    if (link.origin !== window.location.origin) throw new Error(copy.failed);
    setUrl(link.href); setCopied(false);
    try { await refresh(current); } catch (e) { if (generation.current === current) setListFailed(true); throw e; }
  }
  async function copyLink() {
    const current = generation.current; setError("");
    try { await navigator.clipboard.writeText(url); if (generation.current === current) setCopied(true); }
    catch { if (generation.current === current) setError(copy.copyFallback); }
  }
  return <>
    {triggerHidden ? null : <Button small outlined icon="share" onClick={show} text={copy.share}/>}
    <FreeApplicationShareDialog launch={launch} open={open} links={links} url={url} error={error} copied={copied} busy={busy} listFailed={listFailed}
      days={days} consent={consent} onDaysChange={setDays} onConsentChange={setConsent} onClose={close}
      onCreate={() => void perform("create", create)} onCopy={() => void copyLink()} onRetry={() => void perform("load", refresh)}
      onRevoke={id => void perform(`revoke:${id}`, async current => {
        await apiPost(`${path}/${encodeURIComponent(id)}/revoke?${query}`, {});
        if (generation.current !== current) return;
        setLinks(previous => previous.filter(link => link.shareId !== id));
        setUrl(""); setCopied(false); await refresh(current);
      })}/>
  </>;
}
