import { Button, Checkbox, HTMLSelect, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import type { ObjectTypeConfigForm } from "../../../shared/types";
import type { ObjectPropertyRow } from "./ObjectTypeDetailModel";

function editableTitle(value: unknown): string {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  return typeof record.default === "string" ? record.default : "";
}

function newResourceId(prefix: string): string {
  return `${prefix}-${globalThis.crypto.randomUUID()}`;
}

export function ObjectViewsTab({
  form,
  i18n,
  properties,
  saving,
  onChange
}: {
  form: ObjectTypeConfigForm;
  i18n: I18nApi;
  properties: ObjectPropertyRow[];
  saving?: boolean;
  onChange: (patch: Partial<ObjectTypeConfigForm>) => void;
}) {
  const objectView = form.panelObjectView;

  if (!objectView) {
    return (
      <div className="detail-body object-views-workspace">
        <section className="object-views-empty">
          <Icon icon="page-layout" size={30} />
          <strong>{i18n.t("detail.objectViewsEmpty")}</strong>
          <span>{i18n.t("detail.objectViewsEmptyDescription")}</span>
          <Button
            disabled={saving}
            icon="add"
            intent="primary"
            onClick={() => onChange({
              panelObjectView: {
                id: newResourceId("panel-object-view"),
                sections: []
              }
            })}
            text={i18n.t("detail.createObjectView")}
          />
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
            disabled={saving}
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
              disabled={saving}
              className="config-input"
              value={editableTitle(configuredObjectView.title)}
              onChange={(event) => onChange({
                panelObjectView: {
                  ...configuredObjectView,
                  title: event.currentTarget.value
                }
              })}
            />
          </label>
          <label className="config-field">
            <span>{i18n.t("detail.defaultSelectionPanel")}</span>
            <HTMLSelect
              disabled={saving}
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

        <div className="object-views-editor__sections">
          {configuredObjectView.sections.map((section, sectionIndex) => (
            <article className="object-view-section-editor" key={section.id}>
              <header>
                <strong>{i18n.t("detail.objectViewSection", { index: sectionIndex + 1 })}</strong>
                <Button
                  aria-label={i18n.t("detail.removeObjectViewSection")}
                  disabled={saving}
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
                    disabled={saving}
                    value={editableTitle(section.title)}
                    onChange={(event) => updateSections(configuredObjectView.sections.map((candidate) => (
                      candidate.id === section.id
                        ? { ...candidate, title: event.currentTarget.value }
                        : candidate
                    )))}
                  />
                </label>
                <label className="config-field">
                  <span>{i18n.t("detail.objectViewColumns")}</span>
                  <HTMLSelect
                    disabled={saving}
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
              <div className="object-view-section-editor__properties">
                {properties.map((property) => (
                  <Checkbox
                    checked={section.propertyIds.includes(property.id)}
                    disabled={saving}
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
          disabled={saving}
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
