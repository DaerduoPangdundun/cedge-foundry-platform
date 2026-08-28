import { describe, expect, it } from "vitest";
import { createI18n } from "../i18n";
import type { ActionType, LinkType, LocalObjectType, LogicFunctionDefinition, LogicRegistryResponse, OntologyRegistryResponse, OntologySourceMapping, Selection } from "../shared/types";
import {
  projectIdForSearchResult,
  projectScopedDesignJsonPath,
  routeProjectIdShouldYieldToCurrentProject,
  unresolvedRouteProjectShouldRemainExplicit,
  ontologyActionDetailTabForRoute,
  ontologyActionTypeRoutePath,
  ontologyAuxiliaryResourceRoutePath,
  ontologyFunctionDetailTabForRoute,
  ontologyFunctionRoutePath,
  ontologyLinkTypeRoutePath,
  ontologyManagerViewForRoute,
  ontologyManagerViewRoutePath,
  ontologyCreateSelectionMatchesRoute,
  ontologyObjectDetailTabForRoute,
  ontologyObjectTypeRoutePath,
  ontologyResourceCategoryRoutePath,
  ontologyReviewRoutePath,
  ontologyReviewRouteTarget,
  ontologyRoutePathWithoutResourceSelection,
  ontologyRoutePathWithoutReview,
  ontologySourceMappingRoutePath,
  sectionForSearchResult,
  selectionForOntologyViewChange,
  selectionForOntologyRoute,
  selectionForSearchResult,
  selectionProjectResourceScope,
  workflowLineageCodeRepositoryFocusIdForSelection,
  workflowLineageFocusIdForSelection,
  type SearchResult,
  upsertLogicFunctionInRegistry
} from "./AppModel";
import {
  deletionPolicyFromImpact,
  draftMatchesProject,
  foundryConfigDraftTransitionRequest,
  ontologyObjectDraftBinding,
  replaceDraftObjectsForProject
} from "./OntologyWorkspaceModel";

describe("AppModel", () => {
  it("resolves a Workflow Lineage focus only from an active code repository selection", () => {
    expect(workflowLineageCodeRepositoryFocusIdForSelection({
      type: "foundryCodeRepository",
      id: "repo-1",
      payload: { repo: { repoId: "repo-1" } }
    })).toBe("repo-1");
    expect(workflowLineageCodeRepositoryFocusIdForSelection({
      type: "foundryCodeCheck",
      id: "check-1",
      payload: { repoId: "repo-1" }
    })).toBeNull();
  });
  it("preserves an ontology create request while its catalog route remains active", () => {
    expect(ontologyCreateSelectionMatchesRoute({
      type: "ontologyCreateRequest",
      id: "interface",
      payload: { kind: "interface", category: "interfaces" }
    }, {
      type: "ontologyResourceCategory",
      id: "interfaces",
      payload: { category: "interfaces" }
    })).toBe(true);
  });

  it("does not preserve a create request after navigating to another catalog", () => {
    expect(ontologyCreateSelectionMatchesRoute({
      type: "ontologyCreateRequest",
      id: "interface",
      payload: { kind: "interface", category: "interfaces" }
    }, {
      type: "ontologyResourceCategory",
      id: "valueTypes",
      payload: { category: "valueTypes" }
    })).toBe(false);
  });

  it("does not treat a selected ontology resource as a create request", () => {
    expect(ontologyCreateSelectionMatchesRoute({
      type: "ontologyInterface",
      id: "resource",
      payload: {}
    }, {
      type: "ontologyResourceCategory",
      id: "interfaces",
      payload: { category: "interfaces" }
    })).toBe(false);
  });

  it("pins governed draft transitions to the version visible to the reviewer", () => {
    expect(foundryConfigDraftTransitionRequest({
      status: "validated",
      updatedAt: "2026-07-31T02:00:00.000Z",
      revision: 7
    }, ["Submitted from Ontology Manager"])).toEqual({
      notes: ["Submitted from Ontology Manager"],
      expectedStatus: "validated",
      expectedUpdatedAt: "2026-07-31T02:00:00.000Z",
      expectedRevision: 7
    });

    expect(foundryConfigDraftTransitionRequest({
      status: "draft",
      updatedAt: "2026-07-31T02:00:00.000Z"
    }, [])).toEqual({
      notes: [],
      expectedStatus: "draft",
      expectedUpdatedAt: "2026-07-31T02:00:00.000Z"
    });
  });

  it("upserts a published agent function into the global Logic registry", () => {
    const existing = logicFunction("platform.runtime.summary", "Runtime summary logic", "2026-06-08T00:00:00.000Z");
    const published = logicFunction("agent-function:microport:microportAgent", "Microport function", "2026-06-09T00:00:00.000Z");
    const registry = upsertLogicFunctionInRegistry(logicRegistry([existing]), published, "2026-06-09T00:00:01.000Z");

    expect(registry.generatedAt).toBe("2026-06-09T00:00:01.000Z");
    expect(registry.functions.map((definition) => definition.id)).toEqual([
      "agent-function:microport:microportAgent",
      "platform.runtime.summary"
    ]);
  });

  it("replaces stale copies of the same published function", () => {
    const stale = logicFunction("agent-function:microport:microportAgent", "Old title", "2026-06-08T00:00:00.000Z");
    const current = logicFunction("agent-function:microport:microportAgent", "New title", "2026-06-09T00:00:00.000Z");
    const registry = upsertLogicFunctionInRegistry(logicRegistry([stale]), current);

    expect(registry.functions).toHaveLength(1);
    expect(registry.functions[0]?.title).toEqual({ default: "New title" });
  });

  it("clears ontology resource selections when returning to the ontology landing views", () => {
    const functionSelection: Selection = {
      type: "function",
      id: "logic.findBestHauntedHouseForMonster",
      payload: logicFunction("logic.findBestHauntedHouseForMonster", "Find Best Haunted House for Monster", "2026-06-21T00:00:00.000Z")
    };
    const externalSelection: Selection = { type: "businessCapability", id: "governance", payload: {} };

    expect(selectionForOntologyViewChange("discover", functionSelection)).toBeNull();
    expect(selectionForOntologyViewChange("history", functionSelection)).toBeNull();
    expect(selectionForOntologyViewChange("resources", functionSelection)).toBe(functionSelection);
    expect(selectionForOntologyViewChange("discover", externalSelection)).toBe(externalSelection);
  });

  it("builds canonical, opaque ontology resource paths", () => {
    expect(ontologyObjectTypeRoutePath(
      "/foundry/?section=datasetPreview&sqlTable=stale",
      "Windchill Part",
      "project-demo",
      "properties"
    )).toBe("/workspace/ontology/projects/project-demo/object-types/Windchill%20Part/properties");
    expect(ontologyActionTypeRoutePath(
      "/workspace/ontology/projects/project-demo/object-types/PortCall",
      "port-call-readiness",
      undefined,
      "rules"
    )).toBe("/workspace/ontology/projects/project-demo/action-types/port-call-readiness/rules");
    expect(ontologyFunctionRoutePath(
      "/workspace/ontology/projects/project-demo",
      "ri.cedgeco.main.logic-function.4a41",
      undefined,
      "observability"
    )).toBe("/workspace/ontology/projects/project-demo/functions/ri.cedgeco.main.logic-function.4a41/observability");
    expect(ontologyLinkTypeRoutePath(
      "/workspace/ontology/projects/project-demo/object-types/PortCall",
      "port-call-vessel",
      "PortCall"
    )).toBe("/workspace/ontology/projects/project-demo/link-types/port-call-vessel?fromObjectType=PortCall");
  });

  it("restores detail tabs only from canonical path segments", () => {
    expect(ontologyObjectDetailTabForRoute(
      "/workspace/ontology/projects/project-demo/object-types/WindchillPart/properties"
    )).toBe("properties");
    expect(ontologyActionDetailTabForRoute(
      "/workspace/ontology/projects/project-demo/action-types/port-call-readiness/rules"
    )).toBe("rules");
    expect(ontologyFunctionDetailTabForRoute(
      "/workspace/ontology/projects/project-demo/functions/ri.cedgeco.main.logic-function.4a41/performance"
    )).toBe("performance");
    expect(ontologyObjectDetailTabForRoute(
      "/foundry/?section=ontology&objectTypeId=WindchillPart&objectTypeTab=properties"
    )).toBe("overview");
  });

  it("encodes and restores auxiliary ontology resource permalinks", () => {
    const ontologyInterface = {
      id: "interface-vessel-trackable",
      label: { default: "Vessel trackable" },
      projectBinding: { projectId: "project-singapore" }
    };
    const registry = {
      objectTypes: [],
      links: [],
      dataSources: [],
      queryPatterns: [],
      interfaces: [ontologyInterface]
    } as unknown as OntologyRegistryResponse;

    expect(ontologyAuxiliaryResourceRoutePath(
      "/workspace/ontology/projects/project-singapore/object-types/PortCall/properties",
      "ontologyInterface",
      ontologyInterface.id,
      "project-singapore"
    )).toBe("/workspace/ontology/projects/project-singapore/interfaces/interface-vessel-trackable");
    expect(selectionForOntologyRoute(
      [],
      [],
      [],
      "/workspace/ontology/projects/project-singapore/interfaces/interface-vessel-trackable",
      [],
      registry
    )).toEqual({
      type: "ontologyInterface",
      id: ontologyInterface.id,
      payload: ontologyInterface
    });
    expect(ontologyRoutePathWithoutResourceSelection(
      "/workspace/ontology/projects/project-singapore/interfaces/interface-vessel-trackable"
    )).toBe("/workspace/ontology/projects/project-singapore");
  });

  it("encodes and restores ontology category and source mapping routes", () => {
    const sourceMapping: OntologySourceMapping = {
      id: "mapping-vessel-position",
      label: { default: "Vessel position mapping" },
      description: { default: "Maps AIS observations to vessel positions" },
      sourceId: "source-ais",
      artifactId: "dataset-ais-observations",
      entityId: "ais_observations",
      dataSourceId: "source-ais",
      fieldFingerprint: "fixture-fingerprint",
      status: "active",
      targetObjectTypeId: "VesselPositionObservation",
      fields: [],
      evidence: []
    };
    expect(ontologyResourceCategoryRoutePath(
      "/workspace/ontology/projects/project-singapore/object-types/PortCall",
      "interfaces",
      "project-singapore"
    )).toBe("/workspace/ontology/projects/project-singapore/categories/interfaces");
    expect(selectionForOntologyRoute(
      [],
      [],
      [],
      "/workspace/ontology/projects/project-singapore/categories/interfaces"
    )).toEqual({
      type: "ontologyResourceCategory",
      id: "interfaces",
      payload: { category: "interfaces" }
    });

    expect(ontologySourceMappingRoutePath(
      "/workspace/ontology/projects/project-singapore/categories/interfaces",
      sourceMapping.id,
      "project-singapore"
    )).toBe("/workspace/ontology/projects/project-singapore/source-mappings/mapping-vessel-position");
    expect(selectionForOntologyRoute(
      [],
      [],
      [],
      "/workspace/ontology/projects/project-singapore/source-mappings/mapping-vessel-position",
      [],
      null,
      [sourceMapping]
    )).toEqual({
      type: "sourceMapping",
      id: sourceMapping.id,
      payload: sourceMapping
    });
  });

  it("encodes and restores ontology governance workspace routes", () => {
    expect(ontologyManagerViewRoutePath(
      "/workspace/ontology/projects/project-singapore/object-types/PortCall/properties",
      "cleanupFlags",
      "project-singapore"
    )).toBe("/workspace/ontology/projects/project-singapore/views/cleanupFlags");
    expect(ontologyManagerViewForRoute(
      "/workspace/ontology/projects/project-singapore/views/configuration"
    )).toBe("configuration");
    expect(ontologyManagerViewForRoute(
      "/workspace/ontology/projects/project-singapore/views/unsupported"
    )).toBe("discover");
    expect(ontologyManagerViewForRoute(
      "/workspace/ontology/projects/project-singapore/functions/ri.cedgeco.main.logic-function.demo"
    )).toBe("resources");
  });

  it("encodes and restores a focused ontology review without losing its underlying route", () => {
    const reviewPath = ontologyReviewRoutePath(
      "/workspace/ontology/projects/project-singapore/object-types/PortCall/properties",
      "draft-port-call-update"
    );
    expect(reviewPath).toBe("/workspace/ontology/projects/project-singapore/object-types/PortCall/properties?review=draft-port-call-update");
    expect(ontologyReviewRouteTarget(reviewPath)).toEqual({
      open: true,
      draftId: "draft-port-call-update"
    });
    expect(ontologyReviewRouteTarget(
      ontologyReviewRoutePath("/workspace/ontology/projects/project-singapore", null)
    )).toEqual({ open: true });
    expect(ontologyRoutePathWithoutReview(reviewPath)).toBe("/workspace/ontology/projects/project-singapore/object-types/PortCall/properties");
  });

  it("restores ontology object selections from an object detail route", () => {
    const part = localObjectDraft("WindchillPart", "project-one");

    expect(selectionForOntologyRoute([part], [], [], "/workspace/ontology/projects/project-one/object-types/WindchillPart")).toEqual({
      type: "objectType",
      id: "WindchillPart",
      payload: part
    });
    expect(selectionForOntologyRoute([part], [], [], "/workspace/ontology/projects/project-one/object-types/Missing")).toBeNull();
    expect(selectionForOntologyRoute([part], [], [], "/foundry/?section=ontology&objectTypeId=WindchillPart")).toBeNull();
  });

  it("restores ontology action selections and gives the explicit action route precedence", () => {
    const action = actionType("port-call-readiness", "Port call readiness");

    expect(selectionForOntologyRoute(
      [localObjectDraft("PortCall", "project-one")],
      [action],
      [],
      "/workspace/ontology/projects/project-one/action-types/port-call-readiness"
    )).toEqual({ type: "actionType", id: action.id, payload: action });
    expect(selectionForOntologyRoute([], [action], [], "/workspace/ontology/projects/project-one/action-types/Missing")).toBeNull();
  });

  it("restores ontology function selections from a function permalink", () => {
    const definition = logicFunction(
      "logic.findBestHauntedHouseForMonster",
      "Find Best Haunted House for Monster",
      "2026-06-21T00:00:00.000Z"
    );

    expect(selectionForOntologyRoute(
      [],
      [],
      [],
      "/workspace/ontology/projects/project-one/functions/logic.findBestHauntedHouseForMonster",
      [definition]
    )).toEqual({ type: "function", id: definition.id, payload: definition });
    expect(selectionForOntologyRoute(
      [],
      [],
      [],
      "/workspace/ontology/projects/project-one/functions/missing",
      [definition]
    )).toBeNull();
  });

  it("encodes and restores a link detail route with its object return context", () => {
    const link: LinkType = {
      id: "port-call-vessel",
      label: "Port call vessel",
      name: "Port call vessel",
      description: "Links a port call to its vessel",
      from: "PortCall",
      to: "Vessel",
      cardinality: "many_to_one",
      dataSources: [],
      resolverTools: [],
      implemented: true
    };

    expect(ontologyLinkTypeRoutePath(
      "/workspace/ontology/projects/project-demo/object-types/PortCall",
      link.id,
      "PortCall"
    )).toBe("/workspace/ontology/projects/project-demo/link-types/port-call-vessel?fromObjectType=PortCall");
    expect(selectionForOntologyRoute(
      [],
      [],
      [link],
      `/workspace/ontology/projects/project-demo/link-types/${link.id}`
    )).toEqual({ type: "link", id: link.id, payload: link });
  });

  it("builds the AI design JSON path only for an explicit project", () => {
    expect(projectScopedDesignJsonPath("project-one")).toBe("/api/ai/design?projectId=project-one");
    expect(projectScopedDesignJsonPath("  project-two  ")).toBe("/api/ai/design?projectId=project-two");
    expect(projectScopedDesignJsonPath(null)).toBeNull();
    expect(projectScopedDesignJsonPath("")).toBeNull();
  });

  it("preserves an unresolved project when the deep link names it explicitly", () => {
    expect(unresolvedRouteProjectShouldRemainExplicit(
      "project-singapore",
      "/workspace/ontology/projects/project-singapore/link-types/movement-vessel"
    )).toBe(true);
    expect(unresolvedRouteProjectShouldRemainExplicit(
      "project-singapore",
      "/foundry/?section=ontology&projectId=project-singapore&linkTypeId=movement-vessel"
    )).toBe(false);
    expect(unresolvedRouteProjectShouldRemainExplicit(
      "project-other",
      "/workspace/ontology/projects/project-singapore"
    )).toBe(false);
  });

  it("routes project resource search results through the files project context", () => {
    const resource = {
      id: "resource-cad-001",
      name: "CAD assembly",
      projectId: "official-demo-project",
      resourceType: "file"
    };
    const result = searchResult("project_resource", "resource-cad-001", {
      section: "agentStudio",
      projectId: "project-from-result",
      resource
    });

    expect(sectionForSearchResult(result)).toBe("agentStudio");
    expect(selectionForSearchResult(result)).toEqual({
      type: "projectResource",
      id: "resource-cad-001",
      payload: resource
    });
    expect(projectIdForSearchResult(result)).toBe("project-from-result");
  });

  it("falls back from project resource search metadata to the nested resource project", () => {
    const result = searchResult("project_resource", "resource-policy-001", {
      resource: {
        id: "resource-policy-001",
        projectId: "official-demo-project"
      }
    });

    expect(sectionForSearchResult(result)).toBe("files");
    expect(projectIdForSearchResult(result)).toBe("official-demo-project");
  });

  it("does not revive removed Control Panel search targets", () => {
    const result = searchResult("project_resource", "resource-control-panel", {
      section: "aipControl"
    });

    expect(sectionForSearchResult(result)).toBe("files");
  });

  it("maps platform search result kinds into sections and selections", () => {
    const dataConnection = searchResult("data_connection_source", "source:erp", { connectorId: "erp" });
    const ontologyObject = searchResult("ontology_object_type", "Part", { apiName: "Part" });
    const toolbox = searchResult("toolbox", "toolbox:analysis", { tools: [] });

    expect(sectionForSearchResult(dataConnection)).toBe("dataConnection");
    expect(selectionForSearchResult(dataConnection)).toEqual({
      type: "dataConnectionSource",
      id: "source:erp",
      payload: { connectorId: "erp" }
    });
    expect(sectionForSearchResult(ontologyObject)).toBe("ontology");
    expect(selectionForSearchResult(ontologyObject)).toEqual({
      type: "objectType",
      id: "Part",
      payload: { apiName: "Part" }
    });
    expect(sectionForSearchResult(toolbox)).toBe("agentStudio");
    expect(selectionForSearchResult(toolbox)).toEqual({
      type: "toolbox",
      id: "toolbox:analysis",
      payload: { tools: [] }
    });
    expect(selectionForSearchResult(searchResult("unknown", "unknown-1", {}))).toBeNull();
  });

  it("derives platform application project/resource scope from selection payloads", () => {
    const directSelection: Selection = {
      type: "platformApplication",
      id: "app-direct",
      payload: {
        projectId: "project-direct",
        resourceId: "runtime-workshop:app-direct",
        resourceType: "runtime-workshop"
      }
    };
    const nestedSelection: Selection = {
      type: "platformApplication",
      id: "app-nested",
      payload: {
        projectBinding: {
          projectId: "project-nested",
          resourceId: "runtime-agent:agent-1",
          resourceType: "runtime-agent"
        }
      }
    };

    expect(selectionProjectResourceScope(directSelection)).toEqual({
      projectId: "project-direct",
      resourceId: "runtime-workshop:app-direct",
      resourceType: "runtime-workshop"
    });
    expect(selectionProjectResourceScope(nestedSelection)).toEqual({
      projectId: "project-nested",
      resourceId: "runtime-agent:agent-1",
      resourceType: "runtime-agent"
    });
    expect(selectionProjectResourceScope({ type: "platformApplication", id: "global-app", payload: {} })).toEqual({
      projectId: undefined,
      resourceId: undefined,
      resourceType: undefined
    });
  });

  it("keeps local ontology draft fallbacks scoped to an explicit project", () => {
    const projectOneDraft = localObjectDraft("project-one-object", "project-one");
    const projectTwoDraft = localObjectDraft("project-two-object", "project-two");
    const unscopedDraft = localObjectDraft("unscoped-object");

    expect(draftMatchesProject(projectOneDraft, "project-one")).toBe(true);
    expect(draftMatchesProject(projectTwoDraft, "project-one")).toBe(false);
    expect(draftMatchesProject(unscopedDraft, "project-one")).toBe(false);
    expect(draftMatchesProject(projectOneDraft, undefined)).toBe(false);
    expect(replaceDraftObjectsForProject([projectOneDraft], undefined, [projectTwoDraft])).toEqual([projectOneDraft]);
    expect(replaceDraftObjectsForProject([projectOneDraft, unscopedDraft], "project-two", [projectTwoDraft])).toEqual([
      projectTwoDraft,
      projectOneDraft
    ]);
  });

  it("keeps ontology object drafts project-scoped even when created from a dataset resource", () => {
    expect(ontologyObjectDraftBinding({
      projectId: "project-demo",
      resourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
      resourceType: "dataset",
      resourceName: "Windchill Parts",
      source: "datasetPreview"
    })).toEqual({ projectId: "project-demo" });

    expect(ontologyObjectDraftBinding(undefined, "fallback-project")).toEqual({ projectId: "fallback-project" });
  });

  it("lets the current project override stale project ids from old routes", () => {
    expect(routeProjectIdShouldYieldToCurrentProject("old-project", "current-project")).toBe(true);
    expect(routeProjectIdShouldYieldToCurrentProject("old-project", null, "current-project")).toBe(true);
    expect(routeProjectIdShouldYieldToCurrentProject(
      "deep-link-project",
      "current-project",
      null,
      true
    )).toBe(false);
    expect(routeProjectIdShouldYieldToCurrentProject("current-project", "current-project")).toBe(false);
    expect(routeProjectIdShouldYieldToCurrentProject("old-project", null, null)).toBe(false);
  });

  it("localizes deletion policy copy through the supplied i18n catalog", () => {
    const policy = deletionPolicyFromImpact({
      objectTypeId: "Part",
      objectTypeLabel: "部品",
      objectCount: 2,
      objectCountStatus: "ready",
      dataSources: ["source.parts"],
      links: [{ id: "part-line" }],
      queryPatterns: [{ id: "part-readiness" }],
      actions: [{ id: "delete-part", label: "部品削除" }]
    }, createI18n("ja-JP"));

    expect(policy.blockingDependencies).toEqual([
      expect.objectContaining({
        label: "部品削除",
        reason: "部品削除は部品を参照しています。",
        action: "この削除を公開するには、操作種別の削除または対象の変更が必要です。"
      })
    ]);
    expect(policy.transitionTasks).toEqual([
      expect.objectContaining({ label: "対象レコード：2 件", reason: "部品には対象レコードが 2 件あります。" }),
      expect.objectContaining({ label: "裏付けデータ元：1 件", reason: "部品はデータ元 1 件に裏付けられています。" }),
      expect.objectContaining({ label: "関係種別：1 件", reason: "部品を削除すると関係種別 1 件も削除されます。" }),
      expect.objectContaining({ label: "照会型：1 件", reason: "部品を削除すると照会型 1 件も削除されます。" })
    ]);
  });

  it("resolves Pipeline Builder lineage focus from its declared ontology output", () => {
    expect(workflowLineageFocusIdForSelection({
      type: "pipelineOutput",
      id: "pipeline-output-1",
      payload: {
        target: "port-call-output",
        syncs: [],
        ontologyOutput: { objectTypeId: "PortCall" }
      }
    })).toBe("PortCall");
    expect(workflowLineageFocusIdForSelection({
      type: "objectType",
      id: "Vessel",
      payload: { objectTypeId: "Vessel" }
    })).toBe("Vessel");
    expect(workflowLineageFocusIdForSelection({
      type: "pipelineOutput",
      id: "dataset-only",
      payload: { target: "dataset-only", syncs: [] }
    })).toBeNull();
  });
});

function localObjectDraft(id: string, projectId?: string): LocalObjectType {
  return {
    id,
    name: id,
    label: id,
    description: id,
    category: "custom",
    primaryKey: "id",
    displayField: "id",
    dataSources: [],
    lifecycleStates: ["draft"],
    keyProperties: ["id"],
    properties: [{ id: "id", label: "ID", type: "string", required: true }],
    derivedSignals: [],
    tools: [],
    mappedTools: [],
    ...(projectId ? { projectBinding: { projectId } } : {}),
    localDraft: true,
    editedAt: "2026-07-03T00:00:00.000Z"
  };
}

function actionType(id: string, name: string): ActionType {
  return {
    id,
    name,
    title: name,
    description: name,
    version: "1.0.0",
    operation: "update",
    executionMode: "proposal_only" as const,
    objectTypes: ["PortCall"],
    approvalRequired: true,
    realWriteEnvironmentFlag: "PORT_CALL_READINESS_WRITES_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    ontology: {
      primaryObjectType: "PortCall",
      affectedObjectTypes: ["PortCall"],
      effectObjectTypes: ["PortCall"]
    },
    authorization: { allowedRoles: [], approvalRoles: [] },
    riskLevel: "medium" as const,
    requiredToolboxes: [],
    guardrails: []
  };
}

function logicRegistry(functions: LogicFunctionDefinition[]): LogicRegistryResponse {
  return {
    ok: true,
    generatedAt: "2026-06-08T00:00:00.000Z",
    version: "test-registry",
    functions,
    evalSuites: [],
    gaps: [],
    nextActions: []
  };
}

function searchResult(kind: string, id: string, raw: unknown): SearchResult {
  return {
    context: "",
    text: id,
    id,
    kind,
    raw,
    title: id,
    subtitle: "",
    description: "",
    score: 1
  } as unknown as SearchResult;
}

function logicFunction(id: string, title: string, updatedAt: string): LogicFunctionDefinition {
  return {
    id,
    title: { default: title },
    description: { default: title },
    version: "1.0.0",
    status: "beta",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: [],
      readPolicy: "current_user"
    },
    publication: {
      ontologySpaceId: "ontology-main",
      objectTypeIds: [],
      surfaces: ["api"]
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt
  };
}
