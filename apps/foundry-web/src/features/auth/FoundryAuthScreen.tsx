import { Button, Callout, Spinner } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { BrandMark } from "../../branding/BrandMark";
import { productBrand } from "../../branding/brandConfig";
import { AdminContactDialog } from "../../components/support/AdminContactDialog";
import { useI18n } from "../../i18n/context";
import { useWorkspaceEdition } from "../../shared/WorkspaceEdition";
import type { PlatformAuthSessionResponse } from "../../shared/types";
import { FoundryAuthForm } from "./sign-in/FoundryAuthForm";
import { useFoundryAuthController } from "./sign-in/useFoundryAuthController";
import type { AuthMode } from "./sign-in/foundryAuthModel";
import "./FoundryAuthScreen.css";
import "../../styles/vendor/blueprint-deferred-forms.scss";

type FoundryAuthScreenProps = {
  auth: PlatformAuthSessionResponse | null;
  error: string | null;
  loading: boolean;
  onAuthenticated: (session: PlatformAuthSessionResponse) => void;
  onRetry: () => void;
  onReturnHome?: () => void;
};

export function FoundryAuthScreen({
  auth,
  error,
  loading,
  onAuthenticated,
  onRetry,
  onReturnHome
}: FoundryAuthScreenProps) {
  const i18n = useI18n();
  const { AuthLegalLinks } = useWorkspaceEdition();
  const bootstrap = auth?.auth.bootstrapRequired ?? false;
  const externalProviders = auth?.auth.externalProviders ?? [];
  const selfRegistration = auth?.auth.loginPolicy?.selfRegistration !== false;
  const [mode, setMode] = useState<AuthMode>(bootstrap ? "register" : "signIn");
  useEffect(() => {
    if (bootstrap) setMode("register");
  }, [bootstrap]);
  const controller = useFoundryAuthController({ bootstrap, mode, onModeChange: setMode, onAuthenticated });
  const [adminContactOpen, setAdminContactOpen] = useState(false);
  const { copy } = controller;

  return (
    <main className="auth-shell auth-shell--foundry" data-auth-mode={bootstrap ? "bootstrap" : mode}>
      <section className="auth-hero-panel" aria-label={i18n.t("foundryAuth.identityHeroAria")}>
        <header className="auth-topbar">
          <a className="auth-brand-link" href={productBrand.homepageHref} aria-label={productBrand.productName} onClick={onReturnHome ? (event) => {
            event.preventDefault();
            onReturnHome();
          } : undefined}>
            <BrandMark className="auth-brand-mark" decorative mark={productBrand.shellMark} />
            <span>{productBrand.productName}</span>
          </a>
          {onReturnHome ? <button className="auth-topbar-link" type="button" onClick={onReturnHome}>{i18n.t("foundryAuth.returnHome")}</button> : null}
        </header>

        <div className="auth-hero-copy">
          <p className="auth-kicker">{i18n.t("foundryAuth.kicker.enterpriseIdentity")}</p>
          <h1>{copy.heroTitle}</h1>
          <p>{copy.heroBody}</p>
        </div>

        <div className="auth-evidence-grid" aria-hidden="true">
          <div><strong>01</strong><span>{i18n.t("foundryAuth.evidence.account")}</span></div>
          <div><strong>02</strong><span>{i18n.t("foundryAuth.evidence.sessions")}</span></div>
          <div><strong>03</strong><span>{i18n.t("foundryAuth.evidence.permissions")}</span></div>
        </div>
      </section>

      <section className="auth-panel auth-panel--foundry" aria-label={copy.panelTitle}>
        <div className="auth-card auth-form-card">
          <div className="auth-card__heading">
            <div><p className="auth-kicker">{copy.panelKicker}</p><h2>{copy.panelTitle}</h2></div>
            {!bootstrap ? (
              <div className="auth-mode-switch" role="tablist" aria-label={i18n.t("foundryAuth.mode.aria")}>
                <button aria-selected={mode === "signIn"} className={mode === "signIn" ? "is-active" : ""} role="tab" type="button" onClick={() => setMode("signIn")}>
                  {i18n.t("foundryAuth.mode.signIn")}
                </button>
                {selfRegistration ? (
                  <button aria-selected={mode === "register"} className={mode === "register" ? "is-active" : ""} role="tab" type="button" onClick={() => setMode("register")}>
                    {i18n.t("foundryAuth.mode.register")}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          <p className="auth-card-copy">{copy.panelBody}</p>

          {error ? (
            <Callout intent="danger" icon="error" title={i18n.t("foundryAuth.serviceUnavailable")}>
              <span>{error}</span>
              <Button minimal small icon="refresh" onClick={onRetry}>{i18n.t("foundryAuth.retry")}</Button>
            </Callout>
          ) : null}

          {loading ? (
            <div className="auth-loading"><Spinner size={18} /><span>{i18n.t("foundryAuth.checkingSession")}</span></div>
          ) : (
            <FoundryAuthForm bootstrap={bootstrap} mode={mode} onModeChange={setMode} controller={controller} externalProviders={externalProviders} />
          )}
          {AuthLegalLinks ? <AuthLegalLinks /> : null}
        </div>

        <div className="auth-help-row">
          {!bootstrap && !loading && mode === "signIn" ? (
            <button type="button" onClick={() => setMode("recover")}>{i18n.t("foundryAuth.forgotPassword")}</button>
          ) : null}
          <button type="button" onClick={() => setAdminContactOpen(true)}>{i18n.t("foundryAuth.help")}</button>
          <button type="button" onClick={() => setAdminContactOpen(true)}>{i18n.t("foundryAuth.contactAdmin")}</button>
        </div>
        <AdminContactDialog account={auth?.user ?? null} open={adminContactOpen} source={`auth:${bootstrap ? "bootstrap" : mode}`} onOpenChange={setAdminContactOpen} />
      </section>
    </main>
  );
}
