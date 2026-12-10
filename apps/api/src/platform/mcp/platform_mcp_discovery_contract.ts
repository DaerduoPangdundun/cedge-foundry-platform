import type { McpToolDefinition } from "#shared/mcp-protocol";

export const PLATFORM_MCP_SEARCH_TOOLS = "cedge_search_tools";
export const PLATFORM_MCP_DESCRIBE_TOOL = "cedge_describe_tool";
export const PLATFORM_MCP_EXECUTE_TOOL = "cedge_execute";
export const PLATFORM_MCP_DISCOVERY_INSTRUCTIONS = "Use cedge_search_tools to find currently authorized, executable tools for a task, then cedge_describe_tool to inspect the selected tool's exact input schema before calling its native name. Account-level tools may require {scope, input}; scope selects the project/resource for that call only. Discovery never executes business operations or grants access. Existing tools/list pagination remains available. Read/write/compute availability follows the actual OAuth grant and current platform permissions.";
export const PLATFORM_MCP_FOCUSED_CATALOG_INSTRUCTIONS = "The default tools/list contains Ontology, Data Connections, CAD and their project/file entry points. Search with cedge_search_tools for other authorized capabilities. Describe the selected tool to load its exact parameters, then pass its name and arguments to cedge_execute if it was not in the initial tool list. Pass the original {scope, input} envelope when required. Search and describe never execute a business operation or grant access.";

export const platformMcpExecuteToolDefinition: McpToolDefinition = {
  name: PLATFORM_MCP_EXECUTE_TOOL,
  title: "Execute a discovered CEDGE tool",
  description: "Call one authorized native tool using the exact name and arguments from cedge_describe_tool. Use this when the tool is not in the initial list. Preserve any {scope, input} envelope and version pins. The target's current access and execution policy apply.",
  inputSchema: { type: "object", additionalProperties: false, required: ["name", "arguments"], properties: {
    name: { type: "string", minLength: 1, maxLength: 512 }, arguments: { type: "object" }
  } },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
};

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
export const platformMcpDiscoveryToolDefinitions: McpToolDefinition[] = [
  {
    name: PLATFORM_MCP_SEARCH_TOOLS,
    title: "Find CEDGE tools for a task",
    description: "Find currently authorized and executable CEDGE tools using a task or English/Chinese keywords, such as DWG drawings, 2D CAD annotations, 3D modeling or quantity takeoff. Returns bounded short matches, not every input schema. Use cedge_describe_tool on a selected name, then call that native tool. This only searches the current catalog; it does not run CAD, calculations, uploads or changes.",
    inputSchema: { type: "object", additionalProperties: false, required: ["query"], properties: {
      query: { type: "string", minLength: 1, maxLength: 256, description: "Task or keywords, in English or Chinese. Use a more specific query if there are many matches." },
      limit: { type: "integer", minimum: 1, maximum: 20, default: 8 }
    } },
    outputSchema: { type: "object", additionalProperties: false, required: ["query", "matches", "matchedCount", "nextStep"], properties: {
      query: { type: "string" }, matchedCount: { type: "integer", minimum: 0 }, nextStep: { type: "string" },
      matches: { type: "array", maxItems: 20, items: { type: "object", additionalProperties: false,
        required: ["name", "title", "description", "readOnly", "destructive", "requiredInputs"], properties: {
          name: { type: "string" }, title: { type: "string" }, description: { type: "string", maxLength: 280 },
          readOnly: { type: "boolean" }, destructive: { type: "boolean" }, onDemand: { type: "boolean" },
          requiredInputs: { type: "array", items: { type: "string" } }
        } } }
    } },
    annotations
  },
  {
    name: PLATFORM_MCP_DESCRIBE_TOOL,
    title: "Read a CEDGE tool's exact parameters",
    description: "Read the complete current definition, input schema, output schema and annotations of one authorized, executable tool by its exact native name. Preserves account-level scope/input envelopes and required source/version pins. Inspect it before constructing a call; never guess project IDs, file IDs or pins. Does not execute the described tool or expand permissions.",
    inputSchema: { type: "object", additionalProperties: false, required: ["name"], properties: {
      name: { type: "string", minLength: 1, maxLength: 512, description: "Exact tool name returned by cedge_search_tools or tools/list." }
    } },
    outputSchema: { type: "object", additionalProperties: false, required: ["tool", "nextStep"], properties: {
      tool: { type: "object", required: ["name", "inputSchema"], properties: {
        name: { type: "string" }, title: { type: "string" }, description: { type: "string" }, inputSchema: { type: "object" },
        outputSchema: { type: "object" }, annotations: { type: "object" }, _meta: { type: "object" }
      } }, nextStep: { type: "string" }, onDemand: { type: "boolean" }
    } },
    annotations
  }
];
