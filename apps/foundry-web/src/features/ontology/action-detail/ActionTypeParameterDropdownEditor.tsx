import { Button, Callout, FormGroup, HTMLSelect, InputGroup } from "@blueprintjs/core";
import type {
  ActionParameterDropdownDefinition,
  ActionSubmissionValueDefinition
} from "#shared/actions";
import { useI18n } from "../../../i18n/context";
import type { ActionParameter, ObjectType } from "../../../shared/types";

type EditableFilter = NonNullable<ActionParameterDropdownDefinition["filters"]>[number];

export function ActionTypeParameterDropdownEditor({
  dropdown,
  objectTypeId,
  objectTypes,
  parameterId,
  parameters,
  parameterType,
  disabled,
  onChange,
  onObjectTypeChange
}: {
  dropdown: ActionParameterDropdownDefinition | undefined;
  objectTypeId: string;
  objectTypes: ObjectType[];
  parameterId: string | undefined;
  parameters: ActionParameter[];
  parameterType: string;
  disabled?: boolean;
  onChange: (dropdown: ActionParameterDropdownDefinition | undefined) => void;
  onObjectTypeChange: (objectTypeId: string) => void;
}) {
  const i18n = useI18n();
  const sourceObjectTypeId = dropdown?.objectTypeId ?? objectTypeId;
  const sourceObjectType = objectTypes.find((candidate) => candidate.id === sourceObjectTypeId);
  const sourceProperties = sourceObjectType?.properties ?? [];
  const objectReference = parameterType === "object_ref" || parameterType === "interface_ref";
  const availableParameters = parameters.filter((parameter) => parameter.id !== parameterId);

  function enableDropdown() {
    const nextObjectTypeId = sourceObjectTypeId || objectTypes[0]?.id || "";
    if (!nextObjectTypeId) return;
    if (objectReference) onObjectTypeChange(nextObjectTypeId);
    onChange({
      source: "object_set",
      objectTypeId: nextObjectTypeId,
      ...(!objectReference && sourceObjectType?.properties[0]?.id
        ? { valuePropertyId: sourceObjectType.properties[0].id }
        : {})
    });
  }

  function updateSourceObjectType(nextObjectTypeId: string) {
    const nextType = objectTypes.find((candidate) => candidate.id === nextObjectTypeId);
    if (objectReference) onObjectTypeChange(nextObjectTypeId);
    onChange({
      source: "object_set",
      objectTypeId: nextObjectTypeId,
      ...(!objectReference && nextType?.properties[0]?.id
        ? { valuePropertyId: nextType.properties[0].id }
        : {}),
      filters: []
    });
  }

  function updateFilter(index: number, filter: EditableFilter) {
    const filters = [...(dropdown?.filters ?? [])];
    filters[index] = filter;
    onChange(dropdown ? { ...dropdown, filters } : undefined);
  }

  function addFilter() {
    const propertyId = sourceObjectType?.properties[0]?.id;
    if (!dropdown || !propertyId) return;
    const filters = dropdown.filters ?? [];
    onChange({
      ...dropdown,
      filters: [...filters, {
        id: uniqueFilterId(filters, `${propertyId}_filter`),
        propertyId,
        values: [{ source: "static", value: "" }]
      }]
    });
  }

  return (
    <section className="action-type-parameter-dropdown-editor">
      <div className="action-type-parameter-dropdown-editor__heading">
        <div>
          <strong>{i18n.t("actionDetail.forms.dropdown.title")}</strong>
          <small>{i18n.t("actionDetail.forms.dropdown.description")}</small>
        </div>
        {dropdown ? (
          <Button disabled={disabled} icon="disable" minimal small text={i18n.t("actionDetail.forms.dropdown.useStatic")} onClick={() => onChange(undefined)} />
        ) : (
          <Button
            disabled={disabled || !objectTypes.length}
            icon="filter-list"
            minimal
            small
            text={i18n.t("actionDetail.forms.dropdown.fromObjectSet")}
            onClick={enableDropdown}
          />
        )}
      </div>
      {dropdown ? (
        <>
          <Callout icon="shield" intent="primary">
            {i18n.t("actionDetail.forms.dropdown.permissionHelp")}
          </Callout>
          <FormGroup label={i18n.t("actionDetail.forms.dropdown.startingObjectType")} labelFor="action-parameter-dropdown-object-type">
            <HTMLSelect
              disabled={disabled}
              fill
              id="action-parameter-dropdown-object-type"
              value={dropdown.objectTypeId}
              onChange={(event) => updateSourceObjectType(event.currentTarget.value)}
            >
              {objectTypes.map((objectType) => (
                <option key={objectType.id} value={objectType.id}>{objectType.name ?? objectType.id}</option>
              ))}
              {dropdown.objectTypeId && !objectTypes.some((objectType) => objectType.id === dropdown.objectTypeId) ? (
                <option value={dropdown.objectTypeId}>
                  {dropdown.objectTypeId} ({i18n.status("unknown")})
                </option>
              ) : null}
            </HTMLSelect>
          </FormGroup>
          {!objectReference ? (
            <FormGroup label={i18n.t("actionDetail.forms.dropdown.valueProperty")} labelFor="action-parameter-dropdown-value-property">
              <HTMLSelect
                disabled={disabled}
                fill
                id="action-parameter-dropdown-value-property"
                value={dropdown.valuePropertyId ?? ""}
                onChange={(event) => onChange({ ...dropdown, valuePropertyId: event.currentTarget.value })}
              >
                <option value="">{i18n.t("actionDetail.forms.selectProperty")}</option>
                {sourceProperties.map((property) => (
                  <option key={property.id} value={property.id}>{property.name ?? property.id}</option>
                ))}
                {dropdown.valuePropertyId && !sourceProperties.some((property) => property.id === dropdown.valuePropertyId) ? (
                  <option value={dropdown.valuePropertyId}>
                    {dropdown.valuePropertyId} ({i18n.status("unknown")})
                  </option>
                ) : null}
              </HTMLSelect>
            </FormGroup>
          ) : null}
          <div className="action-type-parameter-dropdown-editor__filters">
            {(dropdown.filters ?? []).map((filter, index) => (
              <DropdownFilterRow
                availableParameters={availableParameters}
                filter={filter}
                key={filter.id}
                objectTypes={objectTypes}
                properties={sourceProperties}
                disabled={disabled}
                onChange={(next) => updateFilter(index, next)}
                onRemove={() => onChange({
                  ...dropdown,
                  filters: (dropdown.filters ?? []).filter((_, candidateIndex) => candidateIndex !== index)
                })}
              />
            ))}
            <Button
              disabled={disabled || !sourceObjectType?.properties.length}
              icon="add"
              minimal
              small
              text={i18n.t("actionDetail.forms.dropdown.addFilter")}
              onClick={addFilter}
            />
          </div>
        </>
      ) : null}
    </section>
  );
}

function DropdownFilterRow({
  availableParameters,
  filter,
  objectTypes,
  properties,
  disabled,
  onChange,
  onRemove
}: {
  availableParameters: ActionParameter[];
  filter: EditableFilter;
  objectTypes: ObjectType[];
  properties: ObjectType["properties"];
  disabled?: boolean;
  onChange: (filter: EditableFilter) => void;
  onRemove: () => void;
}) {
  const i18n = useI18n();
  const value = filter.values[0] ?? { source: "static", value: "" };
  const mode = value.source === "parameter" && value.propertyId
    ? "parameter_property"
    : value.source;
  const sourceParameter = availableParameters.find((parameter) => parameter.id === value.parameterId);
  const sourceObjectType = objectTypes.find((objectType) => objectType.id === sourceParameter?.objectType);
  const sourceProperties = sourceObjectType?.properties ?? [];
  const parameterOptions = availableParameters.filter((parameter) => mode !== "parameter_property"
    || parameter.type === "object_ref"
    || parameter.type === "interface_ref");

  function updateValue(next: ActionSubmissionValueDefinition) {
    onChange({ ...filter, values: [next] });
  }

  return (
    <div className="action-type-parameter-dropdown-filter">
      <HTMLSelect
        disabled={disabled}
        aria-label={i18n.t("actionDetail.forms.dropdown.filterProperty")}
        value={filter.propertyId}
        onChange={(event) => onChange({ ...filter, propertyId: event.currentTarget.value })}
      >
        {properties.map((property) => (
          <option key={property.id} value={property.id}>{property.name ?? property.id}</option>
        ))}
        {filter.propertyId && !properties.some((property) => property.id === filter.propertyId) ? (
          <option value={filter.propertyId}>
            {filter.propertyId} ({i18n.status("unknown")})
          </option>
        ) : null}
      </HTMLSelect>
      <HTMLSelect
        disabled={disabled}
        aria-label={i18n.t("actionDetail.forms.dropdown.filterValueSource")}
        value={mode}
        onChange={(event) => {
          const nextMode = event.currentTarget.value;
          if (nextMode === "static") updateValue({ source: "static", value: "" });
          else if (nextMode === "current_user") updateValue({ source: "current_user", userAttribute: "id" });
          else updateValue({
            source: "parameter",
            parameterId: availableParameters[0]?.id,
            ...(nextMode === "parameter_property" ? { propertyId: "" } : {})
          });
        }}
      >
        <option value="static">{i18n.t("actionDetail.forms.dropdown.source.static")}</option>
        <option value="parameter">{i18n.t("actionDetail.forms.dropdown.source.parameter")}</option>
        <option value="parameter_property">{i18n.t("actionDetail.forms.dropdown.source.parameterProperty")}</option>
        <option value="current_user">{i18n.t("actionDetail.forms.dropdown.source.currentUser")}</option>
      </HTMLSelect>
      {mode === "static" ? (
        <InputGroup
          disabled={disabled}
          aria-label={i18n.t("actionDetail.forms.dropdown.staticValues")}
          placeholder={i18n.t("actionDetail.forms.commaSeparatedValues")}
          value={Array.isArray(value.value) ? value.value.join(", ") : String(value.value ?? "")}
          onChange={(event) => updateValue({
            source: "static",
            value: event.currentTarget.value.split(",").map((entry) => entry.trim()).filter(Boolean)
          })}
        />
      ) : mode === "current_user" ? (
        <HTMLSelect
          disabled={disabled}
          aria-label={i18n.t("actionDetail.forms.dropdown.currentUserAttribute")}
          value={value.userAttribute ?? "id"}
          onChange={(event) => updateValue({
            source: "current_user",
            userAttribute: event.currentTarget.value as "id" | "group_ids" | "organization"
          })}
        >
          <option value="id">{i18n.t("actionDetail.submission.userId")}</option>
          <option value="group_ids">{i18n.t("actionDetail.submission.groupIds")}</option>
          <option value="organization">{i18n.t("actionDetail.submission.organization")}</option>
        </HTMLSelect>
      ) : (
        <>
          <HTMLSelect
            disabled={disabled}
            aria-label={i18n.t("actionDetail.forms.dropdown.sourceParameter")}
            value={value.parameterId ?? ""}
            onChange={(event) => updateValue({
              source: "parameter",
              parameterId: event.currentTarget.value,
              ...(mode === "parameter_property" ? { propertyId: "" } : {})
            })}
          >
            <option value="">{i18n.t("actionDetail.forms.dropdown.selectParameter")}</option>
            {parameterOptions.map((parameter) => (
                <option key={parameter.id} value={parameter.id}>{parameter.label ?? parameter.id}</option>
              ))}
            {value.parameterId && !parameterOptions.some((parameter) => parameter.id === value.parameterId) ? (
              <option value={value.parameterId}>
                {value.parameterId} ({i18n.status("unknown")})
              </option>
            ) : null}
          </HTMLSelect>
          {mode === "parameter_property" ? (
            <HTMLSelect
              disabled={disabled}
              aria-label={i18n.t("actionDetail.forms.dropdown.sourceObjectProperty")}
              value={value.propertyId ?? ""}
              onChange={(event) => updateValue({
                source: "parameter",
                parameterId: value.parameterId,
                propertyId: event.currentTarget.value
              })}
            >
              <option value="">{i18n.t("actionDetail.forms.selectProperty")}</option>
              {sourceProperties.map((property) => (
                <option key={property.id} value={property.id}>{property.name ?? property.id}</option>
              ))}
              {value.propertyId && !sourceProperties.some((property) => property.id === value.propertyId) ? (
                <option value={value.propertyId}>
                  {value.propertyId} ({i18n.status("unknown")})
                </option>
              ) : null}
            </HTMLSelect>
          ) : null}
        </>
      )}
      <Button disabled={disabled} aria-label={i18n.t("actionDetail.forms.dropdown.removeFilter")} icon="trash" minimal small onClick={onRemove} />
    </div>
  );
}

function uniqueFilterId(filters: EditableFilter[], seed: string): string {
  if (!filters.some((filter) => filter.id === seed)) return seed;
  let suffix = 2;
  while (filters.some((filter) => filter.id === `${seed}_${suffix}`)) suffix += 1;
  return `${seed}_${suffix}`;
}
