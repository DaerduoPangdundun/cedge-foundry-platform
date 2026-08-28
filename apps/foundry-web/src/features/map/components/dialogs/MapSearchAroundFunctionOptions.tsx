import { Button, HTMLSelect, Icon, InputGroup } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type {
  MapSearchAroundFunctionCandidate,
  MapSearchAroundScalarValues
} from "../../model/templates/mapSearchAroundFunction";

export function MapSearchAroundFunctionOptions({
  candidates,
  disabled,
  onRun
}: {
  candidates: readonly MapSearchAroundFunctionCandidate[];
  disabled: boolean;
  onRun: (
    candidate: MapSearchAroundFunctionCandidate,
    values: MapSearchAroundScalarValues
  ) => void;
}) {
  const i18n = useI18n();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  return (
    <div className="map-application__search-around-functions">
      {candidates.map((candidate) => {
        const values = functionValues(candidate, drafts);
        return (
          <section key={`${candidate.definition.id}:${candidate.definition.version}`}>
            <header>
              <Icon icon="function" />
              <span>
                <strong>{logicText(candidate.definition.title, candidate.definition.id)}</strong>
                <small>
                  {i18n.t("map.functionVersion", {
                    version: candidate.definition.version
                  })}
                </small>
              </span>
            </header>
            {candidate.scalarInputs.map((input) => {
              const key = inputKey(candidate, input.id);
              const value = drafts[key] ?? (input.type === "boolean" ? "false" : "");
              return (
                <label key={input.id}>
                  <span>
                    {logicText(input.label, input.id)}
                    {input.required ? " *" : ""}
                  </span>
                  {input.type === "boolean" ? (
                    <HTMLSelect
                      disabled={disabled}
                      onChange={(event) => setDrafts((current) => ({
                        ...current,
                        [key]: event.currentTarget.value
                      }))}
                      options={[
                        { label: "false", value: "false" },
                        { label: "true", value: "true" }
                      ]}
                      value={value}
                    />
                  ) : (
                    <InputGroup
                      disabled={disabled}
                      onChange={(event) => setDrafts((current) => ({
                        ...current,
                        [key]: event.currentTarget.value
                      }))}
                      type={input.type === "number" ? "number" : "text"}
                      value={value}
                    />
                  )}
                </label>
              );
            })}
            <Button
              disabled={disabled || !values}
              intent="primary"
              onClick={() => values && onRun(candidate, values)}
              small
              text={i18n.t("map.runFunction")}
            />
          </section>
        );
      })}
    </div>
  );
}

function functionValues(
  candidate: MapSearchAroundFunctionCandidate,
  drafts: Readonly<Record<string, string>>
): MapSearchAroundScalarValues | null {
  const values: Record<string, string | number | boolean> = {};
  for (const input of candidate.scalarInputs) {
    const raw = drafts[inputKey(candidate, input.id)]
      ?? (input.type === "boolean" ? "false" : "");
    if (!raw.trim() && input.type !== "boolean") {
      if (input.required) return null;
      continue;
    }
    if (input.type === "number") {
      const value = Number(raw);
      if (!Number.isFinite(value)) return null;
      values[input.id] = value;
    } else if (input.type === "boolean") {
      values[input.id] = raw === "true";
    } else {
      values[input.id] = raw;
    }
  }
  return values;
}

function inputKey(candidate: MapSearchAroundFunctionCandidate, inputId: string): string {
  return `${candidate.definition.id}:${candidate.definition.version}:${inputId}`;
}

function logicText(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const localized = Object.values(value as Record<string, unknown>)
      .find((candidate) => typeof candidate === "string" && candidate.trim());
    if (typeof localized === "string") return localized.trim();
  }
  return fallback;
}
