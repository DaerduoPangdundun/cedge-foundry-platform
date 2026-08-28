import type {
  ActionParameterDefinition,
  ActionParameterOption,
  ActionTypeDefinition
} from "#shared/actions";
import type { VertexGraphScenarioParameter } from "#shared/vertex";
import { Callout, HTMLSelect, InputGroup, Spinner, TextArea } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import {
  loadVertexActionParameterOptions,
  uploadVertexActionAttachment,
  uploadVertexActionMedia
} from "../client/vertexClient";
import { useI18n } from "../../../i18n/context";

const MAX_ACTION_FILE_BYTES = 200 * 1024 * 1024;

function scalar(value: VertexGraphScenarioParameter | undefined): string {
  return value === null || value === undefined
    ? ""
    : typeof value === "object" ? JSON.stringify(value) : String(value);
}

function structuredValue(value: VertexGraphScenarioParameter | undefined): Record<string, VertexGraphScenarioParameter> {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function fieldValue(type: string, raw: string): VertexGraphScenarioParameter {
  if (type === "boolean") return raw === "true";
  if (type === "double" || type === "integer" || type === "long") {
    const number = Number(raw);
    return Number.isFinite(number) ? number : 0;
  }
  return raw;
}

export function VertexScenarioParameterInput({
  action,
  parameter,
  parameters,
  value,
  projectId,
  resourceId,
  disabled,
  onChange
}: {
  action: ActionTypeDefinition;
  parameter: ActionParameterDefinition;
  parameters: Record<string, VertexGraphScenarioParameter>;
  value: VertexGraphScenarioParameter | undefined;
  projectId: string;
  resourceId: string;
  disabled: boolean;
  onChange: (value: VertexGraphScenarioParameter) => void;
}) {
  const i18n = useI18n();
  const [options, setOptions] = useState<ActionParameterOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [jsonDraft, setJsonDraft] = useState(() => scalar(value));
  const dynamicOptions = Boolean(parameter.dropdown)
    || parameter.type === "object_ref"
    || parameter.type === "interface_ref";
  const dependencyKey = useMemo(() => JSON.stringify(parameters), [parameters]);

  useEffect(() => {
    if (!dynamicOptions || !projectId || !resourceId) {
      setOptions([]);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    void loadVertexActionParameterOptions({
      projectId,
      resourceId,
      actionTypeId: action.id,
      parameterId: parameter.id,
      request: { parameters, limit: 100 }
    }).then((response) => {
      if (!cancelled) setOptions(response.options);
    }).catch((cause: unknown) => {
      if (!cancelled) {
        setOptions([]);
        setError(cause instanceof Error ? cause.message : i18n.t("vertex.optionsUnavailable"));
      }
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [action.id, dependencyKey, dynamicOptions, i18n, parameter.id, projectId, resourceId]);

  if (parameter.type === "boolean") {
    return <HTMLSelect fill disabled={disabled} value={String(value ?? false)} onChange={(event) => onChange(event.currentTarget.value === "true")}><option value="true">{i18n.t("vertex.true")}</option><option value="false">{i18n.t("vertex.false")}</option></HTMLSelect>;
  }
  if (parameter.type === "enum" || parameter.inputMode === "multiple_choice" || dynamicOptions) {
    const choices = dynamicOptions
      ? options.map((option) => ({ value: typeof option.value === "string" ? option.value : JSON.stringify(option.value), label: option.label }))
      : (parameter.enumValues ?? []).map((option) => ({ value: option, label: option }));
    return <div className="vertex-action-parameter-select"><HTMLSelect fill disabled={disabled || loading || Boolean(error)} value={scalar(value)} onChange={(event) => onChange(event.currentTarget.value)}><option value="">{loading ? i18n.t("vertex.loadingOptions") : i18n.t("vertex.selectValue")}</option>{choices.map((choice) => <option key={`${choice.value}:${choice.label}`} value={choice.value}>{choice.label}</option>)}</HTMLSelect>{loading ? <Spinner size={14} /> : null}{error ? <small role="alert">{error}</small> : null}</div>;
  }
  if (parameter.type === "object_type") {
    return <HTMLSelect fill disabled={disabled} value={scalar(value)} onChange={(event) => onChange(event.currentTarget.value)}><option value="">{i18n.t("vertex.selectObjectType")}</option>{(parameter.allowedObjectTypeIds ?? (parameter.objectType ? [parameter.objectType] : [])).map((id) => <option key={id} value={id}>{id}</option>)}</HTMLSelect>;
  }
  if (parameter.type === "struct" && parameter.structFields?.length) {
    const current = structuredValue(value);
    return <div className="vertex-action-struct">{parameter.structFields.map((field) => <label key={field.id}><span>{field.label}{field.required ? " *" : ""}</span>{field.type === "boolean" ? <HTMLSelect fill disabled={disabled} value={String(current[field.id] ?? false)} onChange={(event) => onChange({ ...current, [field.id]: event.currentTarget.value === "true" })}><option value="true">{i18n.t("vertex.true")}</option><option value="false">{i18n.t("vertex.false")}</option></HTMLSelect> : <InputGroup disabled={disabled} type={field.type === "double" || field.type === "integer" || field.type === "long" ? "number" : field.type === "date" ? "date" : field.type === "timestamp" ? "datetime-local" : "text"} value={scalar(current[field.id])} onChange={(event) => onChange({ ...current, [field.id]: fieldValue(field.type, event.currentTarget.value) })} />}</label>)}</div>;
  }
  if (parameter.type === "struct" || parameter.type === "array") {
    return <div className="vertex-action-json"><TextArea fill disabled={disabled} value={jsonDraft} placeholder={parameter.type === "array" ? "[]" : "{}"} onChange={(event) => {
      const raw = event.currentTarget.value;
      setJsonDraft(raw);
      try {
        const parsed = JSON.parse(raw) as unknown;
        if ((parameter.type === "array" && Array.isArray(parsed)) || (parameter.type === "struct" && parsed && typeof parsed === "object" && !Array.isArray(parsed))) {
          onChange(parsed as VertexGraphScenarioParameter);
          setError("");
        } else setError(i18n.t("vertex.expectedJson", { type: parameter.type }));
      } catch {
        setError(i18n.t("vertex.validJson"));
      }
    }} />{error ? <small role="alert">{error}</small> : null}</div>;
  }
  if (parameter.type === "attachment" || parameter.type === "media_reference") {
    const display = value && typeof value === "object" && !Array.isArray(value)
      ? String(value.fileName ?? i18n.t("vertex.stagedFile"))
      : "";
    return <div className="vertex-action-file"><input accept={parameter.type === "media_reference" ? "audio/*,image/*,video/*,application/pdf" : undefined} disabled={disabled || uploading} multiple={parameter.type === "attachment" && parameter.allowMultiple} type="file" onChange={(event) => {
      const files = Array.from(event.currentTarget.files ?? []);
      event.currentTarget.value = "";
      if (!files.length) return;
      if (files.some((file) => file.size > MAX_ACTION_FILE_BYTES)) {
        setError(i18n.t("vertex.fileTooLarge"));
        return;
      }
      setUploading(true);
      setError("");
      const upload = parameter.type === "media_reference"
        ? uploadVertexActionMedia({ projectId, resourceId, actionTypeId: action.id, parameterId: parameter.id, file: files[0]! }).then((response) => response.media)
        : Promise.all(files.map((file) => uploadVertexActionAttachment({ projectId, resourceId, actionTypeId: action.id, parameterId: parameter.id, file }).then((response) => response.attachment))).then((attachments) => parameter.allowMultiple ? attachments : attachments[0]!);
      void upload.then((reference) => onChange(reference as unknown as VertexGraphScenarioParameter)).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : i18n.t("vertex.uploadFailed"))).finally(() => setUploading(false));
    }} />{uploading ? <Spinner size={14} /> : null}{display ? <small>{display}</small> : null}{error ? <small role="alert">{error}</small> : null}</div>;
  }
  if (parameter.type === "file") {
    return <Callout intent="danger" icon="error">{i18n.t("vertex.legacyFile")}</Callout>;
  }
  return <InputGroup disabled={disabled} type={parameter.type === "number" ? "number" : "text"} value={scalar(value)} onChange={(event) => {
    const raw = event.currentTarget.value;
    if (parameter.type === "number") {
      const number = Number(raw);
      if (Number.isFinite(number)) onChange(number);
    } else onChange(raw);
  }} />;
}
