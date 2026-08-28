import { Button, Icon } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

type ObjectTypeBackingDatasetDialogProps = {
  backingDatasetLocation: string;
  backingDatasetLocations: string[];
  backingDatasetName: string;
  locationPickerOpen: boolean;
  open: boolean;
  projectScoped?: boolean;
  onBackingDatasetLocationChange: (value: string) => void;
  onBackingDatasetNameChange: (value: string) => void;
  onClose: () => void;
  onLocationPickerOpenChange: (open: boolean) => void;
  onSave: () => void;
};

export function ObjectTypeBackingDatasetDialog({
  backingDatasetLocation,
  backingDatasetLocations,
  backingDatasetName,
  locationPickerOpen,
  open,
  projectScoped = false,
  onBackingDatasetLocationChange,
  onBackingDatasetNameChange,
  onClose,
  onLocationPickerOpenChange,
  onSave
}: ObjectTypeBackingDatasetDialogProps) {
  const i18n = useI18n();
  if (!open) return null;

  return (
    <div className="backing-dataset-layer" role="presentation">
      <section className="backing-dataset-dialog" aria-modal="true" role="dialog" aria-label={i18n.t("objectWizard.backingDatasetTitle")}>
        <header className="backing-dataset-header">
          <h3>{i18n.t("objectWizard.backingDatasetTitle")}</h3>
          <Button aria-label={i18n.t("common.cancel")} icon="cross" minimal onClick={onClose} />
        </header>
        <div className="backing-dataset-body">
          <label className="backing-dataset-field">
            <span>{i18n.t("objectWizard.fileName")}</span>
            <div className="backing-dataset-input-row">
              <Icon icon="th" />
              <input
                placeholder={i18n.t("objectWizard.backingDatasetNamePlaceholder")}
                value={backingDatasetName}
                onChange={(event) => onBackingDatasetNameChange(event.currentTarget.value)}
              />
              {backingDatasetName ? <Icon icon="tick-circle" /> : null}
            </div>
          </label>
          <label className="backing-dataset-field">
            <span>{i18n.t(projectScoped ? "objectWizard.projectPath" : "objectWizard.location")}</span>
            <div className={projectScoped ? "backing-dataset-input-row backing-dataset-input-row--readonly" : "backing-dataset-input-row backing-dataset-input-row--location"}>
              <Icon icon="folder-close" />
              {projectScoped ? (
                <span className="backing-dataset-location-value">{backingDatasetLocation}</span>
              ) : (
                <>
                  <select value={backingDatasetLocation} onChange={(event) => onBackingDatasetLocationChange(event.currentTarget.value)}>
                    {backingDatasetLocations.map((location) => <option key={location} value={location}>{location}</option>)}
                  </select>
                  <Button onClick={() => onLocationPickerOpenChange(!locationPickerOpen)} rightIcon="caret-down">{i18n.t("objectWizard.browse")}</Button>
                </>
              )}
            </div>
            {!projectScoped && locationPickerOpen ? (
              <div className="backing-dataset-location-menu">
                {backingDatasetLocations.map((location) => (
                  <button
                    className={location === backingDatasetLocation ? "active" : ""}
                    key={location}
                    onClick={() => {
                      onBackingDatasetLocationChange(location);
                      onLocationPickerOpenChange(false);
                    }}
                    type="button"
                  >
                    <Icon icon="folder-close" />
                    <span>{location}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </label>
        </div>
        <footer className="backing-dataset-footer">
          <Button onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <Button disabled={!backingDatasetName.trim()} intent="success" onClick={onSave}>{i18n.t("common.save")}</Button>
        </footer>
      </section>
    </div>
  );
}
