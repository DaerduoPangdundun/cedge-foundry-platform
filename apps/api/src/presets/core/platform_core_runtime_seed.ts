import {PLATFORM_CORE_TOOLBOX, PLATFORM_CORE_ECHO_TOOL, PLATFORM_CORE_EVIDENCE_TOOL} from './platform_core_runtime_foundation_tool_descriptors.js';
export {PLATFORM_CORE_TOOLBOX, PLATFORM_CORE_ECHO_TOOL, PLATFORM_CORE_EVIDENCE_TOOL} from './platform_core_runtime_foundation_tool_descriptors.js';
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
import { PLATFORM_AGENT_CALCULATE_PRICE_TOOL } from "./platform_core_runtime_price_tool_descriptor.js";
export { PLATFORM_AGENT_CALCULATE_PRICE_TOOL } from "./platform_core_runtime_price_tool_descriptor.js";
import { PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL } from "./platform_core_runtime_drawing_document_descriptor.js";
export { PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL } from "./platform_core_runtime_drawing_document_descriptor.js";
import { PLATFORM_AGENT_PLAN_READONLY_TASK_TOOL } from "./platform_core_runtime_readonly_task_descriptor.js";
export { PLATFORM_AGENT_PLAN_READONLY_TASK_TOOL } from "./platform_core_runtime_readonly_task_descriptor.js";
import {PLATFORM_AGENT_GEOREFERENCE_DRAWING_TOOL} from "./platform_core_runtime_drawing_georeference_descriptor.js";
export {PLATFORM_AGENT_GEOREFERENCE_DRAWING_TOOL} from "./platform_core_runtime_drawing_georeference_descriptor.js";
import { localized } from "./platform_core_runtime_model.js";
import { nativeSegmentMeasurementInstruction } from "./platform_core_runtime_cad_boq_measurement_basis.js";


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

export const PLATFORM_AGENT_STUDIO_TOOLBOX: ToolboxDescriptor = {
  id: "platform.agent-studio",
  title: "Agent Studio",
  summary: "Foundry Agent Studio tools for application discovery, Workshop app discovery, Analysis workspace discovery, SQL Studio workspace discovery, Model Studio workspace discovery, agent catalog discovery, model resource discovery, Data Connection discovery, Pipeline discovery, Foundry Config discovery, Code discovery, Logic function discovery, MCP tool-surface discovery, asset graph discovery, workflow lineage, project resources, lightweight document inspection, resource management, agent runtime state, ontology provider discovery, ontology queries, long-turn memory retrieval, Logic functions, application state, clarification, governed action discovery, and governed write proposals.",
  permission: "read",
  categories: ["agent", "application", "workshop", "analysis", "sql", "model", "platform-context", "document", "data", "cad", "calculation", "pipeline", "configuration", "code", "ontology", "memory", "logic", "mcp", "asset-graph", "lineage", "application-state", "governance"],
  toolCount: 36,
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
    "agent.search_places",
    "agent.cad",
    "agent.calculate_price",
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
  description: "List governed project CAD drawings, select one by configured ID, drawing objectRef or discovered file name, inspect its complete structural/annotation profile plus geometry-calibrated literal-text relations and endpoint-connectivity topology, query bounded connector evidence, retrieve deterministic measurement candidates, and retrieve source-bound candidate quantities. For a general request to open, view, inspect, summarize or look at a drawing, call inspect once and answer from that result; do not call boq_candidates, measure or query_evidence unless the user explicitly asks for quantities, measurements, specifications, named evidence or pricing. CAD does not accept prices or calculate money; use agent.calculate_price for pricing. Never pass absolute file paths.",
  permission: "read",
  category: "cad",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  uiSurface: "cad_preview",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      operation: {
        type: "string",
        description: "Use inspect once for a general open/view/look-at/overview request and answer immediately; never add boq_candidates, measure or query_evidence unless the user explicitly requests quantities, measurements, specifications, named evidence or pricing. For an explicit BoQ checklist use boq_candidates: by default reads ALL pages of all_supported candidate families (spec_segments, radial_geometry_candidates and INSERT/count groups from takeoff_summary). It returns native segment quantities, support/endpoint component candidates and separate parent/nested CAD reference groups together, with per-family coverage and unresolved evidence. An empty family does not establish zero drawing quantities. Choose takeoff_summary for a block inventory; choose another explicit family when that matches the user scope. boq_candidates accepts specKind, quantityUnit, minQuantity and maxQuantity filters (inclusive bounds by default), applied to the complete aggregated candidate list before paging; use quantityUnit=m or specKind=diameter_nominal for length candidates, and quantityUnit=m² or specKind=section_size for duct lateral-area candidates. Do not use table, fieldNames or other row filters. offset/limit page the filtered lines; blockedOffset/blockedLimit independently page unresolved entries. Quantity bounds are not row limits: 1–20 metres means quantityUnit=m, minQuantity=1, maxQuantity=20. Never claim a bound was applied unless it appears in candidateFilter. If the user asks for at most N rows, set limit=N (never inflate it to 100). For a requested complete checklist, follow both page.nextOffset and blockedPage.nextOffset with expectedSnapshotId until exhausted. For a summary or first N entries, use family/scope subtotals and the requested subset without reading unrelated blocked items. Source table completeness does not mean both response lists are complete. Supported families do not cover complete professional BoQ. inspect provides drawing profile, unit evidence and quantity coverage. query_evidence reads a selected table. measure reads grouped measurement candidates from takeoff_summary. Use query_evidence with the returned primitiveQuery to read source members; follow evidence pages and preserve quantity scope. Send selected source-backed quantities to agent.calculate_price for monetary calculations. No prices or monetary totals are accepted or generated by CAD.",
        enum: ["list_drawings", "inspect", "query_evidence", "measure", "boq_candidates"]
      },
      drawingId: { type: "string", description: "Select the CAD source by configured ID, native cad-drawing ID, drawing objectRef, or discovered relative path." },
      previewMode: { type: "string", enum: ["available_geometry"], description: "Display consumers only: inspect/list_drawings with previewFirst enabled may show verified available geometry as cad_partial_scene when source coverage is incomplete. The default requires complete display coverage. Partial scenes are display-only and never grant quantity eligibility. Conversation evidence calls omit this option." },
      drawingQuery: { type: "string", description: "Select the CAD source by its exact file name, relative path, or drawing objectRef. For a named DWG/DXF stored in the current project's uploaded files, use sourceScope=project_file and drawingQuery=the exact file name; no connector discovery is needed. Uploaded session names resolve within the owned session. Use this for source selection, not the fileName row filter." },
      fileId: { type: "string", description: "Exact DWG/DXF file ID. With sourceScope=session it must belong to the current session; with sourceScope=project_file it must belong to an authorized current-project resource. Alternatively select a project file by exact drawingQuery. Never invent an ID or substitute another source." },
      sourceScope: { type: "string", enum: ["session", "project", "project_file"], description: "Explicit source boundary: project_file reads authorized DWG/DXF files stored in the current project by exact drawingQuery or fileId; session reads only owned session uploads; project uses the configured Data Connection connector. A named file in project uploads normally requires project_file, not project. This never grants additional access." },
      quantitySource: {type:"string",enum:["spec_segments","spaces","quantity_primitives"],description:"Building quantity business tables only: select native specification paths, closed boundary areas or geometric path lengths. Preserves source units, role uncertainty and independent native paging."},
      sourceResourceId: { type: "string", description: "project_file only: optional exact current-project resource ID to disambiguate equal file names. Resource authorization is still required." },
      expectedSourceSha256: { type: "string", pattern: "^[a-f0-9]{64}$", description: "Optional project_file source pin copied from the selected file's SHA256. A source mismatch is rejected; never invent a hash." },
      table: {
        type: "string",
        description: "takeoff_summary contains native whole-drawing grouped measurement rows (layer, metricKind, itemCount, normalizedValue); use its returned groups for per-layer totals, checking window completeness. quantity_primitives contains individual geometric measurements and entities contains individual source records; bounded samples cannot establish whole-layer totals or zero for an unseen layer. quantity_coverage describes expansion completeness. drawings/inspect provides unit inference and conflicts. spec_segment_candidates and spec_segments contain review candidates, not approved specifications; zero rows does not establish absence of approved engineering specifications.",
        enum: ["building_quantity_rules", "building_quantity_objects", "drawings", "layers", "blocks", "layouts", "viewports", "entities", "native_entity_index", "proxy_entities", "modeler_geometry", "modeler_records", "modeler_wireframes", "modeler_brep_faces", "modeler_brep_meshes", "exchange_entities", "exchange_entity_references", "mesh_vertices", "mesh_facets", "texts", "dimensions", "inserts", "xrefs", "spaces", "title_blocks", "annotation_specs", "leader_associations", "walls", "spec_takeoff", "spec_networks", "spec_segment_candidates", "spec_segments", "raster_references", "raster_texts", "grid_axes", "material_regions", "text_grids", "dimension_audit", "openings", "opening_types", "radial_geometry_candidates", "scene_manifest", "scene_chunks", "semantic_profile", "spatial_evidence", "topology_evidence", "symbol_candidates", "quantity_coverage", "quantity_primitives", "takeoff_summary"]
      },
      layer: { type: "string" },
      entityType: { type: "string" },
      containerName: { type: "string" },
      containerType: { type: "string", description: "Exact native container kind, for example layout. Preserve it with containerName when drilling into a quantity summary." },
      layoutName: { type: "string" },
      layoutKind: { type: "string" },
      viewportNumber: { type: "string" },
      isOn: { type: "string" },
      isClipped: { type: "string" },
      handle: { type: "string" },
      entityIds: { type: "array", minItems: 1, maxItems: 200, uniqueItems: true,
        items: { type: "string", minLength: 43, maxLength: 43, pattern: "^cad-entity:[a-f0-9]{32}$" },
        description: "query_evidence with table=entities only: 1–200 unique exact native entityId values copied from this drawing, for example spec_segments.targetEntityId. Applies an exact native IN filter before paging, combined with other filters. Empty/invalid arrays and other tables are rejected; never pass arrays to handle or evidenceId. Keep the same IDs, source and fields when continuing with page.nextOffset and expectedSnapshotId. Unknown or foreign-drawing IDs do not select another drawing; missing rows do not establish zero installed quantity." },
      definitionName: { type: "string", description: "Exact source block name. To inspect one block's native reference quantity, query_evidence on takeoff_summary with entityType=INSERT, metricKind=count and definitionName; check quantityScope/containerName and evidenceTruncated. Do not enumerate an entire BoQ checklist to locate one named block." },
      quantityScope: { type: "string" },
      calculation: { type: "string", description: "Exact native calculation method from a summary or primitiveQuery; keeps separate measurement groups from being merged." },
      sourceUnitCode: { type: "string" },
      normalizedUnit: { type: "string" },
      quantityUnit: { type: "string", description: "boq_candidates only: filter the derived candidate business quantity before paging, for example m for pipe-length candidates or m² for duct lateral-area candidates. This is not the source specification unit." },
      minQuantity: { type: "number", minimum: 0, description: "boq_candidates only: lower bound on candidateQuantity, applied before paging. Requires quantityUnit. Not a row count; do not replace a quantity bound with limit." },
      maxQuantity: { type: "number", minimum: 0, description: "boq_candidates only: upper bound on candidateQuantity, applied before paging. Requires quantityUnit. For quantities 1–20 metres use minQuantity=1, maxQuantity=20, quantityUnit=m; continue paging for all matches." },
      minQuantityInclusive: { type: "boolean", description: "Lower bound includes equality by default; false means strictly greater than minQuantity." },
      maxQuantityInclusive: { type: "boolean", description: "Upper bound includes equality by default; false means strictly less than maxQuantity." },
      metricKind: { type: "string" },
      specKind: { type: "string", description: "For boq_candidates, filter candidate lines before paging, for example diameter_nominal or section_size. For query_evidence, filter the selected native table field." },
      annotationText: { type: "string", description: "Exact whole-text filter, not keyword search. For title keywords use textContains." },
      candidateSource: { type: "string", enum: ["all_supported", "spec_segments", "radial_geometry_candidates", "takeoff_summary", "electrical_parts_list", "electrical_schematic", "electrical_review", "electrical_connection_points"], description: `For terminal labels, pin designations and level text choose electrical_connection_points: one witnessed source symbol per row, with only its own source identity fields; this is not a physical terminal count or procurement BOM. For a general electrical/switchgear reading choose electrical_review: read a qualified source parts list if present, otherwise return source schematic/property/unit-text review with unresolved physical quantities; never fall back to ordinary geometric counts. For explicit electrical schematic interpretation choose electrical_schematic: witnessed device tags, terminals, cross-reference text, optional/kit notes and title blocks; reference appearances never establish physical quantity, and short labels do not establish full device identity. For switchgear/electrical BOM requests choose electrical_parts_list: source-authored EPLAN or qualified five-column text parts-list rows with field witnesses. AS REQ. quantities and placeholder article numbers remain unresolved, BOM REF is not a device tag, and procurement approval is never implied. This family is explicit-only and is NOT included in all_supported; it does not infer a BOM from contacts or geometry. For ordinary engineering quantities, omission defaults to all_supported; choose takeoff_summary for block inventory, spec_segments for native segment quantities, or radial_geometry_candidates for support/endpoint candidates. ${nativeSegmentMeasurementInstruction} Candidate quantities, unit inference and annotation associations remain subject to review. A first-N or summary request does not require enumerating every blocked entry. Block names remain unclassified; parent/nested scopes are non-additive, cross-family deduplication is not established, and empty families do not establish zero installation quantity.` },
      candidateLabel: { type: "string", maxLength: 160, description: "Optional proposed component label for boq_candidates with all_supported or radial_geometry_candidates, based on your drawing/visual evidence. Applies only to radial groups; the tool records it as caller-proposed, never as approved classification. Do not supply quantities; the tool derives group counts from source identities." },
      deliveryScope: { type: "string", enum: ["page", "all_rows"], description: "boq_candidates source BOM or terminal records only: page is the default. all_rows stores every matching source row and unresolved entry in one result for server delivery; the model receives a small status instead. Start both offsets at zero. Configured maxRows remains a hard per-call ceiling; limit/blockedLimit are page hints only. Unqualified sources never establish zero equipment." },
      annotationHandle: { type: "string", description: "Exact annotation-side handle filter for spatial_evidence or other tables exposing annotationHandle. Reverse-query a text annotation to find related geometry. The handle filter on spatial_evidence refers to the geometry subject instead. An empty indexed result does not prove there is no relationship in the drawing." },
      annotationEntityId: { type: "string", description: "Exact annotation-side entity ID filter for tables exposing annotationEntityId, including spatial_evidence. Copy the source ID from tool output; related geometry remains a candidate, not confirmed ownership." },
      textContains: { type: "string", description: "Literal case-insensitive substring search in text/annotation tables, applied before limiting rows. Use for floor titles such as 一层 or 消火栓系统图. No regex. An empty result does not prove drawing-wide absence." },
      targetEntityType: { type: "string" },
      fileName: { type: "string", description: "Exact row-level fileName filter for tables that expose this column, such as raster_texts. Does not select a drawing; use drawingId or drawingQuery for that." },
      evidenceId: { type: "string" },
      fieldNames: { type: "array", items: { type: "string", minLength: 1, maxLength: 128 }, maxItems: 32, uniqueItems: true, description: "query_evidence only: exact source columns to return. For text and position use handle, plainText, insertX, insertY, layer and containerName; request additional metadata only when needed. Omitted fields remain unread, not absent." },
      limit: { type: "number", minimum: 1, maximum: 200, description: "Maximum rows for list/query operations. For boq_candidates the runtime safely caps each candidate-line page at 20 so every returned line remains model-visible; continue with page.nextOffset for more rows." },
      analysisMode: {type:"string",enum:["native","auto"],description:"Inspect only: auto optionally adds source-bound visual review using an authorized available vision model; unavailable enhancement preserves native parsing."},
      analysisModelId:{type:"string",minLength:1,maxLength:200,description:"Inspect auto only: optional explicit registered vision model for this invocation. Normal model authorization still applies. Does not change the platform default; an unavailable selection is never silently replaced."},
      componentReview: {type:"boolean",description:"Explicit quantity/review task only: inspect with analysisMode=auto partitions complete source geometry into wall/component contexts, reviews up to four pending regions in independent model contexts, and persists source/actor/model-bound results for continuation. Repeat the same source request while componentReview.pendingRegions>0; completed region results are reused. All classes remain proposals and engineering quantities stay unconfirmed. Omit for ordinary drawing overview."},
      componentReviewRetryFailed:{type:"boolean",description:"Only an explicit new review/retry request may set true: retry previously failed or unknown regions at most three attempts per source/model plan. Completed regions are always reused; continuation requests must omit this flag to avoid automatic re-billing."},
      offset: { type: "integer", minimum: 0, maximum: 1000000000, description: "Start at 0 to request a version-bound CAD page. Continue with returned page.nextOffset and page.snapshotId, keeping the same drawing, table, filters and fields." },
      blockedOffset: { type: "integer", minimum: 0, maximum: 1000000000, description: "boq_candidates only: independently page unresolved blocked entries, starting at 0 (default). Continue with blockedPage.nextOffset and expectedSnapshotId=blockedPage.snapshotId. offset still controls lines; to avoid repeating an exhausted list, retain its totalRows as its offset." },
      blockedLimit: { type: "integer", minimum: 1, maximum: 200, description: "boq_candidates only: maximum unresolved entries per response. Defaults to limit (20 if omitted); blockedPage.nextOffset identifies the next unread entry. Does not limit the native source rows used for aggregation." },
      expectedSnapshotId: { type: "string", description: "Copy the previous CAD page.snapshotId or blockedPage.snapshotId for continuation. Changed source, parser or query requires restarting both offsets at 0." },
      projectId: { type: "string" },
      resourceId: { type: "string" },
      resourceType: { type: "string" },
      projectBinding: { type: "object" }
    }
  },
  outputHint: "Governed CAD evidence with source bindings, quantities, units, member queries, completeness and review boundaries. No monetary calculations. Use agent.calculate_price for prices and amounts; do not combine unverified or overlapping scopes."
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

export const PLATFORM_AGENT_SEARCH_PLACES_TOOL: RegisteredToolDescriptor = {
  name: "agent.search_places",
  description: "Find place/address coordinates with Foundry's configured geocoder. Include the city/country in query. Return and compare candidates; a location match does not prove a route, duration, step-free access or opening hours.",
  permission: "read",
  category: "data",
  toolboxId: PLATFORM_AGENT_STUDIO_TOOLBOX.id,
  inputSchema: {type:"object",additionalProperties:false,required:["query"],properties:{query:{type:"string",minLength:1,maxLength:200}}},
  outputHint: "Up to six named address candidates with longitude, latitude, provider and lookup time. Empty results mean no verified match."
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
      sheetName: { type: "string", description: "For xlsx cell evidence, exact sheet name; use with cellRange." },
      cellRange: { type: "string", description: "Optional xlsx A1 range, e.g. A27:J29. Returns original cell addresses and values, at most 400 cells; split larger requests." },
      headerRange: { type: "string", description: "Optional source header range, e.g. A2:J2, returned separately with original addresses and blank headers preserved." },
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
  PLATFORM_AGENT_SEARCH_PLACES_TOOL,
  PLATFORM_AGENT_CAD_TOOL,
  PLATFORM_AGENT_CALCULATE_PRICE_TOOL,
  PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
  PLATFORM_AGENT_INSPECT_EXCEL_TOOL,
  PLATFORM_AGENT_INSPECT_PDF_TOOL,
  PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL,
  PLATFORM_AGENT_PLAN_READONLY_TASK_TOOL,
  PLATFORM_AGENT_GEOREFERENCE_DRAWING_TOOL,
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
