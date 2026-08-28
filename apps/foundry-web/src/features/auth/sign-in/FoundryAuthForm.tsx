import { Button, Callout, FormGroup, HTMLSelect, InputGroup } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { PlatformAuthExternalProviderSummary } from "../../../shared/types";
import {
  passwordRecoveryQuestionLabel,
  PLATFORM_AUTH_PASSWORD_MIN_LENGTH,
  PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS,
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
    changeIdentity,
    copy,
    displayName,
    email,
    formError,
    formNotice,
    loginOptions,
    loginStep,
    mfaRequired,
    organizationId,
    password,
    passwordRecoveryAnswer,
    passwordRecoveryChallenge,
    passwordRecoveryNewPassword,
    passwordRecoveryQuestion,
    passwordRecoveryStep,
    setDisplayName,
    setEmail,
    setPassword,
    setPasswordRecoveryAnswer,
    setPasswordRecoveryNewPassword,
    setPasswordRecoveryQuestion,
    setShowPassword,
    setTotpCode,
    showPassword,
    signInWithPasskey,
    signInWithProvider,
    submit,
    submitting,
    spaceId,
    totpCode,
    updateUsername,
    updateLoginTenant,
    username
  } = controller;
  const registration = bootstrap || mode === "register";
  const recovering = mode === "recover";
  const showIdentityReview = mode === "signIn" && loginStep !== "identifier";

  return (
    <form className={`auth-form auth-form--foundry${registration ? " auth-form--register" : recovering ? " auth-form--recover" : ""}`} onSubmit={(event) => {
      event.preventDefault();
      void submit();
    }}>
      {showIdentityReview ? (
        <div className="auth-identity-review">
          <span>{organizationId.trim()} / {spaceId.trim()} / {username.trim()}</span>
          <button type="button" onClick={changeIdentity}>{i18n.t("foundryAuth.change")}</button>
        </div>
      ) : (
        <FormGroup className="auth-register-field auth-register-field--username" label={registration ? i18n.t("foundryAuth.label.username") : i18n.t("foundryAuth.label.usernameOrEmail")} labelFor="auth-username">
          <InputGroup id="auth-username" autoComplete="username" placeholder={bootstrap ? "admin" : registration ? "new-user" : "name@company.com"} value={username} onChange={(event) => updateUsername(event.currentTarget.value)} />
        </FormGroup>
      )}

      {!registration && !showIdentityReview ? (
        <>
          <FormGroup className="auth-register-field" label={i18n.t("foundryAuth.label.organizationId")} labelFor="auth-organization-id">
            <InputGroup id="auth-organization-id" autoComplete="organization" required value={organizationId} onChange={(event) => updateLoginTenant("organizationId", event.currentTarget.value)} />
          </FormGroup>
          <FormGroup className="auth-register-field" label={i18n.t("foundryAuth.label.spaceId")} labelFor="auth-space-id">
            <InputGroup id="auth-space-id" autoComplete="off" required value={spaceId} onChange={(event) => updateLoginTenant("spaceId", event.currentTarget.value)} />
          </FormGroup>
        </>
      ) : null}

      {registration ? (
        <>
          <FormGroup className="auth-register-field auth-register-field--display-name" label={i18n.t("foundryAuth.label.displayName")} labelFor="auth-display-name">
            <InputGroup id="auth-display-name" placeholder={i18n.t("foundryAuth.defaultAdminDisplayName")} value={displayName} onChange={(event) => setDisplayName(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup className="auth-register-field auth-register-field--email" label={i18n.t("foundryAuth.label.email")} labelFor="auth-email">
            <InputGroup id="auth-email" autoComplete="email" required={!bootstrap} placeholder={bootstrap ? "admin@company.com" : "name@example.com"} value={email} onChange={(event) => setEmail(event.currentTarget.value)} />
          </FormGroup>
          {!bootstrap ? (
            <>
              <FormGroup className="auth-register-field auth-register-field--recovery-question" label={i18n.t("foundryAuth.label.passwordRecoveryQuestion")} labelFor="auth-recovery-question">
                <HTMLSelect id="auth-recovery-question" fill value={passwordRecoveryQuestion} onChange={(event) => setPasswordRecoveryQuestion(event.currentTarget.value as typeof passwordRecoveryQuestion)}>
                  {PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS.map((question) => (
                    <option key={question} value={question}>{passwordRecoveryQuestionLabel(i18n, question)}</option>
                  ))}
                </HTMLSelect>
              </FormGroup>
              <FormGroup className="auth-register-field auth-register-field--recovery-answer" label={i18n.t("foundryAuth.label.passwordRecoveryAnswer")} labelFor="auth-recovery-answer">
                <InputGroup id="auth-recovery-answer" autoComplete="off" type="password" value={passwordRecoveryAnswer} onChange={(event) => setPasswordRecoveryAnswer(event.currentTarget.value)} />
              </FormGroup>
            </>
          ) : null}
        </>
      ) : null}

      {loginStep === "external" ? (
        <div className="auth-provider-card">
          <div><span className="auth-pill">SSO</span><strong>{loginOptions?.identitySource.displayName ?? i18n.t("foundryAuth.identitySourceFallback")}</strong></div>
          <p>{i18n.t("foundryAuth.externalProvider.managed")}{loginOptions?.externalLoginUrl ? i18n.t("foundryAuth.externalProvider.redirect") : i18n.t("foundryAuth.externalProvider.missingEntry")}</p>
        </div>
      ) : null}

      {recovering && passwordRecoveryStep === "answer" && passwordRecoveryChallenge ? (
        <Callout className="auth-password-recovery-question" intent="primary" icon="help" title={i18n.t("foundryAuth.passwordRecovery.questionTitle")}>
          {passwordRecoveryQuestionLabel(i18n, passwordRecoveryChallenge)}
        </Callout>
      ) : null}

      {recovering && passwordRecoveryStep === "answer" ? (
        <FormGroup className="auth-register-field auth-register-field--recovery-answer" label={i18n.t("foundryAuth.label.passwordRecoveryAnswer")} labelFor="auth-password-recovery-answer">
          <InputGroup id="auth-password-recovery-answer" autoComplete="off" type="password" value={passwordRecoveryAnswer} onChange={(event) => setPasswordRecoveryAnswer(event.currentTarget.value)} />
        </FormGroup>
      ) : null}

      {(registration || (mode === "signIn" && loginStep === "credentials") || (recovering && passwordRecoveryStep === "answer")) ? (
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

      <Button className="auth-submit" fill intent="primary" loading={submitting} type="submit" disabled={loginStep === "external" && !loginOptions?.externalLoginUrl}>{copy.submitLabel}</Button>

      {!bootstrap && mode === "signIn" && loginStep === "identifier" ? (
        <>
          <button className="auth-forgot-password-action" type="button" onClick={() => onModeChange("recover")}>{i18n.t("foundryAuth.forgotPassword")}</button>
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
