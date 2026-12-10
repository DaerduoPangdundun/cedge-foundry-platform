import {FreeApplicationShareControl} from "../sharing/FreeApplicationShareControl";
import {Button} from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PlatformProjectResourceListResponse, FileExplorerRecord, Selection } from "../../../shared/types";
import { apiGet } from "../../../shared/api";
import { cadWorkspacePath } from "../../../shared/cad-workspace-route";
import { navigateToPlatformAssetNode } from "../../../shared/platform-asset-navigation";
import { useI18n } from "../../../i18n/context";
import { useProductApplicationHome, useProductContextActions, useProductContextMenu } from "../../../components/layout/ProductContextActions";
import { FreeApplicationRuntime } from "../runtime/FreeApplicationRuntime";
import { loadFreeApplication } from "./freeApplicationClient";
import { projectFreeApplications, type ProjectFreeApplication } from "./freeApplicationWorkspaceModel";
import "../FreeApplication.css";

/** Application construction is a launcher. Source and publication management live in project Code Repositories. */
export function FreeApplicationWorkspace({ projectContext, query, selection, onSelect }: {
  projectContext?: FileExplorerRecord | null;
  query: string;
  selection: Selection;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n(), projectId = projectContext?.id ?? "";
  const [apps, setApps] = useState<ProjectFreeApplication[]>([]), [loading, setLoading] = useState(true);
  const [app, setApp] = useState<Awaited<ReturnType<typeof loadFreeApplication>> | null>(null);
  const [error, setError] = useState(""), [attempt, setAttempt] = useState(0), [selectedSlug, setSelectedSlug] = useState("");
  const [inlineSharing, setInlineSharing] = useState(false), [shareOpenRequest, setShareOpenRequest] = useState(0);
  const openApplicationShare = useCallback(() => setShareOpenRequest(value => value + 1), []);
  const onSelectRef = useRef(onSelect), generation = useRef(0);
  onSelectRef.current = onSelect;
  const returnToDirectory = useCallback(() => {
    generation.current += 1; setApp(null); setSelectedSlug(""); setLoading(false); setError(""); setInlineSharing(false);
    onSelectRef.current(null);
    const url = new URL(window.location.href); url.searchParams.delete("freeApp");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);
  const openCadWorkspace = useCallback(() => {
    if (!projectId) return;
    generation.current += 1; setApp(null); setSelectedSlug(""); setLoading(false); setError(""); setInlineSharing(false);
    onSelectRef.current(null);
    navigateToPlatformAssetNode({ route: cadWorkspacePath(projectId) });
  }, [projectId]);
  useProductApplicationHome(returnToDirectory);
  const actions = useMemo(() => app ? <div className="free-app-header-actions"><FreeApplicationShareControl launch={app.launch} triggerHidden={inlineSharing} openRequest={shareOpenRequest}/><Button small outlined onClick={returnToDirectory} text={i18n.t("freeApplication.switchApplication")}/></div> : null, [app, i18n, returnToDirectory, inlineSharing, shareOpenRequest]);
  useProductContextActions(actions);
  useProductContextMenu(null);

  useEffect(() => {
    let active = true;
    generation.current += 1; setApp(null); setSelectedSlug(""); setLoading(true); setError("");
    if (!projectId) { setApps([]); setLoading(false); return; }
    const loaded: PlatformProjectResourceListResponse["items"] = [];
    void (async () => {
      let cursor: string | undefined;
      do {
        const query = new URLSearchParams({ resourceType: "runtime-free-application", limit: "100", ...(cursor ? { cursor } : {}) });
        const page = await apiGet<PlatformProjectResourceListResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources?${query}`, { retry: false, dedupe: false });
        loaded.push(...page.items); cursor = page.page.nextCursor ?? undefined;
      } while (cursor && loaded.length < 500);
      if (!active) return;
      const entries = projectFreeApplications(loaded, projectId);
      onSelectRef.current(null);
      setApps(entries);
      const urlSlug = new URL(window.location.href).searchParams.get("freeApp");
      setSelectedSlug(entries.some(item => item.publication.slug === urlSlug) ? urlSlug! : entries.length === 1 ? entries[0].publication.slug : "");
    })().catch(err => { if (active) setError(err instanceof Error ? err.message : i18n.t("freeApplication.failed")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; generation.current += 1; };
  }, [projectId, attempt]);

  useEffect(() => {
    if (!selectedSlug || !projectId) return;
    if (selectedSlug === "cad-cost") {
      if (apps.some(item => item.projectId === projectId && item.publication.slug === selectedSlug)) openCadWorkspace();
      return;
    }
    const currentGeneration = ++generation.current;
    setLoading(true); setError(""); setApp(null);
    void loadFreeApplication(selectedSlug).then(value => {
      if (generation.current !== currentGeneration) return;
      const entry = apps.find(item => item.publication.slug === selectedSlug);
      if (!entry || value.launch.binding.projectId !== projectId || value.launch.binding.resourceId !== entry.resourceId) throw new Error(i18n.t("freeApplication.missingBinding"));
      setApp(value);
      onSelectRef.current({ type: "freeApplication", id: value.launch.binding.resourceId,
        payload: { title: value.launch.application.title, slug: selectedSlug, projectId, resourceId: value.launch.binding.resourceId } });
      const url = new URL(window.location.href); url.searchParams.set("freeApp", selectedSlug);
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }).catch(err => { if (generation.current === currentGeneration) setError(err instanceof Error ? err.message : i18n.t("freeApplication.failed")); })
      .finally(() => { if (generation.current === currentGeneration) setLoading(false); });
    return () => { if (generation.current === currentGeneration) generation.current += 1; };
  }, [selectedSlug, projectId, openCadWorkspace, apps]);

  useEffect(() => {
    if (selection?.type !== "freeApplication") return;
    const payload = selection.payload as Record<string, unknown>;
    if (payload?.projectId === projectId && typeof payload.slug === "string" && apps.some(item => item.publication.slug === payload.slug)) setSelectedSlug(payload.slug);
  }, [selection, projectId, apps]);

  if (loading) return <section className="free-app-workspace free-loading" aria-busy="true" role="status">{i18n.t("freeApplication.loading")}</section>;
  if (error) return <section className="free-app-workspace free-state"><h1>{i18n.t("freeApplication.unavailable")}</h1><p role="alert">{error}</p><button onClick={() => { setAttempt(value => value + 1); }}>{i18n.t("freeApplication.retry")}</button><button onClick={returnToDirectory}>{i18n.t("freeApplication.directory")}</button></section>;
  if (app) return <section className="free-app-workspace"><FreeApplicationRuntime launch={app.launch} html={app.artifact.html} onApplicationShareControl={setInlineSharing} onApplicationShareOpen={openApplicationShare}/></section>;
  const term = query.trim().toLocaleLowerCase();
  const filtered = apps.filter(item => `${item.publication.title} ${item.publication.description}`.toLocaleLowerCase().includes(term));
  return <section className="free-app-workspace"><div className="free-directory"><h1>{i18n.t("freeApplication.chooseApplication")}</h1><p>{i18n.t("freeApplication.directoryDescription")}</p><div className="free-app-grid">{filtered.map(item => <article className="free-app-card" key={item.resourceId}><h2>{item.publication.title}</h2><p>{item.publication.description}</p><button onClick={() => setSelectedSlug(item.publication.slug)}>{i18n.t("freeApplication.open")} ↗</button></article>)}</div>{apps.length === 0 ? <p className="free-message">{i18n.t("freeApplication.emptyDirectory")}</p> : null}</div></section>;
}
