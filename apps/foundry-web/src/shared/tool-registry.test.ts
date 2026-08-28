import { describe, expect, it } from "vitest";
import type { ToolboxDescriptor } from "#shared";

import {
  AGENT_STUDIO_TOOLBOX_ID,
  preferredAgentToolboxId,
  toolboxToolsPath
} from "./tool-registry";

function toolbox(id: string): ToolboxDescriptor {
  return {
    id,
    title: id,
    summary: "",
    permission: "read",
    categories: [],
    toolCount: 0,
    toolNames: [],
    keywords: []
  };
}

describe("tool registry", () => {
  it("prefers the Agent Studio toolbox regardless of registry order", () => {
    expect(preferredAgentToolboxId([
      toolbox("platform.core"),
      toolbox(AGENT_STUDIO_TOOLBOX_ID)
    ])).toBe(AGENT_STUDIO_TOOLBOX_ID);
  });

  it("falls back to the first registered toolbox and handles an empty registry", () => {
    expect(preferredAgentToolboxId([toolbox("platform.core")])).toBe("platform.core");
    expect(preferredAgentToolboxId([])).toBeNull();
  });

  it("encodes toolbox identifiers in the tool-list endpoint", () => {
    expect(toolboxToolsPath("tenant/agent tools")).toBe("/api/toolboxes/tenant%2Fagent%20tools/tools");
  });
});
