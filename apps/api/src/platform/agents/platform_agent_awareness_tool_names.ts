export const PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME = "agent.search_platform_context";
export const PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME = "agent.search_long_turn_memory";
export const PLATFORM_AGENT_LIST_AGENTS_TOOL_NAME = "agent.list_agents";
export const PLATFORM_AGENT_LIST_APPLICATIONS_TOOL_NAME = "agent.list_applications";
export const PLATFORM_AGENT_LIST_WORKSHOP_TOOL_NAME = "agent.list_workshop";
export const PLATFORM_AGENT_LIST_ANALYSIS_TOOL_NAME = "agent.list_analysis";
export const PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL_NAME = "agent.list_sql_studio";
export const PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL_NAME = "agent.list_model_studio";
export const PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL_NAME = "agent.list_data_connections";
export const PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL_NAME = "agent.query_connection_records";
export const PLATFORM_AGENT_LIST_PIPELINES_TOOL_NAME = "agent.list_pipelines";
export const PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL_NAME = "agent.list_foundry_config";
export const PLATFORM_AGENT_LIST_CODE_TOOL_NAME = "agent.list_code";
export const PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL_NAME = "agent.list_logic_functions";
export const PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL_NAME = "agent.list_mcp_tools";
export const PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL_NAME = "agent.list_asset_graph";
export const PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL_NAME = "agent.list_model_resources";
export const PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL_NAME = "agent.list_action_types";
export const PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL_NAME = "agent.list_workflow_lineage";
export const PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME = "agent.list_project_resources";
export const PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL_NAME = "agent.list_object_providers";
export const PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL_NAME = "agent.list_resource_management";
export const PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL_NAME = "agent.list_runtime_state";
export const PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME = "agent.read_resource_file";
export const PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME = "agent.inspect_excel";
export const PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME = "agent.inspect_pdf";
export const PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME = "agent.list_session_files";
export const PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME = "agent.read_session_file";
export const PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME = "agent.search_session_knowledge";
export const PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME = "agent.inspect_session_excel";
export const PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME = "agent.inspect_session_pdf";

export const PLATFORM_AGENT_SESSION_SCOPED_TOOL_NAMES = [
  PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME,
  PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME
] as const;

const PLATFORM_AGENT_SESSION_SCOPED_TOOL_NAME_SET = new Set<string>(PLATFORM_AGENT_SESSION_SCOPED_TOOL_NAMES);
const PLATFORM_AGENT_LEGACY_SESSION_SCOPED_TOOL_NAME_SET = new Set<string>([
  "agent.compare_session_invoice_customs"
]);

export function isPlatformAgentSessionScopedToolName(toolName: string): boolean {
  return PLATFORM_AGENT_SESSION_SCOPED_TOOL_NAME_SET.has(toolName) ||
    PLATFORM_AGENT_LEGACY_SESSION_SCOPED_TOOL_NAME_SET.has(toolName);
}
