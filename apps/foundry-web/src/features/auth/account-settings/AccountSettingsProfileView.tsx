import { Button, Card, HTMLTable, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { PlatformAuthSessionResponse, PlatformAuthUser } from "../../../shared/types";
import {
  accountCredentialSourceLabel,
  accountDateTimeLabel,
  accountDomainLabel,
  accountUserDisplayName
} from "./accountSettingsModel";
import { AccountSettingsSectionHeader } from "./AccountSettingsShared";

export function AccountSettingsProfileView({
  session,
  manager,
  user,
  onLogout
}: {
  session: PlatformAuthSessionResponse | null;
  manager: boolean;
  user: PlatformAuthUser | undefined;
  onLogout: () => void;
}) {
  const i18n = useI18n();
  return (
    <div className="account-center-profile-grid">
      <Card className="account-center-profile-hero" compact>
        <span className="account-center-avatar account-center-avatar--large">
          {accountUserDisplayName(user, i18n).slice(0, 1).toUpperCase()}
        </span>
        <div>
          <h3>{accountUserDisplayName(user, i18n)}</h3>
          <p>@{user?.username ?? i18n.t("account.unknown")}</p>
          <div className="account-center-tag-row">
            <Tag icon="id-number" minimal>{user?.userId ?? i18n.t("account.unknown")}</Tag>
            <Tag icon="shield" minimal>
              {manager ? i18n.t("account.authAdministrator") : i18n.t("account.profile.platformUser")}
            </Tag>
          </div>
        </div>
        <Button icon="log-out" intent="danger" outlined onClick={onLogout}>
          {i18n.t("account.profile.signOut")}
        </Button>
      </Card>

      <Card className="account-center-card">
        <AccountSettingsSectionHeader
          description={i18n.t("account.profile.basicInfoDescription")}
          icon="person"
          title={i18n.t("account.profile.basicInfo")}
        />
        <HTMLTable compact striped>
          <tbody>
            <tr><th>{i18n.t("account.profile.displayName")}</th><td>{accountUserDisplayName(user, i18n)}</td></tr>
            <tr><th>{i18n.t("account.profile.username")}</th><td>{user?.username ?? i18n.t("account.unknown")}</td></tr>
            <tr><th>{i18n.t("account.profile.emailAddress")}</th><td>{user?.email ?? i18n.t("account.profile.notConfigured")}</td></tr>
            <tr><th>{i18n.t("account.profile.identityDomain")}</th><td>{accountDomainLabel(user?.realmId ?? "internal", i18n)}</td></tr>
          </tbody>
        </HTMLTable>
      </Card>

      <Card className="account-center-card">
        <AccountSettingsSectionHeader
          description={i18n.t("account.profile.currentSessionDescription")}
          icon="desktop"
          title={i18n.t("account.profile.currentSession")}
        />
        <HTMLTable compact striped>
          <tbody>
            <tr><th>{i18n.t("account.profile.credentialSource")}</th><td>{accountCredentialSourceLabel(session?.session?.credentialSource, i18n)}</td></tr>
            <tr><th>{i18n.t("account.profile.expiresAt")}</th><td>{accountDateTimeLabel(session?.session?.expiresAt, i18n)}</td></tr>
            <tr><th>{i18n.t("account.profile.sessionId")}</th><td className="account-center-mono">{session?.session?.sessionId ?? i18n.t("account.unknown")}</td></tr>
          </tbody>
        </HTMLTable>
      </Card>

    </div>
  );
}
