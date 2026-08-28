import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { type MessageKey } from "../../i18n/core";
import { useI18n } from "../../i18n/context";
import { BrandMark } from "../../branding/BrandMark";
import { LocaleMenu } from "../../components/layout/LocaleMenu";
import { AdminContactDialog } from "../../components/support/AdminContactDialog";
import {
  MARKETING_PRODUCT_HOME_HREF,
  MARKETING_PRODUCT_MARK,
  MARKETING_PRODUCT_NAME,
  MARKETING_PRODUCT_SHOW_SHORT_NAME,
  MARKETING_PRODUCT_SHORT_NAME
} from "./marketingBrand";
import type { MarketingHomeAuthStatus, MarketingLocale, MarketingPublicPage } from "./types";

type MarketingShellProps = {
  authStatus?: MarketingHomeAuthStatus;
  children: ReactNode;
  footerText: string;
  locale: MarketingLocale;
  onLocaleChange: (locale: MarketingLocale) => void;
  onOpenWorkspace: () => void;
  onSignIn: () => void;
  onSignOut: () => void | Promise<void>;
  page: MarketingPublicPage;
  signInLabel: string;
};

const navTargets = [
  { href: "/aip-now", labelKey: "marketing.nav.aipNow", menu: false },
  { href: "/#discover", labelKey: "marketing.nav.capabilities", menu: false },
  { href: "/#connectors", labelKey: "marketing.nav.connectors", menu: false },
  { href: "/#evidence", labelKey: "marketing.nav.governance", menu: false },
  { href: "/pricing", labelKey: "marketing.nav.pricing", menu: false }
] as const satisfies ReadonlyArray<{ href: string; labelKey: MessageKey; menu: boolean }>;

export function MarketingShell({
  authStatus,
  children,
  footerText,
  locale,
  onLocaleChange,
  onOpenWorkspace,
  onSignIn,
  onSignOut,
  page,
  signInLabel
}: MarketingShellProps) {
  const i18n = useI18n();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [adminContactOpen, setAdminContactOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const shell = useMemo(() => ({
    account: i18n.t("marketing.shell.account"),
    authenticated: i18n.t("marketing.shell.authenticated"),
    loadingAccount: i18n.t("marketing.shell.loadingAccount"),
    logout: i18n.t("marketing.shell.logout"),
    primaryNav: i18n.t("marketing.shell.primaryNav"),
    search: i18n.t("marketing.shell.search"),
    support: i18n.t("marketing.shell.support"),
    topbar: i18n.t("marketing.shell.topbar"),
    workspace: i18n.t("marketing.shell.workspace")
  }), [i18n]);
  const accountName = authStatus?.displayName ?? authStatus?.email;
  const accountLabel = authStatus?.loading
    ? shell.loadingAccount
    : authStatus?.authenticated
      ? `${shell.authenticated}${accountName ? ` - ${accountName}` : ""}`
      : signInLabel;

  useEffect(() => {
    if (!accountMenuOpen) return undefined;

    function handlePointerDown(event: PointerEvent) {
      if (!accountMenuRef.current?.contains(event.target as Node)) {
        setAccountMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setAccountMenuOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [accountMenuOpen]);

  function handleAccountClick() {
    if (authStatus?.authenticated) {
      setAccountMenuOpen((open) => !open);
      return;
    }
    onSignIn();
  }

  async function handleSignOut() {
    setAccountMenuOpen(false);
    await onSignOut();
  }

  return (
    <main className="marketing-home" id="top">
      <header className="marketing-topbar" aria-label={shell.topbar}>
        <a className="marketing-brand" href={MARKETING_PRODUCT_HOME_HREF} aria-label={MARKETING_PRODUCT_NAME}>
          <BrandMark className="marketing-brand-mark" decorative mark={MARKETING_PRODUCT_MARK} />
          <span className="marketing-brand-wordmark">
            {MARKETING_PRODUCT_SHOW_SHORT_NAME ? <span className="marketing-brand-name">{MARKETING_PRODUCT_SHORT_NAME}</span> : null}
          </span>
        </a>
        <nav className="marketing-nav-links" aria-label={shell.primaryNav}>
          {navTargets.map((target) => (
            <a
              className={`marketing-nav-item${target.menu ? " has-menu" : ""}${((page === "pricing" && target.href === "/pricing") || (page.startsWith("aip-now") && target.href === "/aip-now")) ? " is-active" : ""}`}
              href={target.href}
              key={target.labelKey}
            >
              <span>{i18n.t(target.labelKey)}</span>
              {target.menu && <span className="marketing-chevron" aria-hidden="true" />}
            </a>
          ))}
        </nav>
        <div className="marketing-top-actions">
          <button className="marketing-utility-button marketing-utility-search" type="button" aria-label={shell.search} title={shell.search}>
            <span aria-hidden="true" />
          </button>
          <button
            className="marketing-utility-button marketing-utility-support"
            type="button"
            aria-label={i18n.t("adminContact.topBar")}
            title={i18n.t("adminContact.topBar")}
            onClick={() => setAdminContactOpen(true)}
          >
            <span aria-hidden="true" />
          </button>
          <LocaleMenu className="marketing-locale-menu" locale={locale} onLocaleChange={onLocaleChange} />
          <div className="marketing-account-menu-wrap" ref={accountMenuRef}>
            <button
              className={`marketing-account-button${authStatus?.authenticated ? " is-authenticated" : ""}`}
              disabled={authStatus?.loading}
              type="button"
              title={accountLabel}
              aria-label={accountLabel}
              aria-expanded={authStatus?.authenticated ? accountMenuOpen : undefined}
              aria-haspopup={authStatus?.authenticated ? "menu" : undefined}
              onClick={handleAccountClick}
            >
              <span className="marketing-account-icon" aria-hidden="true" />
              <span>{accountLabel}</span>
            </button>
            {authStatus?.authenticated && accountMenuOpen && (
              <div className="marketing-account-menu" role="menu">
                <div className="marketing-account-menu-head">
                  <strong>{accountName ?? shell.account}</strong>
                  <span>{authStatus.email ?? shell.authenticated}</span>
                </div>
                <button type="button" role="menuitem" onClick={() => void handleSignOut()}>
                  {shell.logout}
                </button>
              </div>
            )}
          </div>
          <button className="marketing-workspace-button" type="button" onClick={onOpenWorkspace}>
            {shell.workspace}
          </button>
          <a className="marketing-aip-now-button" href="/aip-now">
            {i18n.t("marketing.home.secondaryCta")}
          </a>
        </div>
      </header>

      {children}

      <footer className="marketing-footer">
        <strong>{MARKETING_PRODUCT_NAME}</strong>
        <span>{footerText}</span>
      </footer>

      <AdminContactDialog
        account={authStatus ? { displayName: authStatus.displayName, email: authStatus.email } : null}
        open={adminContactOpen}
        source="marketing-topbar"
        onOpenChange={setAdminContactOpen}
      />
    </main>
  );
}
