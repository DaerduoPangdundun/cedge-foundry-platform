import { Button, Callout, Card, HTMLTable, Tag, Tooltip } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import {
  authPermissionCategory,
  authPermissionDescription,
  authPermissionLabel,
  authRoleDescription,
  authRoleLabel
} from "../../../shared/authGrantPresentation";
import type { PlatformAuthEffectiveAccess, PlatformAuthSessionResponse, PlatformAuthUser } from "../../../shared/types";
import {
  accountCredentialSourceLabel,
  accountDateTimeLabel,
  accountDomainLabel,
  accountUserDisplayName
} from "./accountSettingsModel";
import type { AccountAdministrationTarget } from "./accountSettingsTypes";
import { AccountSettingsSectionHeader } from "./AccountSettingsShared";

export function AccountSettingsProfileView({
  session,
  effectiveAccess,
  manager,
  user,
  onLogout,
  onOpenAdministration
}: {
  session: PlatformAuthSessionResponse | null;
  effectiveAccess: PlatformAuthEffectiveAccess;
  manager: boolean;
  user: PlatformAuthUser | undefined;
  onLogout: () => void;
  onOpenAdministration: (target: AccountAdministrationTarget) => void;
}) {
  const i18n = useI18n();
  const fullAccess = effectiveAccess.permissions.find((permission) => permission.grantsAll);
  const permissionGroups = Array.from(effectiveAccess.permissions
    .filter((permission) => !permission.grantsAll)
    .reduce((groups, permission) => {
      const category = authPermissionCategory(permission, i18n);
      groups.set(category, [...(groups.get(category) ?? []), permission]);
      return groups;
    }, new Map<string, typeof effectiveAccess.permissions>()))
    .sort(([left], [right]) => left.localeCompare(right, i18n.locale));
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

      <Card className="account-center-card account-center-card--wide">
        <AccountSettingsSectionHeader
          description={i18n.t("account.profile.accessPermissionsDescription")}
          icon="badge"
          title={i18n.t("account.profile.accessPermissions")}
          action={<Tag round>{i18n.t("account.profile.permissionCount", { count: effectiveAccess.permissions.length })}</Tag>}
        />
        <div className="account-center-access-groups">
          <div>
            <strong>{i18n.t("account.profile.roles")}</strong>
            <div className="account-center-tag-row">
              {effectiveAccess.roles.length ? effectiveAccess.roles.map((role) => (
                <Tooltip key={role.id} content={(
                  <div className="account-center-grant-tooltip">
                    <strong>{authRoleLabel(role, i18n)}</strong>
                    <span>{authRoleDescription(role, i18n)}</span>
                    <code>{role.id}</code>
                  </div>
                )}>
                  <Tag icon="badge" intent="primary">{authRoleLabel(role, i18n)}</Tag>
                </Tooltip>
              )) : <Tag minimal>{i18n.t("account.none")}</Tag>}
            </div>
          </div>
          <div>
            <strong>{i18n.t("account.profile.groups")}</strong>
            <div className="account-center-tag-row">
              {effectiveAccess.groups.length
                ? effectiveAccess.groups.map((group) => <Tag key={group.groupId} minimal>{group.displayName}</Tag>)
                : <Tag minimal>{i18n.t("account.none")}</Tag>}
            </div>
          </div>
          <div className="account-center-effective-permissions">
            <strong>{i18n.t("account.profile.permissions")}</strong>
            {fullAccess ? (
              <Callout icon="shield" intent="primary" title={authPermissionLabel(fullAccess, i18n)}>
                {i18n.t("account.profile.fullAccessDescription", { count: effectiveAccess.permissions.length })}
              </Callout>
            ) : null}
            {permissionGroups.length ? (
              <div className="account-center-permission-groups">
                {permissionGroups.map(([category, permissions]) => (
                  <section key={category}>
                    <h4>{category}</h4>
                    <div className="account-center-tag-row">
                      {permissions.map((permission) => (
                        <Tooltip key={permission.id} content={(
                          <div className="account-center-grant-tooltip">
                            <strong>{authPermissionLabel(permission, i18n)}</strong>
                            <span>{authPermissionDescription(permission, i18n)}</span>
                            <code>{permission.id}</code>
                          </div>
                        )}>
                          <Tag minimal>{authPermissionLabel(permission, i18n)}</Tag>
                        </Tooltip>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : fullAccess ? null : <Tag minimal>{i18n.t("account.none")}</Tag>}
          </div>
        </div>
      </Card>

      {manager ? (
        <Callout className="account-center-boundary-callout" icon="info-sign" intent="primary" title={i18n.t("account.admin.canonicalTitle")}>
          <p>{i18n.t("account.admin.canonicalDescription")}</p>
          <Button icon="people" outlined onClick={() => onOpenAdministration("organizationPermissions")}>
            {i18n.t("account.admin.openControlPanel")}
          </Button>
        </Callout>
      ) : null}
    </div>
  );
}
