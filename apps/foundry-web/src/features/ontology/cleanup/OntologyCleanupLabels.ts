import type { I18nApi, MessageKey } from "../../../i18n/core";
import type { CleanupFlagId, CleanupPriority } from "./OntologyCleanupModel";

const CLEANUP_FLAG_LABEL_KEYS: Record<CleanupFlagId, MessageKey> = {
  unused: "cleanup.flag.unused",
  past_deprecation: "cleanup.flag.pastDeprecation",
  trashed_datasource: "cleanup.flag.trashedDatasource",
  stale_datasource: "cleanup.flag.staleDatasource",
  missing_description: "cleanup.flag.missingDescription",
  name_regex: "cleanup.flag.nameRegex",
  deindexed: "cleanup.flag.deindexed"
};

const CLEANUP_PRIORITY_LABEL_KEYS: Record<CleanupPriority, MessageKey> = {
  high: "cleanup.priority.high",
  medium: "cleanup.priority.medium",
  low: "cleanup.priority.low"
};

export function cleanupFlagLabel(i18n: I18nApi, flag: CleanupFlagId): string {
  return i18n.t(CLEANUP_FLAG_LABEL_KEYS[flag]);
}

export function cleanupPriorityLabel(i18n: I18nApi, priority: CleanupPriority): string {
  return i18n.t(CLEANUP_PRIORITY_LABEL_KEYS[priority]);
}
