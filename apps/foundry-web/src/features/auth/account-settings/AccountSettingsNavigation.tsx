import { Card, Icon, Menu, MenuDivider, MenuItem, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { PlatformAuthUser } from "../../../shared/types";
import {
  ACCOUNT_SETTINGS_VIEW_ICONS,
  accountStatusLabel,
  accountUserDisplayName
} from "./accountSettingsModel";
import type { AccountAdministrationTarget, AccountSettingsView } from "./accountSettingsTypes";

export function AccountSettingsNavigation({
  user,
  administrationTargets,
  view,
  onSelectView,
  onOpenAdministration
}: {
  user: PlatformAuthUser | undefined;
  administrationTargets: AccountAdministrationTarget[];
  view: AccountSettingsView;
  onSelectView: (view: AccountSettingsView) => void;
  onOpenAdministration: (target: AccountAdministrationTarget) => void;
}) {
  const i18n = useI18n();
  const targetSet = new Set(administrationTargets);
  return (
    <aside className="account-center-sidebar" aria-label={i18n.t("account.settings.navAria")}>
      <Card className="account-center-identity" compact>
        <span className="account-center-avatar">
          {accountUserDisplayName(user, i18n).slice(0, 1).toUpperCase()}
        </span>
        <div>
          <strong>{accountUserDisplayName(user, i18n)}</strong>
          <span>@{user?.username ?? i18n.t("account.unknown")}</span>
        </div>
        <Tag minimal intent={user?.status === "active" ? "success" : "warning"}>
          {accountStatusLabel(user?.status, i18n)}
        </Tag>
      </Card>

      <Menu className="account-center-menu">
        <MenuDivider title={i18n.t("account.settings.personalSettings")} />
        <MenuItem
          active={view === "profile"}
          icon={ACCOUNT_SETTINGS_VIEW_ICONS.profile}
          text={i18n.t("account.nav.profile")}
          onClick={() => onSelectView("profile")}
        />
        <MenuItem
          active={view === "security"}
          icon={ACCOUNT_SETTINGS_VIEW_ICONS.security}
          text={i18n.t("account.nav.security")}
          onClick={() => onSelectView("security")}
        />
        <MenuItem
          active={view === "sessions"}
          icon={ACCOUNT_SETTINGS_VIEW_ICONS.sessions}
          text={i18n.t("account.nav.sessions")}
          onClick={() => onSelectView("sessions")}
        />

        {administrationTargets.length ? (
          <>
            <MenuDivider title={i18n.t("account.settings.platformAdministration")} />
            {targetSet.has("organizationPermissions") ? <MenuItem
              icon="people"
              labelElement={<Icon icon="share" size={12} />}
              text={i18n.t("account.admin.usersAndPermissions")}
              onClick={() => onOpenAdministration("organizationPermissions")}
            /> : null}
            {targetSet.has("authentication") ? <MenuItem
              icon="id-number"
              labelElement={<Icon icon="share" size={12} />}
              text={i18n.t("account.admin.identityProviders")}
              onClick={() => onOpenAdministration("authentication")}
            /> : null}
            {targetSet.has("sessionManagement") ? <MenuItem
              icon="desktop"
              labelElement={<Icon icon="share" size={12} />}
              text={i18n.t("account.admin.tenantSessions")}
              onClick={() => onOpenAdministration("sessionManagement")}
            /> : null}
            {targetSet.has("serviceAccounts") ? <MenuItem
              icon="application"
              labelElement={<Icon icon="share" size={12} />}
              text={i18n.t("account.admin.machineIdentities")}
              onClick={() => onOpenAdministration("serviceAccounts")}
            /> : null}
            {targetSet.has("auditLog") ? <MenuItem
              icon="history"
              labelElement={<Icon icon="share" size={12} />}
              text={i18n.t("account.nav.audit")}
              onClick={() => onOpenAdministration("auditLog")}
            /> : null}
          </>
        ) : null}

        <MenuDivider title={i18n.t("account.settings.modelAccess")} />
        <MenuItem
          icon="cloud"
          labelElement={<Icon icon="share" size={12} />}
          text={i18n.t("account.admin.aipModelCredentials")}
          onClick={() => onOpenAdministration("aipSettings")}
        />
      </Menu>
    </aside>
  );
}
