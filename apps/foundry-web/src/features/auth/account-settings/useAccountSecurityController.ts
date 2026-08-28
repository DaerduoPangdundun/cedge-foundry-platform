import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import { apiDelete, apiGet, apiPost } from "../../../shared/api";
import type {
  PlatformAuthSessionResponse,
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
  const [savingTotp, setSavingTotp] = useState(false);
  const [savingPasskey, setSavingPasskey] = useState(false);
  const [deletingPasskeyId, setDeletingPasskeyId] = useState<string | null>(null);
  const [totpSetup, setTotpSetup] = useState<PlatformAuthTotpSetupResponse | null>(null);
  const [totpCode, setTotpCode] = useState("");

  useEffect(() => {
    if (!open) return;
    setPasswordForm({ currentPassword: "", newPassword: "" });
    setTotpSetup(null);
    setTotpCode("");
  }, [open]);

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
    const canonicalUrl = canonicalPasskeyRegistrationUrl();
    if (canonicalUrl) {
      window.location.assign(canonicalUrl);
      return;
    }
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
    changePassword,
    deletePasskey,
    deletingPasskeyId,
    disableTotp,
    enableTotp,
    passwordForm,
    registerPasskey,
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

export function canonicalPasskeyRegistrationUrl(): string | null {
  if (typeof window === "undefined" || window.location.hostname !== "127.0.0.1") return null;
  const url = new URL(window.location.href);
  url.hostname = "localhost";
  return url.toString();
}

export type AccountSecurityController = ReturnType<typeof useAccountSecurityController>;
