import { Alert, Button, Callout, Card, FormGroup, Icon, InputGroup, Intent, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { PlatformAuthUser } from "../../../shared/types";
import { accountDateTimeLabel } from "./accountSettingsModel";
import { AccountSettingsSectionHeader } from "./AccountSettingsShared";
import type { AccountSecurityController } from "./useAccountSecurityController";

export function AccountSettingsSecurityView({
  controller,
  user
}: {
  controller: AccountSecurityController;
  user: PlatformAuthUser | undefined;
}) {
  const i18n = useI18n();
  const [passkeyToDelete, setPasskeyToDelete] = useState<{ credentialId: string; label: string } | null>(null);
  const {
    savingPasskey,
    savingTotp,
    savingPassword,
    totpSetup,
    totpCode,
    passwordForm,
    registerPasskey,
    recoveryPassword,
    recoveryCode,
    rotateRecoveryCode,
    savingRecoveryCode,
    setRecoveryPassword,
    deletePasskey,
    deletingPasskeyId,
    setupTotp,
    enableTotp,
    disableTotp,
    changePassword,
    setTotpCode,
    setPasswordForm
  } = controller;

  return (
    <div className="account-center-stack">
      <Alert
        className="account-center-confirmation"
        cancelButtonText={i18n.t("account.common.cancel")}
        confirmButtonText={i18n.t("account.passkeys.deleteConfirm")}
        icon="trash"
        intent={Intent.DANGER}
        isOpen={Boolean(passkeyToDelete)}
        loading={deletingPasskeyId === passkeyToDelete?.credentialId}
        onCancel={() => setPasskeyToDelete(null)}
        onConfirm={() => passkeyToDelete
          ? void deletePasskey(passkeyToDelete.credentialId).then(() => setPasskeyToDelete(null))
          : undefined}
      >
        <p>{i18n.t("account.passkeys.deleteDescription", { name: passkeyToDelete?.label ?? "" })}</p>
      </Alert>

      {user?.passwordRisk?.changeRequired ? (
        <Callout intent="warning" icon="warning-sign" title={i18n.t("account.auth.passwordChangeRequired")}>
          <p>{i18n.t("account.auth.passwordRiskMessage")}</p>
          <small>{i18n.t("account.auth.passwordRiskDescription", { time: accountDateTimeLabel(user.passwordRisk.detectedAt, i18n) })}</small>
        </Callout>
      ) : null}

      <Card className="account-center-card">
        <AccountSettingsSectionHeader
          description={i18n.t("account.passkeys.emptyDescription")}
          icon="key"
          title={i18n.t("account.passkeys.title", { count: user?.mfa?.passkeys?.length ?? 0 })}
          action={<Button icon="plus" intent="primary" loading={savingPasskey} onClick={() => void registerPasskey()}>{i18n.t("account.passkeys.register")}</Button>}
        />
        <div className="account-center-credential-list">
          {(user?.mfa?.passkeys ?? []).map((passkey) => (
            <div className="account-center-credential-row" key={passkey.credentialId}>
              <Icon icon="key" />
              <div>
                <strong>{passkey.label ?? i18n.t("account.passkeys.defaultName")}</strong>
                <small>
                  {passkey.deviceType === "multiDevice" ? i18n.t("account.passkeys.synced") : i18n.t("account.passkeys.deviceBound")}
                  {passkey.backedUp ? ` · ${i18n.t("account.passkeys.backedUp")}` : ""}
                </small>
              </div>
              <div className="account-center-tag-row">
                <Tag minimal>{passkey.lastUsedAt
                  ? i18n.t("account.passkeys.lastUsed", { time: accountDateTimeLabel(passkey.lastUsedAt, i18n) })
                  : i18n.t("account.passkeys.created", { time: accountDateTimeLabel(passkey.createdAt, i18n) })}</Tag>
                <Button
                  aria-label={i18n.t("account.passkeys.delete")}
                  icon="trash"
                  intent={Intent.DANGER}
                  minimal
                  onClick={() => setPasskeyToDelete({
                    credentialId: passkey.credentialId,
                    label: passkey.label ?? i18n.t("account.passkeys.defaultName")
                  })}
                />
              </div>
            </div>
          ))}
          {!(user?.mfa?.passkeys?.length) ? (
            <div className="account-center-empty">
              <Icon icon="key" size={28} />
              <strong>{i18n.t("account.passkeys.emptyTitle")}</strong>
              <span>{i18n.t("account.passkeys.emptyDescription")}</span>
            </div>
          ) : null}
        </div>
      </Card>

      <Card className="account-center-card">
        <AccountSettingsSectionHeader
          description={user?.mfa?.totpEnabled ? i18n.t("account.auth.totpEnabled") : i18n.t("account.auth.totpDescription")}
          icon="mobile-phone"
          title={i18n.t("account.auth.authenticatorApp")}
          action={<Tag intent={user?.mfa?.totpEnabled ? "success" : "none"}>{user?.mfa?.totpEnabled ? i18n.t("account.status.active") : i18n.t("account.profile.notConfigured")}</Tag>}
        />
        {totpSetup ? (
          <Callout className="account-center-secret" intent="primary" icon="key" title={i18n.t("account.auth.saveSetupSecret")}>
            <code>{totpSetup.secret}</code>
            <small>{totpSetup.otpauthUrl}</small>
          </Callout>
        ) : null}
        <div className="account-center-inline-form">
          {totpSetup || user?.mfa?.totpEnabled ? (
            <FormGroup label={i18n.t("account.auth.verificationCode")}>
              <InputGroup
                autoComplete="one-time-code"
                inputMode="numeric"
                leftIcon="numerical"
                maxLength={6}
                placeholder={i18n.t("account.auth.codePlaceholder")}
                value={totpCode}
                onChange={(event) => setTotpCode(event.currentTarget.value.replace(/\D/g, "").slice(0, 6))}
              />
            </FormGroup>
          ) : null}
          {totpSetup ? (
            <Button icon="tick" intent="primary" loading={savingTotp} onClick={() => void enableTotp()}>{i18n.t("account.auth.enableMfa")}</Button>
          ) : user?.mfa?.totpEnabled ? (
            <Button icon="disable" intent="danger" outlined loading={savingTotp} onClick={() => void disableTotp()}>{i18n.t("account.auth.disableMfa")}</Button>
          ) : (
            <Button icon="mobile-phone" loading={savingTotp} onClick={() => void setupTotp()}>{i18n.t("account.auth.setupAuthenticator")}</Button>
          )}
        </div>
      </Card>

      <Card className="account-center-card">
        <AccountSettingsSectionHeader
          description={i18n.t("account.auth.passwordDescription")}
          icon="lock"
          title={i18n.t("account.auth.password")}
        />
        <div className="account-center-password-form">
          <FormGroup label={i18n.t("account.auth.currentPassword")}>
            <InputGroup
              autoComplete="current-password"
              leftIcon="lock"
              type="password"
              value={passwordForm.currentPassword}
              onChange={(event) => setPasswordForm((current) => ({ ...current, currentPassword: event.currentTarget.value }))}
            />
          </FormGroup>
          <FormGroup label={i18n.t("account.auth.newPassword")}>
            <InputGroup
              autoComplete="new-password"
              leftIcon="key"
              type="password"
              value={passwordForm.newPassword}
              onChange={(event) => setPasswordForm((current) => ({ ...current, newPassword: event.currentTarget.value }))}
            />
          </FormGroup>
          <Button
            disabled={!passwordForm.currentPassword || !passwordForm.newPassword}
            icon="tick"
            intent="primary"
            loading={savingPassword}
            onClick={() => void changePassword()}
          >
            {i18n.t("account.auth.updatePassword")}
          </Button>
        </div>
      </Card>
      <Card className="account-center-card">
        <AccountSettingsSectionHeader
          title={i18n.t("foundryAuth.label.passwordRecoveryCode")}
          description={i18n.t("account.auth.recoveryCodeDescription")}
          icon="key"
          action={<Tag intent={user?.passwordRecovery?.configured ? "success" : "none"}>
            {user?.passwordRecovery?.configured ? i18n.t("account.status.active") : i18n.t("account.profile.notConfigured")}
          </Tag>}
        />
        {recoveryCode ? (
          <Callout className="account-center-secret" intent="primary" icon="key" title={i18n.t("foundryAuth.passwordRecovery.saveCode")}>
            <code>{recoveryCode}</code>
            <small>{i18n.t("foundryAuth.passwordRecovery.saveCodeHelp")}</small>
          </Callout>
        ) : null}
        <div className="account-center-inline-form">
          <FormGroup label={i18n.t("account.auth.currentPassword")} labelFor="account-recovery-current-password">
            <InputGroup autoComplete="current-password" id="account-recovery-current-password" leftIcon="lock" type="password"
              value={recoveryPassword} onChange={(event) => setRecoveryPassword(event.currentTarget.value)} />
          </FormGroup>
          <Button disabled={!recoveryPassword} intent="primary" loading={savingRecoveryCode} onClick={() => void rotateRecoveryCode()}>
            {i18n.t("account.auth.generateRecoveryCode")}
          </Button>
        </div>
      </Card>
    </div>
  );
}
