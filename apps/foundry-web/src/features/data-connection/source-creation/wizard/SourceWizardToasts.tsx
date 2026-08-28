import { Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../../i18n";

export function SourceWizardToasts({
  draftSavedVisible,
  i18n,
  setSourceSaveError,
  sourceSaveError,
  sourceSavedVisible
}: {
  draftSavedVisible: boolean;
  i18n: I18nApi;
  setSourceSaveError: (message: string) => void;
  sourceSaveError: string;
  sourceSavedVisible: boolean;
}) {
  return (
    <>
      {sourceSaveError ? (
        <div className="dc-source-saved-toast dc-source-error-toast" role="alert">
          <Icon icon="error" />
          <span>{sourceSaveError}</span>
          <button aria-label={i18n.t("dataConnection.dismissSourceSaveError")} onClick={() => setSourceSaveError("")} type="button">
            <Icon icon="cross" />
          </button>
        </div>
      ) : null}
      {sourceSavedVisible ? (
        <div className="dc-source-saved-toast" role="status">
          <Icon icon="tick" />
          {i18n.t("dataConnection.sourceSaved")}
        </div>
      ) : null}
      {draftSavedVisible ? (
        <div className="dc-source-saved-toast" role="status">
          <Icon icon="tick" />
          {i18n.t("dataConnection.draftSaved")}
        </div>
      ) : null}
    </>
  );
}
