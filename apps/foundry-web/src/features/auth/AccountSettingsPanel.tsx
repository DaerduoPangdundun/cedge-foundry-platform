import { Callout, DialogBody, Icon } from "@blueprintjs/core";
import { useLayoutEffect, useRef } from "react";
import { LocalizedDialog } from "../../components/LocalizedDialog";
import { useI18n } from "../../i18n/context";
import type { PlatformAuthSessionResponse } from "../../shared/types";
import { AccountSettingsNavigation } from "./account-settings/AccountSettingsNavigation";
import { AccountSettingsProfileView } from "./account-settings/AccountSettingsProfileView";
import { AccountSettingsSecurityView } from "./account-settings/AccountSettingsSecurityView";
import { AccountSettingsSessionsView } from "./account-settings/AccountSettingsSessionsView";
import {
  ACCOUNT_SETTINGS_VIEW_ICONS,
  accountAdministrationTargets
} from "./account-settings/accountSettingsModel";
import type { AccountAdministrationTarget } from "./account-settings/accountSettingsTypes";
import { useAccountSettingsController } from "./account-settings/useAccountSettingsController";
import "./AccountSettingsPanel.css";
import "../../styles/vendor/blueprint-deferred-forms.scss";

export type { AccountAdministrationTarget } from "./account-settings/accountSettingsTypes";

export function AccountSettingsPanel({
  open,
  session,
  onClose,
  onLogout,
  onOpenAdministration,
  onSessionRefresh,
  securityEnrollmentRequired = false
}: {
  open: boolean;
  session: PlatformAuthSessionResponse | null;
  onClose: () => void;
  onLogout: () => void;
  onOpenAdministration: (target: AccountAdministrationTarget) => void;
  onSessionRefresh: (session: PlatformAuthSessionResponse) => void;
  securityEnrollmentRequired?: boolean;
}) {
  const i18n = useI18n();
  const controller = useAccountSettingsController({ open, session, onSessionRefresh });
  const { error, message, setView, user, view } = controller;
  const mainRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (!open || !mainRef.current) return;
    mainRef.current.scrollTop = 0;
  }, [open, view]);

  function openAdministration(target: AccountAdministrationTarget) {
    onClose();
    onOpenAdministration(target);
  }

  const viewTitle = view === "profile"
    ? i18n.t("account.nav.profile")
    : view === "security"
      ? i18n.t("account.nav.security")
      : i18n.t("account.nav.sessions");
  const viewSubtitle = view === "profile"
    ? i18n.t("account.subtitle.profile")
    : view === "security"
      ? i18n.t("account.subtitle.security")
      : i18n.t("account.subtitle.sessions");

  return (
    <LocalizedDialog
      className="account-center-dialog"
      icon="user"
      isOpen={open}
      portalClassName="account-center-dialog-portal"
      title={i18n.t("account.settings.title")}
      onClose={onClose}
    >
      <DialogBody className="account-center-dialog-body">
        <AccountSettingsNavigation
          administrationTargets={accountAdministrationTargets(session)}
          user={user}
          view={view}
          onOpenAdministration={openAdministration}
          onSelectView={setView}
        />

        <main className="account-center-main" ref={mainRef}>
          <header className="account-center-page-header">
            <span className="account-center-page-icon"><Icon icon={ACCOUNT_SETTINGS_VIEW_ICONS[view]} size={20} /></span>
            <div>
              <h2>{viewTitle}</h2>
              <p>{viewSubtitle}</p>
            </div>
          </header>

          {securityEnrollmentRequired ? (
            <Callout intent="warning" icon="shield" title={i18n.t("account.auth.strongAuthenticationRequired")}>
              <p>{i18n.t("account.auth.strongAuthenticationRequiredDescription")}</p>
            </Callout>
          ) : null}

          {error ? <Callout intent="danger" icon="error" title={i18n.t("account.message.errorTitle")}>{error}</Callout> : null}
          {message ? <Callout intent="success" icon="tick" title={i18n.t("account.message.successTitle")}>{message}</Callout> : null}

          {view === "profile" ? (
            <AccountSettingsProfileView
              effectiveAccess={controller.effectiveAccess}
              manager={controller.manager}
              session={session}
              user={controller.user}
              onLogout={onLogout}
              onOpenAdministration={openAdministration}
            />
          ) : null}
          {view === "security" ? (
            <AccountSettingsSecurityView controller={controller.security} user={controller.user} onOpenAdministration={openAdministration} />
          ) : null}
          {view === "sessions" ? <AccountSettingsSessionsView controller={controller.sessions} /> : null}
        </main>
      </DialogBody>
    </LocalizedDialog>
  );
}
