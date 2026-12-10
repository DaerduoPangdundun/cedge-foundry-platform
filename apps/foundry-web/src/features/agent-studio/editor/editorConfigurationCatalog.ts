import type { MessageKey } from "../../../i18n";
import { CAD_BOQ_TOOL_PRESENTATION } from "./agentCadBoqToolPresentation";

export const AGENT_STUDIO_TOOL_PRESENTATION: Record<string, {
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  icon: string;
}> = {
  ...CAD_BOQ_TOOL_PRESENTATION,
  "agent.georeference_drawing": {
    titleKey: "agentStudio.tool.georeferenceDrawing",
    descriptionKey: "agentStudio.tool.georeferenceDrawingDescription",
    icon: "map-marker"
  },
  "agent.plan_readonly_task": {
    titleKey: "agentStudio.tool.planReadonlyTask",
    descriptionKey: "agentStudio.tool.planReadonlyTaskDescription",
    icon: "list"
  },
  "agent.ocr_drawing_page": {
    titleKey: "agentStudio.tool.ocrDrawingPage",
    descriptionKey: "agentStudio.tool.ocrDrawingPageDescription",
    icon: "search-text"
  },
  "agent.inspect_drawing_document": {
    titleKey: "agentStudio.tool.inspectDrawingDocument",
    descriptionKey: "agentStudio.tool.inspectDrawingDocumentDescription",
    icon: "document"
  },
  "agent.apply_action": {
    titleKey: "agentStudio.tool.applyAction",
    descriptionKey: "agentStudio.tool.applyActionDescription",
    icon: "edit"
  },
  "agent.call_function": {
    titleKey: "agentStudio.tool.callFunction",
    descriptionKey: "agentStudio.tool.callFunctionDescription",
    icon: "function"
  },
  "agent.list_action_types": {
    titleKey: "agentStudio.tool.listActionTypes",
    descriptionKey: "agentStudio.tool.listActionTypesDescription",
    icon: "endorsed"
  },
  "agent.list_agents": {
    titleKey: "agentStudio.tool.listAgents",
    descriptionKey: "agentStudio.tool.listAgentsDescription",
    icon: "chat"
  },
  "agent.list_applications": {
    titleKey: "agentStudio.tool.listApplications",
    descriptionKey: "agentStudio.tool.listApplicationsDescription",
    icon: "applications"
  },
  "agent.list_workshop": {
    titleKey: "agentStudio.tool.listWorkshop",
    descriptionKey: "agentStudio.tool.listWorkshopDescription",
    icon: "applications"
  },
  "agent.list_analysis": {
    titleKey: "agentStudio.tool.listAnalysis",
    descriptionKey: "agentStudio.tool.listAnalysisDescription",
    icon: "timeline-line-chart"
  },
  "agent.list_sql_studio": {
    titleKey: "agentStudio.tool.listSqlStudio",
    descriptionKey: "agentStudio.tool.listSqlStudioDescription",
    icon: "database"
  },
  "agent.list_model_studio": {
    titleKey: "agentStudio.tool.listModelStudio",
    descriptionKey: "agentStudio.tool.listModelStudioDescription",
    icon: "learning"
  },
  "agent.list_data_connections": {
    titleKey: "agentStudio.tool.listDataConnections",
    descriptionKey: "agentStudio.tool.listDataConnectionsDescription",
    icon: "database"
  },
  "agent.query_connection_records": {
    titleKey: "agentStudio.tool.queryConnectionRecords",
    descriptionKey: "agentStudio.tool.queryConnectionRecordsDescription",
    icon: "inbox"
  },
  "agent.list_pipelines": {
    titleKey: "agentStudio.tool.listPipelines",
    descriptionKey: "agentStudio.tool.listPipelinesDescription",
    icon: "flow-linear"
  },
  "agent.list_foundry_config": {
    titleKey: "agentStudio.tool.listFoundryConfig",
    descriptionKey: "agentStudio.tool.listFoundryConfigDescription",
    icon: "endorsed"
  },
  "agent.list_code": {
    titleKey: "agentStudio.tool.listCode",
    descriptionKey: "agentStudio.tool.listCodeDescription",
    icon: "code"
  },
  "agent.list_logic_functions": {
    titleKey: "agentStudio.tool.listLogicFunctions",
    descriptionKey: "agentStudio.tool.listLogicFunctionsDescription",
    icon: "function"
  },
  "agent.list_mcp_tools": {
    titleKey: "agentStudio.tool.listMcpTools",
    descriptionKey: "agentStudio.tool.listMcpToolsDescription",
    icon: "box"
  },
  "agent.list_model_resources": {
    titleKey: "agentStudio.tool.listModelResources",
    descriptionKey: "agentStudio.tool.listModelResourcesDescription",
    icon: "learning"
  },
  "agent.list_object_providers": {
    titleKey: "agentStudio.tool.listObjectProviders",
    descriptionKey: "agentStudio.tool.listObjectProvidersDescription",
    icon: "cube"
  },
  "agent.list_project_resources": {
    titleKey: "agentStudio.tool.listProjectResources",
    descriptionKey: "agentStudio.tool.listProjectResourcesDescription",
    icon: "folder-open"
  },
  "agent.list_resource_management": {
    titleKey: "agentStudio.tool.listResourceManagement",
    descriptionKey: "agentStudio.tool.listResourceManagementDescription",
    icon: "panel-stats"
  },
  "agent.list_runtime_state": {
    titleKey: "agentStudio.tool.listRuntimeState",
    descriptionKey: "agentStudio.tool.listRuntimeStateDescription",
    icon: "history"
  },
  "agent.list_workflow_lineage": {
    titleKey: "agentStudio.tool.listWorkflowLineage",
    descriptionKey: "agentStudio.tool.listWorkflowLineageDescription",
    icon: "data-lineage"
  },
  "agent.list_asset_graph": {
    titleKey: "agentStudio.tool.listAssetGraph",
    descriptionKey: "agentStudio.tool.listAssetGraphDescription",
    icon: "graph"
  },
  "agent.query_objects": {
    titleKey: "agentStudio.tool.queryObjects",
    descriptionKey: "agentStudio.tool.queryObjectsDescription",
    icon: "cube"
  },
  "agent.read_resource_file": {
    titleKey: "agentStudio.tool.readResourceFile",
    descriptionKey: "agentStudio.tool.readResourceFileDescription",
    icon: "document-open"
  },
  "agent.inspect_excel": {
    titleKey: "agentStudio.tool.inspectExcel",
    descriptionKey: "agentStudio.tool.inspectExcelDescription",
    icon: "th"
  },
  "agent.inspect_pdf": {
    titleKey: "agentStudio.tool.inspectPdf",
    descriptionKey: "agentStudio.tool.inspectPdfDescription",
    icon: "document"
  },
  "agent.search_platform_context": {
    titleKey: "agentStudio.tool.searchPlatformContext",
    descriptionKey: "agentStudio.tool.searchPlatformContextDescription",
    icon: "search"
  },
  "agent.search_long_turn_memory": {
    titleKey: "agentStudio.tool.searchLongTurnMemory",
    descriptionKey: "agentStudio.tool.searchLongTurnMemoryDescription",
    icon: "search"
  },
  "agent.update_application_variable": {
    titleKey: "agentStudio.tool.updateVariable",
    descriptionKey: "agentStudio.tool.updateVariableDescription",
    icon: "variable"
  },
  "agent.request_clarification": {
    titleKey: "agentStudio.tool.requestClarification",
    descriptionKey: "agentStudio.tool.requestClarificationDescription",
    icon: "help"
  },
  "agent.commands": {
    titleKey: "agentStudio.tool.commands",
    descriptionKey: "agentStudio.tool.commandsDescription",
    icon: "console"
  },
  "agent.query_geotemporal_series": {
    titleKey: "agentStudio.tool.queryGeotemporal",
    descriptionKey: "agentStudio.tool.queryGeotemporalDescription",
    icon: "timeline-area-chart"
  }
};

export const QUERY_OBJECT_VARIANTS: Array<{
  id: string;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  recommended?: boolean;
}> = [
  {
    id: "sql",
    titleKey: "agentStudio.tool.queryObjects.sql",
    descriptionKey: "agentStudio.tool.queryObjects.sqlDescription",
    recommended: true
  },
  {
    id: "dsl",
    titleKey: "agentStudio.tool.queryObjects.dsl",
    descriptionKey: "agentStudio.tool.queryObjects.dslDescription"
  }
];

export type CommandCatalogAppId = "local" | "objectExplorer" | "vertex";

export type CommandCatalogEntry = {
  id: string;
  appId: CommandCatalogAppId;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  documentationKey: MessageKey;
  icon: string;
  requiresApproval: boolean;
  targetApp: string;
};

export const COMMAND_CATALOG_APPS: Array<{ id: CommandCatalogAppId; titleKey: MessageKey; icon: string }> = [
  { id: "local", titleKey: "agentStudio.commandApp.local", icon: "dot" },
  { id: "objectExplorer", titleKey: "agentStudio.commandApp.objectExplorer", icon: "search" },
  { id: "vertex", titleKey: "agentStudio.commandApp.vertex", icon: "git-branch" }
];

export const COMMAND_CATALOG: CommandCatalogEntry[] = ([
  {
    id: "visualize_with_vega",
    appId: "local",
    titleKey: "agentStudio.command.visualizeWithVega",
    descriptionKey: "agentStudio.command.visualizeWithVegaDescription",
    documentationKey: "agentStudio.command.visualizeWithVegaDocumentation",
    icon: "timeline-area-chart",
    requiresApproval: true,
    targetApp: "paired-app"
  },
  {
    id: "analysis_context",
    appId: "objectExplorer",
    titleKey: "agentStudio.command.analysisContext",
    descriptionKey: "agentStudio.command.analysisContextDescription",
    documentationKey: "agentStudio.command.analysisContextDocumentation",
    icon: "document"
  },
  {
    id: "object_type_lookup",
    appId: "objectExplorer",
    titleKey: "agentStudio.command.objectTypeLookup",
    descriptionKey: "agentStudio.command.objectTypeLookupDescription",
    documentationKey: "agentStudio.command.objectTypeLookupDocumentation",
    icon: "cube"
  },
  {
    id: "object_type_search",
    appId: "objectExplorer",
    titleKey: "agentStudio.command.objectTypeSearch",
    descriptionKey: "agentStudio.command.objectTypeSearchDescription",
    documentationKey: "agentStudio.command.objectTypeSearchDocumentation",
    icon: "search"
  },
  {
    id: "ontology_sql",
    appId: "objectExplorer",
    titleKey: "agentStudio.command.ontologySql",
    descriptionKey: "agentStudio.command.ontologySqlDescription",
    documentationKey: "agentStudio.command.ontologySqlDocumentation",
    icon: "database"
  },
  {
    id: "update_analysis_path",
    appId: "objectExplorer",
    titleKey: "agentStudio.command.updateAnalysisPath",
    descriptionKey: "agentStudio.command.updateAnalysisPathDescription",
    documentationKey: "agentStudio.command.updateAnalysisPathDocumentation",
    icon: "path"
  },
  {
    id: "add_objects_to_graph",
    appId: "vertex",
    titleKey: "agentStudio.command.addObjectsToGraph",
    descriptionKey: "agentStudio.command.addObjectsToGraphDescription",
    documentationKey: "agentStudio.command.addObjectsToGraphDocumentation",
    icon: "add-to-artifact"
  },
  {
    id: "advanced_search_around",
    appId: "vertex",
    titleKey: "agentStudio.command.advancedSearchAround",
    descriptionKey: "agentStudio.command.advancedSearchAroundDescription",
    documentationKey: "agentStudio.command.advancedSearchAroundDocumentation",
    icon: "layout-auto"
  },
  {
    id: "find_and_select_nodes",
    appId: "vertex",
    titleKey: "agentStudio.command.findAndSelectNodes",
    descriptionKey: "agentStudio.command.findAndSelectNodesDescription",
    documentationKey: "agentStudio.command.findAndSelectNodesDocumentation",
    icon: "selection"
  }
] satisfies Array<
  Omit<CommandCatalogEntry, "requiresApproval" | "targetApp"> &
  Partial<Pick<CommandCatalogEntry, "requiresApproval" | "targetApp">>
>).map((command) => ({
  requiresApproval: false,
  targetApp: "paired-app",
  ...command
}));
