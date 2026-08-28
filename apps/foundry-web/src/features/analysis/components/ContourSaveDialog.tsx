import { Button, Icon, InputGroup } from "@blueprintjs/core";
import type { FormEvent, Ref } from "react";
import { useI18n } from "../../../i18n/context";
import type { PlatformProjectResourceRecord } from "../../../shared/types";

export function ContourSaveDialog({
  isNotionalContourDemo,
  locationLabel,
  locationLoading,
  name,
  nameAccepted,
  nameConflict,
  nameEdited,
  saveInputRef,
  saving,
  submitDisabled,
  suggestions,
  showSuggestions,
  onClose,
  onNameChange,
  onNameFocusChange,
  onSuggestionSelect,
  onSubmit
}: {
  isNotionalContourDemo: boolean;
  locationLabel: string;
  locationLoading: boolean;
  name: string;
  nameAccepted: boolean;
  nameConflict: boolean;
  nameEdited: boolean;
  saveInputRef: Ref<HTMLInputElement>;
  saving: boolean;
  submitDisabled: boolean;
  suggestions: PlatformProjectResourceRecord[];
  showSuggestions: boolean;
  onClose: () => void;
  onNameChange: (value: string) => void;
  onNameFocusChange: (focused: boolean) => void;
  onSuggestionSelect: (candidate: PlatformProjectResourceRecord) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const i18n = useI18n();

  return (
    <div className="contour-save-overlay" role="presentation">
      <form
        className={`contour-save-dialog${isNotionalContourDemo ? " is-notional-contour" : ""}`}
        onSubmit={onSubmit}
        role="dialog"
        aria-modal="true"
        aria-label={i18n.t("contourAnalysis.saveDialogTitle")}
      >
        <div className="contour-save-dialog__header">
          <strong>{i18n.t("contourAnalysis.saveDialogTitle")}</strong>
          <Button aria-label={i18n.t("common.cancel")} disabled={saving && !isNotionalContourDemo} icon="cross" minimal small onClick={onClose} type="button" />
        </div>
        <label className="contour-save-field">
          <span>{i18n.t("contourAnalysis.fileName")}</span>
          <InputGroup
            autoFocus
            disabled={saving && !isNotionalContourDemo}
            inputRef={saveInputRef}
            intent={nameConflict ? "danger" : nameAccepted ? "success" : "none"}
            leftIcon="document"
            rightElement={nameAccepted || nameConflict ? (
              <span className="contour-save-name-state" aria-hidden="true">
                <Icon icon={nameConflict ? "error" : "tick-circle"} />
              </span>
            ) : undefined}
            value={name}
            onBlur={() => onNameFocusChange(false)}
            onChange={(event) => onNameChange(event.currentTarget.value)}
            onFocus={() => onNameFocusChange(true)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                onNameFocusChange(false);
                event.currentTarget.blur();
              }
            }}
          />
          {showSuggestions ? (
            <div className="contour-save-suggestions" role="listbox" aria-label={i18n.t("contourAnalysis.nameSuggestions")}>
              {suggestions.map((candidate) => (
                <button
                  key={candidate.resourceId}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    onSuggestionSelect(candidate);
                  }}
                  role="option"
                  type="button"
                >
                  {isNotionalContourDemo ? null : <Icon icon={(candidate.icon ?? "document") as never} />}
                  <span>
                    <strong>{candidate.name}</strong>
                    {isNotionalContourDemo ? null : <small>{candidate.resourceType}</small>}
                  </span>
                  {isNotionalContourDemo && candidate.name !== "Evaluator" ? (
                    <Icon className="contour-save-suggestion-dismiss" icon="cross" size={12} />
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
          {nameEdited && nameConflict ? (
            <span className="contour-save-validation danger">
              <Icon icon="error" size={12} />
              {i18n.t("contourAnalysis.nameExists")}
            </span>
          ) : null}
        </label>
        <div className="contour-save-field">
          <span>{i18n.t("contourAnalysis.location")}</span>
          {locationLoading ? (
            <div className="contour-save-location-row is-loading" aria-label={i18n.t("contourAnalysis.locationLoading")}>
              <div className="contour-save-location is-loading">
                <span className="contour-save-skeleton wide" />
              </div>
              <span className="contour-save-skeleton browse" />
            </div>
          ) : (
            <span className="contour-save-location-row">
              <button className="contour-save-location" title={locationLabel} type="button">
                <Icon icon="folder-open" />
                <strong>{locationLabel}</strong>
                <Icon icon="caret-down" size={12} />
              </button>
              <Button className="contour-save-browse" disabled={saving && !isNotionalContourDemo} outlined rightIcon="caret-down" small type="button">
                {i18n.t("contourAnalysis.browse")}
              </Button>
            </span>
          )}
        </div>
        <div className="contour-save-dialog__footer">
          <Button disabled={saving && !isNotionalContourDemo} onClick={onClose} type="button">{i18n.t("common.cancel")}</Button>
          <Button
            aria-label={i18n.t("contourAnalysis.savePath")}
            className="contour-analysis-save contour-save-submit"
            disabled={submitDisabled}
            intent="success"
            loading={saving}
            type="submit"
          >
            {saving ? "" : i18n.t("contourAnalysis.savePath")}
          </Button>
        </div>
      </form>
    </div>
  );
}
