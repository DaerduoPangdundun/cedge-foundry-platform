import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { projectOperationContributions } from "../../platform/projects/operations/project_operations.js";
import { ontologyOperationContributions } from "../../ontology/operations/ontology_operations.js";
import { actionOperationContributions } from "../../actions/operations/action_operations.js";
import { logicOperationContributions, LOGIC_OPERATION_OWNER } from "../../platform/logic/operations/logic_operations.js";
import {logicApplicationComputeOperation} from "../../platform/logic/operations/logic_application_operation.js";
import {logicApplicationClosedComputeOperation} from "../../platform/logic/operations/logic_application_closed_operation.js";
import { attachPlatformCoreExecutionOperations } from "./platform_core_runtime_execution_operations.js";
import { modelStudioOperationContributions } from "../../platform/models/operations/model_studio_operations.js";
import { sqlStudioOperationContributions } from "../../platform/sql-studio/operations/sql_studio_operations.js";
import {assetGraphOperationContributions} from "../../asset_graph/operations/asset_graph_operations.js";
import {resourceManagementOperationContributions} from "../../platform/resource-management/operations/resource_management_operations.js";
import {analysisOperationContributions} from "../../platform/analysis/operations/analysis_operations.js";
import {documentContentOperationContributions} from "../../platform/document-content/operations/document_content_operations.js";
import {simulationOperationContributions} from "../../platform/simulation/operations/simulation_operations.js";

/** Core capabilities register their own domain operations after services and identity have been composed. */
export function attachPlatformCoreFoundationOperations(services: PlatformRuntimeServices, auth?: PlatformAuthService): void {
  attachPlatformCoreExecutionOperations(services, auth);
  const registry = services.tools?.operations;
  if (!registry || !services.projects) return;
  const authority = { projects: () => services.projects, auth: () => auth };
  if (services.simulation?.readProjection) {
    const simulation = simulationOperationContributions({...authority, simulation: () => services.simulation});
    registry.replaceOwner(simulation.owner, simulation.operations);
  }
  if (services.documentContent?.read) {
    const documents = documentContentOperationContributions({...authority, documentContent: () => services.documentContent});
    registry.replaceOwner(documents.owner, documents.operations);
  }
  if (services.resourceManagement?.readProjectProjection) {
    const resources = resourceManagementOperationContributions({...authority, resourceManagement: () => services.resourceManagement});
    registry.replaceOwner(resources.owner, resources.operations);
  }
  if (services.assetGraph?.readProjection) {
    const graph = assetGraphOperationContributions({...authority, assetGraph: () => services.assetGraph});
    registry.replaceOwner(graph.owner, graph.operations);
  }
  if (services.modelStudio?.snapshot) {
    const models = modelStudioOperationContributions({...authority, modelStudio: () => services.modelStudio});
    registry.replaceOwner(models.owner, models.operations);
  }
  if (services.sqlStudio?.readSnapshot && services.sqlStudio.queryReadOnly) {
    const sql = sqlStudioOperationContributions({...authority, sqlStudio: () => services.sqlStudio});
    registry.replaceOwner(sql.owner, sql.operations);
  }
  const projects = projectOperationContributions(authority);
  registry.replaceOwner(projects.owner, projects.operations);
  if (services.ontology && services.objects) {
    const ontology = ontologyOperationContributions({ ...authority, ontology: () => services.ontology, objects: () => services.objects });
    registry.replaceOwner(ontology.owner, ontology.operations);
    if (services.analysis?.read) {
      const analysis = analysisOperationContributions({...authority, analysis: () => services.analysis, ontology: () => services.ontology, objects: () => services.objects});
      registry.replaceOwner(analysis.owner, analysis.operations);
    }
  }
  if (services.actions) {
    const actions = actionOperationContributions({ ...authority, actions: () => services.actions, objects: () => services.objects,
      ontology: () => services.ontology, foundryConfig: () => services.foundryConfig, persistence: () => services.persistence,
      proposals: () => services.writeProposals, dryRuns: () => services.writeDryRuns, executions: () => services.writeExecutions });
    registry.replaceOwner(actions.owner, actions.operations);
  }
  if (services.logic) {
    const logicServices={...authority,logic:()=>services.logic,objects:()=>services.objects};
    registry.replaceOwner(LOGIC_OPERATION_OWNER, [...logicOperationContributions(logicServices),logicApplicationComputeOperation(logicServices),logicApplicationClosedComputeOperation(logicServices)]);
  }
}
