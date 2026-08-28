import {
  Button,
  Card,
  Callout,
  FormGroup,
  HTMLSelect,
  InputGroup,
  Tag
} from "@blueprintjs/core";
import {
  actionParameterOverrideRoot,
  actionSubmissionGroupConditions,
  type ActionParameterOverrideDefinition,
  type ActionParameterConstraintsDefinition,
  type ActionSubmissionConditionDefinition,
  type ActionSubmissionCriteriaNodeDefinition,
  type ActionSubmissionGroupDefinition
} from "#shared/actions";
import { useI18n } from "../../../i18n/context";
import type { ActionParameter } from "../../../shared/types";
import "./ActionTypeParameterOverridesEditor.css";

const OPERATORS: ActionSubmissionConditionDefinition["operator"][] = [
  "is",
  "is_not",
  "includes",
  "includes_any",
  "less_than",
  "less_than_or_equal",
  "greater_than",
  "greater_than_or_equal",
  "matches"
];

export function ActionTypeParameterOverridesEditor({
  disabled,
  eligibleParameters,
  parameterInputMode,
  parameterType,
  overrides,
  onChange
}: {
  disabled: boolean;
  eligibleParameters: ActionParameter[];
  parameterInputMode: ActionParameter["inputMode"];
  parameterType: ActionParameter["type"];
  overrides: ActionParameterOverrideDefinition[];
  onChange: (overrides: ActionParameterOverrideDefinition[]) => void;
}) {
  const i18n = useI18n();

  function addOverride() {
    onChange([...overrides, createExpressionParameterOverride(eligibleParameters)]);
  }

  function replaceOverride(index: number, replacement: ActionParameterOverrideDefinition) {
    onChange(overrides.map((override, overrideIndex) => overrideIndex === index ? replacement : override));
  }

  function patchOverride(index: number, patch: Partial<ActionParameterOverrideDefinition>) {
    replaceOverride(index, { ...overrides[index]!, ...patch });
  }

  function moveOverride(index: number, direction: "up" | "down") {
    onChange(moveParameterOverride(overrides, index, direction));
  }

  return (
    <section className="action-parameter-overrides-editor">
      <header>
        <div>
          <strong>{i18n.t("actionDetail.forms.overrides.title")}</strong>
          <small>{i18n.t("actionDetail.forms.overrides.help")}</small>
        </div>
        <Button
          disabled={disabled}
          icon="add"
          minimal
          small
          text={i18n.t("actionDetail.forms.overrides.add")}
          onClick={addOverride}
        />
      </header>
      {!eligibleParameters.length ? (
        <Callout icon="info-sign">{i18n.t("actionDetail.forms.overrides.noEarlierParameters")}</Callout>
      ) : null}
      {overrides.map((storedOverride, index) => {
        const root = actionParameterOverrideRoot(storedOverride);
        const override = expressionOverride(storedOverride, root);
        const defaultKind = override.defaultValue?.kind ?? "inherit";
        return (
          <Card className="action-parameter-override-block" compact key={override.id}>
            <header>
              <span>
                <Tag intent="primary" minimal>#{i18n.number(index + 1)}</Tag>
                <strong>{i18n.t("actionDetail.forms.overrides.block")}</strong>
                <small>{i18n.t("actionDetail.forms.overrides.firstMatch")}</small>
              </span>
              <span>
                <Button
                  aria-label={i18n.t("actionDetail.forms.overrides.moveUp")}
                  disabled={disabled || index === 0}
                  icon="arrow-up"
                  minimal
                  small
                  onClick={() => moveOverride(index, "up")}
                />
                <Button
                  aria-label={i18n.t("actionDetail.forms.overrides.moveDown")}
                  disabled={disabled || index === overrides.length - 1}
                  icon="arrow-down"
                  minimal
                  small
                  onClick={() => moveOverride(index, "down")}
                />
                <Button
                  aria-label={i18n.t("common.delete")}
                  disabled={disabled}
                  icon="trash"
                  intent="danger"
                  minimal
                  small
                  onClick={() => onChange(overrides.filter((_, overrideIndex) => overrideIndex !== index))}
                />
              </span>
            </header>
            <div className="action-parameter-override-block__section">
              <strong>{i18n.t("actionDetail.forms.overrides.if")}</strong>
              <OverrideGroupEditor
                disabled={disabled}
                eligibleParameters={eligibleParameters}
                group={root}
                root
                onChange={(nextRoot) => replaceOverride(index, expressionOverride(override, nextRoot))}
              />
            </div>
            <div className="action-parameter-override-block__section action-parameter-override-block__then">
              <strong>{i18n.t("actionDetail.forms.overrides.then")}</strong>
              <FormGroup label={i18n.t("actionDetail.forms.required")}>
                <HTMLSelect
                  disabled={disabled}
                  fill
                  value={override.required === undefined ? "inherit" : String(override.required)}
                  onChange={(event) => patchOverride(index, {
                    required: event.currentTarget.value === "inherit"
                      ? undefined
                      : event.currentTarget.value === "true"
                  })}
                >
                  <option value="inherit">{i18n.t("actionDetail.forms.overrides.inherit")}</option>
                  <option value="true">{i18n.t("actionDetail.forms.overrides.required")}</option>
                  <option value="false">{i18n.t("actionDetail.forms.overrides.optional")}</option>
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("actionDetail.forms.display")}>
                <HTMLSelect
                  disabled={disabled}
                  fill
                  value={override.visibility ?? "inherit"}
                  onChange={(event) => patchOverride(index, {
                    visibility: event.currentTarget.value === "inherit"
                      ? undefined
                      : event.currentTarget.value as "visible" | "hidden"
                  })}
                >
                  <option value="inherit">{i18n.t("actionDetail.forms.overrides.inherit")}</option>
                  <option value="visible">{i18n.t("actionDetail.forms.visibility.visible")}</option>
                  <option value="hidden">{i18n.t("actionDetail.forms.visibility.hidden")}</option>
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("actionDetail.forms.inputMode")}>
                <HTMLSelect
                  disabled={disabled}
                  fill
                  value={override.inputMode ?? "inherit"}
                  onChange={(event) => patchOverride(index, {
                    inputMode: event.currentTarget.value === "inherit"
                      ? undefined
                      : event.currentTarget.value as "user_input" | "multiple_choice" | "read_only"
                  })}
                >
                  <option value="inherit">{i18n.t("actionDetail.forms.overrides.inherit")}</option>
                  <option value="user_input">{i18n.t("actionDetail.forms.inputMode.userInput")}</option>
                  <option value="multiple_choice">{i18n.t("actionDetail.forms.inputMode.multipleChoice")}</option>
                  <option value="read_only">{i18n.t("actionDetail.forms.inputMode.readOnly")}</option>
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("actionDetail.forms.defaultValueSource")}>
                <HTMLSelect
                  disabled={disabled}
                  fill
                  value={defaultKind}
                  onChange={(event) => {
                    const kind = event.currentTarget.value;
                    patchOverride(index, {
                      defaultValue: kind === "inherit"
                        ? undefined
                        : kind === "static"
                          ? { kind: "static", value: "" }
                          : kind === "object_property"
                            ? { kind: "object_property", objectParameterId: eligibleParameters[0]?.id ?? "", propertyId: "" }
                            : { kind: kind as "current_user" | "current_time" | "current_object" }
                    });
                  }}
                >
                  <option value="inherit">{i18n.t("actionDetail.forms.overrides.inherit")}</option>
                  <option value="static">{i18n.t("actionDetail.forms.default.static")}</option>
                  <option value="current_user">{i18n.t("actionDetail.forms.default.currentUser")}</option>
                  <option value="current_time">{i18n.t("actionDetail.forms.default.currentTime")}</option>
                  <option value="current_object">{i18n.t("actionDetail.forms.default.currentObject")}</option>
                  <option value="object_property">{i18n.t("actionDetail.forms.default.objectProperty")}</option>
                </HTMLSelect>
              </FormGroup>
              {override.defaultValue?.kind === "static" ? (
                <InputGroup
                  disabled={disabled}
                  placeholder={i18n.t("actionDetail.forms.staticDefault")}
                  value={String(override.defaultValue.value ?? "")}
                  onChange={(event) => patchOverride(index, {
                    defaultValue: { kind: "static", value: parseStaticValue(event.currentTarget.value) }
                  })}
                />
              ) : null}
              {override.defaultValue?.kind === "object_property" ? (
                <div className="action-parameter-override-object-default">
                  <HTMLSelect
                    disabled={disabled}
                    fill
                    value={override.defaultValue.objectParameterId ?? ""}
                    onChange={(event) => patchOverride(index, {
                      defaultValue: {
                        kind: "object_property",
                        objectParameterId: event.currentTarget.value,
                        propertyId: override.defaultValue?.propertyId ?? ""
                      }
                    })}
                  >
                    <option value="">{i18n.t("actionDetail.forms.selectObjectParameter")}</option>
                    {eligibleParameters.filter((parameter) => parameter.type === "object_ref" || parameter.type === "interface_ref")
                      .map((parameter) => <option key={parameter.id} value={parameter.id}>{parameter.label ?? parameter.id}</option>)}
                  </HTMLSelect>
                  <InputGroup
                    disabled={disabled}
                    placeholder={i18n.t("actionDetail.forms.property")}
                    value={override.defaultValue.propertyId ?? ""}
                    onChange={(event) => patchOverride(index, {
                      defaultValue: {
                        kind: "object_property",
                        objectParameterId: override.defaultValue?.objectParameterId ?? "",
                        propertyId: event.currentTarget.value
                      }
                    })}
                  />
                </div>
              ) : null}
              <ConstraintOverridesEditor
                constraints={override.constraints}
                disabled={disabled}
                parameterInputMode={parameterInputMode}
                parameterType={parameterType}
                onChange={(constraints) => patchOverride(index, { constraints })}
              />
            </div>
          </Card>
        );
      })}
    </section>
  );
}

function ConstraintOverridesEditor({
  constraints,
  disabled,
  parameterInputMode,
  parameterType,
  onChange
}: {
  constraints: ActionParameterConstraintsDefinition | undefined;
  disabled: boolean;
  parameterInputMode: ActionParameter["inputMode"];
  parameterType: ActionParameter["type"];
  onChange: (constraints: ActionParameterConstraintsDefinition | undefined) => void;
}) {
  const i18n = useI18n();
  const supportsItemConstraints = parameterType === "array"
    || parameterType === "object_ref"
    || parameterType === "interface_ref"
    || parameterInputMode === "multiple_choice";
  const patch = (field: keyof ActionParameterConstraintsDefinition, value: unknown) => {
    const next = { ...constraints, [field]: value };
    if (value === undefined || value === "" || (Array.isArray(value) && !value.length)) delete next[field];
    onChange(Object.keys(next).length ? next : undefined);
  };
  const numberInput = (field: "min" | "max" | "minLength" | "maxLength" | "minItems" | "maxItems", label: string) => (
    <FormGroup label={label}>
      <InputGroup
        disabled={disabled}
        type="number"
        value={constraints?.[field] === undefined ? "" : String(constraints[field])}
        onChange={(event) => patch(field, optionalNumber(event.currentTarget.value))}
      />
    </FormGroup>
  );
  return (
    <section className="action-parameter-override-constraints">
      <strong>{i18n.t("actionDetail.forms.overrides.constraints")}</strong>
      <small>{i18n.t("actionDetail.forms.overrides.constraintsHelp")}</small>
      <div>
        {parameterType === "number" ? (
          <>{numberInput("min", i18n.t("actionDetail.forms.overrides.minimum"))}{numberInput("max", i18n.t("actionDetail.forms.overrides.maximum"))}</>
        ) : null}
        {parameterType === "string" || parameterType === "enum" ? (
          <>
            {numberInput("minLength", i18n.t("actionDetail.forms.overrides.minimumLength"))}
            {numberInput("maxLength", i18n.t("actionDetail.forms.overrides.maximumLength"))}
            <FormGroup label={i18n.t("actionDetail.forms.overrides.pattern")}>
              <InputGroup
                disabled={disabled}
                value={constraints?.pattern ?? ""}
                onChange={(event) => patch("pattern", event.currentTarget.value)}
              />
            </FormGroup>
            <FormGroup label={i18n.t("actionDetail.forms.overrides.allowedValues")}>
              <InputGroup
                disabled={disabled}
                value={constraints?.allowedValues?.join(", ") ?? ""}
                onChange={(event) => patch("allowedValues", uniqueCommaValues(event.currentTarget.value))}
              />
            </FormGroup>
          </>
        ) : null}
        {supportsItemConstraints ? (
          <>{numberInput("minItems", i18n.t("actionDetail.forms.overrides.minimumItems"))}{numberInput("maxItems", i18n.t("actionDetail.forms.overrides.maximumItems"))}</>
        ) : null}
      </div>
    </section>
  );
}

export function createExpressionParameterOverride(
  eligibleParameters: ActionParameter[],
  id = uniqueId("parameter-override")
): ActionParameterOverrideDefinition {
  const condition = newCondition(eligibleParameters);
  return {
    id,
    version: "expression-v1",
    condition,
    when: {
      id: `${id}-when`,
      kind: "group",
      operator: "all",
      children: [{ kind: "condition", condition, failureMessage: "" }],
      failureMessage: ""
    }
  };
}

export function moveParameterOverride(
  overrides: ActionParameterOverrideDefinition[],
  index: number,
  direction: "up" | "down"
): ActionParameterOverrideDefinition[] {
  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= overrides.length) return overrides;
  const next = [...overrides];
  [next[index], next[targetIndex]] = [next[targetIndex]!, next[index]!];
  return next;
}

function OverrideGroupEditor({
  disabled,
  eligibleParameters,
  group,
  root,
  onChange,
  onRemove
}: {
  disabled: boolean;
  eligibleParameters: ActionParameter[];
  group: ActionSubmissionGroupDefinition;
  root?: boolean;
  onChange: (group: ActionSubmissionGroupDefinition) => void;
  onRemove?: () => void;
}) {
  const i18n = useI18n();
  return (
    <Card className="action-parameter-override-group" compact>
      <header>
        <HTMLSelect
          disabled={disabled}
          value={group.operator}
          onChange={(event) => onChange({
            ...group,
            operator: event.currentTarget.value as ActionSubmissionGroupDefinition["operator"]
          })}
        >
          <option value="all">{i18n.t("actionDetail.forms.overrides.all")}</option>
          <option value="any">{i18n.t("actionDetail.forms.overrides.any")}</option>
          <option value="none">{i18n.t("actionDetail.forms.overrides.none")}</option>
        </HTMLSelect>
        <span>
          <Button
            disabled={disabled}
            icon="add"
            minimal
            small
            text={i18n.t("actionDetail.forms.overrides.condition")}
            onClick={() => {
              const condition = newCondition(eligibleParameters);
              onChange({
                ...group,
                children: [...group.children, { kind: "condition", condition, failureMessage: "" }]
              });
            }}
          />
          <Button
            disabled={disabled}
            icon="folder-new"
            minimal
            small
            text={i18n.t("actionDetail.forms.overrides.group")}
            onClick={() => onChange({
              ...group,
              children: [...group.children, {
                id: uniqueId("condition-group"),
                kind: "group",
                operator: "all",
                children: [],
                failureMessage: ""
              }]
            })}
          />
          {!root ? (
            <Button disabled={disabled} icon="trash" intent="danger" minimal small onClick={onRemove} />
          ) : null}
        </span>
      </header>
      {group.children.map((node, index) => node.kind === "group" ? (
        <OverrideGroupEditor
          disabled={disabled}
          eligibleParameters={eligibleParameters}
          group={node}
          key={node.id}
          onChange={(replacement) => onChange(replaceChild(group, index, replacement))}
          onRemove={() => onChange(removeChild(group, index))}
        />
      ) : (
        <OverrideConditionEditor
          condition={node.condition}
          disabled={disabled}
          eligibleParameters={eligibleParameters}
          key={node.condition.id}
          onChange={(condition) => onChange(replaceChild(group, index, {
            ...node,
            condition
          }))}
          onRemove={() => onChange(removeChild(group, index))}
        />
      ))}
      {!group.children.length ? (
        <Callout icon="warning-sign" intent="warning">{i18n.t("actionDetail.forms.overrides.emptyGroup")}</Callout>
      ) : null}
    </Card>
  );
}

function OverrideConditionEditor({
  condition,
  disabled,
  eligibleParameters,
  onChange,
  onRemove
}: {
  condition: ActionSubmissionConditionDefinition;
  disabled: boolean;
  eligibleParameters: ActionParameter[];
  onChange: (condition: ActionSubmissionConditionDefinition) => void;
  onRemove: () => void;
}) {
  const i18n = useI18n();
  return (
    <div className="action-parameter-override-condition">
      <HTMLSelect
        disabled={disabled}
        value={condition.left.source}
        onChange={(event) => onChange({
          ...condition,
          left: leftOperand(event.currentTarget.value, eligibleParameters)
        })}
      >
        <option value="parameter">{i18n.t("actionDetail.forms.overrides.parameter")}</option>
        <option value="current_user">{i18n.t("actionDetail.forms.overrides.currentUser")}</option>
        <option value="execution_context">{i18n.t("actionDetail.forms.overrides.executionContext")}</option>
      </HTMLSelect>
      {condition.left.source === "parameter" ? (
        <HTMLSelect
          disabled={disabled}
          value={condition.left.parameterId ?? ""}
          onChange={(event) => onChange({
            ...condition,
            left: { source: "parameter", parameterId: event.currentTarget.value }
          })}
        >
          <option value="">{i18n.t("actionDetail.forms.overrides.selectEarlierParameter")}</option>
          {eligibleParameters.map((parameter) => (
            <option key={parameter.id} value={parameter.id}>{parameter.label ?? parameter.id}</option>
          ))}
        </HTMLSelect>
      ) : null}
      {condition.left.source === "current_user" ? (
        <HTMLSelect
          disabled={disabled}
          value={condition.left.userAttribute ?? "id"}
          onChange={(event) => onChange({
            ...condition,
            left: { source: "current_user", userAttribute: event.currentTarget.value }
          })}
        >
          <option value="id">{i18n.t("actionDetail.forms.overrides.userId")}</option>
          <option value="group_ids">{i18n.t("actionDetail.forms.overrides.groupIds")}</option>
          <option value="organization">{i18n.t("actionDetail.forms.overrides.organization")}</option>
        </HTMLSelect>
      ) : null}
      {condition.left.source === "execution_context" ? (
        <HTMLSelect disabled value="ontology_scenario">
          <option value="ontology_scenario">{i18n.t("actionDetail.forms.overrides.ontologyScenario")}</option>
        </HTMLSelect>
      ) : null}
      <HTMLSelect
        disabled={disabled}
        value={condition.operator}
        onChange={(event) => onChange({
          ...condition,
          operator: event.currentTarget.value as ActionSubmissionConditionDefinition["operator"]
        })}
      >
        {OPERATORS.map((operator) => <option key={operator} value={operator}>{operator.replaceAll("_", " ")}</option>)}
      </HTMLSelect>
      <HTMLSelect
        disabled={disabled}
        value={condition.right.source === "parameter" ? "parameter" : "static"}
        onChange={(event) => onChange({
          ...condition,
          right: event.currentTarget.value === "parameter"
            ? { source: "parameter", parameterId: eligibleParameters[0]?.id ?? "" }
            : { source: "static", value: "" }
        })}
      >
        <option value="static">{i18n.t("actionDetail.forms.overrides.staticValue")}</option>
        <option value="parameter">{i18n.t("actionDetail.forms.overrides.parameter")}</option>
      </HTMLSelect>
      {condition.right.source === "parameter" ? (
        <HTMLSelect
          disabled={disabled}
          value={condition.right.parameterId ?? ""}
          onChange={(event) => onChange({
            ...condition,
            right: { source: "parameter", parameterId: event.currentTarget.value }
          })}
        >
          <option value="">{i18n.t("actionDetail.forms.overrides.selectEarlierParameter")}</option>
          {eligibleParameters.map((parameter) => (
            <option key={parameter.id} value={parameter.id}>{parameter.label ?? parameter.id}</option>
          ))}
        </HTMLSelect>
      ) : (
        <InputGroup
          disabled={disabled}
          placeholder={i18n.t("actionDetail.forms.overrides.staticValue")}
          value={String(condition.right.value ?? "")}
          onChange={(event) => onChange({
            ...condition,
            right: { source: "static", value: parseStaticValue(event.currentTarget.value) }
          })}
        />
      )}
      <Button disabled={disabled} icon="trash" intent="danger" minimal small onClick={onRemove} />
    </div>
  );
}

function expressionOverride(
  override: ActionParameterOverrideDefinition,
  root: ActionSubmissionGroupDefinition
): ActionParameterOverrideDefinition {
  return {
    ...override,
    version: "expression-v1",
    when: root,
    condition: actionSubmissionGroupConditions(root)[0] ?? override.condition
  };
}

function newCondition(parameters: ActionParameter[]): ActionSubmissionConditionDefinition {
  return {
    id: uniqueId("condition"),
    left: parameters[0]
      ? { source: "parameter", parameterId: parameters[0].id }
      : { source: "current_user", userAttribute: "id" },
    operator: "is",
    right: { source: "static", value: "" }
  };
}

function leftOperand(source: string, parameters: ActionParameter[]): ActionSubmissionConditionDefinition["left"] {
  if (source === "current_user") return { source: "current_user", userAttribute: "id" };
  if (source === "execution_context") return { source: "execution_context", executionContextAttribute: "ontology_scenario" };
  return { source: "parameter", parameterId: parameters[0]?.id ?? "" };
}

function replaceChild(
  group: ActionSubmissionGroupDefinition,
  index: number,
  replacement: ActionSubmissionCriteriaNodeDefinition
): ActionSubmissionGroupDefinition {
  return {
    ...group,
    children: group.children.map((node, nodeIndex) => nodeIndex === index ? replacement : node)
  };
}

function removeChild(group: ActionSubmissionGroupDefinition, index: number): ActionSubmissionGroupDefinition {
  return { ...group, children: group.children.filter((_, nodeIndex) => nodeIndex !== index) };
}

function parseStaticValue(value: string): unknown {
  const normalized = value.trim();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  if (normalized && Number.isFinite(Number(normalized))) return Number(normalized);
  return value;
}

function optionalNumber(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function uniqueCommaValues(value: string): string[] {
  return [...new Set(value.split(",").map((entry) => entry.trim()).filter(Boolean))];
}

function uniqueId(prefix: string): string {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
}
