import type {
  RegisteredToolDescriptor,
  ToolboxDescriptor
} from "#shared";
import type { AiScenario } from "#shared/ai";
import type {
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition
} from "#shared/logic";
import type { MarketplaceCatalogSeed } from "#shared/marketplace";
import type { PlatformObjectRecord } from "../../core/runtime/platform_runtime_services.js";
import { PLATFORM_FOUNDRY_DEMO_LOGIC_FUNCTIONS } from "../platform/foundry_platform_demo_logic.js";
import { localized } from "./platform_core_runtime_model.js";


export const PLATFORM_MARKETPLACE_UPDATED_AT = "2026-05-15T00:00:00.000Z";

export const PLATFORM_MARKETPLACE_CATALOG: MarketplaceCatalogSeed = {
  defaultProject: {
    projectId: "project-foundry-platform-workspace",
    projectName: "Speed workspace"
  },
  stores: [
    {
      storeId: "foundry-platform-store",
      projectId: "project-foundry-platform-workspace",
      name: "Foundry Platform Store",
      description: "Source-neutral platform starter assets for ontology, logic, code, workshop, and governance workflows.",
      kind: "local",
      owner: "platform-runtime",
      tags: ["Foundry", "Platform", "Starter"],
      updatedAt: PLATFORM_MARKETPLACE_UPDATED_AT
    }
  ],
  products: [
    {
      productId: "foundry-platform-starter-kit",
      storeId: "foundry-platform-store",
      capabilityIds: ["platform-runtime-foundation"],
      name: "Foundry Platform Starter Kit",
      summary: "Install source-neutral ontology, Logic, Code, and Workshop starter drafts.",
      description: "A generic package for validating Foundry platform workflows without binding to a source-system connector.",
      category: "Platform foundation",
      version: "0.1.0",
      releaseChannel: "preview",
      icon: "cube",
      tags: ["Foundry", "Ontology", "Logic", "Code", "Workshop"],
      updatedAt: PLATFORM_MARKETPLACE_UPDATED_AT,
      builder: "Foundry Platform Runtime",
      content: {
        ontologyObjects: [
          {
            definition: {
              id: "PlatformAsset",
              label: "Platform Asset",
              description: "A source-neutral platform asset.",
              category: "Platform foundation",
              primaryKey: "id",
              displayField: "name",
              dataSources: ["local-platform"],
              properties: [
                { id: "id", label: "ID", type: "string", required: true },
                { id: "name", label: "Name", type: "string" }
              ],
              tools: ["platform.core"],
              sourceBlueprint: { kind: "batch" }
            },
            datasourceMode: "batch"
          },
          {
            definition: {
              id: "RuntimeCapability",
              label: "Runtime Capability",
              description: "A source-neutral runtime capability.",
              category: "Platform foundation",
              primaryKey: "id",
              displayField: "name",
              dataSources: ["local-platform"],
              properties: [
                { id: "id", label: "ID", type: "string", required: true },
                { id: "name", label: "Name", type: "string" }
              ],
              tools: ["platform.core"],
              sourceBlueprint: { kind: "batch" }
            },
            datasourceMode: "batch"
          }
        ],
        actionTypes: [],
        toolboxes: ["platform.core"],
        scenarios: ["platform-runtime-smoke"],
        codeTemplates: ["platform.runtime.summary"],
        dataSources: []
      },
      inputs: [
        {
          id: "targetProject",
          label: "Target project",
          type: "project",
          required: true,
          defaultValue: "Speed workspace"
        },
        {
          id: "data-source:local-platform",
          label: "Platform metadata datasource",
          type: "data_source",
          required: true,
          defaultValue: "local-platform",
          description: "Map the packaged local platform metadata to a ready datasource in the target project.",
          dataSourceDependency: {
            sourceDataSourceId: "local-platform",
            objectMappings: []
          }
        }
      ],
      changelog: ["Initial source-neutral Foundry platform starter package."]
    }
  ]
};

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

export const PLATFORM_AGENT_STUDIO_TOOLBOX: ToolboxDescriptor = {
  id: "platform.agent-studio",
  title: "Agent Studio",
  summary: "Foundry Agent Studio tools for application discovery, Workshop app discovery, Analysis workspace discovery, SQL Studio workspace discovery, Model Studio workspace discovery, agent catalog discovery, model resource discovery, Data Connection discovery, Pipeline discovery, Foundry Config discovery, Code discovery, Logic function discovery, MCP tool-surface discovery, asset graph discovery, workflow lineage, project resources, lightweight document inspection, resource management, agent runtime state, ontology provider discovery, ontology queries, long-turn memory retrieval, Logic functions, application state, clarification, governed action discovery, and governed write proposals.",
  permission: "read",
  categories: ["agent", "application", "workshop", "analysis", "sql", "model", "platform-context", "document", "data", "cad", "pipeline", "configuration", "code", "ontology", "memory", "logic", "mcp", "asset-graph", "lineage", "application-state", "governance"],
  toolCount: 34,
  toolNames: [
    "agent.list_action_types",
    "agent.apply_action",
    "agent.call_function",
    "agent.list_asset_graph",
    "agent.list_applications",
    "agent.list_workshop",
    "agent.list_analysis",
    "agent.list_sql_studio",
    "agent.list_model_studio",
    "agent.list_data_connections",
    "agent.query_connection_records",
    "agent.list_pipelines",
    "agent.list_foundry_config",
    "agent.list_code",
    "agent.list_agents",
    "agent.list_logic_functions",
    "agent.list_mcp_tools",
    "agent.list_model_resources",
    "agent.list_object_providers",
    "agent.list_project_resources",
    "agent.list_resource_management",
    "agent.list_runtime_state",
    "agent.list_workflow_lineage",
    "agent.query_objects",
    "agent.cad",
    "agent.read_resource_file",
    "agent.inspect_excel",
    "agent.inspect_pdf",
    "agent.search_platform_context",
    "agent.search_long_turn_memory",
    "agent.update_application_variable",
    "agent.request_clarification",
    "agent.commands",
    "agent.query_geotemporal_series"
  ],
  keywords: ["agent", "foundry", "tools", "application", "analysis", "objectset", "metrics", "scenario", "sql", "worksheet", "table", "spreadsheet", "pdf", "document", "cad", "dwg", "dxf", "drawing", "query history", "model", "embedding", "data", "pipeline", "foundry config", "code", "repository", "branch", "build", "ontology", "logic", "mcp", "asset graph", "lineage", "action", "governance", "clarification", "commands"]
};

export const PLATFORM_AGENT_CAD_TOOL: RegisteredToolDescriptor = {
  name: "agent.cad",
  description: "List governed project CAD drawings, select one by configured ID or discovered file name, inspect its complete structural/annotation profile plus geometry-calibrated literal-text relations and endpoint-connectivity topology, query bounded connector evidence, or retrieve deterministic measurement candidates. Never pass absolute file paths.",
  permission: "read",
  category: "cad",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      operation: {
        type: "string",
        enum: ["list_drawings", "inspect", "query_evidence", "measure"]
      },
      drawingId: { type: "string" },
      drawingQuery: { type: "string" },
      table: {
        type: "string",
        enum: ["blocks", "entities", "native_entity_index", "texts", "dimensions", "inserts", "xrefs", "spaces", "title_blocks", "annotation_specs", "leader_associations", "walls", "spec_takeoff", "raster_references", "raster_texts", "grid_axes", "openings", "opening_types", "scene_manifest", "semantic_profile", "spatial_evidence", "topology_evidence", "symbol_candidates", "quantity_coverage", "quantity_primitives", "takeoff_summary"]
      },
      layer: { type: "string" },
      entityType: { type: "string" },
      containerName: { type: "string" },
      definitionName: { type: "string" },
      quantityScope: { type: "string" },
      metricKind: { type: "string" },
      specKind: { type: "string" },
      annotationText: { type: "string" },
      targetEntityType: { type: "string" },
      fileName: { type: "string" },
      evidenceId: { type: "string" },
      limit: { type: "number", minimum: 1, maximum: 200 },
      projectId: { type: "string" },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      projectBinding: { type: "object" }
    }
  },
  outputHint: "Governed CAD evidence with a complete full-drawing structural/annotation profile, bounded geometry-to-literal-text relations, endpoint-connectivity topology, drill-down rows, provenance, truncation state, and a mandatory human-review boundary."
};

export const PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_action_types",
  description: "List visible governed action types before preparing write proposals.",
  permission: "read",
  category: "governance",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: { type: "string" },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      objectTypeId: { type: "string" },
      operation: { type: "string" },
      limit: { type: "number" },
      projectLimit: { type: "number" },
      actor: { type: "string" },
      credentialActor: { type: "object" },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      projectBinding: { type: "object" }
    }
  },
  outputHint: "A scoped catalog of governed ActionTypes, ontology bindings, approval requirements, and executor readiness."
};

export const PLATFORM_AGENT_APPLY_ACTION_TOOL: RegisteredToolDescriptor = {
  name: "agent.apply_action",
  description: "Prepare a governed ontology action proposal for approval before execution.",
  permission: "write",
  category: "governance",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      actionTypeId: { type: "string" },
      objectTypeId: { type: "string" },
      objectId: { type: "string" },
      parameters: { type: "object" },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      projectBinding: { type: "object" },
      query: { type: "string" }
    }
  },
  outputHint: "A write proposal summary. Direct writes stay blocked until an approval workflow executes them."
};

export const PLATFORM_AGENT_CALL_FUNCTION_TOOL: RegisteredToolDescriptor = {
  name: "agent.call_function",
  description: "Preview an AIP Logic function with the agent query, application variables, explicit Logic inputs, and configured file-evidence inputBindings. Pass values by the function input id, either directly or inside variables.",
  permission: "read",
  category: "logic",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      functionId: { type: "string" },
      query: { type: "string" },
      variables: { type: "object" },
      inputBindings: { type: "object" },
      logicInputBindings: { type: "object" },
      projectId: { type: "string" },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      objectProjectId: { type: "string" },
      objectResourceId: { type: "string" },
      objectResourceType: { type: "string" },
      dataResourceId: { type: "string" },
      datasetResourceId: { type: "string" },
      projectBinding: { type: "object" },
      applicationVariables: {
        type: "array",
        items: { type: "object" }
      }
    }
  },
  outputHint: "A dry-run Logic preview result and function metadata."
};

export const PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_mcp_tools",
  description: "List visible MCP tool surfaces for ontology queries, governed actions, Logic functions, Agent functions, and optional runtime tools.",
  permission: "read",
  category: "mcp",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: { type: "string" },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      projectBinding: { type: "object" },
      kind: { type: "string" },
      permission: { type: "string" },
      includeRuntimeTools: { type: "boolean" },
      limit: { type: "number" },
      projectLimit: { type: "number" }
    }
  },
  outputHint: "A scoped MCP tool-surface catalog with tool names, source references, governance, schemas, ontology bindings, endpoints, gaps, and next actions."
};

export const PLATFORM_AGENT_LIST_AGENTS_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_agents",
  description: "List visible Agent Studio agents, including draft/published status, project bindings, tools, knowledge sources, and publication metadata.",
  permission: "read",
  category: "agent",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      status: {
        type: "string",
        enum: ["draft", "published", "all"]
      },
      limit: { type: "number" },
      projectLimit: { type: "number" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded Agent Studio catalog with status, project bindings, model, tool counts, knowledge-source counts, and publication metadata."
};

export const PLATFORM_AGENT_LIST_APPLICATIONS_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_applications",
  description: "List visible published platform applications across Workshop and Agent Studio producers, including references, dependencies, counts, and source routes.",
  permission: "read",
  category: "application",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      producer: {
        type: "string",
        enum: ["workshop", "agent", "workbench"]
      },
      limit: { type: "number" },
      projectLimit: { type: "number" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded application catalog with producer, project binding, referenced object types, saved object sets, action types, tools, variables, widgets, asset refs, and producer diagnostics."
};

export const PLATFORM_AGENT_LIST_WORKSHOP_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_workshop",
  description: "List visible Workshop drafts and published apps with widgets, ObjectSet variables, data sources, share policy, audit, validation, and version state.",
  permission: "read",
  category: "workshop",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      includeDrafts: { type: "boolean" },
      includePublished: { type: "boolean" },
      limit: { type: "number" },
      projectLimit: { type: "number" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded Workshop catalog with draft and published app summaries, widget kinds, ObjectSet variables, data sources, validation status, share policy, audit, and version history counts."
};

export const PLATFORM_AGENT_LIST_ANALYSIS_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_analysis",
  description: "List visible Analysis workspace metrics, including object, relationship, scenario, sample, and ObjectSet summaries.",
  permission: "read",
  category: "analysis",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      locale: { type: "string" },
      persistObjectSets: { type: "boolean" },
      objectSetLimit: { type: "number" },
      limit: { type: "number" },
      projectLimit: { type: "number" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded Analysis workspace catalog with object metrics, relationship metrics, scenario bindings, sample counts, ObjectSet references, and warnings."
};

export const PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_sql_studio",
  description: "List visible SQL Studio workspaces, tables, worksheets, query history, builds, and lineage without executing SQL.",
  permission: "read",
  category: "sql",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      includeSampleRows: { type: "boolean" },
      sampleRowLimit: { type: "number" },
      limit: { type: "number" },
      projectLimit: { type: "number" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded SQL Studio workspace catalog with table schemas, worksheet summaries, execution history, build records, lineage, and optional small sample rows."
};

export const PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_model_studio",
  description: "List visible Model Studio workspaces, runtime status, models, versions, training jobs, metrics, datasets, and next actions.",
  permission: "read",
  category: "model",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      limit: { type: "number" },
      projectLimit: { type: "number" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded Model Studio workspace catalog with runtime descriptor, model/version summaries, training job summaries, dataset references, metrics, diagnostics, and next actions."
};

export const PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_data_connections",
  description: "List visible Data Connection sources, source instances, syncs, connector agents, webhooks, governance, and setup gaps.",
  permission: "read",
  category: "data",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      limit: { type: "number" },
      projectLimit: { type: "number" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded Data Connection catalog with source, sync, connector agent, webhook, governance, gap, and next-action summaries."
};

export const PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL: RegisteredToolDescriptor = {
  name: "agent.query_connection_records",
  description: "读取当前智能体已绑定并持久化的受治理业务记录。用户问“刚才收到哪些邮件”时使用 recent 模式；按发件人、主题或关键词查找时使用 search 模式。只读，不会直接访问任意连接器，也不会修改邮箱或业务系统。",
  permission: "read",
  category: "data",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      mode: {
        type: "string",
        enum: ["recent", "search"],
        description: "recent 返回最近记录；search 按 query 搜索。"
      },
      connectionId: {
        type: "string",
        description: "可选的受治理连接别名；只能使用当前智能体工具绑定公布的别名。"
      },
      query: { type: "string", description: "仅在 search 模式下填写发件人、主题、报名号或关键词。" },
      limit: { type: "number", description: "最多返回多少条，建议 5 到 10 条。" }
    }
  },
  outputHint: "返回最近或匹配的邮件/沟通记录，并保留证据来源、数据治理与血缘信息。"
};

export const PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_logic_functions",
  description: "List visible AIP Logic functions before selecting a functionId for agent.call_function.",
  permission: "read",
  category: "logic",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      status: { type: "string" },
      limit: { type: "number" },
      projectLimit: { type: "number" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded Logic function catalog with functionId, title, project binding, parameters, object types, publication surfaces, and execution policy."
};

export const PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_model_resources",
  description: "List visible platform model resources, endpoints, default bindings, and vector indexes before selecting models or embedding-backed retrieval.",
  permission: "read",
  category: "model",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      kind: {
        type: "string",
        enum: ["chat", "embedding", "all"]
      },
      capability: {
        type: "string",
        enum: ["chat", "tools", "embeddings", "all"]
      },
      status: {
        type: "string",
        enum: ["enabled", "disabled", "all"]
      },
      includeEndpoints: { type: "boolean" },
      includeVectorIndexes: { type: "boolean" },
      limit: { type: "number" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded model resource catalog with assets, endpoint protocols and auth modes, default bindings, vector indexes, and object projection counts."
};

export const PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_workflow_lineage",
  description: "List current-project workflow lineage nodes, edges, branch resources, and declared relationships.",
  permission: "read",
  category: "lineage",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      projectId: { type: "string" },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      locale: { type: "string" },
      limit: { type: "number" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded workflow lineage graph with node, edge, branch resource, relationship, and diagnostic summaries."
};

export const PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_asset_graph",
  description: "List or query the permission-scoped platform asset graph across resources, applications, ontology, data connections, tools, and dependencies.",
  permission: "read",
  category: "asset-graph",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      graphScope: {
        type: "string",
        enum: ["live", "latest_persisted"]
      },
      query: { type: "string" },
      q: { type: "string" },
      nodeId: { type: "string" },
      nodeIds: {
        type: "array",
        items: { type: "string" }
      },
      kind: { type: "string" },
      nodeKind: { type: "string" },
      nodeKinds: {
        type: "array",
        items: { type: "string" }
      },
      edgeKind: { type: "string" },
      edgeKinds: {
        type: "array",
        items: { type: "string" }
      },
      source: { type: "string" },
      sources: {
        type: "array",
        items: { type: "string" }
      },
      sourceId: { type: "string" },
      sourceIds: {
        type: "array",
        items: { type: "string" }
      },
      from: { type: "string" },
      to: { type: "string" },
      includeNeighbors: { type: "boolean" },
      visibility: { type: "string" },
      limit: { type: "number" },
      projectId: { type: "string" },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      locale: { type: "string" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded platform asset graph catalog with node/edge previews, kind counts, validation status, visibility, and provenance diagnostics."
};

export const PLATFORM_AGENT_LIST_PIPELINES_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_pipelines",
  description: "List permission-scoped Pipeline graphs and optional data-pipeline workspace summaries for visible projects.",
  permission: "read",
  category: "pipeline",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      query: { type: "string" },
      q: { type: "string" },
      includeGraph: { type: "boolean" },
      includeWorkspace: { type: "boolean" },
      includeWorkspaces: { type: "boolean" },
      limit: { type: "number" },
      projectLimit: { type: "number" },
      resourceLimit: { type: "number" },
      graphLimit: { type: "number" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded Pipeline catalog with graph node/edge summaries, source/sync/output counts, data-pipeline resources, workspace state, and diagnostics."
};

export const PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_foundry_config",
  description: "List permission-scoped Foundry Config drafts and ontology overlay approvals before reasoning about configuration changes.",
  permission: "read",
  category: "configuration",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      status: { type: "string" },
      kind: { type: "string" },
      includeWorkspace: { type: "boolean" },
      includeApprovals: { type: "boolean" },
      limit: { type: "number" },
      projectLimit: { type: "number" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded Foundry Config catalog with draft status/kind summaries, validation counts, latest published metadata, overlay approvals, and next actions."
};

export const PLATFORM_AGENT_LIST_CODE_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_code",
  description: "List permission-scoped Foundry Code repositories, branches, checks, builds, changes, and lineage for visible projects.",
  permission: "read",
  category: "code",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      repoId: { type: "string" },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      query: { type: "string" },
      q: { type: "string" },
      includeBranches: { type: "boolean" },
      includeChecks: { type: "boolean" },
      includeBuilds: { type: "boolean" },
      includeChanges: { type: "boolean" },
      includeLineage: { type: "boolean" },
      limit: { type: "number" },
      projectLimit: { type: "number" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded Foundry Code catalog with repository summaries, branch/check/build health, change counts, lineage nodes/edges, and transform diagnostics."
};

export const PLATFORM_AGENT_QUERY_OBJECTS_TOOL: RegisteredToolDescriptor = {
  name: "agent.query_objects",
  description: "Query one bound ontology object type with either a plain search term or structured filters. Never pass SQL or the full user request.",
  permission: "read",
  category: "ontology",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["objectTypeId"],
    properties: {
      objectTypeId: {
        type: "string",
        description: "One object type ID from this agent tool's configured bindings."
      },
      searchText: {
        type: "string",
        description: "Optional short plain-text search term only. Do not use SQL or a natural-language instruction."
      },
      filters: {
        type: "object",
        description: "Optional property filters. Use this instead of searchText for exact or operator-based filtering."
      },
      filterExpression: {
        type: "object",
        description: "Optional structured ontology filter expression. Do not combine with searchText or filters."
      },
      limit: { type: "number", minimum: 1, maximum: 10 },
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      projectBinding: { type: "object" },
      applicationVariables: {
        type: "array",
        items: { type: "object" }
      }
    }
  },
  outputHint: "A compact response containing at most 10 matching ontology objects."
};

export const PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_object_providers",
  description: "List permission-scoped ontology object providers and object types before selecting an object query.",
  permission: "read",
  category: "ontology",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      limit: { type: "number" },
      actor: { type: "string" },
      credentialActor: { type: "object" },
      projectBinding: { type: "object" }
    }
  },
  outputHint: "A bounded object provider catalog with objectTypeId, dataSourceId, mode, display field, and link counts."
};

export const PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL: RegisteredToolDescriptor = {
  name: "agent.search_long_turn_memory",
  description: "Search current-project or account-visible long-turn memory datasets and return cited chunks for the agent run.",
  permission: "read",
  category: "memory",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string" },
      datasetId: { type: "string" },
      limit: { type: "number" },
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      projectLimit: { type: "number" },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      indexId: { type: "string" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" }
    }
  },
  outputHint: "A compact long-turn memory retrieval response with cited chunk metadata."
};

export const PLATFORM_AGENT_SEARCH_PLATFORM_CONTEXT_TOOL: RegisteredToolDescriptor = {
  name: "agent.search_platform_context",
  description: "Search the current platform, project resources, and connected system context using the caller's permission scope.",
  permission: "read",
  category: "platform-context",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string" },
      limit: { type: "number" },
      kind: { type: "string" },
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A compact list of matching account-wide or current-project platform context items."
};

export const PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_project_resources",
  description: "List visible projects and project resources with optional resource file metadata using the caller's permission scope.",
  permission: "read",
  category: "platform-context",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      projectId: { type: "string" },
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      filterResourceType: { type: "string" },
      status: { type: "string" },
      projectLimit: { type: "number" },
      resourceLimit: { type: "number" },
      includeFiles: { type: "boolean" },
      fileLimit: { type: "number" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A structured visible project/resource inventory, optionally including resource file ids and metadata."
};

export const PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_resource_management",
  description: "List permission-scoped Resource Management telemetry including AIP usage, resource queues, and optionally cost, budgets, or anomaly detectors.",
  permission: "read",
  category: "platform-context",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      scope: {
        type: "string",
        enum: ["current_project", "account"]
      },
      projectId: { type: "string" },
      projectIds: {
        type: "array",
        items: { type: "string" }
      },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      modelId: { type: "string" },
      userId: { type: "string" },
      limit: { type: "number" },
      includeAipUsage: { type: "boolean" },
      includeResourceQueues: { type: "boolean" },
      includeUsageCost: { type: "boolean" },
      includeBudgets: { type: "boolean" },
      includeAnomalyDetectors: { type: "boolean" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded Resource Management snapshot with AIP usage totals, queue pressure, and optional cost/budget/anomaly summaries."
};

export const PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL: RegisteredToolDescriptor = {
  name: "agent.list_runtime_state",
  description: "List the current agent's permission-scoped runtime history, queued jobs, harness suites/runs, provider usage, and runtime budget policy.",
  permission: "read",
  category: "platform-context",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      agentId: { type: "string" },
      limit: { type: "number" },
      includeRuns: { type: "boolean" },
      includeJobs: { type: "boolean" },
      includeHarness: { type: "boolean" },
      includeProviderUsage: { type: "boolean" },
      includeRuntimeBudgetPolicy: { type: "boolean" },
      projectId: { type: "string" },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    }
  },
  outputHint: "A bounded current-agent runtime state inventory with recent runs, jobs, harness state, provider usage, and runtime budget policy."
};

export const PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL: RegisteredToolDescriptor = {
  name: "agent.read_resource_file",
  description: "Read a permission-scoped project resource file by projectId, resourceId, and fileId, returning bounded text evidence plus file metadata. If only fileId is known, first list project resources to identify the resourceId.",
  permission: "read",
  category: "platform-context",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      projectId: { type: "string" },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      fileId: { type: "string" },
      maxBytes: { type: "number" },
      encoding: {
        type: "string",
        enum: ["text", "base64", "auto"]
      },
      organizationId: { type: "string" },
      spaceId: { type: "string" },
      projectBinding: { type: "object" },
      actor: { type: "string" },
      credentialActor: { type: "object" }
    },
    required: ["projectId", "resourceId", "fileId"]
  },
  outputHint: "A bounded project resource file read with file metadata and extracted text evidence for supported xlsx/pdf files."
};

export const PLATFORM_AGENT_INSPECT_EXCEL_TOOL: RegisteredToolDescriptor = {
  name: "agent.inspect_excel",
  description: "Inspect Excel, CSV, TSV, or pasted table snippets for sheets, headers, deterministic row windows, and requested fields. When called after agent.read_resource_file in the same run, the runtime securely prefers that stored spreadsheet extraction over model-copied text or rows.",
  permission: "read",
  category: "document",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      workbookName: { type: "string" },
      fileName: { type: "string" },
      sheetName: { type: "string" },
      csvText: { type: "string" },
      tableText: { type: "string" },
      text: { type: "string" },
      mode: {
        type: "string",
        enum: ["head", "tail", "range"]
      },
      rowCount: { type: "number" },
      startRow: { type: "number" },
      columns: {
        type: "array",
        items: { type: "string" }
      },
      sheets: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            sheetName: { type: "string" },
            headers: {
              type: "array",
              items: { type: "string" }
            },
            rows: {
              type: "array",
              items: {}
            },
            rowCount: { type: "number" }
          }
        }
      },
      focusFields: {
        type: "array",
        items: { type: "string" }
      },
      maxRows: { type: "number" }
    }
  },
  outputHint: "A compact spreadsheet/table evidence summary with headers, deterministic rowWindow rows, focus-field coverage, and explicit no-file-read guidance."
};

export const PLATFORM_AGENT_INSPECT_PDF_TOOL: RegisteredToolDescriptor = {
  name: "agent.inspect_pdf",
  description: "Inspect user-supplied PDF/OCR text excerpts for page snippets and requested field mentions. This lightweight resident checker does not read project files.",
  permission: "read",
  category: "document",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      fileName: { type: "string" },
      text: { type: "string" },
      ocrText: { type: "string" },
      pages: {
        type: "array",
        items: {
          type: "object",
          properties: {
            pageNumber: { type: "number" },
            text: { type: "string" }
          }
        }
      },
      focusFields: {
        type: "array",
        items: { type: "string" }
      },
      maxChars: { type: "number" }
    }
  },
  outputHint: "A compact PDF/OCR evidence summary with page excerpts, focus-field mentions, and explicit no-file-read guidance."
};

export const PLATFORM_AGENT_UPDATE_APPLICATION_VARIABLE_TOOL: RegisteredToolDescriptor = {
  name: "agent.update_application_variable",
  description: "Prepare an application-variable update for the hosting application to apply.",
  permission: "write",
  category: "application-state",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      variableId: { type: "string" },
      name: { type: "string" },
      value: {},
      projectId: { type: "string" },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      projectBinding: { type: "object" },
      applicationVariables: {
        type: "array",
        items: { type: "object" }
      }
    }
  },
  outputHint: "A proposed application state patch. The host application remains the writer."
};

export const PLATFORM_AGENT_REQUEST_CLARIFICATION_TOOL: RegisteredToolDescriptor = {
  name: "agent.request_clarification",
  description: "Return a clarification request when the agent lacks enough information to proceed.",
  permission: "read",
  category: "agent",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string" },
      reason: { type: "string" }
    }
  },
  outputHint: "A clarification prompt and reason."
};

export const PLATFORM_AGENT_COMMANDS_TOOL: RegisteredToolDescriptor = {
  name: "agent.commands",
  description: "Execute configured Agent Studio commands such as Vega chart visualization against recent tool outputs.",
  permission: "read",
  category: "application-state",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      commandId: { type: "string" },
      command: { type: "string" },
      query: { type: "string" },
      title: { type: "string" },
      mark: { type: "string" },
      xField: { type: "string" },
      yField: { type: "string" },
      colorField: { type: "string" },
      columns: {
        type: "array",
        items: { type: "string" }
      },
      rows: {
        type: "array",
        items: { type: "object" }
      },
      data: {
        type: "array",
        items: { type: "object" }
      }
    }
  },
  outputHint: "A command result artifact. The visualize_with_vega command returns a vega_chart artifact for frontend rendering."
};

export const PLATFORM_AGENT_QUERY_GEOTEMPORAL_SERIES_TOOL: RegisteredToolDescriptor = {
  name: "agent.query_geotemporal_series",
  description: "Query geospatial or temporal series when a runtime provider is configured.",
  permission: "read",
  category: "geotemporal",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {
    type: "object",
    properties: {
      seriesId: { type: "string" },
      query: { type: "string" },
      start: { type: "string" },
      end: { type: "string" }
    }
  },
  outputHint: "A geotemporal provider status and any matching series points."
};

export const PLATFORM_CORE_TOOLS = [
  PLATFORM_CORE_ECHO_TOOL,
  PLATFORM_CORE_EVIDENCE_TOOL
] as const;

export const PLATFORM_AGENT_STUDIO_TOOLS = [
  PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL,
  PLATFORM_AGENT_APPLY_ACTION_TOOL,
  PLATFORM_AGENT_CALL_FUNCTION_TOOL,
  PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL,
  PLATFORM_AGENT_LIST_AGENTS_TOOL,
  PLATFORM_AGENT_LIST_APPLICATIONS_TOOL,
  PLATFORM_AGENT_LIST_WORKSHOP_TOOL,
  PLATFORM_AGENT_LIST_ANALYSIS_TOOL,
  PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL,
  PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL,
  PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL,
  PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL,
  PLATFORM_AGENT_LIST_PIPELINES_TOOL,
  PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL,
  PLATFORM_AGENT_LIST_CODE_TOOL,
  PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL,
  PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL,
  PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL,
  PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL,
  PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL,
  PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL,
  PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL,
  PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL,
  PLATFORM_AGENT_QUERY_OBJECTS_TOOL,
  PLATFORM_AGENT_CAD_TOOL,
  PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
  PLATFORM_AGENT_INSPECT_EXCEL_TOOL,
  PLATFORM_AGENT_INSPECT_PDF_TOOL,
  PLATFORM_AGENT_SEARCH_PLATFORM_CONTEXT_TOOL,
  PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL,
  PLATFORM_AGENT_UPDATE_APPLICATION_VARIABLE_TOOL,
  PLATFORM_AGENT_REQUEST_CLARIFICATION_TOOL,
  PLATFORM_AGENT_COMMANDS_TOOL,
  PLATFORM_AGENT_QUERY_GEOTEMPORAL_SERIES_TOOL
] as const;

export const PLATFORM_RUNTIME_TOOLBOXES = [
  PLATFORM_CORE_TOOLBOX,
  PLATFORM_AGENT_STUDIO_TOOLBOX
] as const;

export const PLATFORM_RUNTIME_TOOLS = [
  ...PLATFORM_CORE_TOOLS,
  ...PLATFORM_AGENT_STUDIO_TOOLS
] as const;

export const PLATFORM_CORE_SCENARIO: AiScenario = {
  id: "platform-runtime-smoke",
  title: "Platform runtime smoke",
  status: "ready",
  riskLevel: "low",
  writeCapable: false,
  ontology: {
    primaryObjectType: "PlatformAsset",
    objectTypeIds: ["PlatformAsset", "RuntimeCapability"],
    linkTypeIds: ["asset-uses-capability"],
    actionTypeIds: []
  },
  requiredToolboxes: [PLATFORM_CORE_TOOLBOX.id],
  requiredTools: [PLATFORM_CORE_ECHO_TOOL.name],
  workflow: [
    "Load runtime metadata",
    "Resolve installed capabilities",
    "Query the source-neutral object service",
    "Run platform.echo",
    "Confirm the runtime has no source-specific optional capabilities"
  ],
  currentGaps: [
    "This preset intentionally has no source-specific connector, domain plugin routes, or source-owned content index."
  ],
  nextAction: "Use this preset as a regression test before adding a second real source-system preset."
};

export const PLATFORM_CORE_LOGIC_FUNCTIONS: LogicFunctionDefinition[] = [
  ...PLATFORM_FOUNDRY_DEMO_LOGIC_FUNCTIONS,
  {
    id: "platform.runtime.summary",
    title: localized("Runtime summary logic", "运行时摘要逻辑", "実行環境要約処理"),
    description: localized(
      "Source-neutral Logic function that reads runtime metadata and returns a compact platform summary.",
      "中立逻辑函数，用于读取运行时元数据并返回简洁的平台摘要。",
      "接続元に依存せず、実行環境メタデータを読み取って簡潔な基盤要約を返す業務処理関数です。"
    ),
    version: "0.1.0",
    status: "preview",
    inputs: [
      {
        id: "target",
        label: localized("Target", "目标", "対象"),
        type: "string",
        required: false,
        description: localized(
          "Optional platform asset or runtime capability to inspect.",
          "可选：要检查的平台资产或运行时能力。",
          "確認する基盤資産または実行環境機能を任意で指定します。"
        )
      }
    ],
    outputs: [
      {
        id: "summary",
        label: localized("Summary", "摘要", "要約"),
        type: "object",
        required: true,
        description: localized(
          "Runtime summary payload produced from executed Logic blocks.",
          "由已执行逻辑块生成的运行时摘要载荷。",
          "実行済みの業務処理ブロックから生成される実行環境要約の内容です。"
        )
      }
    ],
    blocks: [
      {
        id: "input-scope",
        kind: "create_variable",
        label: localized("Build input scope", "构建输入范围", "入力範囲を作成"),
        outputKey: "scope"
      },
      {
        id: "runtime-echo",
        kind: "execute_function",
        label: localized("Read runtime metadata", "读取运行时元数据", "実行環境メタデータを読む"),
        toolName: PLATFORM_CORE_ECHO_TOOL.name,
        outputKey: "runtime"
      },
      {
        id: "ready-check",
        kind: "condition",
        label: localized("Check platform readiness", "检查平台就绪状态", "基盤の準備状態を確認"),
        condition: "runtime.ok == true",
        outputKey: "ready"
      }
    ],
    toolBindings: [
      {
        toolName: PLATFORM_CORE_ECHO_TOOL.name,
        toolboxId: PLATFORM_CORE_TOOLBOX.id,
        permission: "read",
        reason: localized(
          "Read source-neutral runtime metadata without using a source connector.",
          "读取中立运行时元数据，不使用源系统连接器。",
          "接続元の接続機能を使わず、接続元に依存しない実行環境メタデータを読み取ります。"
        )
      }
    ],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["PlatformAsset", "RuntimeCapability"],
      linkTypeIds: ["asset-uses-capability"],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "block"
    },
    evalSuiteIds: ["platform.runtime.summary.eval"],
    tags: ["platform", "logic", "source-neutral"],
    updatedAt: "2026-05-13T00:00:00.000Z"
  }
];

export const PLATFORM_CORE_LOGIC_EVAL_SUITES: LogicEvalSuiteDefinition[] = [
  {
    id: "platform.runtime.summary.eval",
    functionId: "platform.runtime.summary",
    title: localized("Runtime summary smoke evals", "运行时摘要冒烟评测", "実行環境要約の疎通評価"),
    status: "active",
    cases: 2,
    metrics: ["completes_read_only", "does_not_require_source_connector"],
    caseDefinitions: [
      {
        id: "platform.runtime.summary.eval.core-logic",
        title: localized("Summarize core Logic capability", "汇总核心逻辑能力", "中核の業務処理機能を要約"),
        input: { target: "core.logic" },
        mode: "read_only",
        expectedStatus: "completed",
        requiredOutputKeys: ["summary"],
        expectedProposalRequired: false,
        expectedAudit: {
          toolCalls: 1,
          actionProposals: 0,
          llmBlocks: 0
        }
      },
      {
        id: "platform.runtime.summary.eval.runtime-capability",
        title: localized("Summarize source-neutral runtime capability", "汇总中立运行时能力", "接続元に依存しない実行環境機能を要約"),
        input: { target: "RuntimeCapability" },
        mode: "read_only",
        expectedStatus: "completed",
        requiredOutputKeys: ["summary"],
        expectedProposalRequired: false,
        expectedAudit: {
          toolCalls: 1,
          actionProposals: 0,
          llmBlocks: 0
        }
      }
    ]
  }
];

export const PLATFORM_OBJECTS: PlatformObjectRecord[] = [
  {
    objectTypeId: "PlatformAsset",
    objectId: "foundry-runtime",
    displayName: "Foundry Runtime",
    properties: {
      id: "foundry-runtime",
      name: "Foundry Runtime",
      kind: "runtime",
      status: "ready"
    },
    links: {
      "asset-uses-capability": ["core.system", "core.ontology", "core.objects"]
    },
    source: {
      sourceSystem: "local-platform",
      dataSourceId: "local-platform",
      recordId: "foundry-runtime"
    },
    updatedAt: "2026-05-13T00:00:00.000Z"
  },
  {
    objectTypeId: "PlatformAsset",
    objectId: "ontology-registry",
    displayName: "Ontology Registry",
    properties: {
      id: "ontology-registry",
      name: "Ontology Registry",
      kind: "metadata-service",
      status: "ready"
    },
    links: {
      "asset-uses-capability": ["core.ontology", "core.objects"]
    },
    source: {
      sourceSystem: "local-platform",
      dataSourceId: "local-platform",
      recordId: "ontology-registry"
    },
    updatedAt: "2026-05-13T00:00:00.000Z"
  },
  {
    objectTypeId: "RuntimeCapability",
    objectId: "core.system",
    displayName: "System service",
    properties: {
      id: "core.system",
      title: "System service",
      category: "core",
      service: "system"
    },
    source: {
      sourceSystem: "local-platform",
      dataSourceId: "local-platform",
      recordId: "core.system"
    },
    updatedAt: "2026-05-13T00:00:00.000Z"
  },
  {
    objectTypeId: "RuntimeCapability",
    objectId: "core.ontology",
    displayName: "Ontology registry",
    properties: {
      id: "core.ontology",
      title: "Ontology registry",
      category: "core",
      service: "ontology"
    },
    source: {
      sourceSystem: "local-platform",
      dataSourceId: "local-platform",
      recordId: "core.ontology"
    },
    updatedAt: "2026-05-13T00:00:00.000Z"
  },
  {
    objectTypeId: "RuntimeCapability",
    objectId: "core.objects",
    displayName: "Object query service",
    properties: {
      id: "core.objects",
      title: "Object query service",
      category: "core",
      service: "objects"
    },
    source: {
      sourceSystem: "local-platform",
      dataSourceId: "local-platform",
      recordId: "core.objects"
    },
    updatedAt: "2026-05-13T00:00:00.000Z"
  },
  {
    objectTypeId: "RuntimeCapability",
    objectId: "core.logic",
    displayName: "Logic functions",
    properties: {
      id: "core.logic",
      title: "Logic functions",
      category: "logic",
      service: "logic"
    },
    source: {
      sourceSystem: "local-platform",
      dataSourceId: "local-platform",
      recordId: "core.logic"
    },
    updatedAt: "2026-05-13T00:00:00.000Z"
  }
];
