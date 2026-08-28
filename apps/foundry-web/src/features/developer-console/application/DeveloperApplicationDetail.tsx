import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import type { PlatformProjectRecord } from "#shared/projects";
import {
  Button,
  Callout,
  Dialog,
  DialogBody,
  DialogFooter,
  HTMLSelect,
  Icon,
  Menu,
  MenuItem,
  type IconName,
  Popover,
  Spinner,
  Tag,
  Toast,
  Tooltip
} from "@blueprintjs/core";
import { useEffect, useState, type CSSProperties } from "react";
import { useI18n } from "../../../i18n/context";
import "../../../styles/vendor/blueprint-toast.scss";
import {
  generateDeveloperApplicationSdk,
  loadDeveloperApplicationOperations,
  replaceDeveloperApplicationResources,
  type DeveloperApplicationOperations
} from "../developerConsoleClient";
import {
  DeveloperApplicationClientsPanel,
  DeveloperApplicationPlatformSdkPanel,
  DeveloperApplicationResourcesPanel,
  DeveloperApplicationSettingsPanel,
  DeveloperApplicationVersionsPanel,
  nextSdkVersion
} from "./management/DeveloperApplicationManagementPanels";
import {
  applicationStatusLabel,
  selectedDeveloperApplicationTabFromLocation,
  writeDeveloperApplicationTab,
  type DetailTab
} from "../DeveloperConsoleModel";
import { DeveloperApplicationDeployGuide } from "./DeveloperApplicationDeployment";
import { DeveloperApplicationWebsiteHosting } from "./hosting/DeveloperApplicationWebsiteHosting";
import {
  DeveloperApplicationOntologySdkStart,
  DeveloperApplicationStartDevelopingGuide
} from "./DeveloperApplicationDevelopment";
import {
  DeveloperApplicationDocumentationLoading,
  DeveloperApplicationGuideLoading
} from "./DeveloperApplicationLoadingStates";
import {
  DeveloperApplicationOntologyDocumentation,
  withRequiredOntologySdkOperations
} from "./DeveloperApplicationDocumentation";
import { DeveloperApplicationMetrics } from "./DeveloperApplicationMetrics";
import { DeveloperApplicationMcp } from "./DeveloperApplicationMcp";
import { DeveloperApplicationOperationsPanel } from "./DeveloperApplicationOperationsPanel";
import { DeveloperApplicationOverview } from "./DeveloperApplicationOverview";
import { DeveloperApplicationPlatformDocumentation } from "./DeveloperApplicationPlatformDocumentation";
import { DeveloperApplicationMarketplacePanel } from "./marketplace/DeveloperApplicationMarketplacePanel";
import {
  DeveloperApplicationOauthScopes
} from "./DeveloperApplicationPermissions";
import { DeveloperApplicationSharingTokens } from "./sharing/DeveloperApplicationSharingTokens";

type DetailNavigationGroup = "overview" | "sdk" | "development" | "deployment" | "permissions" | "analytics";


export function DeveloperApplicationDetail({ application, project, onBack, onApplicationChanged, onRefreshCatalog }: {
  application: DeveloperApplicationRecord;
  project?: PlatformProjectRecord;
  onBack: () => void;
  onApplicationChanged: (application: DeveloperApplicationRecord) => void;
  onRefreshCatalog: () => void;
}) {
  const i18n = useI18n();
  const [tab, setTab] = useState<DetailTab>(() => selectedDeveloperApplicationTabFromLocation());
  const [operations, setOperations] = useState<DeveloperApplicationOperations | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [operationsRevision, setOperationsRevision] = useState(0);
  const [ontologySelectionOpen, setOntologySelectionOpen] = useState(false);
  const [ontologySelectionDialogOpen, setOntologySelectionDialogOpen] = useState(false);
  const [ontologySelectionSaving, setOntologySelectionSaving] = useState(false);
  const [ontologySelectionNotice, setOntologySelectionNotice] = useState(false);
  const [sdkGenerationNotice, setSdkGenerationNotice] = useState(false);
  const [guideLoading, setGuideLoading] = useState<"startDeveloping" | "deployApplications" | "websiteHosting" | "oauthScopes" | "sharingTokens" | "metrics" | null>(
    () => selectedDeveloperApplicationTabFromLocation() === "startDeveloping" ? "startDeveloping" : null
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    loadDeveloperApplicationOperations(application, controller.signal)
      .then(setOperations)
      .catch((reason) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [application, operationsRevision]);

  useEffect(() => {
    setOntologySelectionOpen(false);
    setOntologySelectionDialogOpen(false);
    setOntologySelectionSaving(false);
    setOntologySelectionNotice(false);
    setSdkGenerationNotice(false);
    const locationTab = selectedDeveloperApplicationTabFromLocation();
    setTab(locationTab);
    setGuideLoading(locationTab === "startDeveloping" ? "startDeveloping" : null);
  }, [application.applicationId]);

  useEffect(() => {
    if (!guideLoading) return;
    const timeout = window.setTimeout(() => setGuideLoading(null), guideLoading === "startDeveloping" ? 850 : 550);
    return () => window.clearTimeout(timeout);
  }, [guideLoading]);

  function refreshApplication() {
    setOperationsRevision((revision) => revision + 1);
    onRefreshCatalog();
  }

  async function generateFirstOntologySdkVersion() {
    setSdkGenerationNotice(true);
    const selection = withRequiredOntologySdkOperations(application.resourceSelection);
    const generationApplication = selection === application.resourceSelection
      ? application
      : await replaceDeveloperApplicationResources(application, selection);
    if (generationApplication !== application) onApplicationChanged(generationApplication);
    const generation = await generateDeveloperApplicationSdk(generationApplication, nextSdkVersion(operations?.versions ?? []));
    if (generation.status !== "succeeded") throw new Error(`SDK generation ended with status '${generation.status}'`);
    refreshApplication();
  }

  function openDetailTab(nextTab: DetailTab) {
    setTab(nextTab);
    writeDeveloperApplicationTab(nextTab);
    setGuideLoading(
      nextTab === "startDeveloping" || nextTab === "deployApplications" || nextTab === "websiteHosting" || nextTab === "oauthScopes" || nextTab === "sharingTokens" || nextTab === "metrics"
        ? nextTab
        : null
    );
  }

  async function confirmOntologySelection() {
    setOntologySelectionSaving(true);
    await new Promise((resolve) => window.setTimeout(resolve, 650));
    setOntologySelectionDialogOpen(false);
    setOntologySelectionOpen(true);
    setOntologySelectionSaving(false);
    setOntologySelectionNotice(true);
  }

  const selection = application.resourceSelection;
  const resourceCount = selection.objectTypeIds.length + selection.interfaceTypeIds.length + selection.linkTypeIds.length + selection.actionTypeIds.length + selection.logicFunctionIds.length;
  const ontologySdkReady = Boolean(operations && hasReadyOntologySdk(operations.versions));
  const tabs: Array<{ id: string; group: DetailNavigationGroup; label: string; icon: IconName; tab?: DetailTab; disabledReason?: string }> = [
    { id: "overview", group: "overview", tab: "overview", label: i18n.t("developerConsole.detail.overview"), icon: "home" },
    { id: "platformSdk", group: "sdk", tab: "platformSdk", label: i18n.t("developerConsole.detail.platformSdk"), icon: "console" },
    { id: "resources", group: "sdk", tab: "resources", label: i18n.t("developerConsole.detail.ontologySdk"), icon: "cube" },
    { id: "ontologyMcp", group: "sdk", tab: "ontologyMcp", label: i18n.t("developerConsole.detail.ontologyMcp"), icon: "exchange" },
    { id: "startDeveloping", group: "development", tab: "startDeveloping", label: i18n.t("developerConsole.detail.startDeveloping"), icon: "manual" },
    { id: "platformDocumentation", group: "development", tab: "platformDocumentation", label: i18n.t("developerConsole.detail.platformSdkDocumentation"), icon: "manual" },
    {
      id: "ontologyDocumentation",
      group: "development",
      tab: ontologySdkReady ? "ontologyDocumentation" : undefined,
      label: i18n.t("developerConsole.detail.ontologySdkDocumentation"),
      icon: "manual",
      disabledReason: ontologySdkReady ? undefined : i18n.t("developerConsole.detail.ontologySdkDocumentationUnavailable")
    },
    { id: "codeRepository", group: "development", tab: "codeRepository", label: i18n.t("developerConsole.detail.codeRepository"), icon: "code" },
    { id: "deployApplications", group: "deployment", tab: "deployApplications", label: i18n.t("developerConsole.detail.deployApplications"), icon: "application" },
    { id: "websiteHosting", group: "deployment", tab: "websiteHosting", label: i18n.t("developerConsole.detail.websiteHosting"), icon: "cloud" },
    { id: "oauthScopes", group: "permissions", tab: "oauthScopes", label: i18n.t("developerConsole.detail.oauthScopes"), icon: "key" },
    { id: "sharingTokens", group: "permissions", tab: "sharingTokens", label: i18n.t("developerConsole.detail.sharingTokens"), icon: "people" },
    { id: "metrics", group: "analytics", tab: "metrics", label: i18n.t("developerConsole.detail.metrics"), icon: "timeline-line-chart" }
  ];
  const visibleTabs = tabs.filter((item) => item.tab !== "websiteHosting" || application.applicationType === "client");
  const navigationGroups: Array<{ id: DetailNavigationGroup; label?: string }> = [
    { id: "overview" },
    { id: "sdk", label: "SDK" },
    { id: "development", label: i18n.t("developerConsole.navigation.development") },
    { id: "deployment", label: i18n.t("developerConsole.navigation.deployment") },
    { id: "permissions", label: i18n.t("developerConsole.navigation.permissions") },
    { id: "analytics", label: i18n.t("developerConsole.navigation.analytics") }
  ];

  return (
    <main className="developer-console developer-console--detail" aria-label={application.displayName}>
      <section className="developer-console__workspace">
        <div className="developer-console-detail__shell">
          <aside className="developer-console-detail__sidebar">
            <Button alignText="left" fill icon="arrow-left" minimal onClick={onBack} text={i18n.t("developerConsole.backHome")} />
            <nav className="developer-console-detail__tabs" aria-label={i18n.t("developerConsole.application") }>
              {navigationGroups.map((group) => (
                <section className="developer-console-detail__nav-group" key={group.id}>
                  {group.label ? <h2>{group.label}</h2> : null}
                  {visibleTabs.filter((item) => item.group === group.id).map((item) => {
                    if (item.disabledReason) {
                      return (
                        <Tooltip content={item.disabledReason} hoverOpenDelay={100} key={item.id} placement="right">
                          <span
                            aria-label={`${item.label}. ${item.disabledReason}`}
                            className="developer-console-detail__tab-tooltip-target"
                            tabIndex={0}
                          >
                            <Button alignText="left" disabled fill icon={item.icon} minimal tabIndex={-1} text={item.label} />
                          </span>
                        </Tooltip>
                      );
                    }
                    return <Button active={tab === item.tab} alignText="left" fill icon={item.icon} key={item.id} minimal onClick={() => item.tab && openDetailTab(item.tab)} text={item.label} />;
                  })}
                </section>
              ))}
            </nav>
          </aside>
          <section className="developer-console-detail__main">
            <header className="developer-console-detail__header">
              <div className="developer-console-detail__identity">
                <span className="developer-console__application-icon" style={{ "--developer-console-icon-color": application.iconColor ?? "#4c90d9" } as CSSProperties}><Icon icon={(application.icon ?? "media") as IconName} /></span>
                <h1>{application.displayName}</h1>
              </div>
              <div className="developer-console-detail__header-actions">
                <Tag icon={application.status === "active" ? "tick" : "pause"} intent={application.status === "active" ? "success" : "none"}>{application.status === "active" ? i18n.t("developerConsole.applicationEnabled") : applicationStatusLabel(application.status, i18n.t)}</Tag>
                <Popover content={<Menu>
                  <MenuItem icon="git-branch" onClick={() => openDetailTab("versions")} text={i18n.t("developerConsole.detail.versions")} />
                  <MenuItem icon="key" onClick={() => openDetailTab("clients")} text={i18n.t("developerConsole.detail.clients")} />
                  <MenuItem icon="shop" onClick={() => openDetailTab("marketplace")} text={i18n.t("developerConsole.detail.marketplace")} />
                  <MenuItem icon="timeline-events" onClick={() => openDetailTab("operations")} text={i18n.t("developerConsole.detail.operations")} />
                  <MenuItem icon="cog" onClick={() => openDetailTab("settings")} text={i18n.t("developerConsole.detail.settings")} />
                  <MenuItem icon="refresh" onClick={refreshApplication} text={i18n.t("common.refresh")} />
                </Menu>} placement="bottom-end"><Button rightIcon="caret-down" text={i18n.t("developerConsole.actions")} /></Popover>
                <Popover content={<Menu>
                  <MenuItem
                    href="https://www.palantir.com/docs/foundry/developer-console/overview"
                    icon="manual"
                    target="_blank"
                    text={i18n.t("developerConsole.viewDocumentation")}
                  />
                </Menu>} placement="bottom-end">
                  <Button icon="help" minimal text={i18n.t("developerConsole.help")} />
                </Popover>
              </div>
            </header>
            <div className="developer-console-detail__body">
          {error ? <Callout icon="error" intent="danger" title={i18n.t("developerConsole.loadFailed")}>{error}</Callout> : null}
          {loading && !operations ? <div className="developer-console-detail__loading"><Spinner size={30} /><span>{i18n.t("developerConsole.loadingApplication")}</span></div> : null}
          {operations && tab === "overview" ? (
            <DeveloperApplicationOverview
              application={application}
              operations={operations}
              project={project}
              onOpenAuthorization={() => openDetailTab("oauthScopes")}
              onOpenDocumentation={() => openDetailTab(ontologySdkReady ? "ontologyDocumentation" : "resources")}
              onOpenHosting={() => openDetailTab("websiteHosting")}
              onOpenResources={() => openDetailTab("resources")}
              onOpenSettings={() => openDetailTab("settings")}
              onOpenVersions={() => openDetailTab("versions")}
            />
          ) : null}
          {operations && tab === "resources" ? resourceCount > 0 || ontologySelectionOpen
            ? <DeveloperApplicationResourcesPanel application={application} onApplicationChanged={onApplicationChanged} />
            : <DeveloperApplicationOntologySdkStart onSelect={() => setOntologySelectionDialogOpen(true)} /> : null}
          {operations && tab === "platformSdk" ? (
            <DeveloperApplicationPlatformSdkPanel
              application={application}
              onApplicationChanged={onApplicationChanged}
              projectName={project?.name ?? application.projectId}
            />
          ) : null}
          {operations && tab === "ontologyMcp" ? <DeveloperApplicationMcp application={application} /> : null}
          {operations && tab === "startDeveloping" ? guideLoading === "startDeveloping"
            ? <DeveloperApplicationDocumentationLoading />
            : <DeveloperApplicationStartDevelopingGuide
                application={application}
                generationNotice={sdkGenerationNotice}
                hasVersion={hasReadyOntologySdk(operations.versions)}
                onGenerate={generateFirstOntologySdkVersion}
                onLoadData={() => openDetailTab("resources")}
                onRepositoryCreated={refreshApplication}
                operations={operations}
                projectName={project?.name ?? application.projectId}
              /> : null}
          {operations && tab === "ontologyDocumentation" ? (
            <DeveloperApplicationOntologyDocumentation application={application} operations={operations} />
          ) : null}
          {operations && tab === "platformDocumentation" ? <DeveloperApplicationPlatformDocumentation application={application} /> : null}
          {operations && tab === "codeRepository" ? (
            <DeveloperApplicationStartDevelopingGuide
              application={application}
              generationNotice={sdkGenerationNotice}
              hasVersion={hasReadyOntologySdk(operations.versions)}
              initialMethod="foundry"
              onGenerate={generateFirstOntologySdkVersion}
              onLoadData={() => openDetailTab("resources")}
              onRepositoryCreated={refreshApplication}
              operations={operations}
              projectName={project?.name ?? application.projectId}
            />
          ) : null}
          {operations && tab === "deployApplications" ? guideLoading === "deployApplications"
            ? <DeveloperApplicationGuideLoading />
            : <DeveloperApplicationDeployGuide /> : null}
          {operations && tab === "websiteHosting" && application.applicationType === "client" ? guideLoading === "websiteHosting"
            ? <DeveloperApplicationGuideLoading title={i18n.t("developerConsole.hosting.title")} />
            : <DeveloperApplicationWebsiteHosting application={application} operations={operations} onApplicationChanged={onApplicationChanged} onRefresh={refreshApplication} /> : null}
          {operations && tab === "marketplace" ? (
            <DeveloperApplicationMarketplacePanel application={application} operations={operations} />
          ) : null}
          {operations && tab === "oauthScopes" ? guideLoading === "oauthScopes"
            ? <DeveloperApplicationGuideLoading />
            : <DeveloperApplicationOauthScopes application={application} operations={operations} onApplicationChanged={onApplicationChanged} /> : null}
          {operations && tab === "sharingTokens" ? guideLoading === "sharingTokens"
            ? <DeveloperApplicationGuideLoading title={i18n.t("developerConsole.sharing.title")} />
            : <DeveloperApplicationSharingTokens
                application={application}
                onApplicationChanged={onApplicationChanged}
                onRefresh={refreshApplication}
                operations={operations}
                projectName={project?.name ?? application.projectId}
              /> : null}
          {operations && tab === "metrics" ? guideLoading === "metrics"
            ? <DeveloperApplicationGuideLoading title={i18n.t("developerConsole.detail.metrics")} />
            : <DeveloperApplicationMetrics operations={operations} /> : null}
          {operations && tab === "versions" ? <DeveloperApplicationVersionsPanel application={application} operations={operations} onRefresh={refreshApplication} /> : null}
          {operations && tab === "clients" ? <DeveloperApplicationClientsPanel application={application} operations={operations} onRefresh={refreshApplication} /> : null}
          {operations && tab === "operations" ? <DeveloperApplicationOperationsPanel operations={operations} /> : null}
          {operations && tab === "settings" ? <DeveloperApplicationSettingsPanel application={application} onApplicationChanged={onApplicationChanged} /> : null}
            </div>
          </section>
        </div>
      </section>
      <Dialog
        className="developer-console-ontology-dialog"
        icon="cube"
        isOpen={ontologySelectionDialogOpen}
        onClose={() => { if (!ontologySelectionSaving) setOntologySelectionDialogOpen(false); }}
        title={i18n.t("developerConsole.ontologySelection.title")}
      >
        <DialogBody>
          <p>{i18n.t("developerConsole.ontologySelection.irreversible")}</p>
          <div className="developer-console-ontology-dialog__select">
            <Icon icon="cube" />
            <HTMLSelect
              aria-label={i18n.t("developerConsole.ontologySelection.ontology")}
              fill
              options={[i18n.t("developerConsole.ontologySelection.publicOntology")]}
              value={i18n.t("developerConsole.ontologySelection.publicOntology")}
            />
          </div>
        </DialogBody>
        <DialogFooter actions={<>
          <Button disabled={ontologySelectionSaving} onClick={() => setOntologySelectionDialogOpen(false)} text={i18n.t("common.cancel")} />
          <Button intent="primary" loading={ontologySelectionSaving} onClick={() => void confirmOntologySelection()} text={i18n.t("common.save")} />
        </>} />
      </Dialog>
      {ontologySelectionNotice ? (
        <div className="developer-console-ontology-toast" role="status">
          <Toast
            icon="tick-circle"
            intent="success"
            message={i18n.t("developerConsole.ontologySelection.success")}
            onDismiss={() => setOntologySelectionNotice(false)}
            timeout={2600}
          />
        </div>
      ) : null}
    </main>
  );
}

export function hasReadyOntologySdk(versions: DeveloperApplicationOperations["versions"]): boolean {
  return versions.some((version) => version.status === "ready");
}
