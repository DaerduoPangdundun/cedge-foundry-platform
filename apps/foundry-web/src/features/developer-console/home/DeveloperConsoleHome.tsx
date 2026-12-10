import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import type { PlatformProjectRecord } from "#shared/projects";
import { Button, ButtonGroup, Icon, type IconName, InputGroup, NonIdealState, Tag } from "@blueprintjs/core";
import type { CSSProperties } from "react";
import { useI18n } from "../../../i18n/context";
import {
  applicationStatusLabel,
  formatDate,
  type ApplicationView
} from "../DeveloperConsoleModel";


export function DeveloperApplicationTable({
  applications,
  currentView,
  loading,
  projectById,
  query,
  activeTotal,
  total,
  onApplicationOpen,
  onCreate,
  onQueryChange,
  onViewChange
}: {
  applications: DeveloperApplicationRecord[];
  currentView: ApplicationView;
  loading: boolean;
  projectById: Map<string, PlatformProjectRecord>;
  query: string;
  activeTotal: number;
  total: number;
  onApplicationOpen: (application: DeveloperApplicationRecord) => void;
  onCreate: () => void;
  onQueryChange: (query: string) => void;
  onViewChange: (view: ApplicationView) => void;
}) {
  const i18n = useI18n();
  const views: Array<{ id: ApplicationView; label: string }> = [
    { id: "recents", label: i18n.t("developerConsole.recentsCount", { count: activeTotal }) },
    { id: "favorites", label: i18n.t("developerConsole.favoritesCount", { count: 0 }) },
    { id: "all", label: i18n.t("developerConsole.allCount", { count: total }) },
    { id: "mine", label: i18n.t("developerConsole.createdByMe") }
  ];
  return (
    <section className="developer-console__applications" aria-labelledby="developer-console-applications-title">
      <div className="developer-console__section-heading">
        <div><h2 id="developer-console-applications-title">{i18n.t("developerConsole.applications")}</h2></div>
        <InputGroup
          aria-label={i18n.t("developerConsole.searchApplications")}
          leftIcon="search"
          placeholder={i18n.t("developerConsole.searchApplications")}
          value={query}
          onChange={(event) => onQueryChange(event.currentTarget.value)}
        />
      </div>
      <div className="developer-console__view-tabs">
        <span>{i18n.t("developerConsole.view")}</span>
        <ButtonGroup minimal>
          {views.map((view) => (
            <Button active={currentView === view.id} key={view.id} onClick={() => onViewChange(view.id)} text={view.label} />
          ))}
        </ButtonGroup>
      </div>
      <div className="developer-console__table" role="table" aria-label={i18n.t("developerConsole.applications")}>
        <div className="developer-console__table-header" role="row">
          <span>{i18n.t("developerConsole.application")}</span>
          <span>{i18n.t("developerConsole.creator")}</span>
          <span>{i18n.t("developerConsole.lastEditedBy")}</span>
          <span>{i18n.t("developerConsole.lastEdited")}</span>
        </div>
        {loading ? <ApplicationTableSkeleton /> : applications.length ? applications.map((application) => (
          <Button
            className="developer-console__application-row"
            key={application.applicationId}
            minimal
            onClick={() => onApplicationOpen(application)}
            role="row"
          >
            <span className="developer-console__application-main">
              <span className="developer-console__application-icon" style={{ "--developer-console-icon-color": application.iconColor ?? "#4c90d9" } as CSSProperties}><Icon icon={(application.icon ?? "media") as IconName} /></span>
              <span>
                <strong>{application.displayName}</strong>
                <small><Icon icon="folder-close" />{projectById.get(application.projectId)?.name ?? application.projectId}</small>
                <em>{application.description || i18n.t("developerConsole.noDescription")}</em>
              </span>
              <Tag minimal intent={application.status === "active" ? "success" : "none"}>{applicationStatusLabel(application.status, i18n.t)}</Tag>
            </span>
            <span className="developer-console__person-cell"><Icon icon="person" /><strong>{application.createdBy}</strong></span>
            <span className="developer-console__person-cell"><Icon icon="edit" /><strong>{application.updatedBy}</strong></span>
            <span className="developer-console__updated-cell"><strong>{formatDate(application.updatedAt, i18n.locale)}</strong></span>
          </Button>
        )) : (
          <NonIdealState
            action={!query && currentView !== "favorites" ? <Button icon="plus" intent="primary" onClick={onCreate} text={i18n.t("developerConsole.newApplication")} /> : undefined}
            icon="application"
            title={i18n.t("developerConsole.noApplications")}
            description={query ? i18n.t("developerConsole.adjustSearch") : i18n.t("developerConsole.createFirstApplication")}
          />
        )}
      </div>
    </section>
  );
}

function ApplicationTableSkeleton() {
  const i18n = useI18n();
  return (
    <div className="developer-console__table-skeleton" aria-label={i18n.t("developerConsole.loadingApplications")} role="status">
      {Array.from({ length: 5 }, (_, index) => <span key={index}><i /><i /><i /><i /></span>)}
    </div>
  );
}
