import { Button, Icon, Tag } from "@blueprintjs/core";
import type { PlatformAgentApplicationVariable } from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import { studioCopy } from "../model/copy";
import type { ApplicationVariableKind } from "../model/types";

export function ApplicationStateSection({
  activeApplicationVariableId,
  agentVariables,
  applicationVariableMenuOpen,
  onOpenApplicationVariable,
  onSelectApplicationVariable,
  onToggleApplicationVariableMenu
}: {
  activeApplicationVariableId: string | null;
  agentVariables: PlatformAgentApplicationVariable[];
  applicationVariableMenuOpen: boolean;
  onOpenApplicationVariable: (kind: ApplicationVariableKind) => void;
  onSelectApplicationVariable: (variable: PlatformAgentApplicationVariable) => void;
  onToggleApplicationVariableMenu: () => void;
}) {
  const i18n = useI18n();
  const copy = studioCopy(i18n);

  return (
    <section className="agent-studio-editor__config-section compact">
      <header>
        <strong>{copy.applicationState}</strong>
        <span><Icon icon="info-sign" size={12} /></span>
        <Icon icon="chevron-up" />
      </header>
      <p>{i18n.t("agentStudio.applicationStateDescription")}</p>
      <div className="agent-studio-editor__variable-control">
        <Button
          fill
          icon="plus"
          onClick={onToggleApplicationVariableMenu}
          text={i18n.t("agentStudio.addApplicationVariable")}
        />
        {applicationVariableMenuOpen ? (
          <div className="agent-studio-editor__variable-menu" role="menu">
            <button aria-label={i18n.t("agentStudio.string")} onClick={() => onOpenApplicationVariable("string")} type="button">
              <span className="agent-studio-editor__variable-menu-icon string">"</span>
              <strong>{i18n.t("agentStudio.string")}</strong>
            </button>
            <button aria-label={i18n.t("agentStudio.objectSet")} onClick={() => onOpenApplicationVariable("objectSet")} type="button">
              <span className="agent-studio-editor__variable-menu-icon object">
                <Icon icon="cube" />
              </span>
              <strong>{i18n.t("agentStudio.objectSet")}</strong>
            </button>
          </div>
        ) : null}
      </div>
      {agentVariables.length ? (
        <div className="agent-studio-editor__variable-list">
          {agentVariables.map((variable) => (
            <button
              className={variable.variableId === activeApplicationVariableId ? "active" : ""}
              key={variable.variableId}
              onClick={() => onSelectApplicationVariable(variable)}
              type="button"
            >
              <Icon icon={variable.kind === "objectSet" ? "cube" : "variable"} />
              <span>{variable.name}</span>
              <Tag minimal intent={variable.accessMode === "READ_WRITE" ? "warning" : "none"}>
                {i18n.t(variable.accessMode === "READ_WRITE" ? "agentStudio.readWrite" : "agentStudio.readOnly")}
              </Tag>
              {variable.savedObjectSetId ? <Tag minimal intent="success">{i18n.t("agentStudio.savedObjectSet")}</Tag> : null}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
