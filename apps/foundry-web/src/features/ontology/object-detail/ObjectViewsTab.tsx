import { Button, Callout, Checkbox, HTMLSelect, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { LocalizedText } from "#shared/ontology";
import type { I18nApi } from "../../../i18n";
import type { ObjectTypeConfigForm } from "../../../shared/types";
import type { ObjectPropertyRow } from "./ObjectTypeDetailModel";

function editableTitle(value: LocalizedText | undefined): string {
  return typeof value === "string" ? value : value?.default ?? "";
}

function updateDefaultTitle(title: LocalizedText | undefined, value: string): LocalizedText {
  return typeof title === "object" ? { ...title, default: value } : value;
}

function newResourceId(prefix: string): string {
  const uuid = globalThis.crypto.randomUUID?.();
  if (uuid) return `${prefix}-${uuid}`;
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const suffix = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${prefix}-${suffix}`;
}

export function ObjectViewsTab({
  canEdit = true,
  form,
  i18n,
  properties,
  saving,
  onChange
}: {
  canEdit?: boolean;
  form: ObjectTypeConfigForm;
  i18n: I18nApi;
  properties: ObjectPropertyRow[];
  saving?: boolean;
  onChange: (patch: Partial<ObjectTypeConfigForm>) => void;
}) {
  const objectView = form.panelObjectView;
  const editsDisabled = saving || !canEdit;

  if (!objectView) {
    return (
      <div className="detail-body object-views-workspace">
        <section className="object-views-empty">
          <Icon icon="page-layout" size={30} />
          <strong>{i18n.t("detail.objectViewsEmpty")}</strong>
          <span>{i18n.t("detail.objectViewsEmptyDescription")}</span>
          {canEdit ? <Button
            disabled={editsDisabled}
            icon="add"
            intent="primary"
            onClick={() => onChange({
              panelObjectView: {
                id: newResourceId("panel-object-view"),
                sections: []
              }
            })}
            text={i18n.t("detail.createObjectView")}
          /> : null}
        </section>
      </div>
    );
  }
  const configuredObjectView = objectView;

  function updateSections(sections: typeof configuredObjectView.sections) {
    onChange({ panelObjectView: { ...configuredObjectView, sections } });
  }

  return (
    <div className="detail-body object-views-workspace">
      <section className="object-views-editor">
        <header>
          <span>
            <Icon icon="page-layout" />
            <strong>{i18n.t("detail.panelObjectView")}</strong>
            <Tag minimal>{configuredObjectView.sections.length}</Tag>
          </span>
          <Button
            disabled={editsDisabled}
            icon="trash"
            intent="danger"
            minimal
            onClick={() => onChange({
              panelObjectView: undefined,
              defaultSelectionPanel: form.defaultSelectionPanel === "object_view"
                ? "properties"
                : form.defaultSelectionPanel
            })}
            text={i18n.t("detail.removeObjectView")}
          />
        </header>

        <div className="object-views-editor__settings">
          <label className="config-field">
            <span>{i18n.t("detail.objectViewTitle")}</span>
            <InputGroup
              disabled={editsDisabled}
              className="config-input"
              value={editableTitle(configuredObjectView.title)}
              onChange={(event) => onChange({
                panelObjectView: {
                  ...configuredObjectView,
                  title: updateDefaultTitle(configuredObjectView.title, event.currentTarget.value)
                }
              })}
            />
          </label>
          <label className="config-field">
            <span>{i18n.t("detail.defaultSelectionPanel")}</span>
            <HTMLSelect
              aria-label={i18n.t("detail.defaultSelectionPanel")}
              disabled={editsDisabled}
              fill
              value={form.defaultSelectionPanel}
              onChange={(event) => onChange({
                defaultSelectionPanel: event.currentTarget.value as ObjectTypeConfigForm["defaultSelectionPanel"]
              })}
            >
              <option value="properties">{i18n.t("map.selectionProperties")}</option>
              <option value="series">{i18n.t("map.series")}</option>
              <option value="events">{i18n.t("map.events")}</option>
              <option value="object_view">{i18n.t("map.objectView")}</option>
            </HTMLSelect>
          </label>
        </div>

        {configuredObjectView.sections.length === 0 ? (
          <Callout intent="warning" role="status">{i18n.t("detail.validation.objectViewSectionRequired")}</Callout>
        ) : null}

        <div className="object-views-editor__sections">
          {configuredObjectView.sections.map((section, sectionIndex) => (
            <article className="object-view-section-editor" key={section.id}>
              <header>
                <strong>{i18n.t("detail.objectViewSection", { index: sectionIndex + 1 })}</strong>
                <Button
                  aria-label={i18n.t("detail.removeObjectViewSection")}
                  disabled={editsDisabled}
                  icon="cross"
                  minimal
                  small
                  onClick={() => updateSections(
                    configuredObjectView.sections.filter((candidate) => candidate.id !== section.id)
                  )}
                />
              </header>
              <div className="object-view-section-editor__settings">
                <label className="config-field">
                  <span>{i18n.t("detail.objectViewSectionTitle")}</span>
                  <InputGroup
                    className="config-input"
                    disabled={editsDisabled}
                    value={editableTitle(section.title)}
                    onChange={(event) => updateSections(configuredObjectView.sections.map((candidate) => (
                      candidate.id === section.id
                        ? { ...candidate, title: updateDefaultTitle(candidate.title, event.currentTarget.value) }
                        : candidate
                    )))}
                  />
                </label>
                <label className="config-field">
                  <span>{i18n.t("detail.objectViewColumns")}</span>
                  <HTMLSelect
                    aria-label={i18n.t("detail.objectViewColumns")}
                    disabled={editsDisabled}
                    fill
                    value={section.columns ?? 1}
                    onChange={(event) => updateSections(configuredObjectView.sections.map((candidate) => (
                      candidate.id === section.id
                        ? { ...candidate, columns: event.currentTarget.value === "2" ? 2 : 1 }
                        : candidate
                    )))}
                  >
                    <option value={1}>{i18n.t("detail.objectViewOneColumn")}</option>
                    <option value={2}>{i18n.t("detail.objectViewTwoColumns")}</option>
                  </HTMLSelect>
                </label>
              </div>
              {section.propertyIds.length === 0 ? (
                <Callout intent="warning" role="status">
                  {i18n.t("detail.validation.objectViewSectionPropertyRequired", {
                    section: editableTitle(section.title).trim() || i18n.t("detail.objectViewSection", { index: sectionIndex + 1 })
                  })}
                </Callout>
              ) : null}
              <div className="object-view-section-editor__properties">
                {properties.map((property) => (
                  <Checkbox
                    checked={section.propertyIds.includes(property.id)}
                    disabled={editsDisabled}
                    key={property.id}
                    label={`${property.name} (${property.id})`}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      updateSections(configuredObjectView.sections.map((candidate) => (
                        candidate.id === section.id
                          ? {
                              ...candidate,
                              propertyIds: checked
                                ? [...candidate.propertyIds, property.id]
                                : candidate.propertyIds.filter((propertyId) => propertyId !== property.id)
                            }
                          : candidate
                      )));
                    }}
                  />
                ))}
              </div>
            </article>
          ))}
        </div>

        <Button
          disabled={editsDisabled}
          icon="add"
          onClick={() => updateSections([
            ...configuredObjectView.sections,
            {
              id: newResourceId("section"),
              propertyIds: [],
              columns: 1
            }
          ])}
          text={i18n.t("detail.addObjectViewSection")}
        />
      </section>
    </div>
  );
}
