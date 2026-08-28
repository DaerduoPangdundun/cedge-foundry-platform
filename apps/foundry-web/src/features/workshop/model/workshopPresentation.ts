import type { I18nApi } from "../../../i18n";
import type { WorkshopPanelItem, WorkshopSaveStatus } from "../workshopTypes";

export function workshopPanelItems(i18n: I18nApi): WorkshopPanelItem[] {
  return [
    { id: "apps", icon: "applications", label: i18n.t("workshop.panel.apps") },
    { id: "overview", icon: "document", label: i18n.t("workshop.panel.overview") },
    { id: "pages", icon: "page-layout", label: i18n.t("workshop.panel.pages") },
    { id: "dataSources", icon: "database", label: i18n.t("workshop.panel.dataSources") },
    { id: "layers", icon: "layers", label: i18n.t("workshop.panel.layers") },
    { id: "objects", icon: "cube", label: i18n.t("workshop.panel.objects") },
    { id: "settings", icon: "cog", label: i18n.t("workshop.panel.settings") }
  ];
}

export function workshopSaveStatusLabel({
  i18n,
  lastSavedAt,
  saveStatus
}: {
  i18n: I18nApi;
  lastSavedAt: string | null;
  saveStatus: WorkshopSaveStatus;
}): string {
  const lastSavedTime = lastSavedAt
    ? new Intl.DateTimeFormat(i18n.locale, { hour: "2-digit", minute: "2-digit" }).format(new Date(lastSavedAt))
    : "";
  if (saveStatus === "saving") return i18n.t("workshop.savingDraft");
  if (saveStatus === "publishing") return i18n.t("workshop.publishingDraft");
  if (saveStatus === "requestingApproval") return i18n.t("workshop.requestingApproval");
  if (saveStatus === "local") {
    return i18n.t(lastSavedAt ? "workshop.unsavedChanges" : "workshop.unsavedDraft");
  }
  if (!lastSavedAt) return i18n.t("workshop.unsavedDraft");

  const statusKey = saveStatus === "published"
    ? "workshop.publishedPlatform"
    : saveStatus === "approvalRequested"
      ? "workshop.approvalRequested"
      : saveStatus === "server"
        ? "workshop.savedPlatform"
        : saveStatus === "approvalFailed"
          ? "workshop.approvalFailed"
          : saveStatus === "publishFailed"
            ? "workshop.publishFailed"
            : saveStatus === "failed"
              ? "workshop.saveFailed"
              : "workshop.savedPlatform";
  return i18n.t(statusKey, { time: lastSavedTime });
}
