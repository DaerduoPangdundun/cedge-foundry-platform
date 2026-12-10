import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { apiGet, apiPost } from "../../../shared/api";
import type {
  PlatformAuthExternalProviderSummary,
  PlatformAuthRegistrationResponse,
  PlatformAuthSessionResponse,
  PlatformAuthWebAuthnAuthenticationOptionsResponse
} from "../../../shared/types";
import {
  foundryAuthCopy,
  foundryAuthErrorMessage,
  isMfaChallengeError,
  passwordMeetsFrontendPolicy,
  type AuthMode,
  type AuthStep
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
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [mfaRequired, setMfaRequired] = useState(false);
  const loginStep: AuthStep = mode === "signIn" ? "credentials" : "identifier";
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [passwordRecoveryCode, setPasswordRecoveryCode] = useState("");
  const [registrationRecoveryCode, setRegistrationRecoveryCode] = useState("");
  const [passwordRecoveryNewPassword, setPasswordRecoveryNewPassword] = useState("");

  useEffect(() => {
    if (!bootstrap) return;
    setUsername((current) => {
      const next = current || "admin";
      return next;
    });
    setDisplayName((current) => current || i18n.t("foundryAuth.defaultAdminDisplayName"));
  }, [bootstrap, i18n]);

  useEffect(() => {
    setSubmitting(false);
    setTotpCode("");
    setMfaRequired(false);
    setFormError(null);
    setRegistrationRecoveryCode("");
    setPasswordRecoveryCode("");
    setPasswordRecoveryNewPassword("");
  }, [bootstrap, mode]);

  function updateUsername(value: string) {
    setUsername(value);
    setTotpCode("");
    setMfaRequired(false);
    setSubmitting(false);
  }

  async function submit() {
    setFormError(null);
    setFormNotice(null);
    if (registrationRecoveryCode) {
      await runSubmitting(async () => {
        const session = await apiGet<PlatformAuthSessionResponse>("/api/auth/session");
        setRegistrationRecoveryCode("");
        onAuthenticated(session);
      }, i18n.t("foundryAuth.error.authenticationFailed"));
      return;
    }
    const usernameOrEmail = username.trim();
    if (!usernameOrEmail) {
      setFormError(i18n.t("foundryAuth.error.usernameRequired"));
      return;
    }
    const loginTenant = loginTenantFromLocation();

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
      await runSubmitting(async () => {
        const response = await apiPost<PlatformAuthRegistrationResponse>("/api/auth/register", {
          username: usernameOrEmail,
          email: email.trim(),
          displayName: displayName.trim() || undefined,
          password,
          locale: i18n.locale
        });
        setPassword("");
        if (response?.recoveryCode) {
          setRegistrationRecoveryCode(response.recoveryCode);
        } else {
          onAuthenticated(await apiGet<PlatformAuthSessionResponse>("/api/auth/session"));
        }
      }, i18n.t("foundryAuth.error.registrationFailed"));
      return;
    }

    if (mode === "recover") {
      if (!passwordRecoveryCode.trim()) {
        setFormError(i18n.t("foundryAuth.error.passwordRecoveryCodeRequired"));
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
          recoveryCode: passwordRecoveryCode.trim(),
          newPassword: passwordRecoveryNewPassword
        });
        setPassword("");
        setPasswordRecoveryCode("");
        setPasswordRecoveryNewPassword("");
        setFormNotice(i18n.t("foundryAuth.passwordRecovery.success"));
        onModeChange("signIn");
      }, i18n.t("foundryAuth.error.passwordRecoveryFailed"));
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
    const loginTenant = loginTenantFromLocation();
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
    const loginTenant = loginTenantFromLocation();
    const params = new URLSearchParams({
      organizationId: loginTenant.organizationId,
      spaceId: loginTenant.spaceId,
      return_to: "/foundry/"
    });
    const loginHint = username.trim();
    if (loginHint) params.set("login_hint", loginHint);
    window.location.assign(`/api/auth/sso/${encodeURIComponent(provider.sourceId)}/start?${params.toString()}`);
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
    copy: foundryAuthCopy(bootstrap, mode, loginStep, i18n),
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
