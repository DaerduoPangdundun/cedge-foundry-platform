import type { I18nApi } from "../../../i18n";
import { ApiError } from "../../../shared/api";

export function cleanupLoadErrorMessage(error: unknown, i18n: I18nApi): string {
  if (error instanceof ApiError && error.status === 429) {
    return i18n.t("cleanup.rateLimited");
  }
  if (error instanceof ApiError && error.status >= 500) {
    return i18n.t("cleanup.loadUnavailable");
  }
  return error instanceof Error
    ? error.message
    : i18n.t("cleanup.loadUnavailable");
}
