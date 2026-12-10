import {
  Button,
  Callout,
  Checkbox,
  Classes,
  FormGroup,
  HTMLSelect,
  InputGroup,
  Switch,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useState } from "react";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import type {
  ActionFormSectionDefinition,
  ActionFormSectionOverrideDefinition,
  ActionSubmissionConditionOperator
} from "#shared/actions";
import { useI18n } from "../../../i18n/context";
import type { ActionParameter } from "../../../shared/types";

interface EditableOverride {
  id: string;
  parameterId: string;
  operator: ActionSubmissionConditionOperator;
  value: string;
  visibility: "" | "visible" | "hidden";
  collapsed: "" | "true" | "false";
}

export function ActionTypeFormSectionsEditor({
  canEdit = true,
  parameters,
  sections,
  saving,
  onSave
}: {
  canEdit?: boolean;
  parameters: ActionParameter[];
  sections: ActionFormSectionDefinition[];
  saving: boolean;
  onSave: (sections: ActionFormSectionDefinition[]) => Promise<void>;
}) {
  const i18n = useI18n();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string>();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [columns, setColumns] = useState<1 | 2>(1);
  const [parameterIds, setParameterIds] = useState<string[]>([]);
  const [secondColumnParameterIds, setSecondColumnParameterIds] = useState<string[]>([]);
  const [collapsible, setCollapsible] = useState(false);
  const [initiallyCollapsed, setInitiallyCollapsed] = useState(false);
  const [visibility, setVisibility] = useState<"visible" | "hidden">("visible");
  const [overrides, setOverrides] = useState<EditableOverride[]>([]);
  const [error, setError] = useState<string>();
  const firstSectionParameterIndex = Math.min(
    ...parameterIds.map((parameterId) => parameters.findIndex((parameter) => parameter.id === parameterId))
      .filter((index) => index >= 0)
  );
  const conditionParameters = Number.isFinite(firstSectionParameterIndex)
    ? parameters.slice(0, firstSectionParameterIndex)
    : parameters;
  const unknownSectionParameterIds = unknownActionFormParameterIds(
    [...parameterIds, ...secondColumnParameterIds],
    parameters
  );

  function openEditor(section?: ActionFormSectionDefinition) {
    setEditingId(section?.id);
    setTitle(section?.title ?? "");
    setDescription(section?.description ?? "");
    setColumns(section?.columns ?? 1);
    setParameterIds(section?.parameterIds ?? []);
    setSecondColumnParameterIds(section?.secondColumnParameterIds ?? []);
    setCollapsible(section?.collapsible === true);
    setInitiallyCollapsed(section?.initiallyCollapsed === true);
    setVisibility(section?.visibility ?? "visible");
    setOverrides((section?.overrides ?? []).map((override) => ({
      id: override.id,
      parameterId: override.condition.left.parameterId ?? "",
      operator: override.condition.operator,
      value: String(override.condition.right.value ?? ""),
      visibility: override.visibility ?? "",
      collapsed: typeof override.collapsed === "boolean" ? String(override.collapsed) as "true" | "false" : ""
    })));
    setError(undefined);
    setDialogOpen(true);
  }

  async function saveSection() {
    const normalizedTitle = title.trim();
    if (!normalizedTitle) {
      setError(i18n.t("actionDetail.forms.sections.titleRequired"));
      return;
    }
    const canHide = visibility === "hidden" || overrides.some((override) => override.visibility === "hidden");
    const unsafeRequiredParameter = canHide
      ? parameters.find((parameter) =>
          parameterIds.includes(parameter.id)
          && parameter.required
          && !parameter.defaultValue
          && !parameter.overrides?.some((override) => override.defaultValue)
        )
      : undefined;
    if (unsafeRequiredParameter) {
      setError(i18n.t("actionDetail.forms.sections.hiddenRequiredDefault", {
        parameter: unsafeRequiredParameter.label ?? unsafeRequiredParameter.id
      }));
      return;
    }
    const id = editingId ?? uniqueSectionId(sections, identifier(normalizedTitle) || "section");
    const normalizedOverrides = overrides.flatMap((override): ActionFormSectionOverrideDefinition[] => {
      if (!override.parameterId || !override.value.trim()) return [];
      return [{
        id: override.id || `${id}-override`,
        condition: {
          id: `${override.id || `${id}-override`}-condition`,
          left: { source: "parameter", parameterId: override.parameterId },
          operator: override.operator,
          right: { source: "static", value: override.value.trim() }
        },
        ...(override.visibility ? { visibility: override.visibility } : {}),
        ...(override.collapsed ? { collapsed: override.collapsed === "true" } : {})
      }];
    });
    const section: ActionFormSectionDefinition = {
      id,
      title: normalizedTitle,
      ...(description.trim() ? { description: description.trim() } : {}),
      columns,
      parameterIds,
      ...(columns === 2 && secondColumnParameterIds.length
        ? { secondColumnParameterIds: secondColumnParameterIds.filter((parameterId) => parameterIds.includes(parameterId)) }
        : {}),
      ...(collapsible ? { collapsible: true } : {}),
      ...(collapsible && initiallyCollapsed ? { initiallyCollapsed: true } : {}),
      ...(visibility === "hidden" ? { visibility } : {}),
      ...(normalizedOverrides.length ? { overrides: normalizedOverrides } : {})
    };
    try {
      const retainedSections = sections
        .filter((candidate) => candidate.id !== id)
        .map((candidate) => ({
          ...candidate,
          parameterIds: candidate.parameterIds.filter((parameterId) => !parameterIds.includes(parameterId)),
          ...(candidate.secondColumnParameterIds
            ? {
                secondColumnParameterIds: candidate.secondColumnParameterIds
                  .filter((parameterId) => !parameterIds.includes(parameterId))
              }
            : {})
        }));
      await onSave([
        ...retainedSections,
        section
      ]);
      setDialogOpen(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    }
  }

  return (
    <section className="action-type-form-sections-editor">
      <header>
        <span>
          <strong>{i18n.t("actionDetail.forms.sections.title")}</strong>
          <Tag minimal>{i18n.number(sections.length)}</Tag>
        </span>
        {canEdit ? <Button
          disabled={saving}
          icon="add"
          minimal
          small
          text={i18n.t("actionDetail.forms.sections.add")}
          onClick={() => openEditor()}
        /> : null}
      </header>
      <Callout icon="layout-grid">
        {i18n.t("actionDetail.forms.sections.description")}
      </Callout>
      <div className="action-type-form-sections-editor__list">
        {sections.map((section) => (
          <div className="action-type-form-section-row" key={section.id}>
            <Button
              alignText="left"
              className="action-type-form-section-row__edit"
              fill
              minimal
              disabled={saving || !canEdit}
              onClick={() => openEditor(section)}
            >
              <strong>{section.title}</strong>
              <small>{i18n.t("actionDetail.forms.sections.summary", {
                columns: i18n.number(section.columns),
                parameters: i18n.number(section.parameterIds.length)
              })}</small>
            </Button>
            {canEdit ? <Button
              icon="trash"
              minimal
              small
              disabled={saving}
              onClick={() => void onSave(sections.filter((candidate) => candidate.id !== section.id)).catch(() => undefined)}
            /> : null}
          </div>
        ))}
        {!sections.length ? (
          <small>{i18n.t("actionDetail.forms.sections.empty")}</small>
        ) : null}
      </div>

      <LocalizedDialog
        isOpen={canEdit && dialogOpen}
        title={i18n.t(editingId
          ? "actionDetail.forms.sections.edit"
          : "actionDetail.forms.sections.add")}
        onClose={() => !saving && setDialogOpen(false)}
      >
        <div className={Classes.DIALOG_BODY}>
          <FormGroup label={i18n.t("actionDetail.forms.sections.titleLabel")} labelFor="action-form-section-title">
            <InputGroup disabled={saving} id="action-form-section-title" value={title} onChange={(event) => setTitle(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup label={i18n.t("actionDetail.forms.sections.descriptionLabel")} labelFor="action-form-section-description">
            <TextArea disabled={saving} fill id="action-form-section-description" value={description} onChange={(event) => setDescription(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup label={i18n.t("actionDetail.forms.sections.columns")} labelFor="action-form-section-columns">
            <HTMLSelect
              disabled={saving}
              fill
              id="action-form-section-columns"
              value={columns}
              onChange={(event) => {
                const nextColumns = Number(event.currentTarget.value) === 2 ? 2 : 1;
                setColumns(nextColumns);
                if (nextColumns === 1) setSecondColumnParameterIds([]);
              }}
            >
              <option value={1}>{i18n.t("actionDetail.forms.sections.oneColumn")}</option>
              <option value={2}>{i18n.t("actionDetail.forms.sections.twoColumns")}</option>
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("actionDetail.parameters")}>
            <div className="action-type-form-section-parameters">
              {parameters.map((parameter) => (
                <div key={parameter.id}>
                  <Checkbox
                    disabled={saving}
                    checked={parameterIds.includes(parameter.id)}
                    label={parameter.label ?? parameter.id}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setParameterIds(toggleValue(parameterIds, parameter.id, checked));
                      if (!checked) setSecondColumnParameterIds(toggleValue(secondColumnParameterIds, parameter.id, false));
                    }}
                  />
                  {columns === 2 && parameterIds.includes(parameter.id) ? (
                    <Checkbox
                      disabled={saving}
                      checked={secondColumnParameterIds.includes(parameter.id)}
                      label={i18n.t("actionDetail.forms.sections.column2")}
                      onChange={(event) =>
                        setSecondColumnParameterIds(toggleValue(secondColumnParameterIds, parameter.id, event.currentTarget.checked))}
                    />
                  ) : null}
                </div>
              ))}
              {unknownSectionParameterIds.map((parameterId) => (
                <div key={parameterId}>
                  <Checkbox
                    disabled={saving}
                    checked={parameterIds.includes(parameterId)}
                    label={`${parameterId} (${i18n.status("unknown")})`}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setParameterIds(toggleValue(parameterIds, parameterId, checked));
                      if (!checked) setSecondColumnParameterIds(toggleValue(secondColumnParameterIds, parameterId, false));
                    }}
                  />
                  {columns === 2 && parameterIds.includes(parameterId) ? (
                    <Checkbox
                      disabled={saving}
                      checked={secondColumnParameterIds.includes(parameterId)}
                      label={i18n.t("actionDetail.forms.sections.column2")}
                      onChange={(event) =>
                        setSecondColumnParameterIds(toggleValue(secondColumnParameterIds, parameterId, event.currentTarget.checked))}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          </FormGroup>
          <Switch
            disabled={saving}
            checked={collapsible}
            label={i18n.t("actionDetail.forms.sections.collapsible")}
            onChange={(event) => setCollapsible(event.currentTarget.checked)}
          />
          <Switch
            checked={initiallyCollapsed}
            disabled={saving || !collapsible}
            label={i18n.t("actionDetail.forms.sections.initiallyCollapsed")}
            onChange={(event) => setInitiallyCollapsed(event.currentTarget.checked)}
          />
          <Switch
            disabled={saving}
            checked={visibility === "hidden"}
            label={i18n.t("actionDetail.forms.sections.hiddenByDefault")}
            onChange={(event) => setVisibility(event.currentTarget.checked ? "hidden" : "visible")}
          />
          <FormGroup label={i18n.t("actionDetail.forms.sections.conditionalOverrides")}>
            <div className="action-type-form-section-overrides">
              {overrides.map((override, index) => (
                <div className="action-type-form-section-override" key={override.id}>
                  <HTMLSelect
                    disabled={saving}
                    value={override.parameterId}
                    onChange={(event) => updateOverride(index, { parameterId: event.currentTarget.value })}
                  >
                    <option value="">{i18n.t("actionDetail.forms.sections.earlierParameter")}</option>
                    {conditionParameters.map((parameter) => <option key={parameter.id} value={parameter.id}>{parameter.label ?? parameter.id}</option>)}
                    {override.parameterId && !conditionParameters.some((parameter) => parameter.id === override.parameterId) ? (
                      <option value={override.parameterId}>
                        {override.parameterId} ({i18n.status("unknown")})
                      </option>
                    ) : null}
                  </HTMLSelect>
                  <HTMLSelect disabled={saving} value={override.operator} onChange={(event) => updateOverride(index, { operator: event.currentTarget.value as ActionSubmissionConditionOperator })}>
                    <option value="is">{i18n.t("actionDetail.forms.sections.operator.is")}</option>
                    <option value="is_not">{i18n.t("actionDetail.forms.sections.operator.isNot")}</option>
                    <option value="includes">{i18n.t("actionDetail.forms.sections.operator.includes")}</option>
                    <option value="matches">{i18n.t("actionDetail.forms.sections.operator.matches")}</option>
                  </HTMLSelect>
                  <InputGroup
                    disabled={saving}
                    placeholder={i18n.t("actionDetail.forms.sections.value")}
                    value={override.value}
                    onChange={(event) => updateOverride(index, { value: event.currentTarget.value })}
                  />
                  <HTMLSelect disabled={saving} value={override.visibility} onChange={(event) => updateOverride(index, { visibility: event.currentTarget.value as EditableOverride["visibility"] })}>
                    <option value="">{i18n.t("actionDetail.forms.sections.visibilityUnchanged")}</option>
                    <option value="visible">{i18n.t("actionDetail.forms.sections.show")}</option>
                    <option value="hidden">{i18n.t("actionDetail.forms.sections.hide")}</option>
                  </HTMLSelect>
                  <HTMLSelect disabled={saving} value={override.collapsed} onChange={(event) => updateOverride(index, { collapsed: event.currentTarget.value as EditableOverride["collapsed"] })}>
                    <option value="">{i18n.t("actionDetail.forms.sections.collapseUnchanged")}</option>
                    <option value="true">{i18n.t("actionDetail.forms.sections.collapse")}</option>
                    <option value="false">{i18n.t("actionDetail.forms.sections.expand")}</option>
                  </HTMLSelect>
                  <Button disabled={saving} icon="trash" minimal onClick={() => setOverrides(overrides.filter((_, candidateIndex) => candidateIndex !== index))} />
                </div>
              ))}
              <Button
                disabled={saving}
                icon="add"
                minimal
                small
                text={i18n.t("actionDetail.forms.sections.addOverride")}
                onClick={() => setOverrides([...overrides, {
                  id: `override-${overrides.length + 1}`,
                  parameterId: "",
                  operator: "is",
                  value: "",
                  visibility: "",
                  collapsed: ""
                }])}
              />
            </div>
          </FormGroup>
          {error ? <Callout intent="danger">{error}</Callout> : null}
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button disabled={saving} text={i18n.t("common.cancel")} onClick={() => setDialogOpen(false)} />
            <Button
              intent="primary"
              disabled={saving}
              loading={saving}
              text={i18n.t("actionDetail.forms.sections.saveDraft")}
              onClick={() => void saveSection()}
            />
          </div>
        </div>
      </LocalizedDialog>
    </section>
  );

  function updateOverride(index: number, patch: Partial<EditableOverride>) {
    setOverrides(overrides.map((override, candidateIndex) => candidateIndex === index
      ? { ...override, ...patch }
      : override));
  }
}

function toggleValue(values: string[], value: string, enabled: boolean): string[] {
  return enabled
    ? values.includes(value) ? values : [...values, value]
    : values.filter((candidate) => candidate !== value);
}

export function unknownActionFormParameterIds(parameterIds: string[], parameters: ActionParameter[]): string[] {
  const knownIds = new Set(parameters.map((parameter) => parameter.id));
  return Array.from(new Set(parameterIds.filter((parameterId) => parameterId && !knownIds.has(parameterId))));
}

function identifier(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function uniqueSectionId(sections: ActionFormSectionDefinition[], seed: string): string {
  if (!sections.some((section) => section.id === seed)) return seed;
  let suffix = 2;
  while (sections.some((section) => section.id === `${seed}_${suffix}`)) suffix += 1;
  return `${seed}_${suffix}`;
}
