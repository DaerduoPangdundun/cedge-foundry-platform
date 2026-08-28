import { FormGroup, HTMLSelect, InputGroup } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { OntologyAuxiliaryResourceEditorKind } from "../../../shared/ontology-auxiliary-resource-model";
import type { OntologyAuxiliaryResourceForm } from "./OntologyAuxiliaryResourceModel";

export const linkSideVisibilityOptions = ["prominent", "normal", "hidden"];

export function WizardHeading({ title, description }: { title: string; description: string }) {
  const i18n = useI18n();
  return (
    <div className="object-wizard-step-title">
      <small>{i18n.t("ontology.auxEditor.resource")}</small>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}

export function LinkSideNameFields({
  prefix,
  cardinality,
  form,
  apiNameDisabled = false,
  onPatch
}: {
  prefix: "from" | "to";
  cardinality: OntologyAuxiliaryResourceForm["cardinality"];
  form: OntologyAuxiliaryResourceForm;
  apiNameDisabled?: boolean;
  onPatch: (values: Partial<OntologyAuxiliaryResourceForm>) => void;
}) {
  const i18n = useI18n();
  const isFrom = prefix === "from";
  const displayName = isFrom ? form.fromSideDisplayName : form.toSideDisplayName;
  const pluralDisplayName = isFrom ? form.fromSidePluralDisplayName : form.toSidePluralDisplayName;
  const apiName = isFrom ? form.fromSideApiName : form.toSideApiName;
  const visibility = isFrom ? form.fromSideVisibility : form.toSideVisibility;
  const pluralRequired = isFrom
    ? cardinality === "many_to_one" || cardinality === "many_to_many"
    : cardinality === "one_to_many" || cardinality === "many_to_many";
  const pluralMissing = pluralRequired && !pluralDisplayName.trim();
  return (
    <section>
      <strong>{i18n.t(isFrom ? "ontology.auxEditor.fromSideMetadata" : "ontology.auxEditor.toSideMetadata")}</strong>
      <FormGroup label={i18n.t("ontology.auxEditor.sideDisplayName")}>
        <InputGroup fill value={displayName} onChange={(event) => onPatch(isFrom ? { fromSideDisplayName: event.currentTarget.value } : { toSideDisplayName: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup
        intent={pluralMissing ? "warning" : undefined}
        helperText={pluralMissing ? i18n.t("ontology.linkWizard.pluralRequiredForMany") : undefined}
        label={i18n.t("ontology.auxEditor.sidePluralDisplayName")}
      >
        <InputGroup
          aria-invalid={pluralMissing || undefined}
          fill
          intent={pluralMissing ? "warning" : undefined}
          value={pluralDisplayName}
          onChange={(event) => onPatch(isFrom ? { fromSidePluralDisplayName: event.currentTarget.value } : { toSidePluralDisplayName: event.currentTarget.value })}
        />
      </FormGroup>
      <FormGroup label={i18n.t("detail.apiName")}>
        <InputGroup disabled={apiNameDisabled} fill value={apiName} onChange={(event) => onPatch(isFrom ? { fromSideApiName: event.currentTarget.value } : { toSideApiName: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup label={i18n.t("detail.visibility")}>
        <HTMLSelect fill options={linkSideVisibilityOptions} value={visibility} onChange={(event) => onPatch(isFrom ? { fromSideVisibility: event.currentTarget.value as OntologyAuxiliaryResourceForm["fromSideVisibility"] } : { toSideVisibility: event.currentTarget.value as OntologyAuxiliaryResourceForm["toSideVisibility"] })} />
      </FormGroup>
    </section>
  );
}

export function localizedResourceName(label: unknown, name: string | undefined, fallback: string): string {
  if (typeof label === "string") return label;
  if (label && typeof label === "object" && "default" in label && typeof label.default === "string") return label.default;
  return name ?? fallback;
}

export function auxiliaryPayloadPath(kind: OntologyAuxiliaryResourceEditorKind): string {
  if (kind === "linkType") return "payload.links[0]";
  if (kind === "sharedProperty") return "payload.sharedProperties[0]";
  if (kind === "group") return "payload.groups[0]";
  if (kind === "interface") return "payload.interfaces[0]";
  if (kind === "ontologyCode") return "payload.ontologyCodeRepositories[0]";
  return "payload.valueTypes[0]";
}
