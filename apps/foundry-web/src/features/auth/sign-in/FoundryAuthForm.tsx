import { Button, Callout, FormGroup, InputGroup } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { PlatformAuthExternalProviderSummary } from "../../../shared/types";
import {
  PLATFORM_AUTH_PASSWORD_MIN_LENGTH,
  type AuthMode
} from "./foundryAuthModel";
import type { FoundryAuthController } from "./useFoundryAuthController";

export function FoundryAuthForm({
  bootstrap,
  mode,
  onModeChange,
  controller,
  externalProviders
}: {
  bootstrap: boolean;
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  controller: FoundryAuthController;
  externalProviders: PlatformAuthExternalProviderSummary[];
}) {
  const i18n = useI18n();
  const {
    copy,
    displayName,
    email,
    formError,
    formNotice,
    loginStep,
    mfaRequired,
    password,
    passwordRecoveryCode,
    passwordRecoveryNewPassword,
    registrationRecoveryCode,
    setDisplayName,
    setEmail,
    setPassword,
    setPasswordRecoveryCode,
    setPasswordRecoveryNewPassword,
    setShowPassword,
    setTotpCode,
    showPassword,
    signInWithPasskey,
    signInWithProvider,
    submit,
    submitting,
    totpCode,
    updateUsername,
    username
  } = controller;
  const registration = bootstrap || mode === "register";
  const recovering = mode === "recover";

  if (registrationRecoveryCode) {
    return (
      <div className="auth-form auth-form--foundry">
        <Callout intent="primary" icon="key" title={i18n.t("foundryAuth.passwordRecovery.saveCode")}>
          {i18n.t("foundryAuth.passwordRecovery.saveCodeHelp")}
        </Callout>
        <FormGroup label={i18n.t("foundryAuth.label.passwordRecoveryCode")} labelFor="auth-created-recovery-code">
          <InputGroup id="auth-created-recovery-code" autoComplete="off" readOnly value={registrationRecoveryCode} onFocus={(event) => event.currentTarget.select()} />
        </FormGroup>
        {formError ? <Callout intent="danger" icon="error">{formError}</Callout> : null}
        <Button className="auth-submit" fill intent="primary" loading={submitting} onClick={() => void submit()}>
          {i18n.t("foundryAuth.passwordRecovery.continue")}
        </Button>
      </div>
    );
  }

  return (
    <form className={`auth-form auth-form--foundry${registration ? " auth-form--register" : recovering ? " auth-form--recover" : ""}`} onSubmit={(event) => {
      event.preventDefault();
      void submit();
    }}>
      <FormGroup className="auth-register-field auth-register-field--username" label={registration ? i18n.t("foundryAuth.label.username") : i18n.t("foundryAuth.label.usernameOrEmail")} labelFor="auth-username">
        <InputGroup id="auth-username" autoComplete="username" placeholder={bootstrap ? "admin" : registration ? "new-user" : "name@company.com"} value={username} onChange={(event) => updateUsername(event.currentTarget.value)} />
      </FormGroup>

      {registration ? (
        <>
          <FormGroup className="auth-register-field auth-register-field--display-name" label={i18n.t("foundryAuth.label.displayName")} labelFor="auth-display-name">
            <InputGroup id="auth-display-name" placeholder={i18n.t("foundryAuth.defaultAdminDisplayName")} value={displayName} onChange={(event) => setDisplayName(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup className="auth-register-field auth-register-field--email" label={i18n.t("foundryAuth.label.email")} labelFor="auth-email">
            <InputGroup id="auth-email" autoComplete="email" required={!bootstrap} placeholder={bootstrap ? "admin@company.com" : "name@example.com"} value={email} onChange={(event) => setEmail(event.currentTarget.value)} />
          </FormGroup>
        </>
      ) : null}

      {recovering ? (
        <FormGroup label={i18n.t("foundryAuth.label.passwordRecoveryCode")} labelFor="auth-password-recovery-code">
          <InputGroup id="auth-password-recovery-code" autoComplete="off" type="password" maxLength={96}
            value={passwordRecoveryCode} onChange={(event) => setPasswordRecoveryCode(event.currentTarget.value)} />
        </FormGroup>
      ) : null}

      {registration || mode === "signIn" || recovering ? (
        <FormGroup className="auth-register-field auth-register-field--password" label={recovering ? i18n.t("foundryAuth.label.newPassword") : registration ? i18n.t("foundryAuth.label.setPassword") : i18n.t("foundryAuth.label.password")} labelFor="auth-password">
          <InputGroup id="auth-password" autoComplete={registration || recovering ? "new-password" : "current-password"} placeholder={registration || recovering ? i18n.t("foundryAuth.placeholder.adminPassword") : i18n.t("foundryAuth.placeholder.password")} type={showPassword ? "text" : "password"} value={recovering ? passwordRecoveryNewPassword : password} onChange={(event) => recovering ? setPasswordRecoveryNewPassword(event.currentTarget.value) : setPassword(event.currentTarget.value)} rightElement={<Button aria-label={showPassword ? i18n.t("foundryAuth.password.hide") : i18n.t("foundryAuth.password.show")} icon={showPassword ? "eye-off" : "eye-open"} minimal onClick={() => setShowPassword((current) => !current)} type="button" />} />
          {registration || recovering ? <PasswordRequirements password={recovering ? passwordRecoveryNewPassword : password} /> : null}
        </FormGroup>
      ) : null}

      {mode === "signIn" && loginStep === "credentials" && mfaRequired ? (
        <FormGroup label={i18n.t("foundryAuth.label.authenticatorCode")} labelFor="auth-totp-code">
          <InputGroup id="auth-totp-code" autoComplete="one-time-code" inputMode="numeric" maxLength={6} pattern="[0-9]*" placeholder="123456" value={totpCode} onChange={(event) => setTotpCode(event.currentTarget.value.replace(/\D/g, "").slice(0, 6))} />
        </FormGroup>
      ) : null}

      {formError ? <Callout intent="danger" icon="error">{formError}</Callout> : null}
      {formNotice ? <Callout intent="success" icon="tick">{formNotice}</Callout> : null}

      <Button className="auth-submit" fill intent="primary" loading={submitting} type="submit">{copy.submitLabel}</Button>

      {!bootstrap && mode === "signIn" ? (
        <>
          <Button minimal className="auth-passkey-action" type="button" onClick={() => onModeChange("recover")}>{i18n.t("foundryAuth.forgotPassword")}</Button>
          <button className="auth-passkey-action" type="button" onClick={() => void signInWithPasskey()}>{i18n.t("foundryAuth.passkey")}</button>
          {externalProviders.map((provider) => (
            <button className="auth-provider-action" key={provider.sourceId} type="button" onClick={() => signInWithProvider(provider)}>
              <span aria-hidden="true">SSO</span>
              {provider.displayName}
            </button>
          ))}
        </>
      ) : null}
      {!bootstrap && recovering ? (
        <button className="auth-passkey-action" type="button" onClick={() => onModeChange("signIn")}>{i18n.t("foundryAuth.passwordRecovery.backToSignIn")}</button>
      ) : null}
    </form>
  );
}

function PasswordRequirements({ password }: { password: string }) {
  const i18n = useI18n();
  const met = password.length >= PLATFORM_AUTH_PASSWORD_MIN_LENGTH;
  return (
    <ul className="auth-password-requirements">
      <li className={met ? "is-met" : ""}>
        <span aria-hidden="true" />
        {i18n.t("foundryAuth.password.rule.length")}
      </li>
    </ul>
  );
}
