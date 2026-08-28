import { Button, Icon } from "@blueprintjs/core";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { I18nApi, MessageKey } from "../../../../i18n";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import type {
  SourceProjectMode,
  SourceProjectPickerItem,
  SourceType
} from "../domain/sourceCreationModel";

export function SourceWizardNameLocationStep({
  i18n,
  projectLabel,
  projectLabelKey,
  projectMode,
  projectQuickPickerOpen,
  quickProjectItems,
  selectProjectLocation,
  selectedProject,
  setProjectPickerOpen,
  setProjectQuickPickerOpen,
  setSourceName,
  setSourceNameEdited,
  sourceNameInputRef,
  sourceNameInputValue,
  sourceType
}: {
  i18n: I18nApi;
  projectLabel: string;
  projectLabelKey?: MessageKey;
  projectMode: SourceProjectMode;
  projectQuickPickerOpen: boolean;
  quickProjectItems: SourceProjectPickerItem[];
  selectProjectLocation: (project: SourceProjectPickerItem) => void;
  selectedProject: SourceProjectPickerItem;
  setProjectPickerOpen: Dispatch<SetStateAction<boolean>>;
  setProjectQuickPickerOpen: Dispatch<SetStateAction<boolean>>;
  setSourceName: Dispatch<SetStateAction<string>>;
  setSourceNameEdited: Dispatch<SetStateAction<boolean>>;
  sourceNameInputRef: RefObject<HTMLInputElement>;
  sourceNameInputValue: string;
  sourceType: SourceType;
}) {
  const localizedProjectLabel = projectLabelKey ? i18n.t(projectLabelKey) : dataConnectionText(i18n, projectLabel);
  return (
    <div className="dc-source-name-project">
      <section className="dc-source-wizard-panel dc-source-name-panel">
        <header><strong>{i18n.t("dataConnection.sourceName")}</strong></header>
        <label className="dc-source-name-field">
          <span>{i18n.t("dataConnection.name")}</span>
          <input
            autoComplete="off"
            onChange={(event) => {
              setSourceNameEdited(true);
              setSourceName(event.currentTarget.value);
            }}
            placeholder={i18n.t("dataConnection.untitledSourceType", { type: dataConnectionText(i18n, sourceType.name) })}
            ref={sourceNameInputRef}
            value={sourceNameInputValue}
          />
        </label>
        <p className="dc-source-wizard-note">{i18n.t("dataConnection.uniqueSourceNameHelp")}</p>
      </section>
      <section className="dc-source-wizard-panel dc-source-project-panel">
        <header><strong>{i18n.t("dataConnection.projectToSaveSource")}</strong></header>
        <div className="dc-source-location-field">
          <span>{i18n.t("dataConnection.location")}</span>
          <div className="dc-source-location-row">
            <div className="dc-source-location-select">
              <button
                aria-expanded={projectQuickPickerOpen}
                className="dc-source-location-trigger"
                onClick={() => setProjectQuickPickerOpen((open) => !open)}
                type="button"
              >
                <Icon icon={projectMode === "existing" ? selectedProject.icon as never : "add-to-artifact"} />
                <span>{localizedProjectLabel}</span>
                <Icon icon={projectQuickPickerOpen ? "caret-up" : "caret-down"} />
              </button>
              {projectQuickPickerOpen ? (
                <div className="dc-source-location-menu" role="listbox">
                  <strong>{i18n.t("dataConnection.recentLocations")}</strong>
                  {quickProjectItems.map((project) => (
                    <button
                      aria-selected={project.id === selectedProject.id}
                      key={project.id}
                      onClick={() => selectProjectLocation(project)}
                      role="option"
                      type="button"
                    >
                      <Icon icon={project.icon as never} />
                      <span>
                        <strong>{dataConnectionText(i18n, project.name)}</strong>
                        <small>{project.path}</small>
                      </span>
                      {project.id === selectedProject.id ? <Icon icon="tick" /> : null}
                    </button>
                  ))}
                  <button
                    className="dc-source-location-search-all"
                    onClick={() => {
                      setProjectQuickPickerOpen(false);
                      setProjectPickerOpen(true);
                    }}
                    type="button"
                  >
                    {i18n.t("dataConnection.searchAllProjects")}
                  </button>
                </div>
              ) : null}
            </div>
            <button
              className="dc-source-location-browse"
              onClick={() => {
                setProjectQuickPickerOpen(false);
                setProjectPickerOpen(true);
              }}
              type="button"
            >
              <span>{i18n.t("dataConnection.browse")}</span>
              <Icon icon="caret-down" />
            </button>
          </div>
        </div>
        <p className="dc-source-wizard-note">{i18n.t("dataConnection.projectAccessHelp")}</p>
        <div className="dc-source-project-help">
          <Icon icon="info-sign" />
          <strong>{i18n.t("dataConnection.chooseSourceLocationHelp")}</strong>
          <Button icon="chevron-right" minimal text={i18n.t("dataConnection.expand")} />
        </div>
      </section>
    </div>
  );
}
