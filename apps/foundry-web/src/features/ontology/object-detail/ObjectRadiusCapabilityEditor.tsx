import { HTMLSelect, Icon } from "@blueprintjs/core";
import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import type { I18nApi } from "../../../i18n";
import type { ObjectTypeConfigForm } from "../../../shared/types";
import type { ObjectPropertyRow } from "./ObjectTypeDetailModel";

export function ObjectRadiusCapabilityEditor({
  form,
  i18n,
  locked,
  properties,
  onChange
}: {
  form: ObjectTypeConfigForm;
  i18n: I18nApi;
  locked?: boolean;
  properties: ObjectPropertyRow[];
  onChange: (patch: Partial<ObjectTypeConfigForm>) => void;
}) {
  const numericProperties = properties.filter(
    (property) => ontologyPropertyTypeIsNumeric(property.type) && !property.derived
  );
  return (
    <section className="capability-card capability-card--expanded object-radius-capability">
      <header>
        <span className="capability-card__icon"><Icon icon="circle" /></span>
        <span>
          <strong>{i18n.t("detail.radiusCapability")}</strong>
          <small>{i18n.t("detail.radiusCapabilityDescription")}</small>
        </span>
        <a
          className="bp6-button bp6-minimal bp6-small capability-doc-link"
          href="https://www.palantir.com/docs/foundry/map/integrate-objects#circles"
          rel="noreferrer"
          target="_blank"
        >{i18n.t("common.learnMore")}</a>
      </header>
      <div className="object-radius-capability__body">
        <label>
          <span>{i18n.t("detail.radiusProperty")}</span>
          <HTMLSelect
            disabled={locked || !numericProperties.length}
            fill
            value={form.radiusPropertyId ?? ""}
            onChange={(event) => onChange({ radiusPropertyId: event.currentTarget.value })}
          >
            <option value="">{i18n.t("detail.radiusPropertyNone")}</option>
            {numericProperties.map((property) => (
              <option key={property.id} value={property.id}>{property.name} ({property.id})</option>
            ))}
          </HTMLSelect>
        </label>
        <small>{numericProperties.length
          ? i18n.t("detail.radiusDisplayOnly")
          : i18n.t("detail.radiusRequiresNumericProperty")}</small>
      </div>
    </section>
  );
}
