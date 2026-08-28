import type {
  ToolboxDescriptor,
  ToolboxId,
  ToolboxListResponse,
  ToolboxToolsResponse
} from "#shared";

import { apiGet } from "./api";

export const AGENT_STUDIO_TOOLBOX_ID: ToolboxId = "platform.agent-studio";
export const TOOLBOX_REGISTRY_PATH = "/api/toolboxes";

export function toolboxToolsPath(toolboxId: ToolboxId): string {
  return `${TOOLBOX_REGISTRY_PATH}/${encodeURIComponent(toolboxId)}/tools`;
}

export function preferredAgentToolboxId(toolboxes: readonly ToolboxDescriptor[]): ToolboxId | null {
  return toolboxes.find((toolbox) => toolbox.id === AGENT_STUDIO_TOOLBOX_ID)?.id
    ?? toolboxes[0]?.id
    ?? null;
}

export function fetchToolboxRegistry(signal?: AbortSignal): Promise<ToolboxListResponse> {
  return apiGet<ToolboxListResponse>(TOOLBOX_REGISTRY_PATH, signal ? { signal } : undefined);
}

export function fetchToolboxTools(toolboxId: ToolboxId, signal?: AbortSignal): Promise<ToolboxToolsResponse> {
  return apiGet<ToolboxToolsResponse>(toolboxToolsPath(toolboxId), signal ? { signal } : undefined);
}
