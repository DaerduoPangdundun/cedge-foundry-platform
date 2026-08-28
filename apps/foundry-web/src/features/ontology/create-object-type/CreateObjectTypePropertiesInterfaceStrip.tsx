import { Button, Checkbox, Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import { localizedText } from "../../../shared/localized-text";
import type { OntologyInterface } from "../../../shared/types";

export function CreateObjectTypePropertiesInterfaceStrip({
  interfaces,
  interfaceIds,
  onInterfaceToggle
}: {
  interfaces: OntologyInterface[];
  interfaceIds: string[];
  onInterfaceToggle: (interfaceId: string) => void;
}) {
  const i18n = useI18n();
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <div className={`object-wizard-interface-strip${pickerOpen ? " is-open" : ""}`}>
      <span>
        <strong>{i18n.t("objectWizard.interfacesOptional")}</strong>
        <Tag minimal>{i18n.t("objectWizard.beta")}</Tag>
        {interfaceIds.length ? <Tag minimal>{i18n.number(interfaceIds.length)}</Tag> : null}
        <Icon icon="help" />
      </span>
      <Button
        aria-expanded={pickerOpen}
        disabled={!interfaces.length}
        className="object-wizard-interface-action"
        icon={pickerOpen ? "chevron-up" : "add"}
        minimal
        onClick={() => setPickerOpen((open) => !open)}
      >
        {i18n.t("objectWizard.implementInterface")}
      </Button>
      {pickerOpen ? (
        <div className="object-wizard-interface-picker" role="group" aria-label={i18n.t("objectWizard.interfacesOptional")}>
          {interfaces.map((ontologyInterface) => {
            const label = localizedText(ontologyInterface.label, i18n.locale)
              ?? ontologyInterface.name
              ?? ontologyInterface.apiName
              ?? ontologyInterface.id;
            return (
              <Checkbox
                checked={interfaceIds.includes(ontologyInterface.id)}
                key={ontologyInterface.id}
                onChange={() => onInterfaceToggle(ontologyInterface.id)}
              >
                <span>
                  <strong>{label}</strong>
                  <small>{ontologyInterface.apiName ?? ontologyInterface.id}</small>
                </span>
              </Checkbox>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
