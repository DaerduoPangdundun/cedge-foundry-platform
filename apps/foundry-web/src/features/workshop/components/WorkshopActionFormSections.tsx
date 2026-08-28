// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { Icon } from "@blueprintjs/core";
import type { ActionParameter, ActionType } from "../../../shared/types";
import { resolvedActionFormSections } from "../../../shared/action-form-sections";
import { useI18n } from "../../../i18n/context";
import type { WorkshopResourceBinding } from "../model";
import { WorkshopActionParameterControl } from "./WorkshopActionParameterControl";

export function WorkshopActionFormSections({
  action,
  resourceBinding,
  values,
  onChange
}: {
  action: ActionType;
  resourceBinding: WorkshopResourceBinding | null;
  values: Record<string, string>;
  onChange: (parameterId: string, value: string) => void;
}) {
  const sections = resolvedActionFormSections(action, values);
  return (
    <>
      {sections.map((section) => {
        const content = (
          <div className={`workshop-action-form-section__columns columns-${section.columns}`}>
            {[1, ...(section.columns === 2 ? [2] : [])].map((column) => (
              <div className="workshop-action-form-section__column" key={column}>
                {section.parameters
                  .filter((parameter) => section.secondColumnParameterIds.includes(parameter.id) === (column === 2))
                  .map((parameter) => (
                    <ActionParameterField
                      action={action}
                      key={parameter.id}
                      parameter={parameter}
                      resourceBinding={resourceBinding}
                      values={values}
                      onChange={onChange}
                    />
                  ))}
              </div>
            ))}
          </div>
        );
        if (!section.title) return <div key={section.id}>{content}</div>;
        if (section.collapsible) {
          return (
            <details
              className="workshop-action-form-section"
              key={`${section.id}-${section.initiallyCollapsed ? "closed" : "open"}`}
              open={!section.initiallyCollapsed}
            >
              <summary>
                <span>
                  <strong>{section.title}</strong>
                  {section.description ? <small>{section.description}</small> : null}
                </span>
                <Icon icon="chevron-down" />
              </summary>
              {content}
            </details>
          );
        }
        return (
          <section className="workshop-action-form-section" key={section.id}>
            <header>
              <strong>{section.title}</strong>
              {section.description ? <small>{section.description}</small> : null}
            </header>
            {content}
          </section>
        );
      })}
    </>
  );
}

function ActionParameterField({
  action,
  parameter,
  resourceBinding,
  values,
  onChange
}: {
  action: ActionType;
  parameter: ActionParameter;
  resourceBinding: WorkshopResourceBinding | null;
  values: Record<string, string>;
  onChange: (parameterId: string, value: string) => void;
}) {
  const i18n = useI18n();
  return (
    <label>
      <span className="workshop-action-form-field-label">
        <span>{parameter.label ?? parameter.id}{parameter.required ? "*" : ""}</span>
        {(values[parameter.id] ?? "").trim() ? <em>{i18n.t("workshop.actionForm.edited")}</em> : null}
      </span>
      <WorkshopActionParameterControl
        action={action}
        multiline={isMultilineActionParameter(parameter)}
        parameter={parameter}
        resourceBinding={resourceBinding}
        values={values}
        value={values[parameter.id] ?? ""}
        onChange={(value) => onChange(parameter.id, value)}
        stopPropagation
      />
    </label>
  );
}

function isMultilineActionParameter(parameter: ActionParameter): boolean {
  const id = parameter.id.toLowerCase();
  return id.includes("comment") || id.includes("description") || id.includes("reason") || id.includes("notes");
}
