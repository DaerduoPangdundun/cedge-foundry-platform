import {FreeApplicationShareControl} from "./sharing/FreeApplicationShareControl";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { PlatformApplicationDirectoryResponse } from "#shared/applications";
import { apiGet, apiPost, API_AUTH_REQUIRED_EVENT } from "../../shared/api";
import type { PlatformAuthSessionResponse } from "../../shared/types";
import { LOCALE_STORAGE_KEY, readStorageItem } from "../../shared/constants";
import { detectLocale, isLocale, type Locale } from "../../i18n/core";
import { I18nProvider, useI18n } from "../../i18n/context";
import { useLocaleI18n } from "../../i18n/useLocaleI18n";
import { useWorkspaceEdition } from "../../shared/WorkspaceEdition";
import { LocaleMenu } from "../../components/layout/LocaleMenu";
import { BrandMark } from "../../branding/BrandMark";
import { productBrand } from "../../branding/brandConfig";
import { platformApplicationRoute } from "../../shared/platform-application-route";
import { cadWorkspacePath } from "../../shared/cad-workspace-route";
import { FreeApplicationRuntime } from "./runtime/FreeApplicationRuntime";
import { freeApplicationEditorPath } from "./editor/freeApplicationStarter";
import { loadFreeApplication } from "./bridge/freeApplicationClient";
import "./FreeApplication.css";

const PublicApplication = lazy(()=>import("./PublicFreeApplicationPage").then(module=>({default:module.PublicFreeApplicationPage})));
const FoundryAuthScreen = lazy(() => import("../auth/FoundryAuthScreen").then(module => ({ default: module.FoundryAuthScreen })));

function ApplicationContent({ locale, platformHeader, platformMessage }: { locale: Locale; platformHeader: ReactNode; platformMessage?: ReactNode }) {
  const i18n = useI18n();
  const route = platformApplicationRoute(window.location.href);
  const slug = route?.slug;
  const [directory, setDirectory] = useState<PlatformApplicationDirectoryResponse | null>(null);
  const [app, setApp] = useState<Awaited<ReturnType<typeof loadFreeApplication>> | null>(null);
  const [error, setError] = useState(""), [loading, setLoading] = useState(true), [attempt, setAttempt] = useState(0);
  const [inlineSharing, setInlineSharing] = useState(false), [shareOpenRequest, setShareOpenRequest] = useState(0);
  const openApplicationShare = useCallback(() => setShareOpenRequest(value => value + 1), []);

  useEffect(() => {
    let active = true;
    setLoading(true); setError(""); setApp(null); setInlineSharing(false);
    const pending = slug ? loadFreeApplication(slug) : apiGet<PlatformApplicationDirectoryResponse>("/api/apps/directory", { retry: false, dedupe: false });
    void pending.then(value => {
      if (!active) return;
      if ("launch" in value) { setApp(value); document.title = `${value.launch.application.title} | ${productBrand.productName}`; }
      else { setDirectory(value); document.title = `${i18n.t("freeApplication.directory")} | ${productBrand.productName}`; }
    }).catch(err => { if (active) setError(err instanceof Error ? err.message : i18n.t("freeApplication.failed")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug, attempt]);

  const hidePlatformHeader = app?.launch.bridge.publicConfiguration?.hidePlatformHeader === true;
  const view = (content: ReactNode) => <>{hidePlatformHeader ? null : platformHeader}{platformMessage}{content}</>;
  if (loading) return view(<main className="free-loading" role="status" aria-busy="true">{i18n.t("freeApplication.loading")}</main>);
  if (error) return view(<main className="free-state"><h1>{i18n.t("freeApplication.unavailable")}</h1><p>{error}</p><button onClick={() => setAttempt(value => value + 1)}>{i18n.t("freeApplication.retry")}</button><a href="/apps">{i18n.t("freeApplication.directory")}</a></main>);
  if (!slug) return view(<main className="free-directory"><p className="free-kicker">FOUNDRY</p><h1>{i18n.t("freeApplication.directory")}</h1><p>{i18n.t("freeApplication.directoryDescription")}</p>
    <div className="free-app-grid">{directory?.apps.map(application => <article className="free-app-card" key={application.slug}>
      <span>{application.maturity === "controlled_trial" ? i18n.t("freeApplication.trial") : i18n.t("freeApplication.available")}</span><h2>{application.title}</h2><p>{application.description}</p>
      {application.availability === "available" ? <a href={application.slug === "cad-cost" ? cadWorkspacePath() : application.launchPath}>{i18n.t("freeApplication.open")} <span aria-hidden="true">↗</span></a> : <p>{i18n.t("freeApplication.unavailable")}</p>}
    </article>)}</div>{directory?.total === 0 ? <p className="free-message">{i18n.t("freeApplication.emptyDirectory")}</p> : null}</main>);
  if (!app) return view(null);
  return view(<><div style={{display:inlineSharing ? "contents" : "flex",justifyContent:"flex-end",padding:"4px 12px"}}><FreeApplicationShareControl launch={app.launch} triggerHidden={inlineSharing} openRequest={shareOpenRequest}/></div><main className={`free-running${hidePlatformHeader ? " is-fullscreen" : ""}`}><FreeApplicationRuntime key={locale} launch={app.launch} html={app.artifact.html} onApplicationShareControl={setInlineSharing} onApplicationShareOpen={openApplicationShare}/></main></>);
}

export function FreeApplicationApp() {
  if(new URLSearchParams(window.location.search).has("applicationShare"))return <Suspense fallback={<main className="free-loading" role="status"/>}><PublicApplication/></Suspense>;
  const editor = window.location.pathname.replace(/\/+$/u, "") === "/free-apps/editor";
  return editor ? <ProjectCodeRedirect /> : <FreeApplicationRuntimeApp />;
}

function ProjectCodeRedirect() {
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    window.location.replace(freeApplicationEditorPath(query.get("projectId") ?? "", query.get("freeApplicationResourceId") ?? query.get("resourceId") ?? ""));
  }, []);
  return <main className="free-loading" aria-busy="true" role="status" />;
}

function FreeApplicationRuntimeApp() {
  const { applicationDirectoryHomeHref = "/foundry/" } = useWorkspaceEdition();
  const [locale, setLocale] = useState<Locale>(() => { const stored = readStorageItem(LOCALE_STORAGE_KEY); return isLocale(stored) ? stored : detectLocale(); });
  const { i18n, ready } = useLocaleI18n(locale);
  const [auth, setAuth] = useState<PlatformAuthSessionResponse | null>(null), [authLoading, setAuthLoading] = useState(true), [authError, setAuthError] = useState<string | null>(null);
  const authLifecycle = useRef({ active: false, generation: 0 });
  const acceptAuth = useCallback((session: PlatformAuthSessionResponse | null) => {
    const lifecycle = authLifecycle.current;
    if (!lifecycle.active) return;
    lifecycle.generation += 1;
    setAuth(session); setAuthLoading(false); setAuthError(null);
  }, []);
  const loadAuth = useCallback(async () => {
    const lifecycle = authLifecycle.current;
    if (!lifecycle.active) return;
    const generation = ++lifecycle.generation;
    const current = () => lifecycle.active && lifecycle.generation === generation;
    setAuthLoading(true); setAuthError(null);
    try {
      const session = await apiGet<PlatformAuthSessionResponse>("/api/auth/session", { retry: false, dedupe: false, suppressAuthRequired: true });
      if (current()) setAuth(session);
    } catch (err) {
      if (current()) setAuthError(err instanceof Error ? err.message : i18n.t("freeApplication.failed"));
    } finally { if (current()) setAuthLoading(false); }
  }, [i18n]);
  const logout = useCallback(async () => {
    const lifecycle = authLifecycle.current;
    if (!lifecycle.active) return;
    const generation = ++lifecycle.generation;
    const current = () => lifecycle.active && lifecycle.generation === generation;
    try {
      await apiPost("/api/auth/logout");
      if (current()) acceptAuth(null);
    } catch (err) {
      if (current()) setAuthError(err instanceof Error ? err.message : i18n.t("freeApplication.failed"));
    }
  }, [acceptAuth, i18n]);
  useEffect(() => {
    authLifecycle.current.active = true;
    void loadAuth();
    return () => { authLifecycle.current.active = false; authLifecycle.current.generation += 1; };
  }, [loadAuth]);
  useEffect(() => {
    document.documentElement.lang = locale;
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  }, [locale]);
  useEffect(() => {
    const syncLocale = () => {
      const stored = readStorageItem(LOCALE_STORAGE_KEY);
      if (isLocale(stored)) setLocale(stored);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea === window.localStorage && event.key === LOCALE_STORAGE_KEY && isLocale(event.newValue)) {
        setLocale(event.newValue);
      }
    };
    const onVisibility = () => { if (document.visibilityState === "visible") syncLocale(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", syncLocale);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", syncLocale);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  useEffect(() => {
    const expired = () => { acceptAuth(null); void loadAuth(); };
    window.addEventListener(API_AUTH_REQUIRED_EVENT, expired);
    return () => window.removeEventListener(API_AUTH_REQUIRED_EVENT, expired);
  }, [acceptAuth, loadAuth]);
  if (!ready || authLoading) return <main className="free-loading" aria-busy="true" role="status" />;
  if (!auth?.authenticated || !(auth.user || auth.principal)) return <I18nProvider value={i18n}><Suspense fallback={<main className="free-loading" />}><FoundryAuthScreen auth={auth} error={authError} loading={authLoading} onAuthenticated={acceptAuth} onRetry={() => void loadAuth()} onReturnHome={() => window.location.assign(applicationDirectoryHomeHref)} /></Suspense></I18nProvider>;
  return <I18nProvider value={i18n}><div className="free-application-shell">
    <ApplicationContent locale={locale} platformMessage={authError ? <div className="free-message is-error" role="alert">{authError}</div> : null} platformHeader={<header className="free-topbar"><a className="free-brand" href="/apps"><BrandMark className="free-brand-mark" decorative mark={productBrand.shellMark} /><span>{productBrand.productName}</span></a>
      <nav><a href="/apps">{i18n.t("freeApplication.directory")}</a></nav>
      <div className="free-account"><LocaleMenu locale={locale} onLocaleChange={setLocale} /><button onClick={() => void logout()}>{i18n.t("freeApplication.signOut")}</button></div>
    </header>} />
  </div></I18nProvider>;
}
