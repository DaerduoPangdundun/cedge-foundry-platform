import {useOverviewRecentResources} from "./useOverviewRecentResources";
import {useOverviewApplicationPreferences} from "./useOverviewApplicationPreferences";
import {workspaceProjectFilesPath} from "../../shared/workspace-route-state";
import { Button, Icon, Spinner, Tag } from "@blueprintjs/core";
import { ArrowRight, ArrowLeft, Folder, Pin, PinFilled, Store } from "@carbon/icons-react";
import type { WriteProposalApprovalTask } from "#shared/actions";
import type { PlatformApplicationSummary } from "#shared/applications";
import type { I18nApi, MessageKey } from "../../i18n";
import { useI18n } from "../../i18n/context";
import { localizedRuntimeText, runtimeWorkspaceName, sectionFromRuntime, toneFromRuntime } from "../../shared/runtime-ui";
import { sectionDefinition } from "../../shared/section-registry";
import { isSectionAvailable } from "../../shared/runtime-capabilities";
import type { FileExplorerRecord, FoundryData, PlatformAuthSessionResponse, RuntimeNavigationAsset, SectionId, Selection } from "../../shared/types";
import { count, matchesQuery } from "../../shared/utils";
import { SectionCarbonIcon } from "../../components/layout/SectionCarbonIcon";
import { objectTypeDisplayName, scenarioDisplayName, sourceDescription, sourceDisplayName } from "../../shared/foundry-model";
import { operationalWorkshopBinding } from "../operational-app/model/operationalApplication";
import "./Overview.css";

type HomeTab = "recent" | "files" | "projects";

type HomeRow = {
  id: string;
  icon: string;
  name: string;
  detail?: string;
  updated: string;
  tab: HomeTab;
  section: SectionId;
  payload: unknown;
  selectionType?: string;
};

type RecommendedApp = {
  icon: string;
  labelKey: MessageKey;
  tone: HomeTone;
  section: SectionId;
};

type HomeRecommendedApp = {
  id: string;
  icon: string;
  label: string;
  tone: HomeTone;
  section: SectionId;
};

type HomeTone = "blue" | "teal" | "orange" | "green" | "amber" | "purple" | "indigo" | "cyan";
const homeTones: readonly HomeTone[] = ["blue", "teal", "orange", "green", "amber", "purple", "indigo", "cyan"];

const fallbackRecommendedApps: RecommendedApp[] = [
  { icon: "folder-open", labelKey: "home.appProjectsFiles", tone: "blue", section: "files" },
  { icon: "flash", labelKey: "section.electrical.label", tone: "teal", section: "electrical" },
  { icon: "cube", labelKey: "section.cad.label", tone: "teal", section: "cad" },
  { icon: "database", labelKey: "section.dataConnection.label", tone: "orange", section: "dataConnection" },
  { icon: "flow-linear", labelKey: "home.appPipelineBuilder", tone: "teal", section: "pipeline" },
  { icon: "timeline-line-chart", labelKey: "home.appContour", tone: "amber", section: "analysis" },
  { icon: "cube", labelKey: "home.appOntologyManager", tone: "cyan", section: "ontology" },
  { icon: "layout", labelKey: "home.appWorkshop", tone: "purple", section: "workshop" },
  { icon: "robot", labelKey: "section.agentStudio.label", tone: "indigo", section: "agentStudio" },
  { icon: "data-lineage", labelKey: "home.appAipLogic", tone: "indigo", section: "aipLogic" },
  { icon: "code", labelKey: "section.code.label", tone: "green", section: "code" }
];

export function Overview({
  authSession,
  data,
  projectContext,
  query,
  onNavigate,
  onSelect
}: {
  authSession: PlatformAuthSessionResponse | null;
  data: FoundryData;
  projectContext: FileExplorerRecord | null;
  query: string;
  onAssistOpen: () => void;
  onNavigate: (section: SectionId) => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();

  const workspaceName = runtimeWorkspaceName(data.runtime, i18n);
  const accountName = authSessionDisplayName(authSession) ?? workspaceName;
  const homeRecommendedApps = buildRecommendedApps(data.runtime?.applications ?? [], i18n, isSectionAvailable(data.runtime, "cad"));
  const identityScope = JSON.stringify([authSession?.session?.organizationId ?? authSession?.user?.organizationId ?? "",
    authSession?.session?.spaceId ?? "", authSession?.user?.userId ?? "anonymous", data.runtime?.id ?? "workspace"]);
  const preferenceKey = ["foundry:home:applications", authSession?.user?.organizationId ?? "",
    authSession?.user?.userId ?? "anonymous", data.runtime?.id ?? "workspace"].join(":");
  const preferences = useOverviewApplicationPreferences(preferenceKey);
  const recent = useOverviewRecentResources(projectContext?.id, identityScope);
  const workItems = recent.items.filter((item) => matchesQuery(query, item.name)).slice(0, 8);
  const applications = [...homeRecommendedApps].sort((left, right) => {
    const leftRank = preferences.pinned.indexOf(left.id), rightRank = preferences.pinned.indexOf(right.id);
    return (leftRank < 0 ? Infinity : leftRank) - (rightRank < 0 ? Infinity : rightRank);
  });

  function openResource(resourceId: string) {
    if (!projectContext) return;
    window.history.replaceState(window.history.state, "", workspaceProjectFilesPath(window.location.href, projectContext.id, resourceId));
    onSelect({type: "workspaceProject", id: projectContext.id, payload: projectContext});
    onNavigate("files");
  }

  return (
    <div className="overview-page">
      <section className="overview-hero" aria-label={i18n.t("home.ariaHome")}>
        <div className="overview-hero__copy">
          <span>{workspaceName}</span>
          <h1>{i18n.t("home.welcomeNamed", { name: accountName })}</h1>
          <p>{i18n.t("section.overview.description")}</p>
        </div>
        <Button minimal className="overview-project" type="button" onClick={() => onNavigate("files")}>
          <Folder size={24} className="overview-project__icon" aria-hidden="true" />
          <span className="overview-project__copy">
            <small>{i18n.t("home.currentProjectFiles")}</small>
            <strong>{projectContext?.name ?? i18n.t("sqlStudio.selectProject")}</strong>
          </span>
          <ArrowRight size={24} className="overview-project__arrow" aria-hidden="true" />
        </Button>
      </section>

      <div className="overview-shortcuts" aria-label={i18n.t("home.gettingStartedAria")}>
        <Button minimal className="overview-shortcut" icon={<Folder size={18} />} onClick={() => onNavigate("files")}>{i18n.t("home.actionGetStartedTitle")}</Button>
        <Button minimal className="overview-shortcut" icon={<Store size={18} />} onClick={() => onNavigate("marketplace")}>{i18n.t("home.actionInstallTitle")}</Button>
      </div>

      <section className="overview-workbench">
        <div className="overview-section-heading overview-section-heading--files">
          <h2>{i18n.t("home.recentUpdates")}</h2>
          <Button minimal type="button" onClick={() => onNavigate("files")}>{i18n.t("home.viewAll")} <ArrowRight size={16} aria-hidden="true" /></Button>
        </div>
        <div className="overview-section-heading overview-section-heading--apps">
          <h2>{i18n.t("home.applicationsTitle")}</h2>
          <Button minimal onClick={() => preferences.setEditing(!preferences.editing)}>{i18n.t(preferences.editing ? "home.finishCustomization" : "home.customizeApplications")}</Button>
        </div>

        <div className="overview-table" role="table" aria-label={i18n.t("home.recentUpdates")} aria-busy={recent.loading}>
          <div className="overview-table__head" role="row">
            <span role="columnheader">{i18n.t("home.tableFileName")}</span>
            <span role="columnheader">{i18n.t("home.tableType")}</span>
            <span role="columnheader">{i18n.t("home.tableLastUpdated")}</span>
          </div>
          {recent.loading ? <div className="overview-table__empty" role="status"><Spinner size={20} /><span>{i18n.t("common.loading")}</span></div>
            : recent.error ? <div className="overview-table__empty" role="alert">{i18n.t("home.resourcesUnavailable")}</div>
            : projectContext ? <>
              {workItems.map((resource) => {
                const section = sectionFromRuntime(resource.section) ?? "files";
                return <Button minimal className="overview-row" key={resource.resourceId} role="row" onClick={() => openResource(resource.resourceId)}>
                  <span className="overview-row__name" role="cell"><SectionCarbonIcon sectionId={section} className="overview-row__icon" /><strong>{resource.name}</strong></span>
                  <span role="cell"><Tag minimal>{resource.kind === "folder" ? i18n.t("files.newResource.folder") : i18n.t(sectionDefinition(section).labelKey)}</Tag></span>
                  <span role="cell"><time dateTime={resource.updatedAt}>{relativeTime(resource.updatedAt, i18n)}</time></span>
                </Button>;
              })}
              {!workItems.length ? <div className="overview-table__empty"><Folder size={28} /><strong>{i18n.t(query ? "home.noMatchingResources" : "home.noRecentResources")}</strong></div> : null}
            </> : <div className="overview-table__empty overview-table__empty--project">
              <Folder size={28} /><strong>{i18n.t("sqlStudio.noProjectSelected")}</strong>
              <p>{i18n.t("home.projectRequiredDescription")}</p>
              <Button minimal onClick={() => onNavigate("files")}>{i18n.t("sqlStudio.selectProject")}</Button>
            </div>}
        </div>

        <div className="overview-apps">
          {(preferences.editing ? applications : applications.slice(0, 8)).map((app) => {
            const pinIndex = preferences.pinned.indexOf(app.id);
            return <div key={app.id} className={`overview-app-tile tone-${app.tone}`}>
              <Button minimal className="overview-app" type="button" aria-label={app.label} onClick={() => onNavigate(app.section)}>
                <span className="overview-app__icon" aria-hidden="true"><HomeApplicationIcon section={app.section} /></span>
                <span className="overview-app__copy"><span className="overview-app__label">{app.label}</span><small>{i18n.t(sectionDefinition(app.section).descriptionKey)}</small></span>
                <span className="overview-app__footer" aria-hidden="true">
                  <ArrowRight size={24} aria-hidden="true" />
                </span>
              </Button>
              {preferences.editing ? <div className="overview-app__tools">
                <Button minimal icon={pinIndex < 0 ? <Pin size={16} /> : <PinFilled size={16} />} aria-pressed={pinIndex >= 0} aria-label={i18n.t(pinIndex < 0 ? "home.pinApplication" : "home.unpinApplication")} onClick={() => preferences.togglePin(app.id)} />
                {pinIndex >= 0 ? <>
                  <Button minimal disabled={pinIndex === 0} icon={<ArrowLeft size={16} />} aria-label={i18n.t("home.moveApplicationEarlier")} onClick={() => preferences.movePin(app.id, -1)} />
                  <Button minimal disabled={pinIndex === preferences.pinned.length - 1} icon={<ArrowRight size={16} />} aria-label={i18n.t("home.moveApplicationLater")} onClick={() => preferences.movePin(app.id, 1)} />
                </> : null}
              </div> : null}
            </div>;
          })}
        </div>
      </section>
    </div>
  );
}

export function buildRecommendedApps(
  runtimeApps: RuntimeNavigationAsset[],
  i18n: I18nApi,
  cadAvailable: boolean
): HomeRecommendedApp[] {
  const apps = runtimeApps
    .slice()
    .sort((left, right) => (left.order ?? 0) - (right.order ?? 0))
    .map((app) => {
      const section = sectionFromRuntime(app.section);
      if (!section) return null;
      const label = i18n.t(sectionDefinition(section).labelKey) ?? localizedRuntimeText(app.label, i18n.locale);
      return {
        id: app.id,
        icon: app.icon,
        label,
        tone: toneFromRuntime(app.tone, homeTones, "blue"),
        section
      };
    })
    .filter((app): app is HomeRecommendedApp => Boolean(app));

  if (apps.length) {
    if (cadAvailable && !apps.some((app) => app.section === "cad")) {
      apps.splice(1, 0, { id: "section-cad", icon: "cube", label: i18n.t("section.cad.label"), tone: "teal", section: "cad" });
    }
    if (cadAvailable && !apps.some(app => app.section === "electrical")) {
      apps.splice(2, 0, { id: "section-electrical", icon: "flash", label: i18n.t("section.electrical.label"), tone: "teal", section: "electrical" });
    }
    return apps;
  }
  return fallbackRecommendedApps.filter((app) => (app.section !== "cad" && app.section !== "electrical") || cadAvailable).map((app) => ({
    id: app.labelKey,
    icon: app.icon,
    label: i18n.t(app.labelKey),
    tone: app.tone,
    section: app.section
  }));
}

function authSessionDisplayName(authSession: PlatformAuthSessionResponse | null): string | null {
  const user = authSession?.user;
  return user?.displayName?.trim() || user?.username?.trim() || user?.email?.trim() || authSession?.principal?.displayName?.trim() || null;
}

export function buildRecentOperationalApplications(
  applications: PlatformApplicationSummary[],
  preferredApplicationId?: string | null
): PlatformApplicationSummary[] {
  const operationalApplications = applications
    .filter((application) => Boolean(operationalWorkshopBinding(application)))
    .sort((left, right) => Date.parse(right.updatedAt ?? right.publishedAt) - Date.parse(left.updatedAt ?? left.publishedAt));
  const preferredApplication = preferredApplicationId
    ? operationalApplications.find((application) => application.applicationId === preferredApplicationId)
    : undefined;
  return preferredApplication ? [preferredApplication] : operationalApplications.slice(0, 1);
}

export function operationalApplicationForApprovalTask(
  applications: PlatformApplicationSummary[],
  task: Pick<WriteProposalApprovalTask, "projectId" | "resourceId" | "resourceType" | "actionTypeId">
): PlatformApplicationSummary | null {
  const candidates = applications.filter((application) => {
    const binding = operationalWorkshopBinding(application);
    return Boolean(
      binding
      && (!task.projectId || binding.projectId === task.projectId)
      && (!task.actionTypeId || application.references.actionTypes.includes(task.actionTypeId))
    );
  });
  const scopedMatch = task.resourceId || task.resourceType
    ? candidates.find((application) => {
        const binding = operationalWorkshopBinding(application)!;
        return (!task.resourceId || binding.resourceId === task.resourceId)
          && (!task.resourceType || binding.resourceType === task.resourceType);
      })
    : undefined;
  return scopedMatch ?? (candidates.length === 1 ? candidates[0]! : null);
}

export type HomeOperationalApplicationsState = "project_required" | "loading" | "empty" | "ready";

export function homeOperationalApplicationsState(
  hasProjectContext: boolean,
  applicationRegistry: FoundryData["applicationRegistry"],
  visibleApplicationCount: number
): HomeOperationalApplicationsState {
  if (!hasProjectContext) return "project_required";
  if (!applicationRegistry) return "loading";
  return visibleApplicationCount > 0 ? "ready" : "empty";
}

function HomeApplicationIcon({ section }: { section: SectionId }) {
  return <SectionCarbonIcon sectionId={section} className={`overview-app__glyph ${section === "agentStudio" ? "home-app-robot-icon" : ""}`} />;
}

export function buildHomeRows(data: FoundryData, i18n: I18nApi, projectContext?: FileExplorerRecord | null): HomeRow[] {
  const generatedAt = data.foundryConfig?.generatedAt ?? new Date().toISOString();
  const workspaceName = runtimeWorkspaceName(data.runtime, i18n);
  const currentProjectName = projectContext?.name ?? workspaceName;
  const currentProjectDetail = projectContext?.description || i18n.t("home.rowOperatingLayerDetail");
  const presetDescription = localizedRuntimeText(data.runtime?.preset.description, i18n.locale) ?? i18n.t("home.rowOperatingLayerDetail");
  const sourceSystemName = localizedRuntimeText(data.runtime?.sourceSystem?.name, i18n.locale) ?? i18n.t("home.rowDataConnectionName");
  const sourceSystemDescription = localizedRuntimeText(data.runtime?.sourceSystem?.description, i18n.locale);
  const rows: HomeRow[] = [
    {
      id: projectContext ? `project-${projectContext.id}` : `project-${data.runtime?.id ?? "workspace"}-operating-layer`,
      icon: projectContext?.icon || "folder-open",
      name: currentProjectName,
      detail: projectContext ? currentProjectDetail : presetDescription,
      updated: relativeTime(projectContext?.lastViewed ?? generatedAt, i18n),
      tab: "projects",
      section: projectContext?.section ?? "files",
      payload: projectContext ?? data.foundryConfig ?? data.health,
      ...(projectContext ? { selectionType: "workspaceProject" } : {})
    },
    {
      id: `file-${data.runtime?.sourceSystem?.id ?? "data"}-connection`,
      icon: "database",
      name: sourceSystemName,
      detail: sourceSystemDescription ?? i18n.t("home.rowSourceMappings", { count: i18n.number(count(data.ontology?.dataSources)) }),
      updated: relativeTime(data.dataConnection?.generatedAt ?? generatedAt, i18n),
      tab: "files",
      section: "sources",
      payload: data.dataConnection ?? data.ontology?.dataSources ?? []
    },
    {
      id: "file-foundry-config-workspace",
      icon: "changes",
      name: i18n.t("home.rowConfigWorkspaceName"),
      detail: i18n.t("home.rowDraftRecords", { count: i18n.number(data.foundryConfig?.summary.total ?? 0) }),
      updated: relativeTime(generatedAt, i18n),
      tab: "files",
      section: "governance",
      payload: data.foundryConfig
    }
  ];

  for (const source of data.ontology?.dataSources?.slice(0, 2) ?? []) {
    rows.push({
      id: `source-${source.id}`,
      icon: "database",
      name: sourceDisplayName(source, i18n),
      detail: sourceDescription(source, i18n) ?? i18n.t("home.rowOntologyDataSource"),
      updated: relativeTime(generatedAt, i18n),
      tab: "files",
      section: "sources",
      payload: source
    });
  }

  for (const objectType of data.ontology?.objectTypes?.slice(0, 3) ?? []) {
    rows.push({
      id: `object-${objectType.id}`,
      icon: "cube",
      name: objectTypeDisplayName(objectType, i18n),
      detail: i18n.t("home.rowProperties", { count: i18n.number(count(objectType.properties)) }),
      updated: relativeTime(generatedAt, i18n),
      tab: "projects",
      section: "ontology",
      payload: objectType
    });
  }

  for (const action of data.actions?.actionTypes?.slice(0, 2) ?? []) {
    rows.push({
      id: `action-${action.id}`,
      icon: "endorsed",
      name: action.title ?? action.name,
      detail: action.description ?? i18n.t("home.rowGovernedActionType"),
      updated: relativeTime(generatedAt, i18n),
      tab: "files",
      section: "ontology",
      payload: action
    });
  }

  for (const app of data.applicationRegistry?.apps?.slice(0, 4) ?? []) {
    rows.push({
      id: app.applicationId,
      icon: app.producer === "agent" ? "chat" : "layout",
      name: app.title,
      detail: i18n.t("home.publishedApplicationDetail", {
        count: i18n.number(app.assetReferences.length)
      }),
      updated: relativeTime(app.publishedAt, i18n),
      tab: "projects",
      section: app.producer === "agent" ? "agentStudio" : "workshop",
      payload: app,
      selectionType: "platformApplication"
    });
  }

  for (const scenario of data.design?.scenarios?.slice(0, 2) ?? []) {
    rows.push({
      id: `scenario-${scenario.id}`,
      icon: "flows",
      name: scenarioDisplayName(scenario),
      detail: scenario.nextAction ?? i18n.t("home.rowConfiguredWorkflow"),
      updated: relativeTime(generatedAt, i18n),
      tab: "projects",
      section: "agentStudio",
      payload: scenario
    });
  }

  for (const toolbox of data.toolboxes?.toolboxes?.slice(0, 2) ?? []) {
    rows.push({
      id: `toolbox-${toolbox.id}`,
      icon: "box",
      name: toolbox.title,
      detail: i18n.t("home.rowRegisteredTools", { count: i18n.number(count(toolbox.toolNames)) }),
      updated: relativeTime(generatedAt, i18n),
      tab: "files",
      section: "agentStudio",
      payload: toolbox
    });
  }

  return rows;
}

function relativeTime(value: string | undefined, i18n: I18nApi): string {
  if (!value) return i18n.t("common.notReported");
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return value;
  const diffMs = Date.now() - time;
  if (diffMs < 60_000) return i18n.t("home.timeJustNow");
  const formatter = new Intl.RelativeTimeFormat(i18n.locale, { numeric: "auto" });
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) return formatter.format(-minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return formatter.format(-hours, "hour");
  const days = Math.floor(hours / 24);
  if (days < 7) return formatter.format(-days, "day");
  return new Date(time).toLocaleDateString(i18n.locale);
}
