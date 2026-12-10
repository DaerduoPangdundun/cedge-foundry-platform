import { Card, Menu, MenuDivider, MenuItem, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { PlatformAuthUser } from "../../../shared/types";
import {
  ACCOUNT_SETTINGS_VIEW_ICONS,
  accountStatusLabel,
  accountUserDisplayName
} from "./accountSettingsModel";
import type { AccountSettingsView } from "./accountSettingsTypes";

export function AccountSettingsNavigation({
  showUsage,
  user,
  view,
  onSelectView
}: {
  showUsage: boolean;
  user: PlatformAuthUser | undefined;
  view: AccountSettingsView;
  onSelectView: (view: AccountSettingsView) => void;
}) {
  const i18n = useI18n();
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
        {showUsage ? <MenuItem
          active={view === "usage"}
          icon={ACCOUNT_SETTINGS_VIEW_ICONS.usage}
          text={i18n.t("account.nav.usage")}
          onClick={() => onSelectView("usage")}
        /> : null}

      </Menu>
    </aside>
  );
}
