import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { apiGet, apiPost } from "../shared/api";
import { LOCALE_STORAGE_KEY, readStorageItem } from "../shared/constants";
import { detectLocale, isLocale, type Locale } from "../i18n/core";
import { I18nProvider } from "../i18n/context";
import { useLocaleI18n } from "../i18n/useLocaleI18n";
import { MarketingHome } from "../features/marketing-home/MarketingHome";
import type { MarketingPublicPage } from "../features/marketing-home/types";
import type { PlatformAuthSessionResponse } from "../shared/types";

export { isMarketingHomeRoute, marketingPublicPage } from "./PublicMarketingRoutes";

const FoundryAuthScreen = lazy(() =>
  import("../features/auth/FoundryAuthScreen").then((module) => ({ default: module.FoundryAuthScreen }))
);

export function isVerifiedMarketingAuthSession(session: PlatformAuthSessionResponse | null): boolean {
  return session?.authenticated === true && Boolean(session.user || session.principal);
}

function openFoundryWorkspace(): void {
  window.location.assign("/foundry/?section=overview");
}

export function PublicMarketingApp({ page }: { page: MarketingPublicPage }) {
  const [authSession, setAuthSession] = useState<PlatformAuthSessionResponse | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authVisible, setAuthVisible] = useState(false);
  const [locale, setLocale] = useState<Locale>(() => {
    const stored = readStorageItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : detectLocale();
  });
  const { i18n, ready: i18nReady } = useLocaleI18n(locale);

  useEffect(() => {
    document.documentElement.lang = locale;
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  }, [locale]);

  const loadPublicAuthSession = useCallback(async (options?: { silent?: boolean }) => {
    setAuthLoading(true);
    if (!options?.silent) setAuthError(null);
    try {
      setAuthSession(await apiGet<PlatformAuthSessionResponse>("/api/auth/session"));
    } catch (err) {
      setAuthSession(null);
      if (!options?.silent) {
        setAuthError(err instanceof Error ? err.message : i18n.t("foundryAuth.error.sessionLoadFailed"));
      }
    } finally {
      setAuthLoading(false);
    }
  }, [i18n]);

  useEffect(() => {
    void loadPublicAuthSession({ silent: true });
  }, [loadPublicAuthSession]);

  if (!i18nReady) {
    return <main className="marketing-shell"><div aria-busy="true" className="loading-state" /></main>;
  }

  function openMarketingSignIn() {
    setAuthVisible(true);
    void loadPublicAuthSession();
  }

  async function handleMarketingSignOut() {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await apiPost("/api/auth/logout");
      setAuthSession(null);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : i18n.t("foundryAuth.error.logoutFailed"));
    } finally {
      setAuthLoading(false);
    }
  }

  if (authVisible) {
    return (
      <I18nProvider value={i18n}>
        <Suspense fallback={<main className="auth-shell auth-shell--foundry"><div className="loading-state">{i18n.t("foundryAuth.loading")}</div></main>}>
          <FoundryAuthScreen
            auth={authSession}
            error={authError}
            loading={authLoading}
            onAuthenticated={(session) => {
              setAuthSession(session);
              setAuthError(null);
              setAuthVisible(false);
            }}
            onReturnHome={() => setAuthVisible(false)}
            onRetry={() => void loadPublicAuthSession()}
          />
        </Suspense>
      </I18nProvider>
    );
  }

  const displayName = authSession?.user?.displayName
    ?? authSession?.principal?.displayName
    ?? authSession?.user?.username
    ?? authSession?.principal?.id;
  const email = authSession?.user?.email ?? authSession?.user?.username ?? authSession?.principal?.id;
  const authenticated = isVerifiedMarketingAuthSession(authSession);

  return (
    <I18nProvider value={i18n}>
      <MarketingHome
        authStatus={{
          authenticated,
          displayName,
          email,
          loading: authLoading
        }}
        locale={locale}
        onLocaleChange={setLocale}
        onOpenWorkspace={openFoundryWorkspace}
        onSignIn={openMarketingSignIn}
        onSignOut={handleMarketingSignOut}
        page={page}
      />
    </I18nProvider>
  );
}
