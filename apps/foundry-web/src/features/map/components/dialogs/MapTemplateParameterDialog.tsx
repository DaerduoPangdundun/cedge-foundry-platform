import { Button, Callout, Dialog, HTMLSelect, InputGroup } from "@blueprintjs/core";
import { useEffect, useState, type FormEvent } from "react";
import { useI18n } from "../../../../i18n/context";
import type { MapTemplateParameter } from "../../model/templates/mapTemplate";
import {
  mapTemplateParameterValueFromText,
  type MapTemplateParameterValues
} from "../../model/templates/mapTemplateInstantiation";

type ParameterDraft = {
  mode: "object-rids" | "object-set-rid";
  value: string;
};

export function MapTemplateParameterDialog({
  initialValues,
  isOpen,
  loading,
  parameters,
  onApply,
  onClose
}: {
  initialValues: MapTemplateParameterValues;
  isOpen: boolean;
  loading: boolean;
  parameters: MapTemplateParameter[];
  onApply: (values: MapTemplateParameterValues) => void;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const [drafts, setDrafts] = useState<Record<string, ParameterDraft>>({});
  const [invalidIds, setInvalidIds] = useState<string[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setDrafts(Object.fromEntries(parameters.map((parameter) => [
      parameter.id,
      draftFromValue(parameter, initialValues[parameter.id])
    ])));
    setInvalidIds([]);
  }, [initialValues, isOpen, parameters]);

  function updateDraft(parameterId: string, update: Partial<ParameterDraft>) {
    setDrafts((current) => ({
      ...current,
      [parameterId]: { ...current[parameterId]!, ...update }
    }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const values: MapTemplateParameterValues = {};
    const invalid: string[] = [];
    for (const parameter of parameters) {
      const draft = drafts[parameter.id] ?? { mode: "object-rids", value: "" };
      if (!draft.value.trim()) {
        if (parameter.required && !("defaultValue" in parameter)) invalid.push(parameter.id);
        continue;
      }
      const value = parameter.type === "object" && draft.mode === "object-set-rid"
        ? { kind: "object-set-rid" as const, objectSetRid: draft.value.trim() }
        : mapTemplateParameterValueFromText(parameter, draft.value);
      if (value === undefined) invalid.push(parameter.id);
      else values[parameter.id] = value;
    }
    setInvalidIds(invalid);
    if (!invalid.length) onApply(values);
  }

  return (
    <Dialog
      className="map-application__template-dialog"
      isOpen={isOpen}
      onClose={() => !loading && onClose()}
      title={i18n.t("map.templateParameters")}
    >
      <form className="map-application__template-form" onSubmit={submit}>
        <Callout>{i18n.t("map.templateParametersDescription")}</Callout>
        {parameters.map((parameter) => {
          const draft = drafts[parameter.id] ?? { mode: "object-rids", value: "" };
          const invalid = invalidIds.includes(parameter.id);
          return (
            <label className="map-application__template-parameter" key={parameter.id}>
              <span>
                <strong>{parameter.name}</strong>
                <small>{parameter.type}{parameter.required ? " · required" : ""}</small>
              </span>
              {parameter.type === "object" ? (
                <HTMLSelect
                  disabled={loading}
                  onChange={(event) => updateDraft(parameter.id, {
                    mode: event.currentTarget.value as ParameterDraft["mode"]
                  })}
                  options={[
                    { label: i18n.t("map.templateObjectRids"), value: "object-rids" },
                    { label: i18n.t("map.templateObjectSetRid"), value: "object-set-rid" }
                  ]}
                  value={draft.mode}
                />
              ) : null}
              {parameter.type === "boolean" ? (
                <HTMLSelect
                  aria-invalid={invalid}
                  disabled={loading}
                  onChange={(event) => updateDraft(parameter.id, {
                    value: event.currentTarget.value
                  })}
                  options={[
                    { label: i18n.t("map.templateChooseValue"), value: "" },
                    { label: i18n.t("bool.yes"), value: "true" },
                    { label: i18n.t("bool.no"), value: "false" }
                  ]}
                  value={draft.value}
                />
              ) : (
                <InputGroup
                  aria-invalid={invalid}
                  disabled={loading}
                  onChange={(event) => updateDraft(parameter.id, {
                    value: event.currentTarget.value
                  })}
                  placeholder={inputPlaceholder(parameter, draft.mode, i18n.t)}
                  type={inputType(parameter)}
                  value={draft.value}
                />
              )}
            </label>
          );
        })}
        {invalidIds.length ? (
          <Callout intent="danger">{i18n.t("map.templateInvalidParameters")}</Callout>
        ) : null}
        <div className="map-application__dialog-actions">
          <Button disabled={loading} onClick={onClose} text={i18n.t("common.cancel")} />
          <Button
            intent="primary"
            loading={loading}
            text={i18n.t("map.generateMap")}
            type="submit"
          />
        </div>
      </form>
    </Dialog>
  );
}

function draftFromValue(
  parameter: MapTemplateParameter,
  value: MapTemplateParameterValues[string] | undefined
): ParameterDraft {
  if (value && typeof value === "object") {
    return value.kind === "object-set-rid"
      ? { mode: value.kind, value: value.objectSetRid }
      : { mode: value.kind, value: value.objectRids.join(", ") };
  }
  const defaultValue = value ?? ("defaultValue" in parameter ? parameter.defaultValue : undefined);
  return {
    mode: "object-rids",
    value: defaultValue === undefined ? "" : String(defaultValue)
  };
}

function inputType(parameter: MapTemplateParameter): "date" | "datetime-local" | "number" | "text" {
  if (parameter.type === "date") return "date";
  if (parameter.type === "timestamp") return "datetime-local";
  if (
    parameter.type === "float"
    || parameter.type === "double"
    || parameter.type === "integer"
    || parameter.type === "long"
  ) return "number";
  return "text";
}

function inputPlaceholder(
  parameter: MapTemplateParameter,
  mode: ParameterDraft["mode"],
  translate: (
    key: "map.templateObjectSetRidPlaceholder" | "map.templateObjectRidsPlaceholder"
  ) => string
): string {
  if (parameter.type !== "object") return parameter.name;
  return mode === "object-set-rid"
    ? translate("map.templateObjectSetRidPlaceholder")
    : translate("map.templateObjectRidsPlaceholder");
}
