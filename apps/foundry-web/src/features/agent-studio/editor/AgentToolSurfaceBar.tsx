import type { ReactNode } from "react";
import type { RegisteredToolDescriptor } from "#shared";
import type { RuntimeAgentResourceBinding } from "../model/resourceBinding";
import { AgentPriceCalculator } from "../price-calculator/AgentPriceCalculator";
import { AgentCadPreviewTool } from "./AgentCadPreviewTool";
import type {AgentCadDrawing} from "../services/agentCadPreview";

type AgentToolSurface = {
  surfaceId: string;
  render: (binding: RuntimeAgentResourceBinding | null, tool: RegisteredToolDescriptor, cadDrawing?:AgentCadDrawing|null, conversationId?:string, cadResultIds?:readonly string[]) => ReactNode;
};

// Tool-owned UI belongs in this registry. Agent Studio only supplies the
// currently enabled tool names, so adding or removing a tool updates the top
// bar without editor-specific branches or duplicated lifecycle state.
const AGENT_TOOL_SURFACES: readonly AgentToolSurface[] = [
  {
    surfaceId: "cad_preview",
    render: (binding, tool, cadDrawing, conversationId, cadResultIds) => <AgentCadPreviewTool binding={binding} toolName={tool.name} source={cadDrawing} conversationId={conversationId} resultIds={cadResultIds}/>
  },
  {
    surfaceId: "price_calculator",
    render: (binding, tool) => <AgentPriceCalculator binding={binding} toolName={tool.name} />
  }
];

export function AgentToolSurfaceLauncher({
  binding,
  tool,
  cadDrawing,
  conversationId,
  cadResultIds
}: {
  binding: RuntimeAgentResourceBinding | null;
  tool: RegisteredToolDescriptor;
  cadDrawing?:AgentCadDrawing|null;
  conversationId?:string;
  cadResultIds?:readonly string[];
}) {
  const surface = AGENT_TOOL_SURFACES.find((candidate) => candidate.surfaceId === tool.uiSurface);
  return surface ? <>{surface.render(binding, tool, cadDrawing, conversationId, cadResultIds)}</> : null;
}

export function AgentToolSurfaceBar({
  binding,
  tools,
  toolNames,
  cadDrawing,
  conversationId,
  cadResultIds
}: {
  binding: RuntimeAgentResourceBinding | null;
  tools: RegisteredToolDescriptor[];
  toolNames: string[];
  cadDrawing?:AgentCadDrawing|null;
  conversationId?:string;
  cadResultIds?:readonly string[];
}) {
  const enabled = new Set(toolNames);
  return <>{tools
    .filter((tool) => enabled.has(tool.name) && AGENT_TOOL_SURFACES.some((surface) => surface.surfaceId === tool.uiSurface))
    .map((tool) => <span data-agent-tool-surface={tool.name} key={tool.name}>
      <AgentToolSurfaceLauncher binding={binding} tool={tool} cadDrawing={cadDrawing} conversationId={conversationId} cadResultIds={cadResultIds}/>
    </span>)}</>;
}
