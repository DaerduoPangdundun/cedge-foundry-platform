import { Button, HTMLSelect, Icon, InputGroup } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import type { ObjectTypeConfigForm } from "../../../shared/types";
import type { ObjectPropertyRow } from "./ObjectTypeDetailModel";

export function ObjectH3CapabilityEditor({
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
  const bindings = form.h3Bindings ?? [];
  const stringProperties = properties.filter(
    (property) => property.type === "string" && !property.derived
  );
  const addBinding = () => {
    const property = stringProperties.find(
      (candidate) => !bindings.some((binding) => binding.propertyId === candidate.id)
    );
    if (!property) return;
    const baseId = `h3-${property.id}`.toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
    let bindingId = baseId;
    let suffix = 2;
    while (bindings.some((binding) => binding.bindingId === bindingId)) {
      bindingId = `${baseId}-${suffix++}`;
    }
    onChange({ h3Bindings: [...bindings, { bindingId, propertyId: property.id }] });
  };
  const updateBinding = (index: number, patch: Partial<(typeof bindings)[number]>) => {
    onChange({
      h3Bindings: bindings.map((binding, candidateIndex) => (
        candidateIndex === index ? { ...binding, ...patch } : binding
      ))
    });
  };
  const removeBinding = (index: number) => onChange({
    h3Bindings: bindings.filter((_, candidateIndex) => candidateIndex !== index)
  });

  return (
    <section className="capability-card capability-card--expanded object-h3-capability">
      <header>
        <span className="capability-card__icon"><Icon icon="polygon-filter" /></span>
        <span>
          <strong>{i18n.t("detail.h3Capability")}</strong>
          <small>{i18n.t("detail.h3CapabilityDescription")}</small>
        </span>
        <a
          className="bp6-button bp6-minimal bp6-small capability-doc-link"
          href="https://www.palantir.com/docs/foundry/map/integrate-objects#h3-hexagons"
          rel="noreferrer"
          target="_blank"
        >{i18n.t("common.learnMore")}</a>
      </header>
      <div className="object-h3-capability__body">
        {bindings.map((binding, index) => (
          <div className="object-h3-capability__binding" key={`${binding.bindingId}-${index}`}>
            <label>
              <span>{i18n.t("detail.h3BindingId")}</span>
              <InputGroup
                disabled={locked}
                value={binding.bindingId}
                onChange={(event) => updateBinding(index, { bindingId: event.currentTarget.value })}
              />
            </label>
            <label>
              <span>{i18n.t("detail.h3Property")}</span>
              <HTMLSelect
                disabled={locked}
                fill
                value={binding.propertyId}
                onChange={(event) => updateBinding(index, { propertyId: event.currentTarget.value })}
              >
                {stringProperties.map((property) => (
                  <option key={property.id} value={property.id}>{property.name} ({property.id})</option>
                ))}
              </HTMLSelect>
            </label>
            <Button
              aria-label={i18n.t("detail.removeH3Binding")}
              disabled={locked}
              icon="trash"
              minimal
              onClick={() => removeBinding(index)}
            />
          </div>
        ))}
        {stringProperties.length ? (
          <Button
            disabled={locked || bindings.length >= stringProperties.length}
            icon="add"
            onClick={addBinding}
            text={i18n.t("detail.addH3Binding")}
          />
        ) : (
          <small>{i18n.t("detail.h3RequiresStringProperty")}</small>
        )}
        <small>{i18n.t("detail.h3SearchBoundary")}</small>
      </div>
    </section>
  );
}
