import { Button, Icon, Tag } from "@blueprintjs/core";
import type { PlatformAgentKnowledgeSourceBinding } from "#shared/agents";
import { useI18n } from "../../../i18n/context";

export function BoundKnowledgeSourceRow({
  source,
  onRemove
}: {
  source: PlatformAgentKnowledgeSourceBinding;
  onRemove: (source: PlatformAgentKnowledgeSourceBinding) => void;
}) {
  const i18n = useI18n();
  return (
    <article className="agent-studio-editor__notepad-source selected">
      <Icon icon="document" />
      <div>
        <strong>{source.title}</strong>
        <small>{source.description || source.resourceId || source.sourceId}</small>
      </div>
      <div className="agent-studio-editor__notepad-source-actions">
        <Tag minimal icon="tick">{i18n.t("agentStudio.boundKnowledgeSource")}</Tag>
        <Button
          icon="cross"
          minimal
          small
          text={i18n.t("agentStudio.unbindKnowledgeSource")}
          onClick={() => onRemove(source)}
        />
      </div>
    </article>
  );
}
