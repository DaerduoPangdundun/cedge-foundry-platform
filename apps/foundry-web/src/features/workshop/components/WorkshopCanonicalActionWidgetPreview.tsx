import { Button, Callout, FormGroup, HTMLSelect, InputGroup, Spinner, Tag } from "@blueprintjs/core";
import type { WorkshopWidgetInstance } from "#shared/workshop";
import { useEffect, useMemo, useState } from "react";
import type { ActionType } from "../../../shared/types";
import { runWorkshopWidget } from "../clients/workshopClient";
import { useI18n } from "../../../i18n/context";
import type { WorkshopResourceBinding } from "../model";
import type { WorkshopRuntimeObject } from "../workshopTypes";

export function WorkshopCanonicalActionWidgetPreview({
  actionTypes,
  binding,
  draftId,
  onEvent,
  onObjectOutput,
  records,
  widget,
}: {
  actionTypes: ActionType[];
  binding: WorkshopResourceBinding | null;
  draftId: string;
  onEvent: (eventId: string) => void;
  onObjectOutput: (portId: string, records: WorkshopRuntimeObject[]) => void;
  records: WorkshopRuntimeObject[];
  widget: WorkshopWidgetInstance;
}): JSX.Element {
  const i18n = useI18n();
  const actionTypeId = stringConfiguration(widget.configuration.actionTypeId);
  const action = actionTypes.find((candidate) => candidate.id === actionTypeId);
  const parameters = action?.parameters ?? [];
  const defaults = recordConfiguration(widget.configuration.parameterDefaults);
  const [values, setValues] = useState<Record<string, string>>(() => stringRecord(defaults));
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setValues(stringRecord(defaults)); setStatus("idle"); setError(null); }, [actionTypeId, widget.id]);
  const missingRequired = useMemo(() => parameters.some((parameter) => parameter.required && !String(values[parameter.id] ?? "").trim()), [parameters, values]);

  if (!action) return <div className="workshop-action-form-placeholder"><Callout icon="endorsed">{i18n.t("workshop.action.selectType")}</Callout></div>;

  const submit = async () => {
    onEvent(widget.kind === "buttonGroup" ? "click" : "submit");
    if (!binding) { setStatus("error"); setError(i18n.t("workshop.action.noBinding")); onEvent(widget.kind === "buttonGroup" ? "action_error" : "error"); return; }
    if (missingRequired) { setStatus("error"); setError(i18n.t("workshop.action.requiredParameters")); onEvent(widget.kind === "buttonGroup" ? "action_error" : "error"); return; }
    setStatus("submitting"); setError(null);
    try {
      const current = records[0];
      const response = await runWorkshopWidget({
        actionId: action.id,
        binding,
        currentObject: current ? { objectId: current.id, objectTypeId: current.objectTypeId } : undefined,
        draftId,
        input: values,
        widgetId: widget.id,
      });
      onObjectOutput("affected_objects", [response.runtimeObject]);
      setStatus("success");
      onEvent(widget.kind === "buttonGroup" ? "action_success" : "success");
    } catch (cause: unknown) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : String(cause));
      onEvent(widget.kind === "buttonGroup" ? "action_error" : "error");
    }
  };

  if (widget.kind === "buttonGroup") {
    return <div className="workshop-button-group-preview is-configured">
      <button className="workshop-button-group-primary" disabled={status === "submitting"} type="button" onClick={() => void submit()}>
        <span className="workshop-button-group-primary-copy"><span><strong>{stringConfiguration(widget.configuration.submitLabel) ?? action.title}</strong><small>{parameters.length ? i18n.t("workshop.action.parametersCount", { count: parameters.length }) : i18n.t("workshop.action.noParameters")}</small></span></span>
        {status === "submitting" ? <Spinner size={16} /> : <span aria-hidden="true">→</span>}
      </button>
      {error ? <Callout intent="danger">{error}</Callout> : null}
    </div>;
  }

  const layout = widget.configuration.layout === "table" ? "table" : "form";
  return <div className={`workshop-action-form-preview is-${layout}`}>
    {widget.configuration.hideHeader === true ? null : <header><strong>{action.title}</strong><Tag minimal>{action.riskLevel}</Tag></header>}
    <div className="workshop-action-form-fields">
      {parameters.length ? parameters.map((parameter) => <FormGroup helperText={parameter.description} key={parameter.id} label={`${parameter.label}${parameter.required ? " *" : ""}`}>
        {parameter.enumValues?.length ? <HTMLSelect fill value={values[parameter.id] ?? ""} onChange={(event) => setValues((current) => ({ ...current, [parameter.id]: event.target.value }))}>
          <option value="">{i18n.t("workshop.action.selectValue")}</option>{parameter.enumValues.map((value) => <option key={value} value={value}>{value}</option>)}
        </HTMLSelect> : <InputGroup type={inputType(parameter.type)} value={values[parameter.id] ?? ""} onChange={(event) => setValues((current) => ({ ...current, [parameter.id]: event.target.value }))} />}
      </FormGroup>) : <p className="workshop-widget-empty">{i18n.t("workshop.action.noParameters")}</p>}
    </div>
    <footer className="workshop-action-form-footer">
      {status === "success" ? <span className="workshop-action-form-status is-submitted">{i18n.t("workshop.action.affectedObjectsUpdated")}</span> : null}
      {error ? <span className="workshop-action-form-status is-error">{error}</span> : null}
      <Button disabled={missingRequired || status === "submitting"} intent="primary" loading={status === "submitting"} text={stringConfiguration(widget.configuration.submitLabel) ?? i18n.t("workshop.action.submit")} onClick={() => void submit()} />
    </footer>
  </div>;
}

function inputType(type: string | undefined): "date" | "datetime-local" | "number" | "text" {
  if (type === "date") return "date";
  if (type === "timestamp") return "datetime-local";
  if (type === "integer" || type === "double" || type === "decimal") return "number";
  return "text";
}

function stringConfiguration(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function recordConfiguration(value: unknown): Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringRecord(value: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, entry == null ? "" : String(entry)]));
}
