import { Button, InputGroup, Tag } from "@blueprintjs/core";
import { useState } from "react";
import type { PlatformAgentApplicationVariable } from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import type { AgentDebugVariableSource } from "../hooks/useAgentDebugApplicationState";

export function AgentDebugApplicationStatePanel({
  sources,
  values,
  variables,
  onReset,
  onResetVariable,
  onValueChange
}: {
  sources: Record<string, AgentDebugVariableSource>;
  values: Record<string, string>;
  variables: PlatformAgentApplicationVariable[];
  onReset: () => void;
  onResetVariable: (variableId: string) => void;
  onValueChange: (variableId: string, value: string) => void;
}) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  if (!variables.length) return null;

  const overrideCount = variables.filter((variable) => (
    Object.prototype.hasOwnProperty.call(values, variable.variableId)
  )).length;

  return (
    <div className="agent-studio-editor__debug-state-control">
      <Button
        active={open}
        aria-label={i18n.t("agentStudio.debugApplicationState")}
        icon="variable"
        minimal
        small
        onClick={() => setOpen((current) => !current)}
      />
      {open ? (
        <section
          aria-label={i18n.t("agentStudio.debugApplicationState")}
          className="agent-studio-editor__debug-state-panel"
        >
          <header>
            <span>
              <strong>{i18n.t("agentStudio.debugApplicationState")}</strong>
              <small>{i18n.t("agentStudio.debugApplicationStateDescription")}</small>
            </span>
            <Button
              disabled={!overrideCount}
              minimal
              small
              text={i18n.t("agentStudio.resetDebugApplicationState")}
              onClick={onReset}
            />
          </header>
          <div className="agent-studio-editor__debug-state-fields">
            {variables.map((variable) => {
              const overridden = Object.prototype.hasOwnProperty.call(values, variable.variableId);
              const configuredValue = variable.kind === "objectSet"
                ? variable.savedObjectSetId ?? ""
                : typeof variable.defaultValue === "string"
                  ? variable.defaultValue
                  : "";
              return (
                <label key={variable.variableId}>
                  <span>
                    <strong>{variable.name}</strong>
                    <Tag minimal>{variable.kind === "objectSet"
                      ? i18n.t("agentStudio.objectSet")
                      : i18n.t("agentStudio.string")}</Tag>
                    {overridden ? (
                      <Tag minimal intent={sources[variable.variableId] === "agent" ? "success" : "primary"}>
                        {i18n.t(
                          sources[variable.variableId] === "agent"
                            ? "agentStudio.debugAgentUpdate"
                            : "agentStudio.debugOverride"
                        )}
                      </Tag>
                    ) : null}
                  </span>
                  <span className="agent-studio-editor__debug-state-input">
                    <InputGroup
                      aria-label={i18n.t("agentStudio.debugVariableValue", { variable: variable.name })}
                      fill
                      placeholder={variable.kind === "objectSet"
                        ? i18n.t("agentStudio.debugObjectSetPlaceholder")
                        : i18n.t("agentStudio.debugStringPlaceholder")}
                      value={overridden ? values[variable.variableId] : configuredValue}
                      onChange={(event) => onValueChange(variable.variableId, event.currentTarget.value)}
                    />
                    <Button
                      aria-label={i18n.t("agentStudio.resetDebugVariable", { variable: variable.name })}
                      disabled={!overridden}
                      icon="reset"
                      minimal
                      small
                      onClick={() => onResetVariable(variable.variableId)}
                    />
                  </span>
                </label>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}
