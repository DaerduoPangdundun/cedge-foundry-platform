import type { McpToolSurfaceRecord } from "#shared/mcp";
import { PROJECT_OPERATIONS } from "../projects/operations/project_operation_contract.js";
import { PROJECT_CREATE_OPERATION } from "../projects/operations/project_create_operation.js";
import { FILE_OPERATIONS } from "../projects/file-operations/file_operation_contract.js";
import { FILE_UPLOAD_OPERATIONS } from "../projects/file-operations/file_upload_contract.js";

const entryOperations = new Set<string>([
  PROJECT_CREATE_OPERATION, PROJECT_OPERATIONS.catalog, PROJECT_OPERATIONS.inspect, PROJECT_OPERATIONS.resources,
  PROJECT_OPERATIONS.search, PROJECT_OPERATIONS.resource, PROJECT_OPERATIONS.files,
  FILE_OPERATIONS.catalog, FILE_OPERATIONS.inspect, ...Object.values(FILE_UPLOAD_OPERATIONS),
]);

/** Public defaults cover the three requested workflows and the project/file steps they use. */
export function isCoreMcpOperation(name: string): boolean {
  return entryOperations.has(name) || name.startsWith("platform.ontology.") || name.startsWith("platform.action.")
    || name.startsWith("platform.data-connection.") || name.startsWith("platform.cad.");
}

export function isCoreMcpTool(tool: McpToolSurfaceRecord): boolean {
  return tool.kind === "ontology_object_query" || tool.kind === "ontology_action" ||
    (tool.kind === "platform_operation" && isCoreMcpOperation(tool.source.id));
}
