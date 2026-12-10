import { Alert, Button, ButtonGroup, Card, HTMLTable, Icon, Intent, Spinner, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import {
  accountCredentialSourceLabel,
  accountDateTimeLabel,
  accountUserAgentLabel,
  accountUserDisplayName
} from "./accountSettingsModel";
import { AccountSettingsSectionHeader } from "./AccountSettingsShared";
import type { AccountSessionsController } from "./useAccountSessionsController";

export function AccountSettingsSessionsView({
  controller
}: {
  controller: AccountSessionsController;
}) {
  const i18n = useI18n();
  const [revokeOthersOpen, setRevokeOthersOpen] = useState(false);
  const {
    authSessions,
    authSessionCursor,
    authSessionSummary,
    loadAuthSessions,
    loadingSessions,
    revokingSessionId,
    revokingOtherSessions,
    revokeAuthSession,
    revokeOtherAuthSessions
  } = controller;

  return (
    <Card className="account-center-card account-center-sessions-card">
      <AccountSettingsSectionHeader
        description={i18n.t("account.sessions.selfDescription")}
        icon="desktop"
        title={i18n.t("account.sessions.title")}
        action={(
          <ButtonGroup minimal>
            <Button
              disabled={!authSessionSummary || authSessionSummary.active <= 1}
              icon="log-out"
              intent={Intent.WARNING}
              onClick={() => setRevokeOthersOpen(true)}
            >
              {i18n.t("account.sessions.revokeOthers")}
            </Button>
            <Button
              aria-label={i18n.t("account.sessions.refresh")}
              icon="refresh"
              loading={loadingSessions}
              onClick={() => void loadAuthSessions()}
            />
          </ButtonGroup>
        )}
      />
      <Alert
        className="account-center-confirmation"
        cancelButtonText={i18n.t("account.common.cancel")}
        confirmButtonText={i18n.t("account.sessions.revokeOthersConfirm")}
        icon="log-out"
        intent={Intent.WARNING}
        isOpen={revokeOthersOpen}
        loading={revokingOtherSessions}
        onCancel={() => setRevokeOthersOpen(false)}
        onConfirm={() => void revokeOtherAuthSessions().then(() => setRevokeOthersOpen(false))}
      >
        <p>{i18n.t("account.sessions.revokeOthersDescription")}</p>
      </Alert>
      {authSessionSummary ? (
        <div className="account-center-tag-row account-center-session-summary">
          <Tag minimal intent="success">{i18n.t("account.sessions.activeCount", { count: authSessionSummary.active })}</Tag>
          <Tag minimal>{i18n.t("account.sessions.inactiveCount", { count: authSessionSummary.inactive })}</Tag>
          <Tag minimal>{i18n.t("account.sessions.totalCount", { count: authSessionSummary.total })}</Tag>
        </div>
      ) : null}
      {loadingSessions && !authSessions.length ? (
        <div className="account-center-loading"><Spinner size={26} />{i18n.t("account.sessions.loading")}</div>
      ) : (
        <div className="account-center-table-scroll">
          <HTMLTable className="account-center-session-table" compact interactive striped>
            <thead>
              <tr>
                <th>{i18n.t("account.sessions.account")}</th>
                <th>{i18n.t("account.sessions.status")}</th>
                <th>{i18n.t("account.sessions.lastActivity")}</th>
                <th>{i18n.t("account.profile.expiresAt")}</th>
                <th>{i18n.t("account.sessions.source")}</th>
                <th>{i18n.t("account.sessions.client")}</th>
                <th aria-label={i18n.t("account.sessions.actions")} />
              </tr>
            </thead>
            <tbody>
              {authSessions.map((item) => (
                <tr className={item.current ? "is-current" : undefined} key={item.sessionId}>
                  <td>
                    <strong>{item.user ? accountUserDisplayName(item.user, i18n) : item.userId}</strong>
                    <small className="account-center-mono">{item.sessionId}</small>
                  </td>
                  <td>
                    <div className="account-center-tag-row">
                      {item.current ? <Tag minimal intent="primary">{i18n.t("account.sessions.current")}</Tag> : null}
                      <Tag minimal intent={item.active ? "success" : "warning"}>
                        {item.active ? i18n.t("account.sessions.valid") : i18n.t("account.sessions.invalid")}
                      </Tag>
                    </div>
                  </td>
                  <td>{accountDateTimeLabel(item.lastSeenAt, i18n)}</td>
                  <td>{accountDateTimeLabel(item.expiresAt, i18n)}</td>
                  <td>
                    <Tag minimal>{accountCredentialSourceLabel(item.credentialSource, i18n)}</Tag>
                    <small>{item.ipAddress ?? i18n.t("account.unknown")}</small>
                  </td>
                  <td title={item.userAgent ?? i18n.t("account.unknown")}>{accountUserAgentLabel(item.userAgent, i18n)}</td>
                  <td>
                    <Button
                      disabled={!item.active}
                      intent={item.current ? "danger" : "warning"}
                      loading={revokingSessionId === item.sessionId}
                      minimal
                      small
                      onClick={() => void revokeAuthSession(item)}
                    >
                      {item.current ? i18n.t("account.sessions.revokeCurrent") : i18n.t("account.sessions.revoke")}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
          {!authSessions.length ? (
            <div className="account-center-empty"><Icon icon="desktop" size={28} /><span>{i18n.t("account.sessions.empty")}</span></div>
          ) : null}
          {authSessionCursor ? (
            <div className="account-center-load-more">
              <Button
                icon="more"
                loading={loadingSessions}
                onClick={() => void loadAuthSessions(authSessionCursor)}
              >
                {i18n.t("account.sessions.loadMore")}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}
