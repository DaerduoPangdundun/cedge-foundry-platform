import { Button, Callout, DialogBody, Icon } from "@blueprintjs/core";
import { useLayoutEffect, useRef } from "react";
import { LocalizedDialog } from "../../components/LocalizedDialog";
import { useWorkspaceEdition } from "../../shared/WorkspaceEdition";
import { useI18n } from "../../i18n/context";
import type { PlatformAuthSessionResponse } from "../../shared/types";
import { AccountSettingsNavigation } from "./account-settings/AccountSettingsNavigation";
import { AccountSettingsProfileView } from "./account-settings/AccountSettingsProfileView";
import { AccountSettingsSecurityView } from "./account-settings/AccountSettingsSecurityView";
import { AccountSettingsSessionsView } from "./account-settings/AccountSettingsSessionsView";
import {
  ACCOUNT_SETTINGS_VIEW_ICONS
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
  const { AccountUsageView } = useWorkspaceEdition();
  const controller = useAccountSettingsController({ open, session, onSessionRefresh });
  const { error, message, setView, user, view } = controller;
  const mainRef = useRef<HTMLElement>(null);
  const hasPasskey = Boolean(user?.mfa?.passkeys?.length);
  const hasStrongSession = session?.session?.assurance === "phishing_resistant"
    || session?.session?.assurance === "multi_factor";

  useLayoutEffect(() => {
    if (!open || !mainRef.current) return;
    mainRef.current.scrollTop = 0;
  }, [open, view]);

  const viewTitle = i18n.t(`account.nav.${view}`);
  const viewSubtitle = i18n.t(`account.subtitle.${view}`);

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
          showUsage={Boolean(AccountUsageView)}
          user={user}
          view={view}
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

          {securityEnrollmentRequired && !hasStrongSession ? (
            <Callout intent="warning" icon="shield" title={i18n.t(hasPasskey || user?.mfa?.totpEnabled
              ? "account.auth.sessionVerificationRequired" : "account.auth.strongAuthenticationRequired")}>
              <p>{i18n.t(hasPasskey ? "account.auth.existingPasskeyVerificationDescription"
                : user?.mfa?.totpEnabled ? "account.auth.existingTotpVerificationDescription"
                : "account.auth.strongAuthenticationRequiredDescription")}</p>
              {hasPasskey && session ? <Button intent="primary" icon="key"
                loading={controller.security.verifyingPasskey}
                onClick={() => void controller.security.verifyPasskey(session)}>
                {i18n.t("account.auth.verifyWithPasskey")}
              </Button> : null}
            </Callout>
          ) : null}

          {error ? <Callout intent="danger" icon="error" title={i18n.t("account.message.errorTitle")}>{error}</Callout> : null}
          {message ? <Callout intent="success" icon="tick" title={i18n.t("account.message.successTitle")}>{message}</Callout> : null}

          {view === "profile" ? (
            <AccountSettingsProfileView
              manager={controller.manager}
              session={session}
              user={controller.user}
              onLogout={onLogout}
            />
          ) : null}
          {view === "security" ? (
            <AccountSettingsSecurityView controller={controller.security} user={controller.user} />
          ) : null}
          {view === "sessions" ? <AccountSettingsSessionsView controller={controller.sessions} /> : null}
          {view === "usage" && session?.authenticated && AccountUsageView ? (
            <AccountUsageView key={session.session?.sessionId} session={session} />
          ) : null}
        </main>
      </DialogBody>
    </LocalizedDialog>
  );
}
