import { Button, Icon } from "@blueprintjs/core";
import type { Ref } from "react";
import { useI18n } from "../../../i18n/context";
import type { CreateObjectTypeProperty } from "../../../shared/types";
import { formatCreateObjectTypePropertyType } from "./CreateObjectTypeModel";
import type { TitlePickerPosition } from "./useCreateObjectTypeTitlePickerState";

export function CreateObjectTypeTitlePropertyFields({
  previewTitleProperty,
  primaryKeyId,
  propertyOptions,
  selectedTitleProperty,
  titlePickerMenuRef,
  titlePickerOpen,
  titlePickerPosition,
  titlePickerRef,
  titlePropertyId,
  titlePropertyOptions,
  titlePropertyQuery,
  titleTriggerRef,
  onOpenTitlePicker,
  onPrimaryKeyChange,
  onSelectTitleProperty,
  onTitlePreviewPropertyChange,
  onTitlePropertyQueryChange
}: {
  previewTitleProperty?: CreateObjectTypeProperty;
  primaryKeyId: string;
  propertyOptions: CreateObjectTypeProperty[];
  selectedTitleProperty?: CreateObjectTypeProperty;
  titlePickerMenuRef: Ref<HTMLDivElement>;
  titlePickerOpen: boolean;
  titlePickerPosition: TitlePickerPosition | null;
  titlePickerRef: Ref<HTMLDivElement>;
  titlePropertyId: string;
  titlePropertyOptions: CreateObjectTypeProperty[];
  titlePropertyQuery: string;
  titleTriggerRef: Ref<HTMLButtonElement>;
  onOpenTitlePicker: () => void;
  onPrimaryKeyChange: (propertyId: string) => void;
  onSelectTitleProperty: (propertyId: string) => void;
  onTitlePreviewPropertyChange: (propertyId: string) => void;
  onTitlePropertyQueryChange: (query: string) => void;
}) {
  const i18n = useI18n();

  return (
    <div className="object-wizard-key-grid">
      <label className="object-wizard-field">
        <span>
          {i18n.t("objectWizard.primaryKey")}
          <Icon icon="help" />
        </span>
        <div className="object-wizard-key-control">
          <Icon icon="citation" />
          <select aria-label={i18n.t("objectWizard.primaryKey")} value={primaryKeyId} onChange={(event) => onPrimaryKeyChange(event.currentTarget.value)}>
            <option value="">{i18n.t("objectWizard.selectProperty")}</option>
            {propertyOptions.map((property) => (
              <option key={`primary-${property.id}`} value={property.id}>{property.label ?? property.id}</option>
            ))}
          </select>
          {primaryKeyId ? (
            <Button aria-label={i18n.t("objectWizard.clearPrimaryKey")} icon="cross" minimal onClick={() => onPrimaryKeyChange("")} />
          ) : <span />}
          <Icon icon="caret-down" />
        </div>
      </label>
      <div className="object-wizard-field object-wizard-title-field" ref={titlePickerRef}>
        <span>
          {i18n.t("objectWizard.titleProperty")}
          <Icon icon="help" />
        </span>
        <div className="object-wizard-key-control object-wizard-title-control">
          <Icon icon="citation" />
          <button
            aria-expanded={titlePickerOpen}
            aria-haspopup="listbox"
            className="object-wizard-title-trigger"
            ref={titleTriggerRef}
            type="button"
            onClick={onOpenTitlePicker}
          >
            {selectedTitleProperty ? selectedTitleProperty.label ?? selectedTitleProperty.id : i18n.t("objectWizard.selectProperty")}
          </button>
          {selectedTitleProperty ? (
            <Button aria-label={i18n.t("objectWizard.clearTitleProperty")} icon="cross" minimal onClick={() => onSelectTitleProperty("")} />
          ) : <span />}
          <Icon icon="caret-down" />
        </div>
        {titlePickerOpen ? (
          <div
            className="object-wizard-title-menu"
            ref={titlePickerMenuRef}
            style={titlePickerPosition ? {
              height: titlePickerPosition.height,
              left: titlePickerPosition.left,
              top: titlePickerPosition.top,
              width: titlePickerPosition.width
            } : { visibility: "hidden" }}
          >
            <div className="object-wizard-title-search">
              <Icon icon="search" />
              <input
                aria-label={i18n.t("objectWizard.selectProperty")}
                autoFocus
                placeholder={i18n.t("objectWizard.selectProperty")}
                value={titlePropertyQuery}
                onChange={(event) => onTitlePropertyQueryChange(event.currentTarget.value)}
              />
            </div>
            <div className="object-wizard-title-picker-body">
              <div className="object-wizard-title-options" role="listbox">
                {titlePropertyOptions.map((property) => (
                  <button
                    aria-selected={property.id === titlePropertyId}
                    className={property.id === titlePropertyId ? "active" : ""}
                    key={`title-option-${property.id}`}
                    role="option"
                    type="button"
                    onClick={() => onSelectTitleProperty(property.id)}
                    onMouseEnter={() => onTitlePreviewPropertyChange(property.id)}
                  >
                    <Icon icon="citation" />
                    <span>{property.label ?? property.id}</span>
                  </button>
                ))}
                {titlePropertyOptions.length ? null : (
                  <div className="object-wizard-title-empty">{i18n.t("objectWizard.noPropertyMatches")}</div>
                )}
              </div>
              <div className="object-wizard-title-preview">
                {previewTitleProperty ? (
                  <>
                    <h4>
                      <Icon icon="citation" />
                      {previewTitleProperty.label ?? previewTitleProperty.id}
                    </h4>
                    <div>
                      <span>{i18n.t("objectWizard.propertyType")}</span>
                      <strong>{formatCreateObjectTypePropertyType(previewTitleProperty.type)}</strong>
                    </div>
                  </>
                ) : (
                  <div className="object-wizard-title-empty">{i18n.t("objectWizard.selectProperty")}</div>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
