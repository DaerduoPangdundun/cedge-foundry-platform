import { Button, Callout, Classes, Icon, InputGroup } from "@blueprintjs/core";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import { useI18n } from "../../../i18n/context";
import { objectTypeIconOptions, objectTypeIconPalette } from "../create-object-type/CreateObjectTypeModel";
import "./OntologyResourceIconDialog.css";

export function OntologyResourceIconDialog({
  defaultIcon,
  defaultIconColor,
  icon,
  iconColor,
  isOpen,
  onClose,
  onSave,
  saveText
}: {
  defaultIcon: string;
  defaultIconColor: string;
  icon?: string;
  iconColor?: string;
  isOpen: boolean;
  onClose: () => void;
  onSave: (icon: string, iconColor: string) => Promise<void> | void;
  saveText?: string;
}) {
  const i18n = useI18n();
  const [draftIcon, setDraftIcon] = useState(icon?.trim() || defaultIcon);
  const [draftIconColor, setDraftIconColor] = useState(iconColor?.trim() || defaultIconColor);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filteredIcons = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return objectTypeIconOptions;
    return objectTypeIconOptions.filter((option) =>
      option.toLowerCase().includes(normalizedQuery)
      || option.replace(/-/g, " ").toLowerCase().includes(normalizedQuery)
    );
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    setDraftIcon(icon?.trim() || defaultIcon);
    setDraftIconColor(iconColor?.trim() || defaultIconColor);
    setQuery("");
    setError(null);
  }, [defaultIcon, defaultIconColor, icon, iconColor, isOpen]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await onSave(draftIcon, draftIconColor);
      onClose();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <LocalizedDialog
      className="ontology-resource-icon-dialog"
      icon="style"
      isOpen={isOpen}
      onClose={saving ? undefined : onClose}
      title={i18n.t("objectWizard.icon")}
    >
      <div className={Classes.DIALOG_BODY}>
        <InputGroup
          autoFocus
          disabled={saving}
          leftIcon="search"
          placeholder={i18n.t("objectWizard.searchIcon")}
          value={query}
          onValueChange={setQuery}
        />
        <div className="ontology-resource-icon-dialog__grid">
          {filteredIcons.map((option) => (
            <Button
              aria-label={option.replace(/-/g, " ")}
              className={option === draftIcon ? "is-selected" : ""}
              disabled={saving}
              icon={option as never}
              key={option}
              minimal
              onClick={() => setDraftIcon(option)}
              style={{ "--ontology-resource-icon-color": draftIconColor } as CSSProperties}
            />
          ))}
        </div>
        {filteredIcons.length ? null : (
          <Callout icon="search">{i18n.t("objectWizard.noIconMatches")}</Callout>
        )}
        <div className="ontology-resource-icon-dialog__colors">
          {objectTypeIconPalette.map((color) => (
            <Button
              aria-label={`${i18n.t("objectWizard.iconColor")} ${color}`}
              className={color === draftIconColor ? "is-selected" : ""}
              disabled={saving}
              key={color}
              minimal
              onClick={() => setDraftIconColor(color)}
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
        <InputGroup
          aria-label={i18n.t("objectWizard.iconColor")}
          disabled={saving}
          leftElement={<Icon icon="tint" />}
          type="color"
          value={draftIconColor}
          onValueChange={setDraftIconColor}
        />
        {error ? <Callout intent="danger" icon="error">{error}</Callout> : null}
      </div>
      <div className={Classes.DIALOG_FOOTER}>
        <div className={Classes.DIALOG_FOOTER_ACTIONS}>
          <Button disabled={saving} onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <Button disabled={saving} intent="primary" loading={saving} onClick={() => void save()}>
            {saveText ?? i18n.t("common.save")}
          </Button>
        </div>
      </div>
    </LocalizedDialog>
  );
}
