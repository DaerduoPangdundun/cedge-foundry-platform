import { Button, HTMLSelect, Icon, InputGroup } from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useI18n } from "../../../i18n/context";
import { localizedText } from "../../../shared/localized-text";
import type { OntologyGroup } from "../../../shared/types";
import { objectTypeIconOptions, objectTypeIconPalette } from "./CreateObjectTypeModel";

type CreateObjectTypeMetadataStepProps = {
  description: string;
  developmentStatus: "promoted" | "active" | "experimental" | "deprecated" | "example";
  displayVisibility: "prominent" | "normal" | "hidden";
  groups: OntologyGroup[];
  groupIds: string[];
  icon: string;
  iconColor: string;
  id: string;
  name: string;
  pluralName: string;
  onDescriptionChange: (value: string) => void;
  onDevelopmentStatusChange: (value: "promoted" | "active" | "experimental" | "deprecated" | "example") => void;
  onDisplayVisibilityChange: (value: "prominent" | "normal" | "hidden") => void;
  onApiNameChange: (value: string) => void;
  onApiNameClear: () => void;
  onIconChange: (value: string) => void;
  onIconColorChange: (value: string) => void;
  onNameChange: (value: string) => void;
  onNameClear: () => void;
  onGroupToggle: (groupId: string) => void;
  onPluralNameChange: (value: string) => void;
  onPluralNameClear: () => void;
};

export function CreateObjectTypeMetadataStep({
  description,
  developmentStatus,
  displayVisibility,
  groups,
  groupIds,
  icon,
  iconColor,
  id,
  name,
  pluralName,
  onDescriptionChange,
  onDevelopmentStatusChange,
  onDisplayVisibilityChange,
  onApiNameChange,
  onApiNameClear,
  onGroupToggle,
  onIconChange,
  onIconColorChange,
  onNameChange,
  onNameClear,
  onPluralNameChange,
  onPluralNameClear
}: CreateObjectTypeMetadataStepProps) {
  const i18n = useI18n();
  const pickerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [pickerPosition, setPickerPosition] = useState<{ left: number; top: number } | null>(null);
  const [iconQuery, setIconQuery] = useState("");
  const filteredIcons = useMemo(() => {
    const query = iconQuery.trim().toLowerCase();
    if (!query) return objectTypeIconOptions;
    return objectTypeIconOptions.filter((item) => iconSearchText(item).includes(query));
  }, [iconQuery]);
  const iconStyle = {
    "--object-wizard-icon-color": iconColor
  } as CSSProperties;
  const selectedGroups = groups.filter((group) => groupIds.includes(group.id));

  useEffect(() => {
    if (!pickerOpen) {
      setPickerPosition(null);
      return undefined;
    }
    updatePickerPosition();
    searchRef.current?.focus();
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (pickerRef.current?.contains(target)) return;
      setPickerOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setPickerOpen(false);
    }
    function handleLayoutChange() {
      updatePickerPosition();
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleLayoutChange);
    window.addEventListener("scroll", handleLayoutChange, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleLayoutChange);
      window.removeEventListener("scroll", handleLayoutChange, true);
    };
  }, [pickerOpen]);

  function updatePickerPosition() {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const contentBoundary = trigger.closest(".object-wizard-content")?.getBoundingClientRect();
    const dialogBoundary = trigger.closest(".object-wizard-dialog")?.getBoundingClientRect();
    const boundary = contentBoundary ?? dialogBoundary;
    const viewportPadding = 16;
    const popoverWidth = 300;
    const popoverHeight = 332;
    const minLeft = Math.max(viewportPadding, boundary ? boundary.left + 12 : viewportPadding);
    const maxRight = Math.min(window.innerWidth - viewportPadding, boundary ? boundary.right - 12 : window.innerWidth - viewportPadding);
    const maxLeft = Math.max(minLeft, maxRight - popoverWidth);
    const left = Math.round(Math.min(Math.max(rect.left, minLeft), maxLeft));
    const minTop = Math.max(viewportPadding, boundary ? boundary.top + 8 : viewportPadding);
    const maxBottom = Math.min(window.innerHeight - viewportPadding, boundary ? boundary.bottom - 8 : window.innerHeight - viewportPadding);
    const belowTop = rect.bottom + 8;
    const aboveTop = rect.top - popoverHeight - 8;
    const fitsBelow = belowTop + popoverHeight <= maxBottom;
    const top = Math.round(fitsBelow ? belowTop : Math.max(minTop, aboveTop));
    setPickerPosition({ left, top });
  }

  return (
    <div className="object-wizard-metadata">
      <div className="object-wizard-icon-field">
        <span>{i18n.t("objectWizard.icon")}</span>
        <div className="object-wizard-icon-picker" ref={pickerRef} style={iconStyle}>
          <button
            aria-expanded={pickerOpen}
            aria-haspopup="menu"
            aria-label={i18n.t("objectWizard.icon")}
            className="object-wizard-icon-button"
            ref={triggerRef}
            onClick={() => {
              setIconQuery("");
              updatePickerPosition();
              setPickerOpen((open) => !open);
            }}
            type="button"
          >
            <Icon icon={(icon || "cube") as never} />
          </button>
          {pickerOpen ? (
            <div
              className="object-wizard-icon-popover"
              role="menu"
              style={pickerPosition ? pickerPosition : { visibility: "hidden" }}
            >
              <div className="object-wizard-icon-search">
                <InputGroup
                  aria-label={i18n.t("objectWizard.searchIcon")}
                  leftIcon="search"
                  placeholder={i18n.t("objectWizard.searchIcon")}
                  inputRef={searchRef}
                  value={iconQuery}
                  onChange={(event) => setIconQuery(event.currentTarget.value)}
                />
              </div>
              <div className="object-wizard-icon-panel">
                <span className="object-wizard-icon-group">{i18n.t("objectWizard.iconGroup.action")}</span>
                <div className="object-wizard-icon-grid">
                  {filteredIcons.map((option) => (
                    <button
                      aria-label={formatIconLabel(option)}
                      className={option === icon ? "active" : ""}
                      key={option}
                      title={formatIconLabel(option)}
                      type="button"
                      onClick={() => onIconChange(option)}
                    >
                      <Icon icon={option as never} />
                    </button>
                  ))}
                </div>
                {filteredIcons.length ? null : (
                  <div className="object-wizard-icon-empty">{i18n.t("objectWizard.noIconMatches")}</div>
                )}
              </div>
              <div className="object-wizard-color-row">
                {objectTypeIconPalette.map((color) => (
                  <button
                    aria-label={`${i18n.t("objectWizard.iconColor")} ${color}`}
                    className={color === iconColor ? "active" : ""}
                    key={color}
                    style={{ backgroundColor: color }}
                    type="button"
                    onClick={() => onIconColorChange(color)}
                  />
                ))}
              </div>
              <label className="object-wizard-custom-color">
                <span>{i18n.t("objectWizard.useCustomColor")}</span>
                <input
                  aria-label={i18n.t("objectWizard.iconColor")}
                  type="color"
                  value={iconColor}
                  onChange={(event) => onIconColorChange(event.currentTarget.value)}
                />
              </label>
            </div>
          ) : null}
        </div>
      </div>
      <label className="object-wizard-field object-wizard-field--name">
        <span>{i18n.t("objectWizard.objectName")}</span>
        <div className="object-wizard-clearable">
          <input value={name} onChange={(event) => onNameChange(event.currentTarget.value)} />
          {name ? <Button aria-label={i18n.t("objectWizard.clearName")} icon="cross" minimal onClick={onNameClear} /> : null}
        </div>
      </label>
      <label className="object-wizard-field object-wizard-field--plural">
        <span>{i18n.t("objectWizard.pluralName")}</span>
        <div className="object-wizard-clearable">
          <input value={pluralName} onChange={(event) => onPluralNameChange(event.currentTarget.value)} />
          {pluralName ? <Button aria-label={i18n.t("objectWizard.clearPluralName")} icon="cross" minimal onClick={onPluralNameClear} /> : null}
        </div>
      </label>
      <label className="object-wizard-field">
        <span>{i18n.t("objectWizard.apiName")}</span>
        <div className="object-wizard-clearable">
          <input value={id} onChange={(event) => onApiNameChange(event.currentTarget.value)} />
          {id ? <Button aria-label={i18n.t("objectWizard.clearApiName")} icon="cross" minimal onClick={onApiNameClear} /> : null}
        </div>
      </label>
      <label className="object-wizard-field">
        <span>{i18n.t("objectWizard.developmentStatus")}</span>
        <HTMLSelect
          fill
          value={developmentStatus}
          onChange={(event) => {
            const nextStatus = event.currentTarget.value as typeof developmentStatus;
            onDevelopmentStatusChange(nextStatus);
            if (nextStatus === "promoted") onDisplayVisibilityChange("prominent");
          }}
        >
          <option value="promoted">{i18n.status("promoted")}</option>
          <option value="active">{i18n.status("active")}</option>
          <option value="experimental">{i18n.status("experimental")}</option>
          <option value="deprecated">{i18n.status("deprecated")}</option>
          <option value="example">{i18n.status("example")}</option>
        </HTMLSelect>
      </label>
      <label className="object-wizard-field">
        <span>{i18n.t("objectWizard.visibility")}</span>
        <HTMLSelect
          fill
          value={displayVisibility}
          onChange={(event) => onDisplayVisibilityChange(event.currentTarget.value as typeof displayVisibility)}
        >
          <option value="prominent">{i18n.t("detail.visibilityProminent")}</option>
          <option value="normal">{i18n.t("detail.visibilityNormal")}</option>
          <option value="hidden">{i18n.t("detail.visibilityHidden")}</option>
        </HTMLSelect>
      </label>
      <label className="object-wizard-field object-wizard-field--wide">
        <span>{i18n.t("objectWizard.description")}</span>
        <div className="object-wizard-clearable">
          <input value={description} onChange={(event) => onDescriptionChange(event.currentTarget.value)} placeholder={i18n.t("objectWizard.descriptionPlaceholder")} />
          {description ? <Button aria-label={i18n.t("objectWizard.clearDescription")} icon="cross" minimal onClick={() => onDescriptionChange("")} /> : null}
        </div>
      </label>
      <div className="object-wizard-field object-wizard-field--wide object-wizard-groups-field">
        <span>{i18n.t("objectWizard.groupsOptional")}</span>
        <div className={`object-wizard-group-selector${selectedGroups.length ? "" : " is-empty"}`}>
          {selectedGroups.length ? (
            <span>{selectedGroups.map((group) => localizedText(group.label, i18n.locale) ?? group.name ?? group.id).join(", ")}</span>
          ) : null}
          <Button
            aria-expanded={groupsOpen}
            icon={groupsOpen ? "chevron-up" : "plus"}
            minimal
            onClick={() => setGroupsOpen((open) => !open)}
          >
            {i18n.t("objectWizard.addToGroup")}
          </Button>
        </div>
        {groupsOpen ? (
          <div className="object-wizard-group-options" role="group" aria-label={i18n.t("objectWizard.groupsOptional")}>
            {groups.length ? groups.map((group) => {
              const label = localizedText(group.label, i18n.locale) ?? group.name ?? group.id;
              return (
                <label key={group.id}>
                  <input
                    checked={groupIds.includes(group.id)}
                    type="checkbox"
                    onChange={() => onGroupToggle(group.id)}
                  />
                  <span>
                    <strong>{label}</strong>
                    <small>{group.id}</small>
                  </span>
                </label>
              );
            }) : <small>{i18n.t("objectWizard.noGroupsAvailable")}</small>}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function formatIconLabel(value: string): string {
  return value
    .split("-")
    .filter(Boolean)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

function iconSearchText(value: string): string {
  const aliases: Record<string, string> = {
    learning: "brain memory cognition intelligence"
  };
  return [value, formatIconLabel(value), aliases[value] ?? ""].join(" ").toLowerCase();
}
