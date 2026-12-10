import {
  Button,
  ButtonGroup,
  Callout,
  Classes,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  ActionSubmissionConditionDefinition,
  ActionSubmissionConditionNodeDefinition,
  ActionSubmissionConditionOperator,
  ActionSubmissionCriteriaNodeDefinition,
  ActionSubmissionGroupDefinition,
  ActionSubmissionValueDefinition
} from "#shared/actions";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import { useI18n } from "../../../i18n/context";
import type { ActionType, ObjectType } from "../../../shared/types";
import { actionTypeSubmissionCriteriaRevisionPayload } from "./ActionTypeRevisionModel";
import {
  actionSubmissionExpression,
  actionSubmissionExpressionDefinition,
  actionSubmissionNodeCount,
  actionSubmissionPropertyOptions,
  actionSubmissionStaticValue,
  appendActionSubmissionNode,
  removeActionSubmissionNode,
  uniqueActionSubmissionNodeId,
  updateActionSubmissionNode
} from "./ActionTypeSubmissionCriteriaModel";

const ALL_OPERATORS: ActionSubmissionConditionOperator[] = [
  "is", "is_not", "includes", "includes_any", "less_than", "less_than_or_equal",
  "greater_than", "greater_than_or_equal", "matches"
];

type ConditionSource = "parameter" | "current_user" | "execution_context";
type ComparisonSource = "static" | "parameter";

interface ConditionDraft {
  source: ConditionSource;
  parameterId: string;
  propertyId: string;
  userAttribute: "id" | "group_ids" | "organization";
  operator: ActionSubmissionConditionOperator;
  comparisonSource: ComparisonSource;
  comparisonParameterId: string;
  staticValue: string;
  failureMessage: string;
}

export function ActionTypeSubmissionCriteriaEditor({
  actionType,
  canEdit = true,
  objectTypes,
  onCreateActionTypeDraft
}: {
  actionType: ActionType;
  canEdit?: boolean;
  objectTypes: ObjectType[];
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const i18n = useI18n();
  const [root, setRoot] = useState(() => actionSubmissionExpression(actionType));
  const [dialogOpen, setDialogOpen] = useState(false);
  const [targetGroupId, setTargetGroupId] = useState("root");
  const [editingConditionId, setEditingConditionId] = useState<string>();
  const [draft, setDraft] = useState<ConditionDraft>(() => emptyDraft(actionType));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setRoot(actionSubmissionExpression(actionType));
  }, [actionType.id, actionType.version, actionType.draftId]);

  const propertyOptions = useMemo(
    () => actionSubmissionPropertyOptions(actionType, objectTypes, draft.parameterId),
    [actionType, objectTypes, draft.parameterId]
  );
  const selectedProperty = propertyOptions.find((property) => property.id === draft.propertyId);
  const operators = conditionOperators(draft.source, draft.userAttribute);

  useEffect(() => {
    if (!operators.includes(draft.operator)) {
      setDraft((current) => ({ ...current, operator: operators[0] ?? "is" }));
    }
  }, [draft.operator, operators]);

  function openNewCondition(groupId: string) {
    setTargetGroupId(groupId);
    setEditingConditionId(undefined);
    setDraft(emptyDraft(actionType));
    setDialogOpen(true);
  }

  function openCondition(node: ActionSubmissionConditionNodeDefinition) {
    const condition = node.condition;
    setEditingConditionId(condition.id);
    setDraft(conditionDraft(condition, node.failureMessage, actionType));
    setDialogOpen(true);
  }

  function addGroup(groupId: string) {
    const id = uniqueActionSubmissionNodeId(root, "group");
    setRoot((current) => appendActionSubmissionNode(current, groupId, {
      id,
      kind: "group",
      operator: "all",
      children: [],
      failureMessage: ""
    }));
  }

  function applyCondition() {
    const id = editingConditionId ?? uniqueActionSubmissionNodeId(root, "condition");
    const node: ActionSubmissionConditionNodeDefinition = {
      kind: "condition",
      condition: {
        id,
        left: leftValue(draft),
        operator: draft.operator,
        right: rightValue(draft, selectedProperty)
      },
      failureMessage: draft.failureMessage.trim()
    };
    setRoot((current) => editingConditionId
      ? updateActionSubmissionNode(current, editingConditionId, () => node)
      : appendActionSubmissionNode(current, targetGroupId, node));
    setDialogOpen(false);
  }

  async function saveCriteria() {
    setSaving(true);
    setError(null);
    try {
      const criteria = actionSubmissionExpressionDefinition(root, actionType.submissionCriteria);
      await onCreateActionTypeDraft(actionTypeSubmissionCriteriaRevisionPayload(actionType, criteria));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  }

  const issues = expressionIssues(root);

  return (
    <>
      <section className="datasource-config-card action-type-builder-list action-type-submission-criteria">
        <header>
          <span>
            <Icon icon="endorsed" />
            <strong>{i18n.t("actionDetail.submission.title")}</strong>
            <Tag minimal>{actionSubmissionNodeCount(root)}</Tag>
            <Tag intent="primary" minimal>expression-v1</Tag>
          </span>
        </header>
        <Callout icon="lock" intent="primary">
          {i18n.t("actionDetail.submission.serverEvaluation")}
        </Callout>
        <p className="action-submission-tree__help">{i18n.t("actionDetail.submission.expressionHelp")}</p>
        <div className="action-type-builder-inspector__body action-submission-tree">
          <GroupEditor
            disabled={saving || !canEdit}
            group={root}
            isRoot
            onAddCondition={openNewCondition}
            onAddGroup={addGroup}
            onEditCondition={openCondition}
            onRemove={(nodeId) => setRoot((current) => removeActionSubmissionNode(current, nodeId))}
            onUpdateGroup={(groupId, update) => setRoot((current) => updateGroup(current, groupId, update))}
          />
          {issues.map((issue) => <Callout icon="warning-sign" intent="warning" key={issue}>{issue}</Callout>)}
          {error ? <Callout intent="danger">{error}</Callout> : null}
          <Button
            disabled={saving || !canEdit || issues.length > 0}
            intent="primary"
            loading={saving}
            text={i18n.t("actionDetail.metadata.createDraft")}
            onClick={() => void saveCriteria()}
          />
        </div>
      </section>

      <LocalizedDialog
        isOpen={canEdit && dialogOpen}
        title={editingConditionId
          ? i18n.t("actionDetail.submission.editCondition")
          : i18n.t("actionDetail.submission.addCondition")}
        onClose={() => !saving && setDialogOpen(false)}
      >
        <fieldset disabled={saving} style={{ border: 0, margin: 0, minInlineSize: 0, padding: 0 }}>
          <div className={Classes.DIALOG_BODY}>
            <FormGroup label={i18n.t("actionDetail.submission.template")} labelFor="submission-condition-source">
              <HTMLSelect
                fill
                id="submission-condition-source"
                value={draft.source}
                onChange={(event) => setDraft((current) => ({
                  ...current,
                  source: event.currentTarget.value as ConditionSource,
                  propertyId: ""
                }))}
              >
                <option value="parameter">{i18n.t("actionDetail.submission.basedOnParameter")}</option>
                <option value="current_user">{i18n.t("actionDetail.submission.basedOnCurrentUser")}</option>
                <option value="execution_context">{i18n.t("actionDetail.submission.basedOnExecutionContext")}</option>
              </HTMLSelect>
            </FormGroup>
            {draft.source === "parameter" ? (
              <ParameterOperand
                actionType={actionType}
                draft={draft}
                propertyOptions={propertyOptions}
                setDraft={setDraft}
              />
            ) : draft.source === "current_user" ? (
              <FormGroup label={i18n.t("actionDetail.submission.userAttribute")} labelFor="submission-condition-user-attribute">
                <HTMLSelect
                  fill
                  id="submission-condition-user-attribute"
                  value={draft.userAttribute}
                  onChange={(event) => setDraft((current) => ({
                    ...current,
                    userAttribute: event.currentTarget.value as ConditionDraft["userAttribute"]
                  }))}
                >
                  <option value="id">{i18n.t("actionDetail.submission.userId")}</option>
                  <option value="group_ids">{i18n.t("actionDetail.submission.groupIds")}</option>
                  <option value="organization">{i18n.t("actionDetail.submission.organization")}</option>
                </HTMLSelect>
              </FormGroup>
            ) : (
              <Callout icon="timeline-events">{i18n.t("actionDetail.submission.ontologyScenario")}</Callout>
            )}
            <FormGroup label={i18n.t("actionDetail.submission.operator")} labelFor="submission-condition-operator">
              <HTMLSelect
                fill
                id="submission-condition-operator"
                value={draft.operator}
                onChange={(event) => setDraft((current) => ({
                  ...current,
                  operator: event.currentTarget.value as ActionSubmissionConditionOperator
                }))}
              >
                {operators.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </HTMLSelect>
            </FormGroup>
            <FormGroup label={i18n.t("actionDetail.submission.comparisonSource")} labelFor="submission-condition-comparison-source">
              <HTMLSelect
                fill
                id="submission-condition-comparison-source"
                value={draft.comparisonSource}
                onChange={(event) => setDraft((current) => ({
                  ...current,
                  comparisonSource: event.currentTarget.value as ComparisonSource
                }))}
              >
                <option value="static">{i18n.t("actionDetail.submission.staticValue")}</option>
                <option value="parameter">{i18n.t("actionDetail.submission.parameterValue")}</option>
              </HTMLSelect>
            </FormGroup>
            {draft.comparisonSource === "parameter" ? (
              <FormGroup label={i18n.t("actionDetail.parameters")} labelFor="submission-condition-comparison-parameter">
                <HTMLSelect
                  fill
                  id="submission-condition-comparison-parameter"
                  value={draft.comparisonParameterId}
                  onChange={(event) => setDraft((current) => ({
                    ...current,
                    comparisonParameterId: event.currentTarget.value
                  }))}
                >
                  {(actionType.parameters ?? []).map((parameter) => (
                    <option key={parameter.id} value={parameter.id}>{parameter.label ?? parameter.id}</option>
                  ))}
                </HTMLSelect>
              </FormGroup>
            ) : (
              <FormGroup label={i18n.t("actionDetail.submission.comparisonValue")} labelFor="submission-condition-static-value">
                <InputGroup
                  id="submission-condition-static-value"
                  value={draft.staticValue}
                  onChange={(event) => setDraft((current) => ({ ...current, staticValue: event.currentTarget.value }))}
                />
              </FormGroup>
            )}
            <FormGroup label={i18n.t("actionDetail.submission.failureMessage")} labelFor="submission-condition-failure-message">
              <TextArea
                fill
                id="submission-condition-failure-message"
                rows={2}
                value={draft.failureMessage}
                onChange={(event) => setDraft((current) => ({ ...current, failureMessage: event.currentTarget.value }))}
              />
            </FormGroup>
          </div>
          <div className={Classes.DIALOG_FOOTER}>
            <div className={Classes.DIALOG_FOOTER_ACTIONS}>
              <Button text={i18n.t("common.cancel")} onClick={() => setDialogOpen(false)} />
              <Button
                disabled={!conditionDraftComplete(draft)}
                intent="primary"
                text={editingConditionId
                  ? i18n.t("actionDetail.submission.updateCondition")
                  : i18n.t("actionDetail.submission.addCondition")}
                onClick={applyCondition}
              />
            </div>
          </div>
        </fieldset>
      </LocalizedDialog>
    </>
  );
}

function GroupEditor({
  disabled,
  group,
  isRoot = false,
  onAddCondition,
  onAddGroup,
  onEditCondition,
  onRemove,
  onUpdateGroup
}: {
  disabled: boolean;
  group: ActionSubmissionGroupDefinition;
  isRoot?: boolean;
  onAddCondition: (groupId: string) => void;
  onAddGroup: (groupId: string) => void;
  onEditCondition: (node: ActionSubmissionConditionNodeDefinition) => void;
  onRemove: (nodeId: string) => void;
  onUpdateGroup: (groupId: string, update: Partial<ActionSubmissionGroupDefinition>) => void;
}) {
  const i18n = useI18n();
  return (
    <section className={`action-submission-group${isRoot ? " is-root" : ""}`}>
      <header className="action-submission-group__header">
        <span>
          <Icon icon={isRoot ? "diagram-tree" : "folder-close"} />
          <strong>{isRoot ? i18n.t("actionDetail.submission.title") : group.id}</strong>
        </span>
        <div className="action-submission-tree__header-actions">
          <HTMLSelect
            disabled={disabled}
            minimal
            value={group.operator}
            onChange={(event) => onUpdateGroup(group.id, {
              operator: event.currentTarget.value as ActionSubmissionGroupDefinition["operator"]
            })}
          >
            <option value="all">{i18n.t("actionDetail.submission.operator.all")}</option>
            <option value="any">{i18n.t("actionDetail.submission.operator.any")}</option>
            <option value="none">{i18n.t("actionDetail.submission.operator.none")}</option>
          </HTMLSelect>
          <ButtonGroup minimal>
            <Button disabled={disabled} icon="add" small text={i18n.t("actionDetail.submission.addCondition")} onClick={() => onAddCondition(group.id)} />
            <Button disabled={disabled} icon="folder-new" small text={i18n.t("actionDetail.submission.addGroup")} onClick={() => onAddGroup(group.id)} />
            {!isRoot ? <Button disabled={disabled} icon="trash" intent="danger" small onClick={() => onRemove(group.id)} /> : null}
          </ButtonGroup>
        </div>
      </header>
      {!isRoot ? (
        <InputGroup
          disabled={disabled}
          fill
          placeholder={i18n.t("actionDetail.submission.groupFailureMessage")}
          value={group.failureMessage}
          onChange={(event) => onUpdateGroup(group.id, { failureMessage: event.currentTarget.value })}
        />
      ) : null}
      <div className="action-submission-group__children">
        {!group.children.length ? <Callout icon="info-sign">{i18n.t("actionDetail.submission.emptyGroup")}</Callout> : null}
        {group.children.map((node) => node.kind === "group" ? (
          <GroupEditor
            disabled={disabled}
            group={node}
            key={node.id}
            onAddCondition={onAddCondition}
            onAddGroup={onAddGroup}
            onEditCondition={onEditCondition}
            onRemove={onRemove}
            onUpdateGroup={onUpdateGroup}
          />
        ) : (
          <div className="action-submission-condition" key={node.condition.id}>
            <Icon icon={conditionIcon(node.condition.left)} />
            <span>
              <strong>{conditionLabel(node.condition)}</strong>
              <small>{node.failureMessage || i18n.t("actionDetail.submission.failureMessage")}</small>
            </span>
            <Button disabled={disabled} icon="edit" minimal small onClick={() => onEditCondition(node)} />
            <Button disabled={disabled} icon="trash" intent="danger" minimal small onClick={() => onRemove(node.condition.id)} />
          </div>
        ))}
      </div>
    </section>
  );
}

function ParameterOperand({ actionType, draft, propertyOptions, setDraft }: {
  actionType: ActionType;
  draft: ConditionDraft;
  propertyOptions: ReturnType<typeof actionSubmissionPropertyOptions>;
  setDraft: React.Dispatch<React.SetStateAction<ConditionDraft>>;
}) {
  const i18n = useI18n();
  return (
    <>
      <FormGroup label={i18n.t("actionDetail.parameters")} labelFor="submission-condition-parameter">
        <HTMLSelect
          fill
          id="submission-condition-parameter"
          value={draft.parameterId}
          onChange={(event) => setDraft((current) => ({ ...current, parameterId: event.currentTarget.value, propertyId: "" }))}
        >
          {(actionType.parameters ?? []).map((parameter) => (
            <option key={parameter.id} value={parameter.id}>{parameter.label ?? parameter.id}</option>
          ))}
        </HTMLSelect>
      </FormGroup>
      <FormGroup
        helperText={propertyOptions.length
          ? i18n.t("actionDetail.submission.objectPropertyHelp")
          : i18n.t("actionDetail.submission.noObjectProperties")}
        label={i18n.t("actionDetail.submission.objectProperty")}
        labelFor="submission-condition-property"
      >
        <HTMLSelect
          disabled={!propertyOptions.length}
          fill
          id="submission-condition-property"
          value={draft.propertyId}
          onChange={(event) => setDraft((current) => ({ ...current, propertyId: event.currentTarget.value }))}
        >
          <option value="">{i18n.t("common.notAvailable")}</option>
          {propertyOptions.map((property) => (
            <option key={`${property.objectTypeId}:${property.id}`} value={property.id}>
              {property.objectTypeId} / {property.label}
            </option>
          ))}
        </HTMLSelect>
      </FormGroup>
    </>
  );
}

function emptyDraft(actionType: ActionType): ConditionDraft {
  const parameterId = actionType.parameters?.[0]?.id ?? "";
  return {
    source: "parameter",
    parameterId,
    propertyId: "",
    userAttribute: "id",
    operator: "is",
    comparisonSource: "static",
    comparisonParameterId: parameterId,
    staticValue: "",
    failureMessage: ""
  };
}

function conditionDraft(
  condition: ActionSubmissionConditionDefinition,
  failureMessage: string,
  actionType: ActionType
): ConditionDraft {
  const fallback = emptyDraft(actionType);
  const source = condition.left.source === "current_user"
    ? "current_user"
    : condition.left.source === "execution_context"
      ? "execution_context"
      : "parameter";
  return {
    ...fallback,
    source,
    parameterId: condition.left.parameterId ?? fallback.parameterId,
    propertyId: condition.left.propertyId ?? "",
    userAttribute: (condition.left.userAttribute === "group_ids" || condition.left.userAttribute === "organization"
      ? condition.left.userAttribute
      : "id") as ConditionDraft["userAttribute"],
    operator: condition.operator,
    comparisonSource: condition.right.source === "parameter" ? "parameter" : "static",
    comparisonParameterId: condition.right.parameterId ?? fallback.comparisonParameterId,
    staticValue: String(condition.right.value ?? ""),
    failureMessage
  };
}

function leftValue(draft: ConditionDraft): ActionSubmissionValueDefinition {
  if (draft.source === "current_user") return { source: "current_user", userAttribute: draft.userAttribute };
  if (draft.source === "execution_context") {
    return { source: "execution_context", executionContextAttribute: "ontology_scenario" };
  }
  return {
    source: "parameter",
    parameterId: draft.parameterId,
    ...(draft.propertyId ? { propertyId: draft.propertyId } : {})
  };
}

function rightValue(
  draft: ConditionDraft,
  property: ReturnType<typeof actionSubmissionPropertyOptions>[number] | undefined
): ActionSubmissionValueDefinition {
  if (draft.comparisonSource === "parameter") {
    return { source: "parameter", parameterId: draft.comparisonParameterId };
  }
  if (draft.source === "execution_context") {
    return { source: "static", value: draft.staticValue.trim().toLowerCase() !== "false" };
  }
  return { source: "static", value: actionSubmissionStaticValue(draft.staticValue, property) };
}

function updateGroup(
  root: ActionSubmissionGroupDefinition,
  groupId: string,
  update: Partial<ActionSubmissionGroupDefinition>
): ActionSubmissionGroupDefinition {
  if (root.id === groupId) return { ...root, ...update, id: root.id, kind: "group" };
  return updateActionSubmissionNode(root, groupId, (node) => node.kind === "group"
    ? { ...node, ...update, id: node.id, kind: "group" }
    : node);
}

function expressionIssues(root: ActionSubmissionGroupDefinition): string[] {
  const issues: string[] = [];
  const ids = new Set<string>([root.id]);
  const visit = (node: ActionSubmissionCriteriaNodeDefinition, depth: number, rootChild: boolean) => {
    const id = node.kind === "group" ? node.id : node.condition.id;
    if (ids.has(id)) issues.push(`Duplicate expression node id: ${id}`);
    ids.add(id);
    if (depth > 8) issues.push(`Expression nesting exceeds 8 levels at ${id}.`);
    if (rootChild && !node.failureMessage.trim()) issues.push(`Root criterion ${id} requires a failure message.`);
    if (node.kind === "group") {
      if (!node.children.length) issues.push(`Nested group ${id} must contain a condition or group.`);
      node.children.forEach((child) => visit(child, depth + 1, false));
    }
  };
  root.children.forEach((node) => visit(node, 1, true));
  return issues;
}

function conditionDraftComplete(draft: ConditionDraft): boolean {
  const leftComplete = draft.source !== "parameter" || Boolean(draft.parameterId);
  const rightComplete = draft.comparisonSource === "parameter"
    ? Boolean(draft.comparisonParameterId)
    : draft.source === "execution_context" || Boolean(draft.staticValue.trim());
  return leftComplete && rightComplete && Boolean(draft.failureMessage.trim());
}

function conditionOperators(
  source: ConditionSource,
  userAttribute: ConditionDraft["userAttribute"]
): ActionSubmissionConditionOperator[] {
  if (source === "execution_context") return ["is", "is_not"];
  if (source === "current_user" && (userAttribute === "group_ids" || userAttribute === "organization")) {
    return ["is", "includes", "includes_any"];
  }
  return ALL_OPERATORS;
}

function conditionLabel(condition: ActionSubmissionConditionDefinition): string {
  return `${valueLabel(condition.left)} ${humanize(condition.operator)} ${valueLabel(condition.right)}`;
}

function valueLabel(value: ActionSubmissionValueDefinition): string {
  if (value.source === "current_user") return `Current user · ${humanize(value.userAttribute ?? "id")}`;
  if (value.source === "execution_context") return "Execution context · Ontology scenario";
  if (value.source === "parameter") {
    return `Parameter · ${value.parameterId ?? "?"}${value.propertyId ? `.${value.propertyId}` : ""}`;
  }
  return JSON.stringify(value.value);
}

function conditionIcon(value: ActionSubmissionValueDefinition): "user" | "timeline-events" | "properties" {
  if (value.source === "current_user") return "user";
  if (value.source === "execution_context") return "timeline-events";
  return "properties";
}

function humanize(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase());
}
