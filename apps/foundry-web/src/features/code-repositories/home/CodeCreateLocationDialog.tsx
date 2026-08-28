import { Button, Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";

export type CodeCreateLocationDialogProps = {
  i18n: I18nApi;
  locationOptions: string[];
  pendingLocation: string;
  onClose: () => void;
  onPendingLocationChange: (location: string) => void;
  onSave: () => void;
};

export function CodeCreateLocationDialog({
  i18n,
  locationOptions,
  pendingLocation,
  onClose,
  onPendingLocationChange,
  onSave
}: CodeCreateLocationDialogProps) {
  return (
    <div className="code-location-dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section aria-modal="true" className="code-location-dialog" role="dialog">
        <header>
          <strong>{i18n.t("code.home.selectLocation")}</strong>
          <Button minimal small icon="cross" onClick={onClose} />
        </header>
        <label className="code-create-field">
          <span>{i18n.t("code.home.location")}</span>
          <input readOnly value={pendingLocation} />
        </label>
        <div className="code-location-dialog__list">
          {locationOptions.map((location) => (
            <button
              className={pendingLocation === location ? "active" : ""}
              key={location}
              onClick={() => onPendingLocationChange(location)}
              type="button"
            >
              <Icon icon="folder-close" />
              <span>{location}</span>
            </button>
          ))}
        </div>
        <footer>
          <Button onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <Button intent="success" onClick={onSave}>
            {i18n.t("common.save")}
          </Button>
        </footer>
      </section>
    </div>
  );
}
