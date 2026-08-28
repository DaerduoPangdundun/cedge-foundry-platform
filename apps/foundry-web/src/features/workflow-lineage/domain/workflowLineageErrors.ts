import type { I18nApi } from "../../../i18n";
import { ApiError } from "../../../shared/api";

export function workflowLineageLoadErrorMessage(error: unknown, i18n: I18nApi): string {
  if (error instanceof ApiError && error.status === 429) {
    return i18n.t("workflowLineage.home.rateLimited");
  }

  return error instanceof Error
    ? error.message
    : i18n.t("status.blocked");
}
