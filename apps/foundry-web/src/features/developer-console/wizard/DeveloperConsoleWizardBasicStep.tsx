import type { PlatformProjectRecord } from "#shared/projects";
import { Button, Divider, FormGroup, Icon, type IconName, InputGroup, Popover, TextArea } from "@blueprintjs/core";
import { useState, type CSSProperties } from "react";
import { useI18n } from "../../../i18n/context";
import { projectDisplayName } from "../DeveloperConsoleModel";
import type { DraftApplication } from "./DeveloperConsoleWizard";

export const applicationIconOptions: IconName[] = [
  "application", "projects", "cube", "database", "diagram-tree", "graph", "globe-network", "layers",
  "dashboard", "chart", "timeline-events", "data-lineage", "flows", "function", "code", "console",
  "git-branch", "git-merge", "git-repo", "cloud", "desktop", "mobile-phone", "people", "person",
  "briefcase", "shop", "office", "home", "map", "geolocation", "pin", "flag",
  "document", "folder-close", "folder-open", "media", "camera", "image-rotate-left", "video", "microphone",
  "key", "lock", "unlock", "shield", "endorsed", "badge", "star", "heart",
  "notifications", "issue", "warning-sign", "automatic-updates", "refresh", "search", "filter", "settings",
  "wrench", "build", "predictive-analysis", "heat-grid", "pulse", "lightbulb", "clean"
];

export const applicationIconColors = ["#4c90d9", "#48a9c5", "#16b99a", "#a5cc43", "#a762a3", "#e0569b", "#f29d49", "#ef6f55", "#b08b67", "#202b33"];

export function DeveloperConsoleWizardBasicStep({
  draft,
  logoVisible,
  projects,
  selectedIcon,
  selectedIconColor,
  onDraftChange,
  onLogoVisibleChange,
  onSelectedIconChange,
  onSelectedIconColorChange
}: {
  draft: DraftApplication;
  logoVisible: boolean;
  projects: PlatformProjectRecord[];
  selectedIcon: IconName;
  selectedIconColor: string;
  onDraftChange: (draft: DraftApplication) => void;
  onLogoVisibleChange: (visible: boolean) => void;
  onSelectedIconChange: (icon: IconName) => void;
  onSelectedIconColorChange: (color: string) => void;
}) {
  const i18n = useI18n();
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [iconQuery, setIconQuery] = useState("");
  const [locationBrowserOpen, setLocationBrowserOpen] = useState(false);
  const [locationQuery, setLocationQuery] = useState("");
  const visibleIcons = applicationIconOptions.filter((icon) => icon.includes(iconQuery.trim().toLocaleLowerCase().replaceAll(" ", "-")));
  const visibleProjects = projects.filter((candidate) => candidate.name.toLocaleLowerCase().includes(locationQuery.trim().toLocaleLowerCase()));
  const project = projects.find((candidate) => candidate.projectId === draft.projectId);

  return (
    <>
      <header><h2>{i18n.t("developerConsole.applicationDetails")}</h2><p>{i18n.t("developerConsole.applicationDetailsHelp")}</p></header>
      <Divider />
      <div className="developer-console-wizard__form">
        <FormGroup label={i18n.t("developerConsole.applicationName")} labelFor="developer-console-application-name">
          <InputGroup id="developer-console-application-name" autoComplete="off" autoFocus placeholder={i18n.t("developerConsole.applicationNamePlaceholder")} value={draft.displayName} onChange={(event) => onDraftChange({ ...draft, displayName: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("developerConsole.descriptionOptional")} labelFor="developer-console-application-description">
          <TextArea id="developer-console-application-description" fill placeholder={i18n.t("developerConsole.descriptionPlaceholder")} rows={2} value={draft.description} onChange={(event) => onDraftChange({ ...draft, description: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("developerConsole.logoOptional")}>
          <div className="developer-console-wizard__logo-row">
            <div className="developer-console-wizard__logo-preview" style={{ "--developer-console-icon-color": selectedIconColor } as CSSProperties}>
              {logoVisible ? <Icon icon={selectedIcon} size={24} /> : null}
              {logoVisible ? <Button aria-label={i18n.t("developerConsole.removeLogo")} className="developer-console-wizard__logo-remove" icon="cross" minimal onClick={() => onLogoVisibleChange(false)} small /> : null}
            </div>
            <Popover
              content={(
                <div className="developer-console-icon-picker">
                  <InputGroup autoFocus leftIcon="search" onChange={(event) => setIconQuery(event.currentTarget.value)} placeholder={i18n.t("developerConsole.searchIcon")} value={iconQuery} />
                  <div className="developer-console-icon-picker__grid" role="listbox" aria-label={i18n.t("developerConsole.availableIcons")}>
                    {visibleIcons.map((icon) => <Button active={icon === selectedIcon} aria-label={icon} icon={icon} key={icon} minimal onClick={() => { onSelectedIconChange(icon); onLogoVisibleChange(true); }} title={icon} />)}
                  </div>
                  <div className="developer-console-icon-picker__colors">
                    {applicationIconColors.map((color) => <Button active={color === selectedIconColor} aria-label={color} className="developer-console-icon-picker__color" key={color} minimal onClick={() => onSelectedIconColorChange(color)} style={{ "--developer-console-swatch": color } as CSSProperties} />)}
                    <span>{i18n.t("developerConsole.customColor")}</span>
                  </div>
                </div>
              )}
              isOpen={iconPickerOpen}
              minimal
              onInteraction={setIconPickerOpen}
              placement="bottom-start"
            >
              <Button onClick={() => onLogoVisibleChange(true)} text={i18n.t("developerConsole.customizeIcon")} />
            </Popover>
            <span>{i18n.t("developerConsole.or")}</span>
            <Button className="developer-console-wizard__logo-dropzone" minimal text={i18n.t("developerConsole.logoDropzone")} />
          </div>
        </FormGroup>
        <FormGroup label={i18n.t("developerConsole.location")}>
          <div className="developer-console-location-picker">
            <div className="developer-console-location-picker__bar">
              <Button alignText="left" className="developer-console-location-picker__path" icon="folder-close" minimal onClick={() => setLocationBrowserOpen((open) => !open)} rightIcon="caret-down" text={project ? projectDisplayName(project) : i18n.t("developerConsole.applicationsFolder")} />
              <Button onClick={() => setLocationBrowserOpen((open) => !open)} rightIcon={locationBrowserOpen ? "caret-up" : "caret-down"} text={i18n.t("developerConsole.browse")} />
            </div>
            {locationBrowserOpen ? (
              <div className="developer-console-location-browser">
                <InputGroup autoFocus leftIcon="search" onChange={(event) => setLocationQuery(event.currentTarget.value)} placeholder={i18n.t("developerConsole.searchLocations")} value={locationQuery} />
                <div className="developer-console-location-browser__results">
                  {visibleProjects.map((candidate) => (
                    <Button active={candidate.projectId === draft.projectId} alignText="left" className="developer-console-location-browser__project" icon="folder-close" key={candidate.projectId} minimal onClick={() => { onDraftChange({ ...draft, projectId: candidate.projectId }); setLocationBrowserOpen(false); setLocationQuery(""); }} rightIcon="chevron-right" text={<span><strong>{projectDisplayName(candidate)}</strong><small>{`/${projectDisplayName(candidate)}`}</small><em>{i18n.t("developerConsole.openLocation")}</em></span>} />
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </FormGroup>
        <FormGroup label={i18n.t("developerConsole.organization")}>
          <div className="developer-console-wizard__organization"><Icon icon="office" /><strong>{i18n.t("developerConsole.defaultOrganization")}</strong></div>
        </FormGroup>
      </div>
    </>
  );
}
