import { Callout, Checkbox, FormGroup, HTMLSelect, Icon, InputGroup, Tag, TextArea, type IconName } from "@blueprintjs/core";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import { normalizedOntologyPhysicalType } from "#shared/ontology";
import type {
  LinkType,
  OntologyCodeRepository,
  OntologyGroup,
  OntologyInterface,
  SharedProperty,
  ValueType
} from "../../../shared/types";
import {
  valueTypePreviewValidation,
  valueTypeVersionPolicyFromForm,
  ontologyValueTypeFormHasRecursiveConstraint,
  type OntologyAuxiliaryResourceForm,
  type ValueTypePreviewIssue,
  type ValueTypeVersionPolicy
} from "./OntologyAuxiliaryResourceModel";

export function OntologyValueTypeFields({
  form,
  resource,
  valueTypes = [],
  section = "all",
  onUpdate
}: {
  form: OntologyAuxiliaryResourceForm;
  resource?: ValueType | null;
  valueTypes?: ValueType[];
  section?: "all" | "constraints" | "preview";
  onUpdate: (field: keyof OntologyAuxiliaryResourceForm, value: string | boolean) => void;
}) {
  const i18n = useI18n();
  const versionPolicy = valueTypeVersionPolicyFromForm(form, resource);
  const normalizedPropertyType = normalizedOntologyPhysicalType(form.propertyType);
  const showConstraints = section === "all" || section === "constraints";
  const showPreview = section === "all" || section === "preview";
  const enumCompatible = ["string", "boolean", "decimal", "double", "float", "integer", "short"].includes(normalizedPropertyType);
  const rangeCompatible = ["string", "decimal", "double", "float", "integer", "short", "date", "timestamp", "array"].includes(normalizedPropertyType);
  const regexCompatible = normalizedPropertyType === "string";
  const ridVisible = regexCompatible || Boolean(form.ridConstraintEnabled);
  const uuidVisible = regexCompatible || Boolean(form.uuidConstraintEnabled);
  const arrayUniqueVisible = normalizedPropertyType === "array" || Boolean(form.arrayUniqueConstraintEnabled);
  const arrayNestedVisible = normalizedPropertyType === "array" || Boolean(form.nestedValueTypeId);
  const structFieldsVisible = normalizedPropertyType === "struct" || Boolean(form.structFieldValueTypes?.trim());
  const nestedValueTypeOptions = valueTypeOptions(valueTypes, form.nestedValueTypeId, resource?.id ?? form.id.trim());
  const recursiveConstraint = ontologyValueTypeFormHasRecursiveConstraint(form);
  const previewValidation = valueTypePreviewValidation(form);
  return (
    <>
      {showConstraints && versionPolicy ? (
        <div className="action-type-wizard-function-note">
          <Icon icon={valueTypeVersionPolicyIcon(versionPolicy)} />
          <span>
            <strong>{i18n.t(valueTypeVersionPolicyTitleKey(versionPolicy))}</strong>
            <small>{i18n.t(valueTypeVersionPolicyDescriptionKey(versionPolicy), {
              count: i18n.number(versionPolicy.consumerCount),
              nextVersion: versionPolicy.nextVersion || i18n.t("ontology.auxEditor.versionUnset"),
              previousVersion: versionPolicy.previousVersion || i18n.t("ontology.auxEditor.versionUnset")
            })}</small>
          </span>
          <Tag minimal intent={valueTypeVersionPolicyIntent(versionPolicy)}>
            {versionPolicy.nextVersion || i18n.t("ontology.auxEditor.versionUnset")}
          </Tag>
        </div>
      ) : null}
      {showConstraints ? (
        <>
        {recursiveConstraint ? (
          <Callout intent="danger" role="alert">
            {i18n.t("ontology.auxEditor.recursiveConstraint")}
          </Callout>
        ) : null}
        <FormGroup label={i18n.t("ontology.auxEditor.version")} labelFor="ontology-aux-version">
          <InputGroup
            fill
            id="ontology-aux-version"
            value={form.version}
            onChange={(event) => onUpdate("version", event.currentTarget.value)}
          />
        </FormGroup>
        <FormGroup label={i18n.t("ontology.auxEditor.constraintSummary")} labelFor="ontology-aux-constraints">
          <InputGroup
            fill
            id="ontology-aux-constraints"
            value={form.constraints}
            onChange={(event) => onUpdate("constraints", event.currentTarget.value)}
          />
        </FormGroup>
        {enumCompatible ? (
          <FormGroup label={i18n.t("ontology.auxEditor.enumValues")} labelFor="ontology-aux-enum-values">
            <InputGroup
              fill
              id="ontology-aux-enum-values"
              value={form.enumValues}
              onChange={(event) => onUpdate("enumValues", event.currentTarget.value)}
            />
          </FormGroup>
        ) : null}
        {rangeCompatible ? (
          <div className="action-type-wizard-input-row">
            <FormGroup label={i18n.t("ontology.auxEditor.rangeMin")} labelFor="ontology-aux-range-min">
              <InputGroup
                fill
                id="ontology-aux-range-min"
                value={form.rangeMin}
                onChange={(event) => onUpdate("rangeMin", event.currentTarget.value)}
              />
            </FormGroup>
            <Icon icon="arrow-right" />
            <FormGroup label={i18n.t("ontology.auxEditor.rangeMax")} labelFor="ontology-aux-range-max">
              <InputGroup
                fill
                id="ontology-aux-range-max"
                value={form.rangeMax}
                onChange={(event) => onUpdate("rangeMax", event.currentTarget.value)}
              />
            </FormGroup>
          </div>
        ) : null}
        {regexCompatible ? (
          <FormGroup label={i18n.t("ontology.auxEditor.regexPattern")} labelFor="ontology-aux-regex-pattern">
            <InputGroup
              fill
              id="ontology-aux-regex-pattern"
              value={form.regexPattern}
              onChange={(event) => onUpdate("regexPattern", event.currentTarget.value)}
            />
          </FormGroup>
        ) : null}
        {ridVisible || uuidVisible || arrayUniqueVisible || arrayNestedVisible || structFieldsVisible ? (
          <section className="ontology-value-type-advanced-constraints" aria-label={i18n.t("ontology.auxEditor.advancedConstraints")}>
            <div className="ontology-value-type-advanced-constraints__heading">
              <strong>{i18n.t("ontology.auxEditor.advancedConstraints")}</strong>
              <small>{i18n.t("ontology.auxEditor.advancedConstraintsDescription")}</small>
            </div>
            {ridVisible ? (
              <Checkbox
                checked={Boolean(form.ridConstraintEnabled)}
                disabled={!regexCompatible}
                onChange={(event) => onUpdate("ridConstraintEnabled", event.currentTarget.checked)}
              >
                {i18n.t("ontology.auxEditor.ridConstraint")}
              </Checkbox>
            ) : null}
            {uuidVisible ? (
              <Checkbox
                checked={Boolean(form.uuidConstraintEnabled)}
                disabled={!regexCompatible}
                onChange={(event) => onUpdate("uuidConstraintEnabled", event.currentTarget.checked)}
              >
                {i18n.t("ontology.auxEditor.uuidConstraint")}
              </Checkbox>
            ) : null}
            {arrayUniqueVisible ? (
              <Checkbox
                checked={Boolean(form.arrayUniqueConstraintEnabled)}
                disabled={normalizedPropertyType !== "array"}
                onChange={(event) => onUpdate("arrayUniqueConstraintEnabled", event.currentTarget.checked)}
              >
                {i18n.t("ontology.auxEditor.arrayUniqueConstraint")}
              </Checkbox>
            ) : null}
            {arrayNestedVisible ? (
              <FormGroup label={i18n.t("ontology.auxEditor.nestedValueType")} labelFor="ontology-aux-nested-value-type">
                <HTMLSelect
                  disabled={normalizedPropertyType !== "array"}
                  fill
                  id="ontology-aux-nested-value-type"
                  options={nestedValueTypeOptions}
                  value={form.nestedValueTypeId ?? ""}
                  onChange={(event) => onUpdate("nestedValueTypeId", event.currentTarget.value)}
                />
              </FormGroup>
            ) : null}
            {structFieldsVisible ? (
              <FormGroup
                label={i18n.t("ontology.auxEditor.structFieldValueTypes")}
                labelFor="ontology-aux-struct-field-value-types"
                helperText={i18n.t("ontology.auxEditor.structFieldValueTypesHelp")}
              >
                <TextArea
                  fill
                  id="ontology-aux-struct-field-value-types"
                  value={form.structFieldValueTypes ?? ""}
                  onChange={(event) => onUpdate("structFieldValueTypes", event.currentTarget.value)}
                />
              </FormGroup>
            ) : null}
          </section>
        ) : null}
        </>
      ) : null}
      {showPreview ? (
        <>
        <FormGroup label={i18n.t("ontology.auxEditor.previewValue")} labelFor="ontology-aux-preview-value">
          <InputGroup
            fill
            id="ontology-aux-preview-value"
            value={form.previewValue}
            onChange={(event) => onUpdate("previewValue", event.currentTarget.value)}
          />
        </FormGroup>
        <FormGroup label={i18n.t("ontology.auxEditor.usedByProperties")} labelFor="ontology-aux-used-by-properties">
          <InputGroup
            fill
            id="ontology-aux-used-by-properties"
            value={form.usedByProperties}
            onChange={(event) => onUpdate("usedByProperties", event.currentTarget.value)}
          />
        </FormGroup>
        {form.previewValue.trim() ? (
          <div
            className={`ontology-value-type-preview-validation ${previewValidation.valid ? "is-valid" : "is-invalid"}`}
            role={previewValidation.valid ? "status" : "alert"}
          >
            <strong>
              {i18n.t(previewValidation.valid
                ? "ontology.auxEditor.previewValid"
                : "ontology.auxEditor.previewInvalid")}
            </strong>
            {!previewValidation.valid ? (
              <ul>
                {previewValidation.issues.map((issue) => (
                  <li key={issue}>{i18n.t(previewIssueKey(issue))}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        </>
      ) : null}
    </>
  );
}

function previewIssueKey(issue: ValueTypePreviewIssue): MessageKey {
  if (issue === "arrayUnique") return "ontology.auxEditor.previewIssueArrayUnique";
  const keys: Record<Exclude<ValueTypePreviewIssue, "arrayUnique">, MessageKey> = {
    enum: "ontology.auxEditor.previewIssueEnum",
    range: "ontology.auxEditor.previewIssueRange",
    regex: "ontology.auxEditor.previewIssueRegex",
    number: "ontology.auxEditor.previewIssueNumber",
    boolean: "ontology.auxEditor.previewIssueBoolean",
    date: "ontology.auxEditor.previewIssueDate",
    array: "ontology.auxEditor.previewIssueArray",
    struct: "ontology.auxEditor.previewIssueStruct"
  };
  return keys[issue];
}

function valueTypeOptions(
  valueTypes: ValueType[],
  currentId: string | undefined,
  currentResourceId?: string
): Array<{ label: string; value: string }> {
  const options = valueTypes
    .filter((valueType) => normalizedOntologyPhysicalType(valueType.baseType) !== "array")
    .filter((valueType) => !currentResourceId || valueType.id !== currentResourceId)
    .map((valueType) => ({
      label: `${typeof valueType.label === "string" ? valueType.label : valueType.apiName || valueType.id} (${valueType.id})`,
      value: valueType.id
    }));
  if (currentId && !options.some((option) => option.value === currentId)) {
    options.push({ label: `${currentId} (current)`, value: currentId });
  }
  options.unshift({ label: "—", value: "" });
  return options;
}

export function isValueTypeResource(
  resource: LinkType | SharedProperty | OntologyGroup | OntologyInterface | ValueType | OntologyCodeRepository
): resource is ValueType {
  return "baseType" in resource && "usedByProperties" in resource;
}

function valueTypeVersionPolicyIcon(policy: ValueTypeVersionPolicy): IconName {
  if (policy.status === "base_type_blocked" || policy.status === "version_required") return "warning-sign";
  if (policy.status === "new_version_ready") return "git-new-branch";
  return "tick-circle";
}

function valueTypeVersionPolicyIntent(policy: ValueTypeVersionPolicy): "danger" | "primary" | "success" | "warning" {
  if (policy.status === "base_type_blocked") return "danger";
  if (policy.status === "version_required") return "warning";
  if (policy.status === "new_version_ready") return "primary";
  return "success";
}

function valueTypeVersionPolicyTitleKey(policy: ValueTypeVersionPolicy): MessageKey {
  if (policy.status === "new") return "ontology.auxEditor.valueTypeVersionNew";
  if (policy.status === "metadata_only") return "ontology.auxEditor.valueTypeVersionMetadataOnly";
  if (policy.status === "new_version_ready") return "ontology.auxEditor.valueTypeVersionReady";
  if (policy.status === "base_type_blocked") return "ontology.auxEditor.valueTypeVersionBaseTypeBlocked";
  return "ontology.auxEditor.valueTypeVersionRequired";
}

function valueTypeVersionPolicyDescriptionKey(policy: ValueTypeVersionPolicy): MessageKey {
  if (policy.status === "new") return "ontology.auxEditor.valueTypeVersionNewDescription";
  if (policy.status === "metadata_only") return "ontology.auxEditor.valueTypeVersionMetadataOnlyDescription";
  if (policy.status === "new_version_ready") return policy.consumerCount
    ? "ontology.auxEditor.valueTypeVersionReadyWithConsumersDescription"
    : "ontology.auxEditor.valueTypeVersionReadyDescription";
  if (policy.status === "base_type_blocked") return "ontology.auxEditor.valueTypeVersionBaseTypeBlockedDescription";
  return "ontology.auxEditor.valueTypeVersionRequiredDescription";
}
