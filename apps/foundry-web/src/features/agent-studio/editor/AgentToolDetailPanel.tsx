import { Callout, Tag } from "@blueprintjs/core";
import type { RegisteredToolDescriptor } from "#shared";
import type { RuntimeAgentResourceBinding } from "../model/resourceBinding";
import { AgentToolSurfaceLauncher } from "./AgentToolSurfaceBar";
import { ToolConfigShell } from "./ToolConfigPanels";

export function AgentToolDetailPanel({
  binding,
  description,
  icon,
  title,
  tool,
  onBack,
  onDelete
}: {
  binding: RuntimeAgentResourceBinding | null;
  description: string;
  icon: string;
  title: string;
  tool: RegisteredToolDescriptor;
  onBack: () => void;
  onDelete: () => void;
}) {
  return (
    <ToolConfigShell icon={icon} title={title} onBack={onBack} onDelete={onDelete}>
      <Callout icon="info-sign">{description}</Callout>
      <div className="agent-studio-editor__tool-detail-metadata">
        <Tag minimal>{tool.category}</Tag>
        <Tag minimal>{tool.permission}</Tag>
      </div>
      {tool.uiSurface ? (
        <div className="agent-studio-editor__tool-detail-surface" data-tool-surface={tool.uiSurface}>
          <AgentToolSurfaceLauncher binding={binding} tool={tool} />
        </div>
      ) : null}
      <code className="agent-studio-editor__tool-detail-id">{tool.name}</code>
    </ToolConfigShell>
  );
}
