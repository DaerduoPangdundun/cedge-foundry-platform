import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { apiGet, apiPost } from "../../../shared/api";
import type {
  PlatformAuthExternalProviderSummary,
  PlatformAuthLoginOptionsResponse,
  PlatformAuthPasswordRecoveryQuestionId,
  PlatformAuthPasswordRecoveryQuestionResponse,
  PlatformAuthSessionResponse,
  PlatformAuthWebAuthnAuthenticationOptionsResponse
} from "../../../shared/types";
import {
  foundryAuthCopy,
  foundryAuthErrorMessage,
  isMfaChallengeError,
  passwordMeetsFrontendPolicy,
  PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS,
  type AuthMode,
  type AuthStep,
  type PasswordRecoveryStep
} from "./foundryAuthModel";

export function useFoundryAuthController({
  bootstrap,
  mode,
  onModeChange,
  onAuthenticated
}: {
  bootstrap: boolean;
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onAuthenticated: (session: PlatformAuthSessionResponse) => void;
}) {
  const i18n = useI18n();
  const [username, setUsername] = useState("");
  const [organizationId, setOrganizationId] = useState(() => loginTenantFromLocation().organizationId);
  const [spaceId, setSpaceId] = useState(() => loginTenantFromLocation().spaceId);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [mfaRequired, setMfaRequired] = useState(false);
  const [loginStep, setLoginStep] = useState<AuthStep>("identifier");
  const [loginOptions, setLoginOptions] = useState<PlatformAuthLoginOptionsResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [passwordRecoveryQuestion, setPasswordRecoveryQuestion] = useState<PlatformAuthPasswordRecoveryQuestionId>(
    PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS[0]
  );
  const [passwordRecoveryAnswer, setPasswordRecoveryAnswer] = useState("");
  const [passwordRecoveryStep, setPasswordRecoveryStep] = useState<PasswordRecoveryStep>("identifier");
  const [passwordRecoveryChallenge, setPasswordRecoveryChallenge] = useState<PlatformAuthPasswordRecoveryQuestionId | null>(null);
  const [passwordRecoveryNewPassword, setPasswordRecoveryNewPassword] = useState("");
  const identityRequestId = useRef(0);
  const usernameRef = useRef(username);

  useEffect(() => {
    if (!bootstrap) return;
    setUsername((current) => {
      const next = current || "admin";
      usernameRef.current = next;
      return next;
    });
    setDisplayName((current) => current || i18n.t("foundryAuth.defaultAdminDisplayName"));
  }, [bootstrap, i18n]);

  useEffect(() => {
    identityRequestId.current += 1;
    setSubmitting(false);
    setLoginStep("identifier");
    setLoginOptions(null);
    setTotpCode("");
    setMfaRequired(false);
    setFormError(null);
    setPasswordRecoveryStep("identifier");
    setPasswordRecoveryChallenge(null);
    setPasswordRecoveryAnswer("");
    setPasswordRecoveryNewPassword("");
  }, [bootstrap, mode]);

  function updateUsername(value: string) {
    identityRequestId.current += 1;
    usernameRef.current = value;
    setUsername(value);
    setLoginOptions(null);
    setTotpCode("");
    setMfaRequired(false);
    if (mode === "recover") {
      setPasswordRecoveryStep("identifier");
      setPasswordRecoveryChallenge(null);
    }
    setSubmitting(false);
  }

  function updateLoginTenant(field: "organizationId" | "spaceId", value: string) {
    identityRequestId.current += 1;
    if (field === "organizationId") setOrganizationId(value);
    else setSpaceId(value);
    setLoginOptions(null);
    setLoginStep("identifier");
    setTotpCode("");
    setMfaRequired(false);
    setSubmitting(false);
  }

  async function submit() {
    setFormError(null);
    setFormNotice(null);
    const usernameOrEmail = username.trim();
    if (!usernameOrEmail) {
      setFormError(i18n.t("foundryAuth.error.usernameRequired"));
      return;
    }
    const loginTenant = requiredLoginTenant(organizationId, spaceId);
    if (!loginTenant) {
      setFormError(i18n.t("foundryAuth.error.tenantRequired"));
      return;
    }

    if (bootstrap) {
      if (!passwordMeetsFrontendPolicy(password)) {
        setFormError(i18n.t("foundryAuth.error.passwordPolicy"));
        return;
      }
      await runSubmitting(async () => {
        await apiPost("/api/auth/bootstrap", {
          username: usernameOrEmail,
          email: email.trim() || undefined,
          displayName: displayName.trim() || undefined,
          password
        });
        onAuthenticated(await apiGet<PlatformAuthSessionResponse>("/api/auth/session"));
      }, i18n.t("foundryAuth.error.authenticationFailed"));
      return;
    }

    if (mode === "register") {
      if (!email.trim()) {
        setFormError(i18n.t("foundryAuth.error.emailRequired"));
        return;
      }
      if (!passwordMeetsFrontendPolicy(password)) {
        setFormError(i18n.t("foundryAuth.error.passwordPolicy"));
        return;
      }
      if (!passwordRecoveryAnswer.trim()) {
        setFormError(i18n.t("foundryAuth.error.passwordRecoveryAnswerRequired"));
        return;
      }
      await runSubmitting(async () => {
        await apiPost("/api/auth/register", {
          username: usernameOrEmail,
          email: email.trim(),
          displayName: displayName.trim() || undefined,
          password,
          passwordRecoveryQuestion,
          passwordRecoveryAnswer: passwordRecoveryAnswer.trim(),
          locale: i18n.locale
        });
        onAuthenticated(await apiGet<PlatformAuthSessionResponse>("/api/auth/session"));
      }, i18n.t("foundryAuth.error.registrationFailed"));
      return;
    }

    if (mode === "recover") {
      if (passwordRecoveryStep === "identifier") {
        await runSubmitting(async () => {
          const response = await apiPost<PlatformAuthPasswordRecoveryQuestionResponse>(
            "/api/auth/password-recovery/question",
            { ...loginTenant, usernameOrEmail }
          );
          setPasswordRecoveryChallenge(response.question);
          setPasswordRecoveryStep("answer");
        }, i18n.t("foundryAuth.error.passwordRecoveryFailed"));
        return;
      }
      if (!passwordRecoveryAnswer.trim()) {
        setFormError(i18n.t("foundryAuth.error.passwordRecoveryAnswerRequired"));
        return;
      }
      if (!passwordMeetsFrontendPolicy(passwordRecoveryNewPassword)) {
        setFormError(i18n.t("foundryAuth.error.passwordPolicy"));
        return;
      }
      await runSubmitting(async () => {
        await apiPost("/api/auth/password-recovery/reset", {
          ...loginTenant,
          usernameOrEmail,
          answer: passwordRecoveryAnswer.trim(),
          newPassword: passwordRecoveryNewPassword
        });
        setPassword("");
        setPasswordRecoveryAnswer("");
        setPasswordRecoveryNewPassword("");
        setFormNotice(i18n.t("foundryAuth.passwordRecovery.success"));
        onModeChange("signIn");
      }, i18n.t("foundryAuth.error.passwordRecoveryFailed"));
      return;
    }

    if (loginStep === "identifier") {
      const requestId = ++identityRequestId.current;
      setSubmitting(true);
      try {
        const options = await apiPost<PlatformAuthLoginOptionsResponse>("/api/auth/login-options", {
          ...loginTenant,
          usernameOrEmail
        });
        if (requestId !== identityRequestId.current || usernameRef.current.trim() !== usernameOrEmail) return;
        setLoginOptions(options);
        setLoginStep(options.externalLoginEnabled && !options.passwordLoginEnabled ? "external" : "credentials");
      } catch (error) {
        if (requestId === identityRequestId.current) {
          setFormError(foundryAuthErrorMessage(error, i18n.t("foundryAuth.error.loginOptionsFailed")));
        }
      } finally {
        if (requestId === identityRequestId.current) setSubmitting(false);
      }
      return;
    }

    if (loginStep === "external") {
      if (loginOptions?.externalLoginUrl) window.location.assign(loginOptions.externalLoginUrl);
      else setFormError(i18n.t("foundryAuth.error.ssoCallbackRequired"));
      return;
    }

    setSubmitting(true);
    try {
      await apiPost("/api/auth/login", {
        ...loginTenant,
        usernameOrEmail,
        password,
        ...(totpCode.trim() ? { totpCode: totpCode.trim() } : {})
      });
      onAuthenticated(await apiGet<PlatformAuthSessionResponse>("/api/auth/session"));
    } catch (error) {
      if (isMfaChallengeError(error)) {
        setMfaRequired(true);
        setFormError(i18n.t("foundryAuth.error.mfaCodeRequired"));
      } else {
        setFormError(foundryAuthErrorMessage(error, i18n.t("foundryAuth.error.authenticationFailed")));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function signInWithPasskey() {
    const usernameOrEmail = username.trim();
    if (!usernameOrEmail) {
      setFormError(i18n.t("foundryAuth.error.usernameRequired"));
      return;
    }
    const loginTenant = requiredLoginTenant(organizationId, spaceId);
    if (!loginTenant) {
      setFormError(i18n.t("foundryAuth.error.tenantRequired"));
      return;
    }
    await runSubmitting(async () => {
      const options = await apiPost<PlatformAuthWebAuthnAuthenticationOptionsResponse>(
        "/api/auth/webauthn/authenticate/options",
        { ...loginTenant, usernameOrEmail }
      );
      const { startAuthentication } = await import("@simplewebauthn/browser");
      const response = await startAuthentication({ optionsJSON: options.options as never });
      await apiPost("/api/auth/webauthn/authenticate", { ...loginTenant, usernameOrEmail, response });
      onAuthenticated(await apiGet<PlatformAuthSessionResponse>("/api/auth/session"));
    }, i18n.t("foundryAuth.error.passkeyFailed"));
  }

  function signInWithProvider(provider: PlatformAuthExternalProviderSummary) {
    const loginTenant = requiredLoginTenant(organizationId, spaceId);
    if (!loginTenant) {
      setFormError(i18n.t("foundryAuth.error.tenantRequired"));
      return;
    }
    const params = new URLSearchParams({
      organizationId: loginTenant.organizationId,
      spaceId: loginTenant.spaceId,
      return_to: "/foundry/"
    });
    const loginHint = username.trim();
    if (loginHint) params.set("login_hint", loginHint);
    window.location.assign(`/api/auth/sso/${encodeURIComponent(provider.sourceId)}/start?${params.toString()}`);
  }

  function changeIdentity() {
    identityRequestId.current += 1;
    setPassword("");
    setTotpCode("");
    setMfaRequired(false);
    setLoginOptions(null);
    setLoginStep("identifier");
    setShowPassword(false);
    setFormError(null);
    setSubmitting(false);
  }

  async function runSubmitting(operation: () => Promise<void>, fallback: string) {
    setSubmitting(true);
    setFormError(null);
    try {
      await operation();
    } catch (error) {
      setFormError(foundryAuthErrorMessage(error, fallback));
    } finally {
      setSubmitting(false);
    }
  }

  return {
    changeIdentity,
    copy: foundryAuthCopy(bootstrap, mode, loginStep, passwordRecoveryStep, i18n),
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
    spaceId,
    setTotpCode,
    showPassword,
    signInWithPasskey,
    signInWithProvider,
    submit,
    submitting,
    totpCode,
    updateUsername,
    updateLoginTenant,
    username
  };
}

export type FoundryAuthController = ReturnType<typeof useFoundryAuthController>;

function loginTenantFromLocation(): { organizationId: string; spaceId: string } {
  if (typeof window === "undefined") return { organizationId: "platform", spaceId: "platform-default" };
  const query = new URLSearchParams(window.location.search);
  return {
    organizationId: query.get("organizationId")?.trim() || "platform",
    spaceId: query.get("spaceId")?.trim() || "platform-default"
  };
}

function requiredLoginTenant(organizationId: string, spaceId: string): { organizationId: string; spaceId: string } | null {
  const organization = organizationId.trim();
  const space = spaceId.trim();
  return organization && space ? { organizationId: organization, spaceId: space } : null;
}
