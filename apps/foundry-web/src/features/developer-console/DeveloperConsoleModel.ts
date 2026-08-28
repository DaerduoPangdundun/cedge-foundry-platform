import type {
  DeveloperApplicationAuthorizationProfile,
  DeveloperApplicationRecord,
  DeveloperApplicationType
} from "#shared/developer-applications";
import type { PlatformProjectRecord } from "#shared/projects";
import type { I18nApi } from "../../i18n";

export type ApplicationView = "recents" | "favorites" | "all" | "mine";
export type DetailTab = "overview" | "resources" | "platformSdk" | "ontologyMcp" | "startDeveloping" | "ontologyDocumentation" | "platformDocumentation" | "codeRepository" | "deployApplications" | "websiteHosting" | "marketplace" | "oauthScopes" | "sharingTokens" | "metrics" | "versions" | "clients" | "operations" | "settings";

const developerApplicationTabs: DetailTab[] = [
  "overview", "resources", "platformSdk", "ontologyMcp", "startDeveloping", "ontologyDocumentation", "platformDocumentation", "codeRepository", "deployApplications", "websiteHosting", "marketplace", "oauthScopes",
  "sharingTokens", "metrics", "versions", "clients", "operations", "settings"
];

export function filterApplications(
  applications: DeveloperApplicationRecord[],
  view: ApplicationView,
  query: string,
  actorIds: string[],
  projectId = "all"
) {
  const needle = query.trim().toLocaleLowerCase();
  const actors = new Set(actorIds.map((actor) => actor.toLocaleLowerCase()));
  return applications.filter((application) => {
    if (projectId !== "all" && application.projectId !== projectId) return false;
    if (view === "recents" && application.status === "archived") return false;
    if (view === "favorites") return false;
    if (view === "mine" && !actors.has(application.createdBy.toLocaleLowerCase()) && !actors.has(application.updatedBy.toLocaleLowerCase())) return false;
    const searchText = `${application.displayName} ${application.slug} ${application.description} ${application.projectId} ${application.createdBy} ${application.updatedBy}`.toLocaleLowerCase();
    return !needle || searchText.includes(needle);
  });
}

export function hasValidRedirectUri(redirectUris: string[]) {
  return redirectUris.some((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  });
}

export function developerApplicationRid(application: Pick<DeveloperApplicationRecord, "applicationId" | "projectId">) {
  return `ri.developer-applications.${application.projectId}.${application.applicationId}`;
}

export function copyToClipboard(value: string) {
  if (typeof navigator === "undefined" || !navigator.clipboard) return;
  void navigator.clipboard.writeText(value);
}

export function selectedApplicationIdFromLocation() {
  if (typeof window === "undefined") return null;
  return new URL(window.location.href).searchParams.get("developerApplicationId");
}

export function selectedDeveloperApplicationTabFromLocation(): DetailTab {
  if (typeof window === "undefined") return "overview";
  return developerApplicationTabFromValue(new URL(window.location.href).searchParams.get("developerTab"));
}

export function developerApplicationTabFromValue(value: string | null): DetailTab {
  const candidate = value as DetailTab | null;
  return candidate && developerApplicationTabs.includes(candidate) ? candidate : "overview";
}

export function writeDeveloperApplicationTab(tab: DetailTab | null) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (tab && tab !== "overview") url.searchParams.set("developerTab", tab);
  else url.searchParams.delete("developerTab");
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

export function writeSelectedApplicationId(applicationId: string | null) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (applicationId) url.searchParams.set("developerApplicationId", applicationId);
  else {
    url.searchParams.delete("developerApplicationId");
    url.searchParams.delete("developerTab");
  }
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

export function applicationStatusLabel(status: DeveloperApplicationRecord["status"], translate: I18nApi["t"]) {
  return translate(`developerConsole.status.${status}` as never);
}

export function applicationTypeLabel(type: DeveloperApplicationType, translate: I18nApi["t"]) {
  return translate(`developerConsole.type.${type === "backend_service" ? "service" : type === "client_and_backend" ? "combined" : "client"}` as never);
}

export function authorizationModeLabel(mode: DeveloperApplicationAuthorizationProfile["mode"], translate: I18nApi["t"]) {
  return translate(`developerConsole.permission.${mode === "user_delegated" ? "user" : "service"}` as never);
}

export function formatDate(value: string | undefined, locale: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date);
}

export function projectDisplayName(project: PlatformProjectRecord) {
  return [project.portfolio, project.name].map((part) => part.trim()).filter(Boolean).join(" / ");
}
