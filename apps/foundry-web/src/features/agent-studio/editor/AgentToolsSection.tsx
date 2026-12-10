import { Button, Icon } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import { studioCopy } from "../model/copy";

export function AgentToolsSection({ agentToolNames, configuredToolTitle, openConfiguredTool, toolIcon, onOpenToolCatalog }: {
  agentToolNames: string[];
  configuredToolTitle: (toolName: string) => string;
  openConfiguredTool: (toolName: string) => void;
  toolIcon: (toolName: string) => string;
  onOpenToolCatalog: () => void;
}) {
  const i18n = useI18n();
  const copy = studioCopy(i18n);
  return <section className="agent-studio-editor__config-section compact">
    <header><strong>{copy.tools}</strong><span><Icon icon="info-sign" size={12} /></span><Icon icon="chevron-up" /></header>
    <p>{i18n.t("agentStudio.toolsDescription")}</p>
    <div className="agent-studio-editor__tool-control">
      {agentToolNames.length ? <div className="agent-studio-editor__tool-list">
        {agentToolNames.map((toolName) => <div className="agent-studio-editor__tool-list-item" key={toolName}>
          <button className="agent-studio-editor__tool-open" onClick={() => openConfiguredTool(toolName)} type="button">
            <Icon icon={toolIcon(toolName) as never} />
            <span>{configuredToolTitle(toolName)}</span>
            <Icon icon="chevron-right" size={12} />
          </button>
        </div>)}
      </div> : null}
      <Button fill icon="plus" text={i18n.t("agentStudio.addTool")} onClick={onOpenToolCatalog} />
    </div>
  </section>;
}
