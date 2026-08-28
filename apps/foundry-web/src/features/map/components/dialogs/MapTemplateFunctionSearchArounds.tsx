import { Callout, Checkbox, HTMLSelect, InputGroup } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { LogicParameterDefinition } from "#shared/logic";
import { useI18n } from "../../../../i18n/context";
import type {
  MapTemplateFunctionSearchAround,
  MapTemplateParameter,
  MapTemplatePrimitiveType
} from "../../model/templates/mapTemplate";
import type {
  MapSearchAroundFunctionCandidate
} from "../../model/templates/mapSearchAroundFunction";

type FunctionInputDraft = {
  mode: "constant" | "parameter";
  value: string;
};

export function MapTemplateFunctionSearchArounds({
  candidates,
  disabled,
  objectParameters,
  onChange
}: {
  candidates: readonly MapSearchAroundFunctionCandidate[];
  disabled: boolean;
  objectParameters: readonly Extract<MapTemplateParameter, { type: "object" }>[];
  onChange: (configuration: {
    parameters: MapTemplateParameter[];
    searchArounds: MapTemplateFunctionSearchAround[];
    valid: boolean;
  }) => void;
}) {
  const i18n = useI18n();
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, FunctionInputDraft>>({});

  useEffect(() => {
    onChange(buildConfiguration(candidates, objectParameters, selected, drafts));
  }, [candidates, drafts, objectParameters, onChange, selected]);

  if (!objectParameters.length) return null;
  const available = objectParameters.flatMap((parameter) => (
    candidates
      .filter((candidate) => candidate.objectInput.objectTypeId === parameter.objectTypeId)
      .map((candidate) => ({ parameter, candidate }))
  ));
  return (
    <section>
      <h4>{i18n.t("map.templateFunctionSearchArounds")}</h4>
      {available.length ? available.map(({ parameter, candidate }) => {
        const key = functionKey(parameter.id, candidate.definition.id);
        const enabled = selected[key] === true;
        return (
          <div className="map-application__template-function" key={key}>
            <Checkbox
              checked={enabled}
              disabled={disabled}
              label={`${logicText(candidate.definition.title, candidate.definition.id)} · ${parameter.name}`}
              onChange={(event) => {
                const nextSelected = { ...selected, [key]: event.currentTarget.checked };
                const nextDrafts = { ...drafts };
                if (event.currentTarget.checked) {
                  candidate.scalarInputs.forEach((input) => {
                    const inputKey = functionInputKey(key, input.id);
                    nextDrafts[inputKey] ??= {
                      mode: "parameter",
                      value: input.type === "boolean" ? "false" : ""
                    };
                  });
                }
                setSelected(nextSelected);
                setDrafts(nextDrafts);
              }}
            />
            {enabled ? candidate.scalarInputs.map((input) => {
              const inputKey = functionInputKey(key, input.id);
              const draft = drafts[inputKey] ?? {
                mode: "parameter" as const,
                value: input.type === "boolean" ? "false" : ""
              };
              return (
                <div className="map-application__template-function-input" key={input.id}>
                  <span>{logicText(input.label, input.id)}</span>
                  <HTMLSelect
                    aria-label={`${input.id} ${i18n.t("map.templateFunctionInputSource")}`}
                    disabled={disabled}
                    onChange={(event) => setDrafts((current) => ({
                      ...current,
                      [inputKey]: {
                        ...draft,
                        mode: event.currentTarget.value as FunctionInputDraft["mode"]
                      }
                    }))}
                    options={[
                      {
                        label: i18n.t("map.templateFunctionParameter"),
                        value: "parameter"
                      },
                      {
                        label: i18n.t("map.templateFunctionConstant"),
                        value: "constant"
                      }
                    ]}
                    value={draft.mode}
                  />
                  {draft.mode === "constant" ? (
                    input.type === "boolean" ? (
                      <HTMLSelect
                        aria-label={`${input.id} ${i18n.t("map.templateFunctionConstant")}`}
                        disabled={disabled}
                        onChange={(event) => setDrafts((current) => ({
                          ...current,
                          [inputKey]: { ...draft, value: event.currentTarget.value }
                        }))}
                        options={[
                          { label: "false", value: "false" },
                          { label: "true", value: "true" }
                        ]}
                        value={draft.value || "false"}
                      />
                    ) : (
                      <InputGroup
                        aria-label={`${input.id} ${i18n.t("map.templateFunctionConstant")}`}
                        disabled={disabled}
                        onChange={(event) => setDrafts((current) => ({
                          ...current,
                          [inputKey]: { ...draft, value: event.currentTarget.value }
                        }))}
                        type={input.type === "number" ? "number" : "text"}
                        value={draft.value}
                      />
                    )
                  ) : (
                    <small>{i18n.t("map.templateFunctionGeneratedParameter")}</small>
                  )}
                </div>
              );
            }) : null}
          </div>
        );
      }) : (
        <Callout>{i18n.t("map.templateNoFunctionSearchArounds")}</Callout>
      )}
    </section>
  );
}

function buildConfiguration(
  candidates: readonly MapSearchAroundFunctionCandidate[],
  objectParameters: readonly Extract<MapTemplateParameter, { type: "object" }>[],
  selected: Readonly<Record<string, boolean>>,
  drafts: Readonly<Record<string, FunctionInputDraft>>
): {
  parameters: MapTemplateParameter[];
  searchArounds: MapTemplateFunctionSearchAround[];
  valid: boolean;
} {
  const parameters: MapTemplateParameter[] = [];
  const searchArounds: MapTemplateFunctionSearchAround[] = [];
  let valid = true;
  for (const parameter of objectParameters) {
    for (const candidate of candidates) {
      if (candidate.objectInput.objectTypeId !== parameter.objectTypeId) continue;
      const key = functionKey(parameter.id, candidate.definition.id);
      if (!selected[key]) continue;
      const argumentMappings: MapTemplateFunctionSearchAround["argumentMappings"] = {};
      for (const input of candidate.scalarInputs) {
        const draft = drafts[functionInputKey(key, input.id)] ?? {
          mode: "parameter" as const,
          value: ""
        };
        if (draft.mode === "parameter") {
          const parameterId = primitiveParameterId(candidate.definition.id, input.id);
          parameters.push({
            id: parameterId,
            name: logicText(input.label, input.id),
            type: mapPrimitiveType(input),
            required: input.required
          });
          argumentMappings[input.id] = { kind: "parameter", parameterId };
        } else {
          const value = constantValue(input, draft.value);
          if (value === undefined) {
            valid = false;
          } else {
            argumentMappings[input.id] = { kind: "constant", value };
          }
        }
      }
      searchArounds.push({
        id: `function-search-around-${safeId(key)}`,
        kind: "function",
        parameterId: parameter.id,
        functionId: candidate.definition.id,
        objectInputId: candidate.objectInput.id,
        outputId: candidate.output.id,
        argumentMappings
      });
    }
  }
  return {
    parameters: [...new Map(parameters.map((parameter) => [parameter.id, parameter])).values()],
    searchArounds,
    valid
  };
}

function mapPrimitiveType(input: LogicParameterDefinition): MapTemplatePrimitiveType {
  return input.type === "number" ? "double" : input.type === "boolean" ? "boolean" : "string";
}

function constantValue(
  input: LogicParameterDefinition,
  value: string
): string | number | boolean | undefined {
  if (input.type === "boolean") return value === "true";
  if (input.type === "number") {
    const number = Number(value);
    return value.trim() && Number.isFinite(number) ? number : undefined;
  }
  return value.trim() || (input.required ? undefined : "");
}

function functionKey(parameterId: string, functionId: string): string {
  return `${parameterId}:${functionId}`;
}

function functionInputKey(functionSelectionKey: string, inputId: string): string {
  return `${functionSelectionKey}:${inputId}`;
}

function primitiveParameterId(functionId: string, inputId: string): string {
  return `function-${safeId(functionId)}-${safeId(inputId)}`;
}

function safeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9_.-]+/g, "-");
}

function logicText(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const values = Object.values(value as Record<string, unknown>);
    const text = values.find((candidate) => typeof candidate === "string" && candidate.trim());
    if (typeof text === "string") return text.trim();
  }
  return fallback;
}
