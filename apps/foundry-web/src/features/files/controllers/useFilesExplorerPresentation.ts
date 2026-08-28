import type { I18nApi } from "../../../i18n";
import type { FileExplorerRecord, PlatformProjectResourceRecord } from "../../../shared/types";
import { projectLocationLabelFromRecord } from "../model/filesProjectModel";

export function useFilesExplorerPresentation(i18n: I18nApi) {
  const projectText = {
    actions: i18n.t("files.actions"),
    add: i18n.t("files.add"),
    autosaved: i18n.t("files.autosaved"),
    closeDetails: i18n.t("files.closeDetails"),
    collections: i18n.t("files.collections"),
    copiedToClipboard: i18n.t("files.copiedToClipboard"),
    copy: i18n.t("files.copy"),
    copyFullPathToClipboard: i18n.t("files.copyFullPathToClipboard"),
    copyMetadata: (label: string) => i18n.t("files.copyMetadata", { label }),
    coverPage: i18n.t("files.coverPage"),
    created: i18n.t("files.created"),
    description: i18n.t("files.description"),
    documentation: i18n.t("files.documentation"),
    emptyFolder: i18n.t("files.emptyFolder"),
    emptyTrash: i18n.t("files.emptyTrash"),
    enterDescription: i18n.t("files.enterDescription"),
    externalReferences: i18n.t("files.externalReferences"),
    fileReferences: i18n.t("files.fileReferences"),
    files: i18n.t("files.files"),
    lastModified: i18n.t("files.lastModified"),
    lastUpdated: i18n.t("files.lastUpdated"),
    location: i18n.t("files.location"),
    metadata: i18n.t("files.metadata"),
    name: i18n.t("files.itemName"),
    noCollections: i18n.t("files.noCollections"),
    noDocumentation: i18n.t("files.noDocumentation"),
    noPortfolio: i18n.t("files.noPortfolio"),
    noStatus: i18n.t("files.noStatus"),
    noTags: i18n.t("files.noTags"),
    pinned: i18n.t("files.pinned"),
    pinnedDescription: i18n.t("files.pinnedDescription"),
    permanentlyDeleteResource: i18n.t("files.permanentlyDeleteResource"),
    portfolio: i18n.t("files.portfolio"),
    preview: i18n.t("files.preview"),
    projectOverview: i18n.t("files.projectOverview"),
    projectPointOfContact: i18n.t("files.projectPointOfContact"),
    projectPointOfContactDescription: i18n.t("files.projectPointOfContactDescription"),
    projectWorkspace: i18n.t("files.projectWorkspace"),
    references: i18n.t("files.references"),
    restoreResource: i18n.t("files.restoreResource"),
    rid: i18n.t("files.rid"),
    space: i18n.t("files.space"),
    status: i18n.t("files.status"),
    tags: i18n.t("files.tags"),
    timestampByActor: (timestamp: string, actor: string) => i18n.t("files.timestampByActor", { timestamp, actor }),
    trash: i18n.t("files.trash"),
    views: i18n.t("files.views")
  };

  function formatLastViewed(value?: string): string {
    if (!value) return i18n.t("common.notReported");
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString(i18n.locale, { year: "numeric", month: "short", day: "numeric" });
  }

  function formatBrowseLastModified(record: FileExplorerRecord): string {
    return formatLastViewed(record.lastViewed);
  }

  function projectPortfolioLabel(portfolio?: string): string {
    return portfolio?.trim() || projectText.noPortfolio;
  }

  function projectLocationLabel(projectName: string, portfolio?: string, projectId = ""): string {
    return projectLocationLabelFromRecord({
      id: projectId,
      name: projectName,
      portfolio: portfolio ?? ""
    });
  }

  function browsePortfolioLabel(record: FileExplorerRecord): string {
    return projectPortfolioLabel(record.portfolio);
  }

  function formatFileSize(value: number): string {
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  }

  function resourceFileDownloadUrl(resource: PlatformProjectResourceRecord, fileId: string): string {
    return `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files/${encodeURIComponent(fileId)}`;
  }

  function safeExternalResourceUrl(value: string): string | null {
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
    } catch {
      return null;
    }
  }

  return {
    browsePortfolioLabel,
    formatBrowseLastModified,
    formatFileSize,
    formatLastViewed,
    projectLocationLabel,
    projectPortfolioLabel,
    projectText,
    resourceFileDownloadUrl,
    safeExternalResourceUrl
  };
}
