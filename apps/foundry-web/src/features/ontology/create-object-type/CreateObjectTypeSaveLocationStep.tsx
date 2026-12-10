import { Button, Icon, InputGroup } from "@blueprintjs/core";
import { useId, useMemo, useState } from "react";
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
  const pickerId = useId();
  const triggerId = `${pickerId}-trigger`;
  const [pickerOpen, setPickerOpen] = useState(true);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const visibleProjects = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase(i18n.locale);
    if (!normalizedQuery) return projectOptions;
    return projectOptions.filter((project) =>
      `${project.name} ${project.id}`.toLocaleLowerCase(i18n.locale).includes(normalizedQuery)
    );
  }, [i18n.locale, projectOptions, query]);
  const selectedProjectLabel = selectedProject
    ? (selectedProject.name)
    : i18n.t("objectWizard.selectProject");
  const closePicker = () => { setPickerOpen(false); document.getElementById(triggerId)?.focus(); };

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
            id={triggerId}
            aria-expanded={pickerOpen}
            aria-haspopup="listbox"
            aria-controls={pickerId}
            className="object-wizard-save-browser-toggle"
            rightIcon={pickerOpen ? "chevron-up" : "chevron-down"}
            onClick={() => setPickerOpen((open) => !open)}
          >
            {i18n.t("objectWizard.browseProjects")}
          </Button>
        </div>
        {pickerOpen ? (
          <div className="object-wizard-save-project-picker" onKeyDown={event => {
            if (event.key === "Escape") { event.preventDefault(); closePicker(); }
          }}>
            <InputGroup aria-label={i18n.t("objectWizard.searchProjects")} placeholder={i18n.t("objectWizard.searchProjects")}
              leftIcon="search" value={query} onChange={event => setQuery(event.currentTarget.value)}
              onKeyDown={event => {
                if (event.key === "ArrowDown") {
                  event.preventDefault(); document.getElementById(pickerId)?.querySelector<HTMLElement>('[role="option"][tabindex="0"]')?.focus();
                }
              }} />
            <strong>{i18n.t("objectWizard.allProjects")}</strong>
            <div id={pickerId} role="listbox" aria-label={i18n.t("objectWizard.saveProject")}>
              {visibleProjects.map((project, index) => (
                <Button key={project.id} fill alignText="left" type="button" role="option" aria-selected={project.id === selectedProjectId}
                  tabIndex={project.id === selectedProjectId || index === 0 && !visibleProjects.some(item => item.id === selectedProjectId) ? 0 : -1}
                  onClick={() => { onProjectChange(project.id); closePicker(); }}
                  onKeyDown={event => {
                    const options = Array.from(event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);
                    const current = options.indexOf(event.currentTarget);
                    const target = event.key === "ArrowDown" ? (current + 1) % options.length
                      : event.key === "ArrowUp" ? (current + options.length - 1) % options.length
                      : event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : -1;
                    if (target >= 0) { event.preventDefault(); options[target]?.focus(); }
                    else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onProjectChange(project.id); closePicker(); }
                  }}>{project.name}</Button>
              ))}
              {!visibleProjects.length ? <p role="status">{i18n.t("objectWizard.noProjectMatches")}</p> : null}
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
