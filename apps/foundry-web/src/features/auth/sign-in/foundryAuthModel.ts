import {
  PLATFORM_AUTH_PASSWORD_MIN_LENGTH,
  PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS,
  type PlatformAuthPasswordRecoveryQuestionId
} from "#shared/identity";
import type { I18nApi, MessageKey } from "../../../i18n/core";

export { PLATFORM_AUTH_PASSWORD_MIN_LENGTH };

export type AuthStep = "identifier" | "credentials" | "external";
export type AuthMode = "signIn" | "register" | "recover";
export type PasswordRecoveryStep = "identifier" | "answer";

export { PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS };

export type FoundryAuthCopy = {
  heroTitle: string;
  heroBody: string;
  panelKicker: string;
  panelTitle: string;
  panelBody: string;
  submitLabel: string;
};

export function foundryAuthCopy(
  bootstrap: boolean,
  mode: AuthMode,
  loginStep: AuthStep,
  recoveryStep: PasswordRecoveryStep,
  i18n: I18nApi
): FoundryAuthCopy {
  if (bootstrap) {
    return {
      heroTitle: i18n.t("foundryAuth.bootstrap.heroTitle"),
      heroBody: i18n.t("foundryAuth.bootstrap.heroBody"),
      panelKicker: i18n.t("foundryAuth.bootstrap.panelKicker"),
      panelTitle: i18n.t("foundryAuth.bootstrap.panelTitle"),
      panelBody: i18n.t("foundryAuth.bootstrap.panelBody"),
      submitLabel: i18n.t("foundryAuth.bootstrap.submit")
    };
  }
  if (mode === "register") {
    return {
      heroTitle: i18n.t("foundryAuth.register.heroTitle"),
      heroBody: i18n.t("foundryAuth.register.heroBody"),
      panelKicker: i18n.t("foundryAuth.register.panelKicker"),
      panelTitle: i18n.t("foundryAuth.register.panelTitle"),
      panelBody: i18n.t("foundryAuth.register.panelBody"),
      submitLabel: i18n.t("foundryAuth.register.submit")
    };
  }
  if (mode === "recover") {
    return {
      heroTitle: i18n.t("foundryAuth.passwordRecovery.heroTitle"),
      heroBody: i18n.t("foundryAuth.passwordRecovery.heroBody"),
      panelKicker: i18n.t("foundryAuth.passwordRecovery.panelKicker"),
      panelTitle: i18n.t("foundryAuth.passwordRecovery.panelTitle"),
      panelBody: recoveryStep === "identifier"
        ? i18n.t("foundryAuth.passwordRecovery.panelBody.identifier")
        : i18n.t("foundryAuth.passwordRecovery.panelBody.answer"),
      submitLabel: recoveryStep === "identifier"
        ? i18n.t("foundryAuth.passwordRecovery.submit.identifier")
        : i18n.t("foundryAuth.passwordRecovery.submit.reset")
    };
  }
  return {
    heroTitle: i18n.t("foundryAuth.signIn.heroTitle"),
    heroBody: i18n.t("foundryAuth.signIn.heroBody"),
    panelKicker: i18n.t("foundryAuth.signIn.panelKicker"),
    panelTitle: loginStep === "identifier"
      ? i18n.t("foundryAuth.signIn.panelTitle.identifier")
      : loginStep === "external"
        ? i18n.t("foundryAuth.signIn.panelTitle.external")
        : i18n.t("foundryAuth.signIn.panelTitle.credentials"),
    panelBody: loginStep === "identifier"
      ? i18n.t("foundryAuth.signIn.panelBody.identifier")
      : loginStep === "external"
        ? i18n.t("foundryAuth.signIn.panelBody.external")
        : i18n.t("foundryAuth.signIn.panelBody.credentials"),
    submitLabel: loginStep === "identifier"
      ? i18n.t("foundryAuth.signIn.submit.identifier")
      : loginStep === "external"
        ? i18n.t("foundryAuth.signIn.submit.external")
        : i18n.t("foundryAuth.signIn.submit.credentials")
  };
}

export function passwordRecoveryQuestionLabel(
  i18n: I18nApi,
  question: PlatformAuthPasswordRecoveryQuestionId
): string {
  return i18n.t(`foundryAuth.passwordRecovery.question.${question}` as MessageKey);
}

export function passwordMeetsFrontendPolicy(password: string): boolean {
  return password.length >= PLATFORM_AUTH_PASSWORD_MIN_LENGTH;
}

export function foundryAuthErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}

export function isMfaChallengeError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("multi-factor authentication code");
}
