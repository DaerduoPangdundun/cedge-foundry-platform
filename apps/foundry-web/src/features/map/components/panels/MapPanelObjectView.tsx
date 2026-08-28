import { Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../../i18n";
import { propertyDisplayName } from "../../../../shared/foundry-model";
import { localizedText } from "../../../../shared/localized-text";
import type { ObjectType } from "../../../../shared/types";
import type { MapSelectedPropertyRow } from "../../model/shared/mapTypes";

export function MapPanelObjectView({
  i18n,
  objectType,
  propertyRows
}: {
  i18n: I18nApi;
  objectType?: ObjectType;
  propertyRows: MapSelectedPropertyRow[];
}) {
  const objectView = objectType?.panelObjectView;
  if (!objectView) {
    return (
      <section className="map-object-selection-detail__unavailable">
        <Icon icon="disable" size={24} />
        <strong>{i18n.t("map.objectViewUnavailable")}</strong>
        <span>{i18n.t("map.objectViewUnavailableDescription")}</span>
      </section>
    );
  }

  const rowsById = new Map(propertyRows.map((row) => [row.propertyId, row]));
  const labelsById = new Map(
    (objectType.properties ?? []).map((property) => [
      property.id,
      propertyDisplayName(property, i18n)
    ])
  );
  return (
    <section className="map-panel-object-view">
      {objectView.title ? (
        <header>{localizedText(objectView.title, i18n.locale) ?? objectView.id}</header>
      ) : null}
      {objectView.sections.map((section) => (
        <article key={section.id}>
          {section.title ? (
            <strong>{localizedText(section.title, i18n.locale) ?? section.id}</strong>
          ) : null}
          <dl
            className="map-panel-object-view__properties"
            data-columns={section.columns ?? 1}
          >
            {section.propertyIds.map((propertyId) => {
              const row = rowsById.get(propertyId);
              return (
                <div key={propertyId}>
                  <dt>{row?.label ?? labelsById.get(propertyId) ?? propertyId}</dt>
                  <dd>{row?.value ?? i18n.t("common.notAvailable")}</dd>
                </div>
              );
            })}
          </dl>
        </article>
      ))}
    </section>
  );
}
