import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import { apiDelete, apiGet, apiPost } from "../../../shared/api";
import type {
  PlatformAuthPasswordRecoveryCodeResponse,
  PlatformAuthSessionResponse,
  PlatformAuthWebAuthnAuthenticationOptionsResponse,
  PlatformAuthTotpDisableResponse,
  PlatformAuthTotpEnableResponse,
  PlatformAuthTotpSetupResponse,
  PlatformAuthWebAuthnCredentialDeleteResponse,
  PlatformAuthWebAuthnRegistrationOptionsResponse,
  PlatformAuthWebAuthnRegistrationVerifyResponse
} from "../../../shared/types";
import { accountErrorMessage } from "./accountSettingsModel";

export function useAccountSecurityController({
  i18n,
  onSessionRefresh,
  open,
  setError,
  setMessage
}: {
  i18n: I18nApi;
  onSessionRefresh: (session: PlatformAuthSessionResponse) => void;
  open: boolean;
  setError: Dispatch<SetStateAction<string | null>>;
  setMessage: Dispatch<SetStateAction<string | null>>;
}) {
  const [passwordForm, setPasswordForm] = useState({ currentPassword: "", newPassword: "" });
  const [savingPassword, setSavingPassword] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [savingRecoveryCode, setSavingRecoveryCode] = useState(false);
  const [savingTotp, setSavingTotp] = useState(false);
  const [savingPasskey, setSavingPasskey] = useState(false);
  const [verifyingPasskey, setVerifyingPasskey] = useState(false);
  const [deletingPasskeyId, setDeletingPasskeyId] = useState<string | null>(null);
  const [totpSetup, setTotpSetup] = useState<PlatformAuthTotpSetupResponse | null>(null);
  const [totpCode, setTotpCode] = useState("");

  useEffect(() => {
    setRecoveryPassword("");
    setRecoveryCode("");
    if (!open) return;
    setPasswordForm({ currentPassword: "", newPassword: "" });
    setTotpSetup(null);
    setTotpCode("");
  }, [open]);

  async function rotateRecoveryCode() {
    if (!recoveryPassword || savingRecoveryCode) return;
    setSavingRecoveryCode(true);
    beginOperation();
    try {
      const result = await apiPost<PlatformAuthPasswordRecoveryCodeResponse>("/api/auth/me/recovery-code", {
        currentPassword: recoveryPassword
      });
      setRecoveryPassword("");
      setRecoveryCode(result.recoveryCode);
      await refreshSession();
    } catch (error) {
      setError(accountErrorMessage(error, i18n));
    } finally {
      setSavingRecoveryCode(false);
    }
  }

  async function changePassword() {
    if (!passwordForm.currentPassword || !passwordForm.newPassword) return;
    setSavingPassword(true);
    beginOperation();
    try {
      await apiPost("/api/auth/change-password", passwordForm);
      setPasswordForm({ currentPassword: "", newPassword: "" });
      setMessage(i18n.t("account.message.passwordUpdated"));
      await refreshSession();
    } catch (error) {
      setError(accountErrorMessage(error, i18n));
    } finally {
      setSavingPassword(false);
    }
  }

  async function setupTotp() {
    setSavingTotp(true);
    beginOperation();
    try {
      const response = await apiPost<PlatformAuthTotpSetupResponse>("/api/auth/mfa/totp/setup");
      setTotpSetup(response);
      setTotpCode("");
      setMessage(i18n.t("account.message.authenticatorSetupStarted"));
    } catch (error) {
      setError(accountErrorMessage(error, i18n));
    } finally {
      setSavingTotp(false);
    }
  }

  async function enableTotp() {
    if (!totpCode.trim()) {
      setError(i18n.t("account.message.authenticatorCodeRequired"));
      return;
    }
    setSavingTotp(true);
    beginOperation();
    try {
      await apiPost<PlatformAuthTotpEnableResponse>("/api/auth/mfa/totp/enable", { code: totpCode.trim() });
      setTotpSetup(null);
      setTotpCode("");
      setMessage(i18n.t("account.message.authenticatorEnabled"));
      await refreshSession();
    } catch (error) {
      setError(accountErrorMessage(error, i18n));
    } finally {
      setSavingTotp(false);
    }
  }

  async function disableTotp() {
    if (!totpCode.trim()) {
      setError(i18n.t("account.message.authenticatorDisableCodeRequired"));
      return;
    }
    setSavingTotp(true);
    beginOperation();
    try {
      await apiDelete<PlatformAuthTotpDisableResponse>("/api/auth/mfa/totp", { code: totpCode.trim() });
      setTotpCode("");
      setMessage(i18n.t("account.message.authenticatorDisabled"));
      await refreshSession();
    } catch (error) {
      setError(accountErrorMessage(error, i18n));
    } finally {
      setSavingTotp(false);
    }
  }

  async function registerPasskey() {
    setSavingPasskey(true);
    beginOperation();
    try {
      const options = await apiPost<PlatformAuthWebAuthnRegistrationOptionsResponse>("/api/auth/webauthn/register/options");
      const { startRegistration } = await import("@simplewebauthn/browser");
      const response = await startRegistration({ optionsJSON: options.options as never });
      await apiPost<PlatformAuthWebAuthnRegistrationVerifyResponse>("/api/auth/webauthn/register", {
        label: response.authenticatorAttachment === "platform"
          ? i18n.t("account.passkeys.platformLabel")
          : i18n.t("account.passkeys.securityKeyLabel"),
        response
      });
      setMessage(i18n.t("account.message.passkeyRegistered"));
      await refreshSession();
    } catch (error) {
      setError(accountErrorMessage(error, i18n));
    } finally {
      setSavingPasskey(false);
    }
  }

  async function verifyPasskey(session: PlatformAuthSessionResponse) {
    setVerifyingPasskey(true);
    beginOperation();
    try {
      const identity = {
        organizationId: session.session?.organizationId,
        spaceId: session.session?.spaceId,
        usernameOrEmail: session.user?.username
      };
      if (!identity.organizationId || !identity.spaceId || !identity.usernameOrEmail) {
        throw new Error(i18n.t("account.auth.verificationSessionRequired"));
      }
      const options = await apiPost<PlatformAuthWebAuthnAuthenticationOptionsResponse>(
        "/api/auth/webauthn/authenticate/options", identity
      );
      const { startAuthentication } = await import("@simplewebauthn/browser");
      const response = await startAuthentication({ optionsJSON: options.options as never });
      await apiPost("/api/auth/webauthn/authenticate", { ...identity, response });
      await refreshSession();
    } catch (error) {
      setError(accountErrorMessage(error, i18n));
    } finally {
      setVerifyingPasskey(false);
    }
  }

  async function deletePasskey(credentialId: string) {
    setDeletingPasskeyId(credentialId);
    beginOperation();
    try {
      await apiDelete<PlatformAuthWebAuthnCredentialDeleteResponse>(
        `/api/auth/webauthn/credentials/${encodeURIComponent(credentialId)}`
      );
      setMessage(i18n.t("account.message.passkeyDeleted"));
      await refreshSession();
    } catch (error) {
      setError(accountErrorMessage(error, i18n));
    } finally {
      setDeletingPasskeyId(null);
    }
  }

  function beginOperation() {
    setMessage(null);
    setError(null);
  }

  async function refreshSession() {
    onSessionRefresh(await apiGet<PlatformAuthSessionResponse>("/api/auth/session"));
  }

  return {
    recoveryPassword,
    setRecoveryPassword,
    recoveryCode,
    savingRecoveryCode,
    rotateRecoveryCode,
    changePassword,
    deletePasskey,
    deletingPasskeyId,
    disableTotp,
    enableTotp,
    passwordForm,
    registerPasskey,
    verifyPasskey,
    verifyingPasskey,
    savingPasskey,
    savingPassword,
    savingTotp,
    setPasswordForm,
    setTotpCode,
    setupTotp,
    totpCode,
    totpSetup
  };
}

export type AccountSecurityController = ReturnType<typeof useAccountSecurityController>;
