import type {RegisteredToolDescriptor, ToolboxDescriptor} from "#shared";

export const PLATFORM_CORE_TOOLBOX: ToolboxDescriptor = {
  id: "platform.core",
  title: "Platform Core",
  summary: "Source-neutral core tools for validating platform runtime routing.",
  permission: "read",
  categories: ["platform", "diagnostics", "search"],
  toolCount: 2,
  toolNames: ["platform.echo", "search.evidence"],
  keywords: ["platform", "core", "smoke", "evidence"]
};

export const PLATFORM_CORE_ECHO_TOOL: RegisteredToolDescriptor = {
  name: "platform.echo",
  description: "Echoes input and reports the active source-neutral runtime.",
  permission: "read",
  category: "platform",
  toolboxId: PLATFORM_CORE_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      message: { type: "string" }
    }
  },
  outputHint: "A compact source-neutral platform diagnostic payload."
};

export const PLATFORM_CORE_EVIDENCE_TOOL: RegisteredToolDescriptor = {
  name: "search.evidence",
  description: "Returns a compact source-neutral evidence result for Logic and Workshop previews.",
  permission: "read",
  category: "search",
  toolboxId: PLATFORM_CORE_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string" },
      limit: { type: "number" }
    }
  },
  outputHint: "A compact semantic result with source-neutral evidence snippets."
};
