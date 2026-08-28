import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentHarnessRunRecord,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentJobRecord,
  PlatformAgentRunRecord,
  PlatformAgentRunRequest
} from "#shared/agents";
import type { AnalysisWorkspaceResponse } from "#shared/analysis";
import type { SqlStudioWorkspaceResponse } from "#shared/sql-studio";
import type { ModelStudioWorkspaceResponse } from "#shared/models";
import {
  normalizeWorkshopDraftPayload,
  WORKSHOP_DRAFT_SCHEMA_VERSION,
  type WorkshopDraftPayload,
  type WorkshopDraftRecord,
  type WorkshopPublishedAppRecord
} from "#shared/workshop";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { PlatformApplicationsResponse } from "#shared/applications";
import type { PlatformAssetGraphResponse } from "#shared/asset-graph";
import type { PipelineGraphResponse } from "#shared/pipeline";
import type {
  FoundryConfigDraftRecord,
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigWorkspaceResponse
} from "#shared/foundry-config";
import type {
  CodeBranch,
  CodeBuildRecord,
  CodeChangeSummary,
  CodeCheck,
  CodeLineage,
  CodeProjectContext,
  CodeRepository
} from "#shared/code";
import type { PlatformModelResourceRegistryResponse } from "#shared/model-resources";
import type { ActionTypeDefinition, ActionTypeRegistryResponse } from "#shared/actions";
import type { McpToolSurfaceResponse } from "#shared/mcp";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformSearchResponse } from "#shared/runtime";
import type {
  PlatformLogicService,
  PlatformActionService,
  PlatformAnalysisService,
  PlatformAssetGraphService,
  PlatformMcpService,
  PlatformModelStudioService,
  PlatformApplicationRegistryService,
  PlatformDataConnectionService,
  PlatformFoundryConfigService,
  PlatformFoundryCodeService,
  PlatformMemoryService,
  PlatformModelResourceRegistryService,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformPipelineService,
  PlatformSqlStudioService,
  PlatformSystemService,
  PlatformWorkshopService,
  PlatformWorkflowLineageService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformResourceManagementService } from "../resource-management/platform_resource_management.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import {
  createPlatformAgentAwarenessProvider,
  platformAgentAwarenessTraceMetadata,
  renderPlatformAgentAwarenessForModel,
  type PlatformAgentAwarenessAgentOperations
} from "./platform_agent_awareness_context.js";

const PROJECT_ID = "demo-manufacturing-ops";
const SECOND_PROJECT_ID = "supply-chain-control";

function project(projectId: string, name: string): PlatformProjectRecord {
  return {
    projectId,
    name,
    description: `${name} description`,
    portfolio: "Operations",
    role: "owner",
    status: "active",
    icon: "projects",
    createdAt: "2026-06-01T00:00:00.000Z",
    createdBy: "operator-1",
    updatedAt: "2026-06-01T00:00:00.000Z",
    updatedBy: "operator-1",
    tags: ["ops"],
    members: []
  };
}

function resource(
  projectId: string,
  resourceId: string,
  name: string,
  resourceType: string,
  section: string
): PlatformProjectResourceRecord {
  return {
    projectId,
    resourceId,
    name,
    resourceType,
    section,
    kind: "workspace",
    status: "active",
    icon: "document",
    createdAt: "2026-06-01T00:00:00.000Z",
    createdBy: "operator-1",
    updatedAt: "2026-06-01T00:00:00.000Z",
    updatedBy: "operator-1",
    tags: [resourceType]
  };
}

function actionType(
  id: string,
  projectId: string,
  objectTypeId: string,
  updatedResourceId = `${projectId}-action-resource`
): ActionTypeDefinition {
  return {
    id,
    version: "1",
    title: id === "action.update-supplier-risk" ? "Update Supplier Risk" : "Create Maintenance Case",
    description: "Governed action visible to Agent Studio.",
    projectId,
    resourceId: updatedResourceId,
    resourceType: "runtime-action",
    projectBinding: {
      projectId,
      resourceId: updatedResourceId,
      resourceType: "runtime-action"
    },
    operation: id,
    objectTypes: [objectTypeId],
    ontology: {
      primaryObjectType: objectTypeId,
      affectedObjectTypes: [objectTypeId],
      effectObjectTypes: [objectTypeId]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
    parameters: [{
      id: "status",
      label: "Status",
      type: "string",
      required: true
    }],
    validationRules: [],
    effects: [{
      id: `${id}.effect`,
      kind: "update",
      target: objectTypeId,
      description: "Updates the governed object."
    }],
    requiredToolboxes: ["platform.agent-studio"],
    authorization: {
      allowedRoles: ["operator"]
    },
    executor: {
      name: "proposal_only",
      supported: false,
      notes: []
    },
    guardrails: ["proposal_required"]
  };
}

function actionRegistry(actionTypes: ActionTypeDefinition[]): ActionTypeRegistryResponse {
  return {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-06-19T00:00:00.000Z",
    version: "actions-test",
    summary: {
      actionTypes: actionTypes.length,
      executorV0Supported: actionTypes.filter((action) => action.executionMode === "executor_v0" && action.executor?.supported).length,
      blocked: actionTypes.filter((action) => action.executionMode === "blocked").length,
      approvalRequired: actionTypes.filter((action) => action.approvalRequired).length,
      roleProtected: actionTypes.filter((action) => Boolean(action.authorization?.allowedRoles?.length)).length,
      markingProtected: 0
    },
    actionTypes,
    configuration: {
      configured: true,
      root: "test-actions",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      roleBasedAuthorization: true,
      markingBasedAuthorization: false,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function mcpToolSurfaceResponse(projectId: string): McpToolSurfaceResponse {
  const isSecondProject = projectId === SECOND_PROJECT_ID;
  const objectTypeId = isSecondProject ? "Supplier" : "Machine";
  const tools: McpToolSurfaceResponse["tools"] = [{
    id: `mcp.ontology.object-query.${objectTypeId}`,
    name: `ontology.query_${objectTypeId.toLowerCase()}`,
    title: { default: `Query ${objectTypeId}` },
    description: { default: `Query ${objectTypeId} objects.` },
    kind: "ontology_object_query",
    source: { kind: "ontology_registry", id: objectTypeId, objectTypeId },
    schema: {
      inputs: [{ id: "query", label: { default: "Query" }, type: "string", required: false }],
      outputs: []
    },
    governance: {
      permission: "read",
      executionMode: "read_only",
      approvalRequired: false,
      destructive: false
    },
    ontology: { objectTypeIds: [objectTypeId] },
    projectBinding: {
      projectId,
      resourceId: `${projectId}-ontology`,
      resourceType: "ontology"
    },
    endpoints: [{ method: "POST", path: "/api/objects/query" }],
    tags: ["ontology", objectTypeId]
  }, {
    id: `mcp.agent.function.${projectId}.risk-agent`,
    name: `agent.run_${projectId}_risk_agent`,
    title: { default: isSecondProject ? "Supplier Risk MCP Agent" : "Operations MCP Agent" },
    description: { default: "Run a published Agent Studio function through MCP." },
    kind: "agent_function",
    source: { kind: "agent_studio", id: `${projectId}.risk-agent`, functionId: `${projectId}.risk-agent` },
    schema: {
      inputs: [{ id: "query", label: { default: "Query" }, type: "string", required: true }],
      outputs: []
    },
    governance: {
      permission: "read",
      executionMode: "read_only",
      approvalRequired: false,
      destructive: false
    },
    ontology: { objectTypeIds: [objectTypeId] },
    publicationSurfaces: ["mcp_server"],
    projectBinding: {
      projectId,
      resourceId: isSecondProject ? "agent-supply-risk" : "agent-1",
      resourceType: "runtime-agent"
    },
    endpoints: [{ method: "POST", path: "/api/logic/runs" }],
    tags: ["agent-studio", "mcp"],
    updatedAt: "2026-06-19T00:00:00.000Z"
  }];
  return {
    ok: true,
    kind: "mcp_tool_surface",
    generatedAt: "2026-06-19T00:00:00.000Z",
    version: "mcp-test-v1",
    projectId,
    summary: {
      total: tools.length,
      ontologyObjectQueries: 1,
      ontologyActions: 0,
      logicFunctions: 0,
      agentFunctions: 1,
      runtimeTools: 0,
      readOnly: 2,
      writeCapable: 0
    },
    tools,
    gaps: [],
    nextActions: ["Use MCP surface for tool discovery."]
  };
}

function dataConnectionRegistry(projectId: string): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-19T00:00:00.000Z",
    version: `registry-${projectId}`,
    summary: {
      sources: 1,
      syncs: 1,
      agents: 1,
      webhooks: 1,
      ready: 4,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [{
      id: `${projectId}-source`,
      name: `${projectId} source`,
      kind: "database",
      status: "ready",
      runtime: "postgres_client",
      system: "PostgreSQL",
      description: "Project source.",
      owner: "operator-1",
      authMode: "platform_persistence",
      ontologyDataSources: [`ontology:${projectId}:supplier`],
      capabilities: ["discover_schema", "preview_records"],
      syncIds: [`${projectId}-sync`],
      agentIds: [`${projectId}-agent`],
      webhookIds: [`${projectId}-webhook`],
      health: {
        configured: true,
        lastCheckedAt: "2026-06-19T00:00:00.000Z",
        summary: "Ready",
        diagnostics: []
      }
    }],
    sourceInstances: [{
      instanceId: `${projectId}-source-instance`,
      sourceId: `${projectId}-source`,
      sourceName: `${projectId} source`,
      kind: "database",
      status: "ready",
      runtime: "postgres_client",
      system: "PostgreSQL",
      owner: "operator-1",
      authMode: "platform_persistence",
      ontologyDataSources: [`ontology:${projectId}:supplier`],
      capabilityIds: ["discover_schema", "preview_records"],
      syncIds: [`${projectId}-sync`],
      agentIds: [`${projectId}-agent`],
      webhookIds: [`${projectId}-webhook`],
      health: {
        configured: true,
        lastCheckedAt: "2026-06-19T00:00:00.000Z",
        summary: "Ready",
        diagnostics: []
      },
      createdAt: "2026-06-18T00:00:00.000Z",
      updatedAt: "2026-06-19T00:00:00.000Z",
      credentialBoundary: {
        mode: "platform_persistence",
        configured: true,
        reference: `data-connection:${projectId}:credential`,
        status: "configured"
      },
      provenance: {
        provider: "registry_projection",
        registryVersion: `registry-${projectId}`,
        configurationMode: "configured_overlay"
      }
    }],
    sourceTypes: [],
    syncs: [{
      id: `${projectId}-sync`,
      sourceId: `${projectId}-source`,
      name: `${projectId} sync`,
      mode: "incremental",
      status: "ready",
      target: "Supplier",
      description: "Sync suppliers.",
      schedule: "0 * * * *",
      rows: 128,
      tools: ["schema", "preview"],
      blockers: [],
      objectRefs: ["Supplier"]
    }],
    agents: [{
      id: `${projectId}-agent`,
      sourceId: `${projectId}-source`,
      name: `${projectId} connector agent`,
      runtime: "node_api",
      status: "ready",
      host: "connector.local",
      capabilities: ["sync"],
      diagnostics: []
    }],
    webhooks: [{
      id: `${projectId}-webhook`,
      sourceId: `${projectId}-source`,
      name: `${projectId} webhook`,
      direction: "outbound",
      status: "ready",
      endpointPolicy: "dry_run",
      actionTypes: ["notify"],
      guardrails: ["dry_run_only"],
      description: "Webhook."
    }],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "platform secret store",
      writebackPolicy: "proposal_required",
      audit: ["no secret values exposed"]
    },
    gaps: [],
    nextActions: [`Monitor ${projectId} sync freshness.`]
  };
}

function analysisWorkspaceResponse(projectId: string): AnalysisWorkspaceResponse {
  const isSecondProject = projectId === SECOND_PROJECT_ID;
  const objectTypeId = isSecondProject ? "Supplier" : "Machine";
  const relatedObjectTypeId = isSecondProject ? "Part" : "WorkOrder";
  const linkTypeId = isSecondProject ? "supplier_supplies_part" : "machine_has_work_order";
  const scenarioId = isSecondProject ? "scenario.supplier-risk" : "scenario.machine-quality";
  return {
    ok: true,
    kind: "analysis_workspace",
    generatedAt: "2026-06-19T00:00:00.000Z",
    ontologyVersion: `${projectId}-analysis-v1`,
    summary: {
      objectTypes: 2,
      links: 1,
      dataSources: 2,
      queryPatterns: 2,
      scenarios: 1,
      savedObjectSets: 1,
      totalSamples: isSecondProject ? 96 : 72
    },
    objectMetrics: [{
      objectTypeId,
      label: { default: isSecondProject ? "Supplier" : "Machine" },
      category: isSecondProject ? "Supply Chain" : "Manufacturing",
      propertyCount: isSecondProject ? 9 : 7,
      linkCount: 1,
      implementedLinkCount: 1,
      sourceCount: 1,
      sampleCount: isSecondProject ? 64 : 48,
      dataSourceIds: [`${projectId}-source`],
      queryPatternIds: [`${objectTypeId.toLowerCase()}-risk-query`],
      scenarioIds: [scenarioId],
      linkTypeIds: [linkTypeId],
      objectSet: {
        savedObjectSetId: `analysis-object-set:${projectId}:${objectTypeId}`,
        sourceObjectSetId: `analysis-source-set:${projectId}:${objectTypeId}`,
        objectTypeId,
        total: isSecondProject ? 64 : 48,
        membershipVersion: `${projectId}:${objectTypeId}:v1`,
        securityPolicyId: "analysis-default"
      }
    }, {
      objectTypeId: relatedObjectTypeId,
      label: { default: relatedObjectTypeId },
      category: isSecondProject ? "Supply Chain" : "Manufacturing",
      propertyCount: 5,
      linkCount: 1,
      implementedLinkCount: 1,
      sourceCount: 1,
      sampleCount: isSecondProject ? 32 : 24,
      dataSourceIds: [`${projectId}-related-source`],
      queryPatternIds: [`${relatedObjectTypeId.toLowerCase()}-query`],
      scenarioIds: [],
      linkTypeIds: [linkTypeId]
    }],
    relationshipMetrics: [{
      linkTypeId,
      label: { default: isSecondProject ? "Supplier supplies part" : "Machine has work order" },
      fromObjectTypeId: objectTypeId,
      toObjectTypeId: relatedObjectTypeId,
      cardinality: "one_to_many",
      implemented: true,
      sampleCount: isSecondProject ? 80 : 52,
      dataSourceIds: [`${projectId}-relationships`],
      queryPatternIds: [`${objectTypeId.toLowerCase()}-risk-query`],
      scenarioIds: [scenarioId]
    }],
    scenarioMetrics: [{
      scenarioId,
      title: isSecondProject ? "Supplier Risk Analysis" : "Machine Quality Analysis",
      status: "active",
      riskLevel: isSecondProject ? "high" : "medium",
      writeCapable: isSecondProject,
      primaryObjectTypeId: objectTypeId,
      objectTypeIds: [objectTypeId, relatedObjectTypeId],
      linkTypeIds: [linkTypeId],
      actionTypeIds: isSecondProject ? ["action.update-supplier-risk"] : ["action.create-maintenance-case"]
    }],
    objects: [],
    relationships: [],
    scenarios: [],
    warnings: isSecondProject ? ["Supplier analysis uses a stale ObjectSet snapshot"] : []
  };
}

function sqlStudioWorkspaceResponse(projectId: string): SqlStudioWorkspaceResponse {
  const isSecondProject = projectId === SECOND_PROJECT_ID;
  const rawTableId = isSecondProject ? "supplier_events" : "machine_events";
  const analyticsTableId = isSecondProject ? "supplier_risk_summary" : "machine_quality_summary";
  return {
    ok: true,
    kind: "sql_studio_workspace",
    generatedAt: "2026-06-19T00:00:00.000Z",
    project: {
      id: projectId,
      name: isSecondProject ? "Supply Chain Control" : "Manufacturing Ops",
      path: `/Operations/${projectId}`,
      owner: "operator-1"
    },
    folders: [{
      id: "raw_data",
      name: "raw_data",
      path: `/Operations/${projectId}/raw_data`,
      tables: [{
        id: rawTableId,
        name: rawTableId,
        path: `/Operations/${projectId}/raw_data/${rawTableId}`,
        folder: "raw_data",
        rid: `ri.foundry.main.dataset.${projectId}.${rawTableId}`,
        columns: [
          { id: "id", label: "id", type: "string" },
          { id: "status", label: "status", type: "string" }
        ],
        rows: [{ id: `${projectId}-row-1`, status: "active" }],
        createdAt: "2026-06-18T00:00:00.000Z",
        updatedAt: "2026-06-19T00:00:00.000Z",
        rowCount: isSecondProject ? 512 : 256,
        sizeLabel: isSecondProject ? "32 KB" : "16 KB"
      }]
    }, {
      id: "analytics_tables",
      name: "analytics_tables",
      path: `/Operations/${projectId}/analytics_tables`,
      tables: [{
        id: analyticsTableId,
        name: isSecondProject ? "Supplier Risk Summary" : "Machine Quality Summary",
        path: `/Operations/${projectId}/analytics_tables/${analyticsTableId}`,
        folder: "analytics_tables",
        rid: `ri.foundry.main.dataset.${projectId}.${analyticsTableId}`,
        columns: [
          { id: "bucket", label: "bucket", type: "string" },
          { id: "count", label: "count", type: "long" }
        ],
        rows: [{ bucket: "high", count: isSecondProject ? 9 : 3 }],
        createdAt: "2026-06-19T00:30:00.000Z",
        updatedAt: "2026-06-19T01:00:00.000Z",
        rowCount: isSecondProject ? 18 : 12,
        sizeLabel: "5 KB",
        inputs: [rawTableId],
        updatedVia: "SQL query"
      }]
    }],
    worksheets: [{
      id: `${projectId}-worksheet-summary`,
      name: isSecondProject ? "Supplier risk worksheet" : "Machine quality worksheet",
      scope: "project",
      location: "analytics_tables",
      sql: `CREATE OR REPLACE TABLE ${analyticsTableId} AS SELECT status, count(*) FROM ${rawTableId} GROUP BY status`,
      version: 2,
      savedAt: isSecondProject ? "2026-06-19T02:00:00.000Z" : "2026-06-19T01:30:00.000Z",
      versions: [{
        version: 2,
        sql: `CREATE OR REPLACE TABLE ${analyticsTableId} AS SELECT status, count(*) FROM ${rawTableId} GROUP BY status`,
        savedAt: isSecondProject ? "2026-06-19T02:00:00.000Z" : "2026-06-19T01:30:00.000Z"
      }]
    }],
    history: [{
      id: `${projectId}-history-summary`,
      label: "Snapshot created",
      status: "succeeded",
      durationMs: isSecondProject ? 8200 : 6200,
      startedAt: isSecondProject ? "2026-06-19T02:00:00.000Z" : "2026-06-19T01:30:00.000Z",
      completedAt: isSecondProject ? "2026-06-19T02:00:08.200Z" : "2026-06-19T01:30:06.200Z",
      worksheetId: `${projectId}-worksheet-summary`,
      resultTableId: analyticsTableId
    }],
    builds: [{
      id: `${projectId}-build-summary`,
      datasetId: analyticsTableId,
      datasetName: isSecondProject ? "Supplier Risk Summary" : "Machine Quality Summary",
      status: "succeeded",
      startedAt: isSecondProject ? "2026-06-19T02:00:00.000Z" : "2026-06-19T01:30:00.000Z",
      completedAt: isSecondProject ? "2026-06-19T02:00:08.200Z" : "2026-06-19T01:30:06.200Z",
      durationMs: isSecondProject ? 8200 : 6200,
      stages: [{ id: "run", label: "Ran SQL transform", status: "succeeded", durationMs: isSecondProject ? 8200 : 6200 }]
    }],
    lineage: {
      nodes: [{
        id: rawTableId,
        label: rawTableId,
        kind: "uploaded-dataset"
      }, {
        id: analyticsTableId,
        label: isSecondProject ? "Supplier Risk Summary" : "Machine Quality Summary",
        kind: "transform"
      }],
      edges: [{
        id: `${projectId}-sql-lineage`,
        from: rawTableId,
        to: analyticsTableId
      }]
    }
  };
}

function modelStudioWorkspaceResponse(projectId: string): ModelStudioWorkspaceResponse {
  const isSecondProject = projectId === SECOND_PROJECT_ID;
  const modelId = isSecondProject ? "supplier-risk-forecast" : "machine-quality-forecast";
  const versionId = `${modelId}-v1`;
  const jobId = `${projectId}-training-${isSecondProject ? "supplier-risk" : "machine-quality"}`;
  const datasetId = isSecondProject ? "supplier-risk-training" : "machine-quality-training";
  const updatedAt = isSecondProject ? "2026-06-19T03:00:00.000Z" : "2026-06-19T02:30:00.000Z";
  return {
    ok: true,
    kind: "model_studio_workspace",
    generatedAt: "2026-06-19T00:00:00.000Z",
    runtime: {
      status: "configured",
      endpoint: isSecondProject ? "http://127.0.0.1:8302" : "http://127.0.0.1:8301",
      isolation: "external_worker",
      executionMode: "training_worker",
      trainingExecutionSupported: true,
      defaultFrameworks: ["sklearn", "xgboost"],
      artifactRoot: `/model-artifacts/${projectId}`,
      diagnostics: isSecondProject ? ["Supplier model runtime requires drift review"] : []
    },
    summary: {
      models: 1,
      publishedModels: 1,
      trainingJobs: 1,
      runningJobs: 0,
      failedJobs: 0
    },
    models: [{
      modelId,
      name: isSecondProject ? "Supplier Risk Forecast" : "Machine Quality Forecast",
      description: isSecondProject ? "Forecasts supplier risk movement." : "Forecasts machine quality events.",
      status: "published",
      taskType: isSecondProject ? "classification" : "forecasting",
      createdAt: "2026-06-18T00:00:00.000Z",
      updatedAt,
      createdBy: "operator-1",
      projectBinding: {
        projectId,
        resourceId: modelId,
        resourceType: "model",
        resourceName: isSecondProject ? "Supplier Risk Forecast" : "Machine Quality Forecast"
      },
      latestVersionId: versionId,
      versions: [{
        versionId,
        modelId,
        status: "published",
        framework: "xgboost",
        createdAt: updatedAt,
        createdBy: "operator-1",
        artifactUri: `s3://model-artifacts/${projectId}/${versionId}`,
        adapter: {
          kind: "python",
          entrypoint: "predict.py"
        },
        inputSchema: [
          { id: "entity_id", label: "entity_id", type: "string", required: true },
          { id: "event_count", label: "event_count", type: "integer", required: true }
        ],
        outputSchema: [
          { id: "score", label: "score", type: "double", required: true }
        ],
        metrics: [
          { id: "auc", label: "AUC", value: isSecondProject ? 0.91 : 0.87, direction: "higher_is_better" }
        ],
        trainingJobId: jobId
      }],
      consumers: [{
        kind: "pipeline-builder",
        name: isSecondProject ? "Supplier risk scoring pipeline" : "Machine quality scoring pipeline",
        resourceId: `${projectId}-pipeline`
      }]
    }],
    trainingJobs: [{
      jobId,
      name: isSecondProject ? "Supplier risk model training" : "Machine quality model training",
      status: "succeeded",
      taskType: isSecondProject ? "classification" : "forecasting",
      framework: "xgboost",
      createdAt: "2026-06-18T00:00:00.000Z",
      updatedAt,
      createdBy: "operator-1",
      projectBinding: {
        projectId,
        resourceId: jobId,
        resourceType: "model-training-job",
        resourceName: isSecondProject ? "Supplier risk model training" : "Machine quality model training"
      },
      inputDataset: {
        datasetId,
        projectId,
        resourceId: `${projectId}-training-dataset`,
        resourceType: "upload-files",
        name: isSecondProject ? "Supplier risk training" : "Machine quality training",
        path: `/Operations/${projectId}/training/${datasetId}`,
        rowCount: isSecondProject ? 4096 : 2048,
        schema: [
          { id: "entity_id", label: "entity_id", type: "string", required: true },
          { id: "event_count", label: "event_count", type: "integer", required: true },
          { id: "score", label: "score", type: "double", required: true }
        ]
      },
      targetColumn: "score",
      featureColumns: ["entity_id", "event_count"],
      trainSplit: 0.8,
      validationSplit: 0.2,
      metrics: [
        { id: "auc", label: "AUC", value: isSecondProject ? 0.91 : 0.87, direction: "higher_is_better" }
      ],
      outputModelId: modelId,
      outputVersionId: versionId,
      runtimeJobRef: `runtime-${jobId}`,
      runtimeArtifactUri: `s3://model-artifacts/${projectId}/${versionId}`,
      diagnostics: isSecondProject ? ["Supplier risk model needs drift review"] : []
    }],
    nextActions: [isSecondProject ? "Review supplier risk drift" : "Schedule quality model drift check"]
  };
}

function applicationRegistryResponse(projectId: string): PlatformApplicationsResponse {
  const isSecondProject = projectId === SECOND_PROJECT_ID;
  const publishedAt = isSecondProject ? "2026-06-19T08:00:00.000Z" : "2026-06-18T08:00:00.000Z";
  const objectTypeId = isSecondProject ? "Supplier" : "Machine";
  return {
    ok: true,
    kind: "platform_applications",
    generatedAt: "2026-06-19T00:00:00.000Z",
    total: 2,
    apps: [{
      applicationId: `workshop:${projectId}-ops-app`,
      producer: "workshop",
      producerAppId: `${projectId}-ops-app`,
      selectionType: "platformApplication",
      title: isSecondProject ? "Supplier Control App" : "Manufacturing Ops App",
      description: "Published Workshop operational app.",
      projectId,
      resourceId: `${projectId}-workshop`,
      resourceType: "runtime-workshop",
      projectBinding: {
        projectId,
        resourceId: `${projectId}-workshop`,
        resourceType: "runtime-workshop"
      },
      status: "published",
      publishedAt,
      publishedBy: "operator-1",
      version: 4,
      access: {
        mode: "project_members",
        inheritedProjectAccess: true,
        members: [],
        updatedAt: publishedAt,
        updatedBy: "operator-1"
      },
      audit: {
        events: 3,
        lastEventType: "published",
        lastEventAt: publishedAt,
        lastActor: "operator-1"
      },
      references: {
        ontologyObjectTypes: [objectTypeId],
        savedObjectSets: [`${projectId}-saved-set`],
        actionTypes: [`${projectId}-action`],
        tools: []
      },
      assetReferences: [{
        kind: "ontology_object_type",
        id: objectTypeId,
        label: objectTypeId,
        source: "workshop.published",
        sourceId: `${projectId}-ops-app`
      }],
      counts: {
        objectTypes: 1,
        savedObjectSets: 1,
        actionTypes: 1,
        tools: 0,
        variables: 2,
        widgets: 3
      },
      source: {
        kind: "workshop_published_app",
        route: `/api/workshop/apps/${projectId}-ops-app`,
        capabilityId: "core.workshop"
      }
    }, {
      applicationId: `agent:${projectId}-agent-app`,
      producer: "agent",
      producerAppId: `${projectId}-agent-app`,
      selectionType: "platformApplication",
      title: isSecondProject ? "Supplier Risk Agent App" : "Operations Agent App",
      description: "Published Agent Studio app surface.",
      projectId,
      resourceId: isSecondProject ? "agent-supply-risk" : "agent-1",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId,
        resourceId: isSecondProject ? "agent-supply-risk" : "agent-1",
        resourceType: "runtime-agent"
      },
      status: "published",
      publishedAt,
      publishedBy: "operator-1",
      version: 2,
      updatedAt: publishedAt,
      updatedBy: "operator-1",
      references: {
        ontologyObjectTypes: [objectTypeId],
        savedObjectSets: [],
        actionTypes: [],
        tools: ["agent.query_objects"]
      },
      assetReferences: [{
        kind: "tool",
        id: "agent.query_objects",
        label: "Query objects",
        source: "agent.published",
        sourceId: `${projectId}-agent-app`
      }],
      counts: {
        objectTypes: 1,
        savedObjectSets: 0,
        actionTypes: 0,
        tools: 1,
        variables: 1,
        widgets: 0
      },
      source: {
        kind: "agent_published_app",
        route: `/api/agents/apps/${projectId}-agent-app`,
        capabilityId: "core.agents"
      }
    }],
    summary: {
      apps: 2,
      workshop: 1,
      agents: 1,
      workbench: 0,
      objectTypes: 1,
      savedObjectSets: 1,
      actionTypes: 1,
      tools: 1
    },
    provenance: {
      source: "platform.application-registry",
      producers: ["workshop", "agent"],
      diagnostics: [`${projectId} application producer diagnostic`]
    }
  };
}

function workshopPayload(projectId: string): WorkshopDraftPayload {
  const isSecondProject = projectId === SECOND_PROJECT_ID;
  const objectTypeId = isSecondProject ? "Supplier" : "Machine";
  return normalizeWorkshopDraftPayload({
    schemaVersion: WORKSHOP_DRAFT_SCHEMA_VERSION,
    id: `${projectId}-ops-workshop`,
    name: isSecondProject ? "Supplier Control Workshop" : "Manufacturing Workshop",
    description: "Coordinate operational review.",
    variables: [{
      id: `${projectId}-object-set`,
      name: `${objectTypeId} set`,
      type: { kind: "object_set", objectTypeIds: [objectTypeId] },
      definition: {
        kind: "ontology_object_set",
        objectTypeIds: [objectTypeId],
        savedObjectSetId: `${projectId}-saved-set`
      }
    }],
    widgets: [{
      id: `${projectId}-object-table`,
      kind: "objectTable",
      name: "Objects",
      inputs: { objects: { variableId: `${projectId}-object-set` } },
      outputs: {},
      configuration: {}
    }, {
      id: `${projectId}-action-form`,
      kind: "actionForm",
      name: "Action",
      inputs: { objects: { variableId: `${projectId}-object-set` } },
      outputs: {},
      configuration: { actionTypeId: `${projectId}-action` }
    }],
    layout: {
      pages: [{
        id: "main",
        title: "Main",
        root: {
          id: "main:root",
          kind: "container",
          direction: "columns",
          children: [
            { id: `${projectId}-object-table:slot`, kind: "widget", widgetId: `${projectId}-object-table` },
            { id: `${projectId}-action-form:slot`, kind: "widget", widgetId: `${projectId}-action-form` }
          ]
        }
      }],
      overlays: []
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
      theme: "system"
    }
  });
}

function workshopValidation() {
  return {
    ok: true,
    generatedAt: "2026-06-19T00:00:00.000Z",
    summary: {
      variables: 1,
      savedObjectSets: 1,
      widgets: 2,
      objectTypes: 1,
      actions: 1,
      toolboxes: 0,
      tools: 0,
      errors: 0,
      warnings: 0
    },
    issues: []
  };
}

function workshopDraftRecord(projectId: string): WorkshopDraftRecord {
  const isSecondProject = projectId === SECOND_PROJECT_ID;
  return {
    draftId: `${projectId}-workshop-draft`,
    appId: `${projectId}-ops-workshop`,
    projectId,
    resourceId: `${projectId}-workshop`,
    resourceType: "runtime-workshop",
    projectBinding: {
      projectId,
      resourceId: `${projectId}-workshop`,
      resourceType: "runtime-workshop"
    },
    title: isSecondProject ? "Supplier Control Workshop" : "Manufacturing Workshop",
    purpose: "Coordinate operational review.",
    payload: workshopPayload(projectId),
    createdAt: "2026-06-18T00:00:00.000Z",
    updatedAt: isSecondProject ? "2026-06-19T03:00:00.000Z" : "2026-06-19T02:00:00.000Z",
    savedBy: "operator-1",
    version: isSecondProject ? 4 : 3
  };
}

function workshopPublishedRecord(projectId: string): WorkshopPublishedAppRecord {
  const draft = workshopDraftRecord(projectId);
  const isSecondProject = projectId === SECOND_PROJECT_ID;
  const publishedAt = isSecondProject ? "2026-06-19T04:00:00.000Z" : "2026-06-19T03:00:00.000Z";
  return {
    ...draft,
    publishedAt,
    publishedBy: "operator-1",
    draftVersion: draft.version,
    version: isSecondProject ? 7 : 6,
    notes: "Published operational review surface.",
    approvalId: `${projectId}-workshop-approval`,
    sharePolicy: {
      mode: "project_members",
      inheritedProjectAccess: true,
      members: [],
      updatedAt: publishedAt,
      updatedBy: "operator-1"
    },
    auditTrail: [{
      eventId: `${projectId}-workshop-published`,
      eventType: "published",
      at: publishedAt,
      actor: "operator-1",
      version: isSecondProject ? 7 : 6,
      draftVersion: draft.version,
      message: "Published operational review surface."
    }],
    versionHistory: [{
      version: isSecondProject ? 7 : 6,
      draftVersion: draft.version,
      title: draft.title,
      purpose: draft.purpose,
      payload: draft.payload,
      publishedAt,
      publishedBy: "operator-1",
      notes: "Published operational review surface.",
      validation: workshopValidation()
    }],
    validation: workshopValidation()
  };
}

function modelResourceRegistry(): PlatformModelResourceRegistryResponse {
  return {
    ok: true,
    kind: "model_resource_registry",
    generatedAt: "2026-06-19T00:00:00.000Z",
    assets: [{
      assetId: "gpt-route",
      displayName: "GPT Route",
      kind: "chat",
      provider: "openai",
      providerModel: "registered-chat-model",
      capabilities: ["chat", "tools"],
      status: "enabled",
      scope: { type: "platform" },
      source: { kind: "aip_control", id: "gpt-route" },
      updatedAt: "2026-06-19T00:00:00.000Z"
    }, {
      assetId: "embed-route",
      displayName: "Route Embeddings",
      kind: "embedding",
      provider: "local",
      providerModel: "google/siglip2-base-patch16-224",
      capabilities: ["embeddings"],
      status: "enabled",
      scope: { type: "platform" },
      source: { kind: "aip_control", id: "embed-route" },
      updatedAt: "2026-06-19T00:00:00.000Z"
    }],
    endpoints: [{
      endpointId: "gpt-route:primary",
      assetId: "gpt-route",
      displayName: "GPT Route endpoint",
      protocol: "openai_chat",
      provider: "openai",
      apiBase: "https://api.openai.com/v1",
      authMode: "bearer_secret_ref",
      credentialRefs: [{ kind: "platform_secret_ref", purpose: "aip_model_api_key", ref: "secret:gpt-route", scope: "platform", status: "configured" }],
      status: "enabled",
      source: { kind: "aip_control", id: "gpt-route" },
      updatedAt: "2026-06-19T00:00:00.000Z"
    }, {
      endpointId: "embed-route:primary",
      assetId: "embed-route",
      displayName: "Route Embeddings endpoint",
      protocol: "input_only_embeddings",
      provider: "local",
      apiBase: "http://127.0.0.1:8200",
      apiPath: "/v1/embeddings/text",
      requestFormat: "input_only",
      authMode: "none",
      status: "enabled",
      source: { kind: "aip_control", id: "embed-route" },
      updatedAt: "2026-06-19T00:00:00.000Z"
    }],
    bindings: [{
      bindingId: "aip_logic_chat:platform-default",
      capability: "aip_logic_chat",
      scope: { type: "platform" },
      assetId: "gpt-route",
      endpointId: "gpt-route:primary",
      default: true,
      source: { kind: "aip_control", id: "gpt-route" },
      updatedAt: "2026-06-19T00:00:00.000Z"
    }, {
      bindingId: "semantic_embedding:platform-default",
      capability: "semantic_embedding",
      scope: { type: "platform" },
      assetId: "embed-route",
      endpointId: "embed-route:primary",
      default: true,
      source: { kind: "aip_control", id: "embed-route" },
      updatedAt: "2026-06-19T00:00:00.000Z"
    }],
    vectorIndexes: [{
      indexId: "vector-index:embed-route:default",
      displayName: "Route Embeddings default vector index",
      embeddingAssetId: "embed-route",
      embeddingEndpointId: "embed-route:primary",
      vectorStore: "milvus",
      collectionName: "platform_embeddings_embed_route",
      dimension: 768,
      distanceMetric: "COSINE",
      scope: { type: "platform" },
      source: { kind: "aip_control", id: "embed-route" },
      updatedAt: "2026-06-19T00:00:00.000Z"
    }],
    objectProjection: {
      generatedAt: "2026-06-19T00:00:00.000Z",
      records: Array.from({ length: 7 }, (_, index) => ({
        objectTypeId: index < 2 ? "platform.AIModel" : index < 4 ? "platform.ModelEndpoint" : index < 6 ? "platform.ModelBinding" : "platform.VectorIndex",
        objectId: `model-resource-record-${index}`,
        displayName: `Model resource record ${index}`,
        properties: {},
        links: {},
        source: {
          sourceSystem: "model-resources",
          dataSourceId: "platform-model-registry",
          recordId: `model-resource-record-${index}`,
          providerId: "platform-model-registry"
        },
        updatedAt: "2026-06-19T00:00:00.000Z"
      }))
    }
  };
}

describe("platform agent awareness context", () => {
  it("collects permission-scoped account, project, resource, and global index context", async () => {
    const projectsById = new Map([
      [PROJECT_ID, project(PROJECT_ID, "Manufacturing Ops")],
      [SECOND_PROJECT_ID, project(SECOND_PROJECT_ID, "Supply Chain Control")]
    ]);
    const resourcesByProjectId = new Map([
      [PROJECT_ID, [
        resource(PROJECT_ID, "agent-1", "Operations Agent", "runtime-agent", "agentStudio"),
        resource(PROJECT_ID, "dataset-1", "Sales dataset", "upload-files", "analysis")
      ]],
      [SECOND_PROJECT_ID, [
        resource(SECOND_PROJECT_ID, "logic-1", "Supplier risk logic", "runtime-logic", "aipLogic")
      ]]
    ]);
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    const observedProjectResourceSearches: Array<Record<string, unknown>> = [];
    const observedSearchScopes: Array<Record<string, unknown> | undefined> = [];
    const observedResourceFileQueries: Array<Record<string, unknown>> = [];
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          items: [...projectsById.values()],
          page: { limit: 500, nextCursor: null }
        };
      },
      getProject: async (projectId: string) => ({ project: projectsById.get(projectId)! }),
      listResourceTypes: async () => ({
        resourceTypes: [{
          id: "runtime-agent",
          category: "application",
          icon: "robot",
          titleKey: "agent",
          descriptionKey: "agent description",
          createMode: "navigate",
          resourceKind: "workspace",
          section: "agentStudio",
          keywords: ["agent", "studio"],
          actions: { create: true, rename: true, archive: true, delete: false }
        }]
      }),
      searchResources: async (options?: {
        limit?: number;
        projectIds?: readonly string[];
        status?: string | null;
      } & PlatformProjectAccessOptions) => {
        observedProjectResourceSearches.push({
          limit: options?.limit,
          projectIds: options?.projectIds,
          status: options?.status,
          actor: options?.actor,
          organizationId: options?.organizationId,
          spaceId: options?.spaceId
        });
        const projectIds = options?.projectIds ?? [];
        return {
          items: projectIds.flatMap((candidateProjectId) => resourcesByProjectId.get(candidateProjectId) ?? []),
          page: { limit: 500, nextCursor: null }
        };
      },
      listResources: async () => {
        throw new Error("agent awareness should load project resources through batched projection search");
      },
      listResourceFiles: async (projectId: string, resourceId: string, options?: { limit?: number } & PlatformProjectAccessOptions) => {
        observedResourceFileQueries.push({
          projectId,
          resourceId,
          limit: options?.limit,
          actor: options?.actor,
          organizationId: options?.organizationId,
          spaceId: options?.spaceId
        });
        const filesByResourceId = new Map([
          ["agent-1", [{
            projectId,
            resourceId,
            fileId: "agent-runbook",
            fileName: "agent-runbook.md",
            mimeType: "text/markdown",
            sizeBytes: 2048,
            sha256: "sha-agent-runbook",
            createdAt: "2026-06-18T00:00:00.000Z",
            createdBy: "operator-1"
          }]],
          ["dataset-1", [{
            projectId,
            resourceId,
            fileId: "sales-facts",
            fileName: "sales-facts.csv",
            mimeType: "text/csv",
            sizeBytes: 4096,
            sha256: "sha-sales-facts",
            createdAt: "2026-06-17T00:00:00.000Z",
            createdBy: "operator-1"
          }, {
            projectId,
            resourceId,
            fileId: "sales-notes",
            fileName: "sales-notes.txt",
            mimeType: "text/plain",
            sizeBytes: 1024,
            sha256: "sha-sales-notes",
            createdAt: "2026-06-17T01:00:00.000Z",
            createdBy: "operator-1"
          }]],
          ["logic-1", [{
            projectId,
            resourceId,
            fileId: "supplier-policy",
            fileName: "supplier-policy.pdf",
            mimeType: "application/pdf",
            sizeBytes: 8192,
            sha256: "sha-supplier-policy",
            createdAt: "2026-06-16T00:00:00.000Z",
            createdBy: "operator-1"
          }]]
        ]);
        const files = filesByResourceId.get(resourceId) ?? [];
        return {
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-06-19T00:00:00.000Z",
    total: files.length,
    items: files,
    page: { limit: 500, nextCursor: null }
};
      }
    } as unknown as PlatformProjectService;
    const observedMemoryScopes: unknown[] = [];
    const memory = {
      listLongTurn: async (scope: Parameters<PlatformMemoryService["listLongTurn"]>[0]) => {
        observedMemoryScopes.push(scope);
        const isSecondProject = scope.projectId === SECOND_PROJECT_ID;
        return {
          ok: true,
          generatedAt: "2026-06-19T00:00:00.000Z",
          datasets: [{
            datasetId: isSecondProject ? "supplier-risk-memory" : "ops-runbook-memory",
            title: isSecondProject ? "Supplier Risk Memory" : "Operations Runbook Memory",
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            resourceId: isSecondProject ? "supplier-memory-1" : "memory-1",
            resourceType: "long-turn-memory",
            indexId: "platform_long_turn_memory",
            documents: isSecondProject ? 2 : 3,
            chunks: isSecondProject ? 9 : 18,
            embedded: isSecondProject ? 9 : 18,
            updatedAt: isSecondProject ? "2026-06-19T00:00:00.000Z" : "2026-06-18T12:00:00.000Z"
          }]
        };
      }
    } satisfies Pick<PlatformMemoryService, "listLongTurn">;
    const logicFunction = (id: string, projectId: string, resourceId: string, updatedAt: string): LogicFunctionDefinition => ({
      id,
      title: { default: id === "logic.supplier-risk" ? "Supplier Risk Logic" : "Hidden Logic" },
      description: { default: "Logic function visible to Agent Studio." },
      version: "1",
      status: "stable",
      inputs: [{
        id: "supplierId",
        label: { default: "Supplier ID" },
        type: "string",
        required: true
      }],
      outputs: [{
        id: "risk",
        label: { default: "Risk" },
        type: "object",
        required: true
      }],
      blocks: [],
      toolBindings: [{
        toolName: "agent.query_objects",
        toolboxId: "platform.agent-studio",
        permission: "read",
        reason: { default: "Read supplier objects." }
      }],
      actionBindings: [],
      ontologyBinding: { objectTypeIds: ["Supplier"], readPolicy: "current_user" },
      publication: {
        ontologySpaceId: "ops",
        objectTypeIds: ["Supplier"],
        surfaces: ["agent_tool", "api"]
      },
      execution: {
        defaultMode: "read_only",
        allowedModes: ["read_only"],
        reviewPolicy: "none",
        auditLevel: "summary"
      },
      evalSuiteIds: ["supplier-risk-eval"],
      tags: ["supplier"],
      projectBinding: {
        projectId,
        resourceId,
        resourceType: "runtime-logic"
      },
      updatedAt
    });
    const logic = {
      registry: async () => ({
        ok: true,
        generatedAt: "2026-06-19T00:00:00.000Z",
        version: "logic-test",
        functions: [
          logicFunction("logic.supplier-risk", SECOND_PROJECT_ID, "logic-1", "2026-06-19T00:00:00.000Z"),
          logicFunction("logic.hidden", "hidden-project", "hidden-logic", "2026-06-18T00:00:00.000Z")
        ],
        evalSuites: [],
        gaps: [],
        nextActions: []
      })
    } satisfies Pick<PlatformLogicService, "registry">;
    let observedLineageScope: unknown;
    const workflowLineage = {
      lineage: async (_locale, scope) => {
        observedLineageScope = scope;
        return {
          ok: true,
          kind: "workflow_lineage",
          generatedAt: "2026-06-19T00:00:00.000Z",
          runtimeId: "test-runtime",
          workflowName: "Manufacturing workflow",
          settings: {
            workflowName: "Manufacturing workflow",
            updatedAt: "2026-06-18T00:00:00.000Z"
          },
          workspaceLabel: "Manufacturing",
          workspaceDescription: "Manufacturing project lineage",
          branchName: "main",
          nodes: [{
            id: "dataset-1",
            kind: "source",
            label: "Sales dataset",
            subtitle: "Input",
            status: "ready",
            x: 0,
            y: 0,
            icon: "database",
            branchState: "live",
            resourceId: "dataset-1",
            provenance: {
              sourceContract: "test",
              confidence: "declared",
              diagnostics: []
            }
          }, {
            id: "agent-1",
            kind: "aip",
            label: "Operations Agent",
            subtitle: "Agent",
            status: "partial",
            x: 1,
            y: 0,
            icon: "robot",
            branchState: "changed",
            resourceId: "agent-1",
            provenance: {
              sourceContract: "test",
              confidence: "declared",
              diagnostics: []
            }
          }],
          edges: [{
            id: "dataset-to-agent",
            from: "dataset-1",
            to: "agent-1",
            label: "feeds",
            relationType: "feeds",
            branchState: "changed",
            provenance: {
              sourceContract: "test",
              confidence: "declared"
            }
          }],
          branchResources: [{
            id: "agent-1",
            name: "Operations Agent",
            kind: "aip",
            status: "partial",
            change: "changed",
            owner: "operator",
            updatedAt: "2026-06-18T00:00:00.000Z",
            summary: "Agent depends on the Sales dataset."
          }],
          history: [],
          relationships: {
            relationships: [{
              id: "rel-dataset-agent",
              from: "dataset-1",
              to: "agent-1",
              label: "feeds",
              relationType: "feeds",
              branchState: "changed",
              updatedAt: "2026-06-18T00:00:00.000Z"
            }],
            removedEdgeIds: [],
            updatedAt: "2026-06-18T00:00:00.000Z"
          },
          stats: {
            resources: 2,
            changed: 1,
            blocked: 0,
            partial: 1
          },
          provenance: {
            providers: ["test"],
            diagnostics: []
          }
        };
      }
    } satisfies Pick<PlatformWorkflowLineageService, "lineage">;
    let observedAssetGraphRequest: unknown;
    const assetGraphResponse: PlatformAssetGraphResponse = {
      ok: true,
      kind: "platform_asset_graph",
      generatedAt: "2026-06-19T00:00:00.000Z",
      nodes: [{
        id: `platform_application:agent:${PROJECT_ID}-agent-app`,
        kind: "platform_application",
        sourceId: `agent:${PROJECT_ID}-agent-app`,
        label: "Operations Agent App",
        status: "published",
        route: `/api/agents/apps/${PROJECT_ID}-agent-app`,
        source: "applications.registry",
        visibility: "public"
      }, {
        id: `data_connection_source:${PROJECT_ID}-source`,
        kind: "data_connection_source",
        sourceId: `${PROJECT_ID}-source`,
        label: `${PROJECT_ID} source`,
        status: "ready",
        source: "data-connection.registry",
        visibility: "internal"
      }, {
        id: `tool:agent.run_${PROJECT_ID}_risk_agent`,
        kind: "tool",
        sourceId: `agent.run_${PROJECT_ID}_risk_agent`,
        label: "Operations MCP Agent",
        status: "read",
        source: "tools.registry",
        visibility: "internal"
      }],
      edges: [{
        id: `platform_application:agent:${PROJECT_ID}-agent-app->data_connection_source:${PROJECT_ID}-source`,
        from: `platform_application:agent:${PROJECT_ID}-agent-app`,
        to: `data_connection_source:${PROJECT_ID}-source`,
        kind: "uses",
        label: "reads",
        required: true,
        source: "platform.asset-graph"
      }, {
        id: `platform_application:agent:${PROJECT_ID}-agent-app->tool:agent.run_${PROJECT_ID}_risk_agent`,
        from: `platform_application:agent:${PROJECT_ID}-agent-app`,
        to: `tool:agent.run_${PROJECT_ID}_risk_agent`,
        kind: "surfaces",
        label: "agent function",
        source: "platform.asset-graph"
      }],
      summary: {
        nodes: 3,
        edges: 2,
        byKind: {
          platform_application: 1,
          data_connection_source: 1,
          tool: 1
        } as PlatformAssetGraphResponse["summary"]["byKind"],
        byEdgeKind: {
          uses: 1,
          surfaces: 1
        } as PlatformAssetGraphResponse["summary"]["byEdgeKind"]
      },
      validation: {
        ok: true,
        generatedAt: "2026-06-19T00:00:00.000Z",
        summary: { nodes: 3, edges: 2, errors: 0, warnings: 0 },
        issues: []
      },
      provenance: {
        source: "platform.asset-graph",
        runtimeId: "test-runtime",
        diagnostics: ["asset graph from route fixtures"],
        visibility: {
          mode: "internal",
          nodes: 3,
          edges: 2,
          hiddenNodes: 1,
          hiddenEdges: 1,
          hiddenByLevel: { public: 0, internal: 0, restricted: 1 },
          hiddenReasons: { restricted_fixture: 1 }
        }
      }
    };
    const assetGraph = {
      materialize: async (request) => {
        observedAssetGraphRequest = request;
        return assetGraphResponse;
      }
    } satisfies Pick<PlatformAssetGraphService, "materialize">;
    const observedDataConnectionScopes: unknown[] = [];
    const dataConnection = {
      registry: async (scope) => {
        observedDataConnectionScopes.push(scope);
        return dataConnectionRegistry(scope?.projectId ?? PROJECT_ID);
      }
    } satisfies Pick<PlatformDataConnectionService, "registry">;
    const observedPipelineGraphRequests: Array<{ request: unknown; scope: unknown }> = [];
    const pipelineGraph = (projectId: string): PipelineGraphResponse => ({
      ok: true,
      kind: "pipeline_graph",
      generatedAt: "2026-06-19T00:00:00.000Z",
      nodes: [{
        id: `source:${projectId}-source`,
        kind: "source",
        label: `${projectId} source`,
        subtitle: "database",
        status: "ready",
        x: 0,
        y: 0,
        sourceId: `${projectId}-source`,
        payload: {} as PipelineGraphResponse["nodes"][number]["payload"],
        provenance: { sourceContract: "pipeline.source", confidence: "declared" }
      }, {
        id: `sync:${projectId}-sync`,
        kind: "sync",
        label: `${projectId} sync`,
        subtitle: "incremental",
        status: "ready",
        x: 1,
        y: 0,
        sourceId: `${projectId}-source`,
        syncId: `${projectId}-sync`,
        payload: {} as PipelineGraphResponse["nodes"][number]["payload"],
        provenance: { sourceContract: "pipeline.sync", confidence: "declared" }
      }, {
        id: `output:${projectId}-ontology`,
        kind: "output",
        label: `${projectId} ontology`,
        subtitle: "1 sync contract",
        status: "ready",
        x: 2,
        y: 0,
        target: `${projectId}-ontology`,
        payload: { target: `${projectId}-ontology`, syncs: [] },
        provenance: { sourceContract: "pipeline.output", confidence: "derived" }
      }],
      edges: [{
        id: `edge:${projectId}-source-sync`,
        from: `source:${projectId}-source`,
        to: `sync:${projectId}-sync`,
        status: "ready",
        relationType: "source_syncs_to_output",
        provenance: { sourceContract: "pipeline.sourceId", confidence: "declared" }
      }, {
        id: `edge:${projectId}-sync-output`,
        from: `sync:${projectId}-sync`,
        to: `output:${projectId}-ontology`,
        status: "ready",
        relationType: "sync_materializes_output",
        provenance: { sourceContract: "pipeline.target", confidence: "declared" }
      }],
      outputs: [{ target: `${projectId}-ontology`, syncs: [] }],
      summary: { sources: 1, syncs: 1, outputs: 1, joins: projectId === SECOND_PROJECT_ID ? 1 : 0, trainedModels: 0 },
      provenance: { providers: ["test-pipeline"], diagnostics: [`${projectId} pipeline diagnostic`] }
    });
    const pipeline = {
      graph: async (request, scope) => {
        observedPipelineGraphRequests.push({ request, scope });
        return pipelineGraph(scope?.projectId ?? PROJECT_ID);
      }
    } satisfies Pick<PlatformPipelineService, "graph">;
    const foundryConfigDraft = (projectId: string): FoundryConfigDraftRecord => {
      const inPrimaryProject = projectId === PROJECT_ID;
      return {
        draftId: `${projectId}-config-draft`,
        kind: inPrimaryProject ? "ontology_object_type" : "governance",
        title: inPrimaryProject ? "Machine quality ontology update" : "Supplier governance policy",
        status: inPrimaryProject ? "in_review" : "published",
        revision: 3,
        createdAt: "2026-06-19T00:00:00.000Z",
        updatedAt: inPrimaryProject ? "2026-06-19T02:00:00.000Z" : "2026-06-19T01:00:00.000Z",
        createdBy: "operator-1",
        projectId,
        resourceId: `${projectId}-ontology`,
        resourceType: "ontology",
        resourceName: `${projectId} ontology`,
        projectBinding: {
          projectId,
          resourceId: `${projectId}-ontology`,
          resourceType: "ontology",
          resourceName: `${projectId} ontology`
        },
        payload: { objectTypeId: inPrimaryProject ? "Machine" : "Supplier" },
        notes: ["config awareness fixture"],
        validation: {
          ok: !inPrimaryProject,
          checkedAt: "2026-06-19T00:30:00.000Z",
          errors: inPrimaryProject ? ["Missing ownership marking"] : [],
          warnings: ["Review downstream action bindings"],
          promotion: {
            ok: !inPrimaryProject,
            generatedAt: "2026-06-19T00:30:00.000Z",
            draftId: `${projectId}-config-draft`,
            draftKind: inPrimaryProject ? "ontology_object_type" : "governance",
            summary: {
              objectTypes: inPrimaryProject ? 1 : 0,
              links: 0,
              dataSources: 0,
              sourceMappings: 0,
              queryPatterns: 0,
              sharedProperties: 0,
              groups: 0,
              interfaces: 0,
              valueTypes: 0,
              ontologyCodeRepositories: 0,
              errors: inPrimaryProject ? 1 : 0,
              warnings: 1
            },
            promoted: {
              objectTypeIds: inPrimaryProject ? ["Machine"] : [],
              linkIds: [],
              dataSourceIds: [],
              sourceMappingIds: [],
              queryPatternIds: [],
              sharedPropertyIds: [],
              groupIds: [],
              interfaceIds: [],
              valueTypeIds: [],
              ontologyCodeRepositoryIds: []
            },
            issues: []
          }
        },
        ...(inPrimaryProject
          ? {
              review: {
                requestedBy: "operator-1",
                requestedAt: "2026-06-19T00:45:00.000Z",
                reviewer: "architect-1",
                changeTicket: "CFG-900"
              }
            }
          : {
              publishedAt: "2026-06-19T01:30:00.000Z",
              publishedBy: "architect-1",
              publishedVersion: "cfg-supplier-v1"
            })
      };
    };
    const foundryConfigWorkspace = (projectId: string): FoundryConfigWorkspaceResponse => {
      const drafts = [foundryConfigDraft(projectId)];
      return {
        ok: true,
        kind: "foundry_config_workspace",
        generatedAt: "2026-06-19T03:00:00.000Z",
        root: "foundry-config-test",
        summary: {
          total: drafts.length,
          draft: 0,
          validated: 0,
          in_review: drafts.filter((item) => item.status === "in_review").length,
          published: drafts.filter((item) => item.status === "published").length,
          rejected: 0
        },
        latestPublished: {
          version: projectId === SECOND_PROJECT_ID ? "cfg-supplier-v1" : "cfg-machine-v2",
          publishedAt: "2026-06-19T01:30:00.000Z"
        },
        drafts,
        capabilities: ["ontology-overlays", "review-workflow"],
        nextActions: [`Review ${projectId} configuration drift`]
      };
    };
    const foundryConfigApproval: FoundryConfigOntologyOverlayApprovalRecord = {
      approvalId: "overlay-approval-1",
      kind: "foundry_config_ontology_overlay_approval",
      status: "approved",
      createdAt: "2026-06-19T00:00:00.000Z",
      updatedAt: "2026-06-19T00:00:00.000Z",
      approvedAt: "2026-06-19T00:00:00.000Z",
      approvedBy: "architect-1",
      changeTicket: "CFG-901",
      notes: ["approved route overlay import"],
      artifact: {
        artifactId: "overlay-artifact-1",
        digestAlgorithm: "sha256",
        digest: "abc123",
        digestVerified: true,
        signaturePolicy: "optional",
        signatureConfigured: true,
        signatureProvided: true,
        signatureVerified: true
      },
      preview: {
        generatedAt: "2026-06-19T00:00:00.000Z",
        overlays: 2,
        promoted: {
          objectTypeIds: ["Machine", "Supplier"],
          linkIds: [],
          dataSourceIds: [],
          sourceMappingIds: [],
          queryPatternIds: [],
          sharedPropertyIds: [],
          groupIds: [],
          interfaceIds: [],
          valueTypeIds: [],
          ontologyCodeRepositoryIds: []
        },
        diff: { added: 1, updated: 1, deleted: 0, unchanged: 0, total: 2 },
        warnings: ["approval warning"]
      }
    };
    const observedFoundryConfigWorkspaceOptions: unknown[] = [];
    const observedFoundryConfigDraftOptions: unknown[] = [];
    const observedFoundryConfigApprovalOptions: unknown[] = [];
    const foundryConfig = {
      workspace: async (options) => {
        observedFoundryConfigWorkspaceOptions.push(options);
        return foundryConfigWorkspace(options?.projectId ?? PROJECT_ID);
      },
      listDrafts: async (options) => {
        observedFoundryConfigDraftOptions.push(options);
        return [foundryConfigDraft(options.projectId ?? PROJECT_ID)];
      },
      listOntologyOverlayApprovals: async (options) => {
        observedFoundryConfigApprovalOptions.push(options);
        return [foundryConfigApproval];
      }
    } satisfies Pick<PlatformFoundryConfigService, "workspace" | "listDrafts" | "listOntologyOverlayApprovals">;
    const observedCodeRepositoryContexts: Array<CodeProjectContext | undefined> = [];
    let observedCodeTenant: { organizationId?: string; spaceId?: string } | undefined;
    const observedCodeBranchRequests: Array<{ repoId: string; projectContext?: CodeProjectContext }> = [];
    const observedCodeCheckRepoIds: string[] = [];
    const observedCodeBuildOptions: Array<{ repoId?: string; limit: number }> = [];
    const observedCodeChangeRequests: Array<{ repoId: string; projectContext?: CodeProjectContext }> = [];
    const observedCodeLineageRepoIds: string[] = [];
    const codeRepository = (projectContext: CodeProjectContext): CodeRepository => ({
      repoId: `${projectContext.projectId}-code`,
      name: projectContext.projectId === PROJECT_ID ? "Manufacturing transform code" : "Supplier risk transform code",
      description: "Agent-visible transform repository",
      branch: "main",
      root: `/code/${projectContext.projectId}`,
      managed: true,
      kind: "pipeline",
      status: "active",
      entrypoint: "transforms/main.py",
      languages: ["python", "sql"],
      updatedAt: projectContext.projectId === PROJECT_ID ? "2026-06-19T02:00:00.000Z" : "2026-06-19T01:00:00.000Z",
      capabilities: ["checks", "lineage"],
      tags: ["ops"],
      projectContext,
      projectId: projectContext.projectId,
      resourceId: `${projectContext.projectId}-code-resource`,
      resourceType: "code-repository",
      projectBinding: {
        projectId: projectContext.projectId,
        resourceId: `${projectContext.projectId}-code-resource`,
        resourceType: "code-repository"
      }
    });
    const codeBranches = (repoId: string): CodeBranch[] => [{
      name: "main",
      current: true,
      protected: true,
      lastCommitAt: "2026-06-19T02:00:00.000Z",
      ahead: repoId.includes(PROJECT_ID) ? 1 : 0,
      behind: 0,
      description: "Main branch"
    }, {
      name: "feature/supplier-risk",
      current: false,
      protected: false,
      ahead: 2,
      behind: 1,
      description: "Supplier risk work"
    }];
    const codeChecks = (repoId: string): CodeCheck[] => [{
      checkId: `${repoId}-unit`,
      name: "Unit checks",
      status: repoId.includes(PROJECT_ID) ? "failed" : "passing",
      category: "repository",
      description: "Repository checks",
      target: "main",
      updatedAt: "2026-06-19T02:00:00.000Z",
      diagnostics: repoId.includes(PROJECT_ID)
        ? [{ severity: "error", message: "transform test failed", path: "transforms/main.py", line: 8 }]
        : []
    }];
    const codeLineage = (repoId: string): CodeLineage => ({
      repoId,
      generatedAt: "2026-06-19T02:00:00.000Z",
      transforms: [{
        transformId: `${repoId}-transform`,
        name: `${repoId} transform`,
        path: "transforms/main.py",
        language: "python",
        functionName: "compute",
        inputs: [`${repoId}-input`],
        outputs: [`${repoId}-output`],
        diagnostics: []
      }],
      nodes: [{
        id: `${repoId}-input`,
        kind: "dataset",
        label: `${repoId} input`
      }, {
        id: `${repoId}-output`,
        kind: "dataset",
        label: `${repoId} output`
      }],
      edges: [{
        id: `${repoId}-edge`,
        from: `${repoId}-input`,
        to: `${repoId}-output`,
        label: "materializes"
      }],
      diagnostics: repoId.includes(PROJECT_ID)
        ? [{ severity: "warning", message: "lineage warning" }]
        : []
    });
    const codeBuild = (repoId: string): CodeBuildRecord => ({
      buildId: `${repoId}-build`,
      repoId,
      branch: "main",
      status: repoId.includes(PROJECT_ID) ? "failed" : "succeeded",
      requestedAt: "2026-06-19T01:00:00.000Z",
      completedAt: "2026-06-19T01:01:00.000Z",
      requestedBy: "operator-1",
      durationMs: 60000,
      summary: {
        filesChecked: 3,
        transforms: 1,
        inputs: 1,
        outputs: 1,
        diagnostics: repoId.includes(PROJECT_ID) ? 1 : 0,
        errors: repoId.includes(PROJECT_ID) ? 1 : 0,
        warnings: 0
      },
      diagnostics: repoId.includes(PROJECT_ID)
        ? [{ severity: "error", message: "build failed" }]
        : [],
      transforms: codeLineage(repoId).transforms,
      lineage: codeLineage(repoId),
      logs: ["build log"]
    });
    const codeChanges = (repoId: string): CodeChangeSummary => ({
      repoId,
      branch: "main",
      dirty: repoId.includes(PROJECT_ID),
      generatedAt: "2026-06-19T02:00:00.000Z",
      files: repoId.includes(PROJECT_ID)
        ? [{
            path: "transforms/main.py",
            status: "modified",
            language: "python",
            modifiedAt: "2026-06-19T02:00:00.000Z"
          }, {
            path: "README.md",
            status: "added",
            language: "markdown",
            modifiedAt: "2026-06-19T02:00:00.000Z"
          }]
        : [{
            path: "transforms/supplier.sql",
            status: "modified",
            language: "sql",
            modifiedAt: "2026-06-19T01:00:00.000Z"
          }],
      summary: {
        changedFiles: repoId.includes(PROJECT_ID) ? 2 : 1,
        checksFailed: repoId.includes(PROJECT_ID) ? 1 : 0
      }
    });
    const code = {
      listRepositories: async (projectContext?: CodeProjectContext) => {
        observedCodeRepositoryContexts.push(projectContext);
        return projectContext ? [codeRepository(projectContext)] : [];
      },
      listBranches: async (repoId: string, projectContext?: CodeProjectContext) => {
        observedCodeBranchRequests.push({ repoId, projectContext });
        return codeBranches(repoId);
      },
      listChecks: async (repoId: string) => {
        observedCodeCheckRepoIds.push(repoId);
        return codeChecks(repoId);
      },
      listBuilds: async (options: { repoId?: string; limit: number }) => {
        observedCodeBuildOptions.push(options);
        return options.repoId ? [codeBuild(options.repoId)] : [];
      },
      getChanges: async (repoId: string, projectContext?: CodeProjectContext) => {
        observedCodeChangeRequests.push({ repoId, projectContext });
        return codeChanges(repoId);
      },
      getLineage: async (repoId: string) => {
        observedCodeLineageRepoIds.push(repoId);
        return codeLineage(repoId);
      }
    } satisfies Pick<PlatformFoundryCodeService, "listRepositories" | "listBranches" | "listChecks" | "listBuilds" | "getChanges" | "getLineage">;
    const observedApplicationOptions: Array<Parameters<PlatformApplicationRegistryService["list"]>[0]> = [];
    const applications = {
      list: async (options) => {
        observedApplicationOptions.push(options);
        return applicationRegistryResponse(String(options?.projectId ?? PROJECT_ID));
      }
    } satisfies Pick<PlatformApplicationRegistryService, "list">;
    const observedWorkshopDraftOptions: Array<Parameters<PlatformWorkshopService["listDrafts"]>[0]> = [];
    const observedWorkshopPublishedOptions: Array<Parameters<PlatformWorkshopService["listPublishedApps"]>[0]> = [];
    const workshop = {
      listDrafts: async (options) => {
        observedWorkshopDraftOptions.push(options);
        return [workshopDraftRecord(String(options?.projectId ?? PROJECT_ID))];
      },
      listPublishedApps: async (options) => {
        observedWorkshopPublishedOptions.push(options);
        return [workshopPublishedRecord(String(options?.projectId ?? PROJECT_ID))];
      }
    } satisfies Pick<PlatformWorkshopService, "listDrafts" | "listPublishedApps">;
    const observedAnalysisOptions: Array<Parameters<PlatformAnalysisService["workspace"]>[0]> = [];
    const analysis = {
      workspace: async (options) => {
        observedAnalysisOptions.push(options);
        return analysisWorkspaceResponse(String(options?.projectId ?? PROJECT_ID));
      }
    } satisfies Pick<PlatformAnalysisService, "workspace">;
    const observedSqlStudioOptions: Array<Parameters<PlatformSqlStudioService["workspace"]>[0]> = [];
    const sqlStudio = {
      workspace: async (options) => {
        observedSqlStudioOptions.push(options);
        return sqlStudioWorkspaceResponse(String(options?.projectId ?? PROJECT_ID));
      }
    } satisfies Pick<PlatformSqlStudioService, "workspace">;
    const observedModelStudioOptions: Array<Parameters<PlatformModelStudioService["workspace"]>[0]> = [];
    const modelStudio = {
      workspace: async (options) => {
        observedModelStudioOptions.push(options);
        return modelStudioWorkspaceResponse(String(options?.projectId ?? PROJECT_ID));
      }
    } satisfies Pick<PlatformModelStudioService, "workspace">;
    let observedModelResourceReads = 0;
    const observedModelResourceTenants: unknown[] = [];
    const modelResources = {
      registry: async (tenant) => {
        observedModelResourceReads += 1;
        observedModelResourceTenants.push(tenant);
        return modelResourceRegistry();
      }
    } satisfies Pick<PlatformModelResourceRegistryService, "registry">;
    const observedActionRegistryScopes: unknown[] = [];
    const observedActionRegistryAccess: Array<PlatformObjectSetAccessRequest | undefined> = [];
    const visibleActionTypes = [
      actionType("action.create-maintenance-case", PROJECT_ID, "Machine", "action-maintenance"),
      actionType("action.update-supplier-risk", SECOND_PROJECT_ID, "Supplier", "action-supplier-risk"),
      actionType("action.hidden", "hidden-project", "Hidden", "action-hidden")
    ];
    const actions = {
      registry: (access?: PlatformObjectSetAccessRequest) => {
        observedActionRegistryScopes.push({});
        observedActionRegistryAccess.push(access);
        return actionRegistry([]);
      },
      registryForScope: (scope, access) => {
        observedActionRegistryScopes.push(scope);
        observedActionRegistryAccess.push(access);
        return actionRegistry(visibleActionTypes.filter((action) => action.projectId === scope?.projectId));
      }
    } satisfies Pick<PlatformActionService, "registry" | "registryForScope">;
    const observedMcpSurfaceOptions: unknown[] = [];
    const mcp = {
      toolSurface: async (options = {}) => {
        observedMcpSurfaceOptions.push(options);
        return mcpToolSurfaceResponse(String(options.projectId ?? PROJECT_ID));
      }
    } satisfies Pick<PlatformMcpService, "toolSurface">;
    const system: PlatformSystemService = {
      health: () => ({ ok: true, runtime: "test", llmConfigured: false }),
      summary: () => ({ ok: true, kind: "platform_system_summary" }),
      search: async (query, limit, _kind, scope): Promise<PlatformSearchResponse> => {
        observedSearchScopes.push(scope as Record<string, unknown> | undefined);
        const results = query
          ? [{
              score: 2,
              kind: "project_resource",
              id: "dataset-1",
              title: "Sales dataset",
              context: "Manufacturing Ops",
              text: "active upload-files resource",
              raw: {}
            }]
          : [{
              score: 1.5,
              kind: "application",
              id: "agentStudio",
              title: "Agent Studio",
              context: "Foundry application",
              text: "agents tools",
              raw: {}
            }, {
              score: 1.4,
              kind: "tool",
              id: "agent.search_platform_context",
              title: "agent.search_platform_context",
              context: "Tool / Agent Studio",
              text: "platform context search",
              raw: {}
            }];
        return { ok: true, query, limit, results };
      },
      searchDiagnostics: async () => ({ ok: true, query: "", diagnostics: [] }),
      listSessions: async () => []
    };
    const observedResourceManagementUsageQueries: unknown[] = [];
    let observedResourceManagementQueueQuery: unknown;
    const resourceManagement = {
      listAipUsage: async (query) => {
        observedResourceManagementUsageQueries.push(query);
        const projectId = query?.projectId ?? PROJECT_ID;
        const records = projectId === PROJECT_ID
          ? [{
              usageId: "usage-agent-1",
              recordedAt: "2026-06-19T01:00:00.000Z",
              projectId: PROJECT_ID,
              resourceId: "agent-1",
              resourceType: "runtime-agent",
              userId: "operator-1",
              modelId: "gpt-ops",
              model: "GPT Ops",
              provider: "openai",
              requestCount: 4,
              promptTokens: 800,
              completionTokens: 200,
              totalTokens: 1000,
              rateLimitHits: 1
            }]
          : [{
              usageId: "usage-supply-1",
              recordedAt: "2026-06-19T00:30:00.000Z",
              projectId: SECOND_PROJECT_ID,
              resourceId: "logic-1",
              resourceType: "runtime-logic",
              userId: "operator-1",
              modelId: "gpt-ops",
              model: "GPT Ops",
              provider: "openai",
              requestCount: 2,
              promptTokens: 500,
              completionTokens: 100,
              totalTokens: 600,
              rateLimitHits: 0
            }];
        return {
          status: "connected",
          generatedAt: "2026-06-19T01:05:00.000Z",
          totals: {
            requests: records.reduce((total, record) => total + record.requestCount, 0),
            promptTokens: records.reduce((total, record) => total + record.promptTokens, 0),
            completionTokens: records.reduce((total, record) => total + record.completionTokens, 0),
            totalTokens: records.reduce((total, record) => total + record.totalTokens, 0),
            rateLimitHits: records.reduce((total, record) => total + record.rateLimitHits, 0),
            projectCount: 1,
            resourceCount: 1,
            userCount: 1,
            modelCount: 1
          },
          byModel: [],
          byProject: [],
          records
        };
      },
      listResourceQueues: async (query) => {
        observedResourceManagementQueueQuery = query;
        return {
          status: "connected",
          queues: [{
            queueId: "default-vcpu",
            name: "Default vCPU",
            type: "vcpu",
            computeGroup: "spark-general",
            limit: 100,
            used: 40,
            queued: 5,
            utilization: 0.4,
            projectIds: [],
            defaultQueue: true,
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "admin"
          }, {
            queueId: "ops-gpu",
            name: "Ops GPU",
            type: "vgpu",
            computeGroup: "gpu-general",
            limit: 10,
            used: 9,
            queued: 2,
            utilization: 0.9,
            projectIds: [PROJECT_ID],
            defaultQueue: false,
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "admin"
          }, {
            queueId: "hidden-project",
            name: "Hidden project queue",
            type: "vcpu",
            limit: 10,
            used: 1,
            queued: 0,
            utilization: 0.1,
            projectIds: ["hidden-project"],
            defaultQueue: false,
            updatedAt: "2026-06-19T00:00:00.000Z"
          }]
        };
      }
    } satisfies Pick<PlatformResourceManagementService, "listAipUsage" | "listResourceQueues">;
    const observedObjectProviderScopes: unknown[] = [];
    const observedObjectProviderAccess: Array<PlatformObjectSetAccessRequest | undefined> = [];
    const objects = {
      providers: async (scope: { projectId?: string } = {}, access?: PlatformObjectSetAccessRequest) => {
        observedObjectProviderScopes.push(scope);
        observedObjectProviderAccess.push(access);
        const projectId = scope.projectId ?? "global";
        const provider = {
          id: `provider-${projectId}`,
          objectTypeId: projectId === SECOND_PROJECT_ID ? "Supplier" : "Machine",
          dataSourceId: `ontology:dataset:${projectId}`,
          mode: "dataset" as const,
          primaryKey: "id",
          displayField: "name",
          links: [{ linkTypeId: "depends_on" }]
        };
        return {
          ok: true,
          kind: "object_provider_registry" as const,
          generatedAt: "2026-06-19T00:00:00.000Z",
          summary: {
            providers: 1,
            objectTypes: 1,
            dataSources: 1,
            links: 1,
            modes: { dataset: 1 }
          },
          providers: [provider]
        };
      }
    } satisfies Pick<PlatformObjectService, "providers">;
    const draft = {
      agentId: "agent-1",
      name: "Operations Agent",
      description: "Operations assistant",
      agentType: "standard",
      status: "published",
      projectId: PROJECT_ID,
      resourceId: "agent-1",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: "agent-1",
        resourceType: "runtime-agent"
      },
      locationPath: "/Agent Studio/Operations Agent",
      createdAt: "2026-06-18T00:00:00.000Z",
      updatedAt: "2026-06-19T00:00:00.000Z",
      createdBy: "operator-1",
      updatedBy: "operator-1",
      version: 3,
      model: "gpt-ops",
      temperature: 0.2,
      instructions: "Help with operations.",
      variables: [],
      toolNames: ["platform.search"],
      toolBindings: [{ toolName: "platform.search", mode: "native" }],
      objectSetIds: ["asset-set"],
      governance: {
        citationsRequired: false,
        approvalRequiredForWrites: false,
        feedbackEnabled: true
      },
      publishSettings: {
        function: { enabled: true, apiName: "operationsAgent", description: "Operations function." },
        knowledgeSources: [{
          sourceType: "notepad",
          sourceId: "notepad-1",
          title: "Ops notes",
          projectId: PROJECT_ID,
          resourceId: "notepad-1",
          resourceType: "runtime-notepad"
        }]
      },
      publishedAt: "2026-06-19T00:00:00.000Z",
      publishedBy: "operator-1",
      publishedFunction: {
        functionId: "logic-function-agent-1",
        agentId: "agent-1",
        ontologyId: "ops-ontology",
        functionName: "Operations Agent",
        apiName: "operationsAgent",
        description: "Operations function.",
        version: "1.0.0",
        projectId: PROJECT_ID,
        resourceId: "agent-1",
        resourceType: "runtime-agent",
        projectBinding: {
          projectId: PROJECT_ID,
          resourceId: "agent-1",
          resourceType: "runtime-agent"
        },
        publishedAt: "2026-06-19T00:00:00.000Z",
        publishedBy: "operator-1"
      }
    } as PlatformAgentDraftRecord;
    const observedAgentOperationCalls: Array<Record<string, unknown>> = [];
    const agentOperations = {
      list: async (limit, filters) => {
        observedAgentOperationCalls.push({ method: "list", limit, filters });
        const supplyAgent: PlatformAgentDraftRecord = {
          ...draft,
          agentId: "agent-supply-risk",
          name: "Supply Risk Agent",
          description: "Monitors supplier risk across the account.",
          status: "draft",
          projectId: SECOND_PROJECT_ID,
          resourceId: "agent-supply-risk",
          projectBinding: {
            projectId: SECOND_PROJECT_ID,
            resourceId: "agent-supply-risk",
            resourceType: "runtime-agent"
          },
          locationPath: "/agents/supply-risk",
          updatedAt: "2026-06-18T12:00:00.000Z",
          updatedBy: "operator-2",
          version: 1,
          toolNames: ["agent.search_platform_context", "agent.list_project_resources"],
          objectSetIds: [],
          publishSettings: {
            function: { enabled: false },
            knowledgeSources: []
          },
          publishedAt: undefined,
          publishedBy: undefined,
          publishedFunction: undefined
        };
        const agents = filters?.projectId === SECOND_PROJECT_ID ? [supplyAgent] : [draft];
        return {
          ok: true,
          kind: "agent_registry",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: agents.length,
          ...(filters?.projectId ? { projectId: filters.projectId } : {}),
          items: agents.slice(0, limit),
          page: { limit, nextCursor: null }
        };
      },
      listRuns: async (agentId, limit, filters) => {
        observedAgentOperationCalls.push({ method: "listRuns", agentId, limit, filters });
        return {
          total: 2,
          runs: [{
            runId: "run-prev-1",
            status: "completed",
            createdAt: "2026-06-19T00:10:00.000Z",
            llm: {
              used: true,
              dryRun: false,
              model: "gpt-ops",
              provider: "openai",
              providerCalls: 2,
              usage: { totalTokens: 420 },
              cost: { estimatedUsd: 0.02, currency: "USD", pricingUnit: "per_million_tokens" }
            },
            toolCalls: [{ name: "agent.search_platform_context" }]
          } as PlatformAgentRunRecord]
        };
      },
      listJobs: async (agentId, limit, filters) => {
        observedAgentOperationCalls.push({ method: "listJobs", agentId, limit, filters });
        return {
          total: 2,
          jobs: [{
            jobId: "job-running-1",
            agentId,
            jobType: "agent_run",
            status: "running",
            projectId: PROJECT_ID,
            resourceId: "agent-1",
            resourceType: "runtime-agent",
            projectBinding: {
              projectId: PROJECT_ID,
              resourceId: "agent-1",
              resourceType: "runtime-agent"
            },
            createdAt: "2026-06-19T00:20:00.000Z",
            createdBy: "operator-1",
            updatedBy: "operator-1",
            queuedAt: "2026-06-19T00:20:00.000Z",
            updatedAt: "2026-06-19T00:21:00.000Z",
            priority: 60,
            attempts: 1,
            maxAttempts: 3,
            request: { actor: "operator-1", input: "Run previous job." },
            progress: {
              stage: "running",
              message: "Running",
              updatedAt: "2026-06-19T00:21:00.000Z",
              totalSteps: 3,
              completedSteps: 1,
              failedSteps: 0,
              currentStepId: "runtime",
              steps: []
            }
          } as PlatformAgentJobRecord, {
            jobId: "job-failed-1",
            agentId,
            jobType: "harness_suite_run",
            status: "failed",
            projectId: PROJECT_ID,
            resourceId: "agent-1",
            resourceType: "runtime-agent",
            projectBinding: {
              projectId: PROJECT_ID,
              resourceId: "agent-1",
              resourceType: "runtime-agent"
            },
            createdAt: "2026-06-18T00:20:00.000Z",
            createdBy: "operator-1",
            updatedBy: "operator-1",
            queuedAt: "2026-06-18T00:20:00.000Z",
            updatedAt: "2026-06-18T00:25:00.000Z",
            priority: 50,
            attempts: 3,
            maxAttempts: 3,
            request: { actor: "operator-1" },
            error: "Harness failed"
          } as PlatformAgentJobRecord]
        };
      },
      listHarnessRuns: async (agentId, limit, filters) => {
        observedAgentOperationCalls.push({ method: "listHarnessRuns", agentId, limit, filters });
        return {
          total: 1,
          runs: [{
            harnessRunId: "harness-run-1",
            status: "failed",
            createdAt: "2026-06-18T00:30:00.000Z",
            total: 3,
            passed: 2,
            failed: 1,
            aggregate: {
              providerCalls: 3,
              totalTokens: 900,
              estimatedCostUsd: 0.04
            }
          } as PlatformAgentHarnessRunRecord]
        };
      },
      listHarnessSuites: async (agentId, limit, filters) => {
        observedAgentOperationCalls.push({ method: "listHarnessSuites", agentId, limit, filters });
        return {
          total: 1,
          suites: [{
            suiteId: "suite-regression",
            agentId,
            name: "Regression suite",
            description: "Regression",
            projectId: PROJECT_ID,
            resourceId: "agent-1",
            resourceType: "runtime-agent",
            projectBinding: {
              projectId: PROJECT_ID,
              resourceId: "agent-1",
              resourceType: "runtime-agent"
            },
            status: "active",
            createdAt: "2026-06-17T00:00:00.000Z",
            updatedAt: "2026-06-18T00:00:00.000Z",
            createdBy: "operator-1",
            updatedBy: "operator-1",
            version: 1,
            cases: [{ caseId: "case-1", input: "Run", expect: {} }],
            schedule: {
              enabled: true,
              intervalSeconds: 3600,
              nextRunAt: "2026-06-19T01:00:00.000Z",
              actor: "operator-1",
              priority: 50,
              maxAttempts: 3,
              updatedAt: "2026-06-18T00:00:00.000Z",
              updatedBy: "operator-1",
              lastJobId: "job-failed-1",
              lastResult: {
                jobId: "job-failed-1",
                jobStatus: "failed",
                completedAt: "2026-06-18T00:25:00.000Z",
                harnessRunId: "harness-run-1",
                harnessStatus: "failed"
              }
            }
          } as PlatformAgentHarnessSuiteRecord]
        };
      },
      getProviderUsageSnapshot: async (agentId, filters, actor) => {
        observedAgentOperationCalls.push({ method: "getProviderUsageSnapshot", agentId, filters, actor });
        return {
          ok: true,
          kind: "agent_provider_usage_snapshot",
          generatedAt: "2026-06-19T00:00:00.000Z",
          agentId,
          projectId: PROJECT_ID,
          resourceId: "agent-1",
          resourceType: "runtime-agent",
          model: "gpt-ops",
          provider: "openai",
          windows: [{
            reason: "estimated_cost_per_day",
            used: 8,
            limit: 10,
            usageRatio: 0.8,
            windowSeconds: 86400
          }],
          pressure: {
            status: "warning",
            reasons: ["estimated_cost_per_day"],
            windowCount: 1,
            maxUsageRatio: 0.8,
            warningWindows: 1,
            criticalWindows: 0,
            overLimitWindows: 0,
            limitingReason: "estimated_cost_per_day"
          }
        };
      },
      getRuntimeBudgetPolicy: async (agentId, filters) => {
        observedAgentOperationCalls.push({ method: "getRuntimeBudgetPolicy", agentId, filters });
        return {
          ok: true,
          kind: "agent_runtime_budget_policy",
          generatedAt: "2026-06-19T00:00:00.000Z",
          agentId,
          projectId: PROJECT_ID,
          resourceId: "agent-1",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: PROJECT_ID,
            resourceId: "agent-1",
            resourceType: "runtime-agent"
          },
          policy: {
            defaultBudget: { maxProviderCalls: 4 },
            maximumBudget: { maxProviderCalls: 8 }
          },
          record: {
            agentId,
            projectId: PROJECT_ID,
            resourceId: "agent-1",
            resourceType: "runtime-agent",
            projectBinding: {
              projectId: PROJECT_ID,
              resourceId: "agent-1",
              resourceType: "runtime-agent"
            },
            createdAt: "2026-06-18T00:00:00.000Z",
            updatedAt: "2026-06-18T01:00:00.000Z",
            updatedBy: "operator-1",
            policy: {
              defaultBudget: { maxProviderCalls: 4 },
              maximumBudget: { maxProviderCalls: 8 }
            }
          }
        };
      }
    } satisfies PlatformAgentAwarenessAgentOperations;
    const context = await createPlatformAgentAwarenessProvider({
      runtimeId: "test-runtime",
      projects,
      objects,
      analysis,
      sqlStudio,
      modelStudio,
      applications,
      workshop,
      modelResources,
      actions,
      mcp,
      assetGraph,
      dataConnection,
      pipeline,
      foundryConfig,
      code: (tenant) => {
        observedCodeTenant = tenant;
        return code;
      },
      logic,
      system,
      memory,
      workflowLineage,
      resourceManagement,
      agentOperations,
      now: () => new Date("2026-06-19T00:00:00.000Z")
    }).collect({
      draft,
      request: {
        projectId: PROJECT_ID,
        actor: "operator-1",
        credentialActor: {
          userId: "operator-1",
          organizationId: "org-ops",
          spaceId: "space-ops",
          teamIds: ["ops-team"]
        }
      } as PlatformAgentRunRequest,
      input: "what resources can I use?",
      maxProjects: 5,
      maxResources: 5,
      globalIndexLimit: 10
    });

    assert.deepEqual(observedCodeTenant, { organizationId: "org-ops", spaceId: "space-ops" });

    const currentRunScope = {
      actor: "operator-1",
      actorGroups: ["ops-team"],
      organizationId: "org-ops",
      spaceId: "space-ops",
      projectId: PROJECT_ID
    };
    const currentProjectOnly = [PROJECT_ID];
    const expectCurrentProjectIds = (actual: readonly string[] | undefined) => {
      assert.deepEqual(actual, currentProjectOnly);
    };
    const expectNoSecondProject = (value: unknown) => {
      assert.ok(!(JSON.stringify(value) ?? "").includes(SECOND_PROJECT_ID));
    };

    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.equal(observedProjectListAccess?.organizationId, "org-ops");
    assert.equal(observedProjectListAccess?.spaceId, "space-ops");
    assert.deepEqual(observedProjectResourceSearches, [{
      limit: 200,
      projectIds: currentProjectOnly,
      status: null,
      actor: "operator-1",
      organizationId: "org-ops",
      spaceId: "space-ops"
    }]);
    assert.equal(context?.account?.visibleProjectCount, 1);
    assert.deepEqual(context?.account?.projects.map((project) => project.projectId), currentProjectOnly);
    assert.equal(context?.project?.projectId, PROJECT_ID);
    assert.equal(context?.project?.totalResources, 2);
    assert.equal(context?.project?.resourceTypes?.[0]?.resourceType, "runtime-agent");

    assert.deepEqual(observedMemoryScopes, [{
      organizationId: "org-ops",
      spaceId: "space-ops",
      projectId: PROJECT_ID
    }]);
    expectCurrentProjectIds(context?.longTurnMemory?.projectIds);
    assert.equal(context?.longTurnMemory?.datasetCount, 1);
    assert.deepEqual(context?.longTurnMemory?.datasets.map((dataset) => dataset.datasetId), ["ops-runbook-memory"]);

    assert.deepEqual(observedObjectProviderScopes, [{ scope: "project", projectId: PROJECT_ID }]);
    assert.deepEqual(observedApplicationOptions, [{
      limit: 8,
      organizationId: "org-ops",
      projectId: PROJECT_ID,
      spaceId: "space-ops"
    }]);
    assert.deepEqual(observedWorkshopDraftOptions, [currentRunScope]);
    assert.deepEqual(observedWorkshopPublishedOptions, [currentRunScope]);
    assert.deepEqual(observedAnalysisOptions, [{
      locale: "en-US",
      mode: "read",
      objectSetLimit: 8,
      organizationId: "org-ops",
      persistObjectSets: false,
      principal: {
        displayName: "operator-1",
        groups: ["ops-team"],
        id: "operator-1",
        permissions: [],
        roles: [],
        source: "verified_session"
      },
      projectId: PROJECT_ID,
      spaceId: "space-ops"
    }]);
    assert.deepEqual(observedSqlStudioOptions, [currentRunScope]);
    assert.deepEqual(observedModelStudioOptions, [currentRunScope]);
    assert.deepEqual(observedModelResourceTenants, [{
      organizationId: "org-ops",
      spaceId: "space-ops",
      actor: "operator-1",
      actorGroups: ["ops-team"]
    }]);
    assert.deepEqual(observedActionRegistryScopes, [{ projectId: PROJECT_ID }]);
    assert.deepEqual(observedMcpSurfaceOptions, [{ scope: "project", projectId: PROJECT_ID, includeRuntimeTools: false }]);
    assert.deepEqual(observedDataConnectionScopes, [currentRunScope]);
    assert.deepEqual(observedPipelineGraphRequests, [{ request: { limit: 8 }, scope: currentRunScope }]);
    assert.deepEqual(observedFoundryConfigWorkspaceOptions, [{ organizationId: "org-ops", projectId: PROJECT_ID, spaceId: "space-ops" }]);
    assert.deepEqual(observedFoundryConfigDraftOptions, [{ limit: 8, organizationId: "org-ops", projectId: PROJECT_ID, spaceId: "space-ops" }]);
    assert.deepEqual(observedFoundryConfigApprovalOptions, [{ limit: 8, organizationId: "org-ops", spaceId: "space-ops" }]);
    assert.deepEqual(observedCodeRepositoryContexts.map((codeContext) => codeContext?.projectId), currentProjectOnly);

    expectCurrentProjectIds(context?.applications?.projectIds);
    expectCurrentProjectIds(context?.workshop?.projectIds);
    expectCurrentProjectIds(context?.analysis?.projectIds);
    expectCurrentProjectIds(context?.sqlStudio?.projectIds);
    expectCurrentProjectIds(context?.modelStudio?.projectIds);
    expectCurrentProjectIds(context?.actionTypes?.projectIds);
    expectCurrentProjectIds(context?.mcpTools?.projectIds);
    expectCurrentProjectIds(context?.assetGraph?.projectIds);
    expectCurrentProjectIds(context?.dataConnections?.projectIds);
    expectCurrentProjectIds(context?.pipelines?.projectIds);
    expectCurrentProjectIds(context?.foundryConfig?.projectIds);
    expectCurrentProjectIds(context?.code?.projectIds);
    expectCurrentProjectIds(context?.agentCatalog?.projectIds);
    expectCurrentProjectIds(context?.resourceManagement?.projectIds);

    assert.deepEqual(context?.objectProviders?.providers.map((provider) => provider.objectTypeId), ["Machine"]);
    assert.deepEqual(context?.applications?.applications.map((app) => app.projectId), [PROJECT_ID, PROJECT_ID]);
    assert.deepEqual(context?.analysis?.objects.map((object) => object.projectId), [PROJECT_ID, PROJECT_ID]);
    assert.deepEqual(context?.sqlStudio?.tables.map((table) => table.projectId), [PROJECT_ID, PROJECT_ID]);
    assert.deepEqual(context?.modelStudio?.models.map((model) => model.projectId), [PROJECT_ID]);
    assert.deepEqual(context?.actionTypes?.actionTypes.map((action) => action.projectId), [PROJECT_ID]);
    assert.deepEqual(context?.mcpTools?.tools.map((tool) => tool.projectId), [PROJECT_ID, PROJECT_ID]);
    assert.deepEqual(context?.dataConnections?.sources.map((source) => source.id), [`${PROJECT_ID}-source`]);
    assert.deepEqual(context?.pipelines?.graphs.map((graph) => graph.projectId), [PROJECT_ID]);
    assert.deepEqual(context?.code?.repositories.map((repo) => repo.projectId), [PROJECT_ID]);
    assert.deepEqual(context?.agentCatalog?.agents.map((agent) => agent.projectId), [PROJECT_ID]);
    expectNoSecondProject(context);

    const rendered = renderPlatformAgentAwarenessForModel(context);
    assert.match(rendered, /Scope is limited to the current project by default/);
    assert.match(rendered, /Current project: Manufacturing Ops \/ demo-manufacturing-ops/);
    assert.match(rendered, /Current project has \d+ file\(s\)/);
    assert.match(rendered, /Lightweight platform catalog signals/);
    assert.match(rendered, /project_resources: 2 resource\(s\)/);
    assert.doesNotMatch(rendered, /agent\./);
    assert.doesNotMatch(rendered, /permission-scoped full-platform snapshot/);
    assert.doesNotMatch(rendered, new RegExp(SECOND_PROJECT_ID));
    assert.doesNotMatch(rendered, /Supplier Risk/);

    const metadata = platformAgentAwarenessTraceMetadata(context);
    assert.equal(metadata?.organizationId, "org-ops");
    assert.equal(metadata?.spaceId, "space-ops");
    assert.equal(metadata?.accountProjectCount, 1);
    assert.equal(metadata?.applicationProjectCount, 1);
    assert.equal(metadata?.workshopProjectCount, 1);
    assert.equal(metadata?.analysisProjectCount, 1);
    assert.equal(metadata?.sqlStudioProjectCount, 1);
    assert.equal(metadata?.modelStudioProjectCount, 1);
    assert.equal(metadata?.actionTypeProjectCount, 1);
    assert.equal(metadata?.mcpToolProjectCount, 1);
    assert.equal(metadata?.assetGraphProjectCount, 1);
    assert.equal(metadata?.dataConnectionProjectCount, 1);
    assert.equal(metadata?.pipelineProjectCount, 1);
    assert.equal(metadata?.foundryConfigProjectCount, 1);
    assert.equal(metadata?.codeProjectCount, 1);
    assert.equal(metadata?.longTurnMemoryProjectCount, 1);
    assert.deepEqual(metadata?.longTurnMemoryProjectIds, currentProjectOnly);
    assert.equal(metadata?.resourceManagementProjectCount, 1);
    assert.equal(metadata?.agentCatalogProjectCount, 1);
    assert.equal(metadata?.availableContextTool, undefined);
    assert.equal(metadata?.availableMemoryTool, undefined);
    expectNoSecondProject(metadata);
  });

});
