import { Button, Icon, InputGroup } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { FileExplorerRecord } from "../../../shared/types";

export function CreateObjectTypeSaveLocationStep({
  projectOptions,
  selectedProject,
  selectedProjectId,
  onProjectChange
}: {
  projectOptions: FileExplorerRecord[];
  selectedProject?: FileExplorerRecord | null;
  selectedProjectId: string;
  onProjectChange: (projectId: string) => void;
}) {
  const i18n = useI18n();
  const [pickerOpen, setPickerOpen] = useState(true);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const visibleProjects = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase(i18n.locale);
    if (!normalizedQuery) return projectOptions;
    return projectOptions.filter((project) =>
      `${project.portfolio} ${project.name} ${project.id}`.toLocaleLowerCase(i18n.locale).includes(normalizedQuery)
    );
  }, [i18n.locale, projectOptions, query]);
  const selectedProjectLabel = selectedProject
    ? (selectedProject.portfolio ? `${selectedProject.portfolio} / ${selectedProject.name}` : selectedProject.name)
    : i18n.t("objectWizard.selectProject");

  return (
    <div className="object-wizard-stack object-wizard-save-location-step">
      <div className="object-wizard-save-browser">
        <strong className="object-wizard-save-browser-label">
          {i18n.t("objectWizard.saveLocationDescription")}
        </strong>
        <div className="object-wizard-save-browser-toolbar">
          <div className="object-wizard-save-project-trigger" aria-label={i18n.t("objectWizard.saveProject")}>
            <Icon icon="projects" />
            <span>{selectedProjectLabel}</span>
            <Icon icon="caret-down" />
          </div>
          <Button
            aria-expanded={pickerOpen}
            aria-haspopup="listbox"
            className="object-wizard-save-browser-toggle"
            rightIcon={pickerOpen ? "chevron-up" : "chevron-down"}
            onClick={() => setPickerOpen((open) => !open)}
          >
            {i18n.t("objectWizard.browseProjects")}
          </Button>
        </div>
        {pickerOpen ? (
          <div className="object-wizard-project-picker">
            <div className="object-wizard-project-search-row">
              <InputGroup
                autoFocus
                aria-label={i18n.t("objectWizard.searchProjects")}
                leftIcon="search"
                placeholder={i18n.t("objectWizard.searchProjects")}
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
              <span className="object-wizard-project-filter">
                <Icon icon="filter" />
                {i18n.t("objectWizard.projectFilter")}
              </span>
            </div>
            <div className="object-wizard-project-breadcrumbs">
              <span>{i18n.t("objectWizard.allLocations")}</span>
              <Icon icon="chevron-right" />
              <span>{i18n.t("objectWizard.allProjects")}</span>
              {selectedProject?.portfolio ? (
                <>
                  <Icon icon="chevron-right" />
                  <span>{selectedProject.portfolio}</span>
                </>
              ) : null}
            </div>
            <div className="object-wizard-project-picker-list" role="listbox">
              {visibleProjects.length ? visibleProjects.map((project) => (
                <Button
                  aria-selected={project.id === selectedProjectId}
                  className={project.id === selectedProjectId ? "selected" : ""}
                  key={project.id}
                  role="option"
                  type="button"
                  onClick={() => {
                    onProjectChange(project.id);
                    setQuery("");
                  }}
                >
                  <Icon icon={(project.icon || "folder-close") as never} />
                  <span>
                    <strong>{project.name}</strong>
                    <small>{project.portfolio || project.id}</small>
                  </span>
                  {project.id === selectedProjectId ? <Icon icon="tick-circle" /> : <Icon icon="chevron-right" />}
                </Button>
              )) : (
                <small className="object-wizard-project-picker-empty">{i18n.t("objectWizard.noProjectMatches")}</small>
              )}
            </div>
          </div>
        ) : null}
        {!selectedProject ? (
          <div className="object-wizard-location-empty" role="status">
            <Icon icon="folder-open" />
            <span className="object-wizard-location-value">
              {i18n.t("objectWizard.validation.projectRequired")}
            </span>
          </div>
        ) : null}
        <Button
          aria-expanded={permissionsOpen}
          className="object-wizard-save-permissions"
          type="button"
          onClick={() => setPermissionsOpen((open) => !open)}
        >
          <span>
            <Icon icon="info-sign" />
            <strong>{i18n.t("objectWizard.permissions")}</strong>
          </span>
          <Icon icon={permissionsOpen ? "chevron-up" : "chevron-down"} />
        </Button>
        {permissionsOpen ? (
          <p className="object-wizard-save-permissions-detail">
            {i18n.t("objectWizard.createStagesChangesDescription")}
          </p>
        ) : null}
      </div>
    </div>
  );
}
