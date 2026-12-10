import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import type { PlatformProjectRecord } from "#shared/projects";
import {
  Button,
  Callout,
  Card,
  Icon,
  Menu,
  MenuItem,
  Popover,
} from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { useProductContextActions } from "../../components/layout/ProductContextActions";
import { useI18n } from "../../i18n/context";
import type {
  FileExplorerRecord,
  PlatformAuthSessionResponse,
} from "../../shared/types";
import { projectIdFromWorkspaceRoute } from "../../shared/workspace-route-state";
import { loadDeveloperConsoleCatalog } from "./developerConsoleClient";
import {
  filterApplications,
  selectedApplicationIdFromLocation,
  writeDeveloperApplicationTab,
  writeSelectedApplicationId,
  type ApplicationView,
  type DetailTab,
} from "./DeveloperConsoleModel";
export { developerRepositorySdkPackage } from "./application/DeveloperApplicationDevelopment";
export {
  osdkDocumentationLabel,
  osdkObjectDocumentationSections,
  withRequiredOntologySdkOperations,
} from "./application/DeveloperApplicationDocumentation";
export { isWebsiteSubdomainValid } from "./application/DeveloperApplicationDeployment";
export {
  areValidOauthRedirectUris,
  normalizeOauthRedirectUris,
} from "./application/DeveloperApplicationPermissions";
import { DeveloperApplicationDetail } from "./application/DeveloperApplicationDetail";
import { DeveloperApplicationTable } from "./home/DeveloperConsoleHome";
import { DeveloperConsoleOAuthClients } from "./home/DeveloperConsoleOAuthClients";
import {
  DeveloperConsoleWizard,
  type WizardStep,
} from "./wizard/DeveloperConsoleWizard";
export { hasReadyOntologySdk } from "./application/DeveloperApplicationDetail";
export { developerConsoleMetricRanges } from "./application/DeveloperApplicationMetrics";
import "./DeveloperConsole.css";
import "../../styles/vendor/blueprint-deferred-forms.scss";

type DeveloperConsoleProps = {
  authSession: PlatformAuthSessionResponse | null;
  projectContext: FileExplorerRecord | null;
};

export function DeveloperConsole({
  authSession,
  projectContext,
}: DeveloperConsoleProps) {
  const scopeProjectId = projectContext?.id ?? (
    typeof window === "undefined" ? undefined : projectIdFromWorkspaceRoute(window.location.href, window.history.state) ?? undefined
  );
  return <DeveloperConsoleWorkspace key={scopeProjectId ?? "all"} authSession={authSession} scopeProjectId={scopeProjectId} />;
}

function DeveloperConsoleWorkspace({
  authSession,
  scopeProjectId,
}: Pick<DeveloperConsoleProps, "authSession"> & { scopeProjectId?: string }) {
  const i18n = useI18n();
  const mounted = useRef(true);
  const [applications, setApplications] = useState<
    DeveloperApplicationRecord[]
  >([]);
  const [projects, setProjects] = useState<PlatformProjectRecord[]>([]);
  const [unavailableProjectIds, setUnavailableProjectIds] = useState<string[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [applicationView, setApplicationView] =
    useState<ApplicationView>("recents");
  const [applicationQuery, setApplicationQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState("all");
  const [selectedApplicationId, setSelectedApplicationId] = useState<
    string | null
  >(() => selectedApplicationIdFromLocation());
  const [wizardStep, setWizardStep] = useState<WizardStep | null>(null);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const effectiveProjectFilter = scopeProjectId ?? projectFilter;
  const scopedApplications = useMemo(
    () => applications.filter((application) => effectiveProjectFilter === "all" || application.projectId === effectiveProjectFilter),
    [applications, effectiveProjectFilter],
  );
  const scopedProjects = useMemo(
    () => projects.filter((project) => effectiveProjectFilter === "all" || project.projectId === effectiveProjectFilter),
    [projects, effectiveProjectFilter],
  );
  const actor =
    [
      authSession?.principal?.id,
      authSession?.user?.userId,
      authSession?.user?.username,
      authSession?.user?.email,
    ]
      .map((value) => value?.trim())
      .find((value): value is string => Boolean(value)) ?? "platform-user";
  const actorIds = useMemo(
    () =>
      [
        authSession?.user?.userId,
        authSession?.user?.username,
        authSession?.user?.email,
        authSession?.user?.displayName,
      ].filter((value): value is string => Boolean(value)),
    [authSession],
  );
  const selectedApplication =
    scopedApplications.find(
      (application) => application.applicationId === selectedApplicationId,
    ) ?? null;
  const customApplications = useMemo(
    () => scopedApplications.filter((application) => !application.legacyOauthClient),
    [scopedApplications],
  );
  const legacyOauthClients = useMemo(
    () => scopedApplications.filter((application) => application.legacyOauthClient),
    [scopedApplications],
  );

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setApplications([]);
    setProjects([]);
    setUnavailableProjectIds([]);
    setLoading(true);
    setLoadError(null);
    loadDeveloperConsoleCatalog(controller.signal, scopeProjectId)
      .then((catalog) => {
        if (controller.signal.aborted) return;
        setApplications(catalog.applications);
        setProjects(catalog.projects);
        setUnavailableProjectIds(catalog.unavailableProjectIds);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setLoadError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [catalogRevision, scopeProjectId]);

  useEffect(() => {
    if (!loading && selectedApplicationId && !selectedApplication) {
      setSelectedApplicationId(null);
      writeSelectedApplicationId(null);
    }
  }, [loading, selectedApplication, selectedApplicationId]);

  const filteredApplications = useMemo(
    () =>
      filterApplications(
        customApplications,
        applicationView,
        applicationQuery,
        actorIds,
        effectiveProjectFilter,
      ),
    [
      actorIds,
      applicationQuery,
      applicationView,
      customApplications,
      effectiveProjectFilter,
    ],
  );
  const scopedApplicationCounts = useMemo(() => {
    return {
      active: customApplications.filter((application) => application.status !== "archived")
        .length,
      all: customApplications.length,
    };
  }, [customApplications]);
  const projectById = useMemo(
    () => new Map(projects.map((project) => [project.projectId, project])),
    [projects],
  );
  const projectFilterLabel =
    projectFilter === "all"
      ? i18n.t("developerConsole.allProjects")
      : (projectById.get(projectFilter)?.name ??
        i18n.t("developerConsole.allProjects"));

  function openApplication(
    application: DeveloperApplicationRecord,
    initialTab: DetailTab = "overview",
  ) {
    if (!mounted.current || (effectiveProjectFilter !== "all" && application.projectId !== effectiveProjectFilter)) return;
    setWizardStep(null);
    setSelectedApplicationId(application.applicationId);
    writeDeveloperApplicationTab(initialTab);
    writeSelectedApplicationId(application.applicationId);
  }

  function closeApplication() {
    setSelectedApplicationId(null);
    writeSelectedApplicationId(null);
  }

  function openWizard() {
    if (loading || !scopedProjects.length) return;
    setSelectedApplicationId(null);
    writeSelectedApplicationId(null);
    setWizardStep("basic");
  }

  const topBarActions = useMemo(
    () => (
      <div className="developer-console__top-actions">
        {selectedApplication ? (
          <Button
            icon="arrow-left"
            minimal
            onClick={closeApplication}
            text={i18n.t("developerConsole.allApplications")}
          />
        ) : !scopeProjectId ? (
          <Popover
            content={
              <Menu className="developer-console__project-menu">
                <MenuItem
                  active={projectFilter === "all"}
                  icon="applications"
                  onClick={() => setProjectFilter("all")}
                  text={i18n.t("developerConsole.allProjects")}
                />
                {projects.map((project) => (
                  <MenuItem
                    active={projectFilter === project.projectId}
                    icon="folder-close"
                    key={project.projectId}
                    onClick={() => setProjectFilter(project.projectId)}
                    text={project.name}
                  />
                ))}
              </Menu>
            }
            placement="bottom-start"
          >
            <Button
              aria-label={projectFilterLabel}
              icon="shop"
              rightIcon="caret-down"
              title={projectFilterLabel}
            />
          </Popover>
        ) : null}
        <Button
          className="developer-console__new-application"
          disabled={loading || !scopedProjects.length}
          icon="plus"
          intent="success"
          onClick={openWizard}
          text={i18n.t("developerConsole.newApplication")}
        />
      </div>
    ),
    [i18n, loading, projectFilter, projectFilterLabel, projects, scopeProjectId, scopedProjects, selectedApplication],
  );

  const contextActions = useMemo(
    () =>
      wizardStep ? (
        <Button
          icon="cross"
          minimal
          onClick={() => setWizardStep(null)}
          text={i18n.t("developerConsole.exit")}
        />
      ) : (
        topBarActions
      ),
    [i18n, topBarActions, wizardStep],
  );

  useProductContextActions(contextActions);

  async function handleApplicationCreated(
    application: DeveloperApplicationRecord,
  ) {
    if (!mounted.current) return;
    setApplications((current) => [
      application,
      ...current.filter(
        (candidate) => candidate.applicationId !== application.applicationId,
      ),
    ]);
    setWizardStep(null);
    openApplication(application);
  }

  function handleLegacyOauthClientCreated(
    application: DeveloperApplicationRecord,
  ) {
    if (!mounted.current) return;
    setApplications((current) => [
      application,
      ...current.filter(
        (candidate) => candidate.applicationId !== application.applicationId,
      ),
    ]);
    openApplication(application, "clients");
  }

  function handleApplicationChanged(application: DeveloperApplicationRecord) {
    setApplications((current) =>
      current.map((candidate) =>
        candidate.applicationId === application.applicationId
          ? application
          : candidate,
      ),
    );
  }

  if (wizardStep) {
    return (
      <DeveloperConsoleWizard
        actor={actor}
        initialProjectId={scopeProjectId ?? (projectFilter === "all" ? undefined : projectFilter)}
        projects={scopedProjects}
        step={wizardStep}
        onCancel={() => setWizardStep(null)}
        onCreated={handleApplicationCreated}
        onStepChange={setWizardStep}
      />
    );
  }

  if (selectedApplication) {
    return (
      <DeveloperApplicationDetail
        application={selectedApplication}
        project={projectById.get(selectedApplication.projectId)}
        onBack={closeApplication}
        onApplicationChanged={handleApplicationChanged}
        onRefreshCatalog={() => setCatalogRevision((revision) => revision + 1)}
      />
    );
  }

  return (
    <main
      className="developer-console"
      aria-label={i18n.t("developerConsole.title")}
    >
      <section className="developer-console__workspace">
        <header className="developer-console__masthead">
          <div className="developer-console__masthead-copy">
            <span className="developer-console__eyebrow">
              {i18n.t("developerConsole.eyebrow.applicationGovernance")}
            </span>
            <h1>{i18n.t("developerConsole.welcome")}</h1>
            <p>{i18n.t("developerConsole.subtitle")}</p>
            <Button
              icon="manual"
              minimal
              text={i18n.t("developerConsole.viewDocumentation")}
            />
          </div>
          <div
            className="developer-console__masthead-visual"
            aria-hidden="true"
          >
            <span className="developer-console__visual-cube">
              <Icon icon="cube" />
            </span>
            <span className="developer-console__visual-console">
              <Icon icon="console" />
            </span>
            <span className="developer-console__visual-code">
              <Icon icon="code" />
            </span>
          </div>
        </header>

        <div className="developer-console__content">
          {loadError ? (
            <Callout
              icon="error"
              intent="danger"
              title={i18n.t("developerConsole.loadFailed")}
            >
              {loadError}{" "}
              <Button
                minimal
                small
                icon="refresh"
                onClick={() => setCatalogRevision((revision) => revision + 1)}
                text={i18n.t("common.refresh")}
              />
            </Callout>
          ) : null}
          {unavailableProjectIds.length ? (
            <Callout
              icon="warning-sign"
              intent="warning"
              title={i18n.t("developerConsole.partialCatalog")}
            >
              {i18n.t("developerConsole.partialCatalogDescription", {
                count: unavailableProjectIds.length,
              })}
            </Callout>
          ) : null}

          <section aria-labelledby="developer-console-get-started">
            <h2 id="developer-console-get-started">
              {i18n.t("developerConsole.getStarted")}
            </h2>
            <div className="developer-console__starter-grid">
              <Button
                className="developer-console__starter-card"
                fill
                minimal
                onClick={openWizard}
              >
                <span className="developer-console__starter-icon is-sdk">
                  <Icon icon="shop" />
                </span>
                <span>
                  <strong>{i18n.t("developerConsole.osdkExamples")}</strong>
                  <small>
                    {i18n.t("developerConsole.osdkExamplesDescription")}
                  </small>
                </span>
                <Icon icon="chevron-right" />
              </Button>
              <Button
                className="developer-console__starter-card"
                fill
                minimal
                onClick={openWizard}
              >
                <span className="developer-console__starter-icon is-code">
                  <Icon icon="code-block" />
                </span>
                <span>
                  <strong>{i18n.t("developerConsole.codeTemplates")}</strong>
                  <small>
                    {i18n.t("developerConsole.codeTemplatesDescription")}
                  </small>
                </span>
                <Icon icon="chevron-right" />
              </Button>
            </div>
          </section>

          <DeveloperApplicationTable
            applications={filteredApplications}
            currentView={applicationView}
            loading={loading}
            projectById={projectById}
            query={applicationQuery}
            activeTotal={scopedApplicationCounts.active}
            total={scopedApplicationCounts.all}
            onApplicationOpen={openApplication}
            onCreate={openWizard}
            onQueryChange={setApplicationQuery}
            onViewChange={setApplicationView}
          />
          <DeveloperConsoleOAuthClients
            key={effectiveProjectFilter}
            applications={legacyOauthClients}
            projects={scopedProjects}
            onCreated={handleLegacyOauthClientCreated}
            onOpen={(application) => openApplication(application, "clients")}
          />
        </div>
      </section>
    </main>
  );
}
