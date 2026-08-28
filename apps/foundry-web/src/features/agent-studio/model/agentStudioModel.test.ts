import { describe, expect, it } from "vitest";
import {
  agentToolBindingsFromState,
  agentLibraryQuery,
  defaultQueryConnectionRecordsToolConfig,
  normalizeAgentPublishSettings,
  persistedAgentStateFromRecord,
  queryConnectionRecordsConfigFromBindings,
  queryObjectsDataBindingFromObjectType,
  queryObjectsConfigFromBindings,
  QUERY_CONNECTION_RECORDS_TOOL_NAME,
  QUERY_OBJECTS_TOOL_NAME
} from "./agentStudioModel";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { QueryObjectsToolConfig } from "./types";

describe("Agent Studio project library query", () => {
  it("never includes a resource id and carries a stable cursor pair", () => {
    const query = new URLSearchParams(agentLibraryQuery("project-one", 25, {
      updatedAt: "2026-08-10T00:00:00.000Z",
      agentId: "agent-025"
    }));

    expect(query.get("projectId")).toBe("project-one");
    expect(query.get("resourceType")).toBe("runtime-agent");
    expect(query.get("limit")).toBe("25");
    expect(query.get("resourceId")).toBeNull();
    expect(query.get("cursorUpdatedAt")).toBe("2026-08-10T00:00:00.000Z");
    expect(query.get("cursorAgentId")).toBe("agent-025");
  });
});

describe("Agent Studio tool binding model", () => {
  it("uses the governed Ontology dataset instead of the runtime application resource", () => {
    expect(queryObjectsDataBindingFromObjectType({
      dataSources: ["dataset:project-randomized:ontology-output"],
      objectProjectId: "project-randomized",
      objectResourceId: "runtime-application-randomized",
      objectResourceType: "runtime-agent"
    }, "project-randomized")).toEqual({
      projectId: "project-randomized",
      resourceId: "ontology-output",
      resourceType: "dataset"
    });
  });

  it("does not treat a runtime application resource as an object data source", () => {
    expect(queryObjectsDataBindingFromObjectType({
      dataSources: [],
      objectProjectId: "project-randomized",
      objectResourceId: "runtime-application-randomized",
      objectResourceType: "runtime-agent"
    }, "project-randomized")).toBeNull();
  });

  it("loads dynamic query object allowlists from persisted tool bindings", () => {
    const config = queryObjectsConfigFromBindings([{
      toolName: QUERY_OBJECTS_TOOL_NAME,
      mode: "sql",
      config: {
        allowedObjectTypeIds: ["Order", "Invoice"],
        maxRows: 25,
        objectResourceId: "dataset-orders"
      }
    }]);

    expect(config.selectionMode).toBe("dynamic");
    expect(config.objectTypeIds).toEqual([]);
    expect(config.allowedObjectTypeIds).toEqual(["Order", "Invoice"]);
    expect(config.maxRows).toBe(25);
    expect(config.objectResourceId).toBe("dataset-orders");
  });

  it("persists dynamic query object allowlists without fixed object type bindings", () => {
    const bindings = agentToolBindingsFromState(
      [QUERY_OBJECTS_TOOL_NAME],
      queryConfig({
        selectionMode: "dynamic",
        objectTypeIds: ["Order"],
        allowedObjectTypeIds: ["Invoice", "Customer"]
      }),
      defaultQueryConnectionRecordsToolConfig(),
      emptyCallFunctionConfig(),
      emptyApplyActionConfig(),
      emptyUpdateVariableConfig(),
      { activeCommandId: "", commands: [] },
      []
    );

    expect(bindings).toHaveLength(1);
    expect(bindings[0]?.config).toMatchObject({
      allowedObjectTypeIds: ["Invoice", "Customer"],
      maxRows: 100
    });
    expect(bindings[0]?.config).not.toHaveProperty("objectTypeIds");
  });

  it("persists fixed query object bindings without dynamic allowlists", () => {
    const bindings = agentToolBindingsFromState(
      [QUERY_OBJECTS_TOOL_NAME],
      queryConfig({
        selectionMode: "fixed",
        objectTypeIds: ["Order"],
        allowedObjectTypeIds: ["Invoice"]
      }),
      defaultQueryConnectionRecordsToolConfig(),
      emptyCallFunctionConfig(),
      emptyApplyActionConfig(),
      emptyUpdateVariableConfig(),
      { activeCommandId: "", commands: [] },
      []
    );

    expect(bindings[0]?.config).toMatchObject({
      objectTypeIds: ["Order"],
      maxRows: 100
    });
    expect(bindings[0]?.config).not.toHaveProperty("allowedObjectTypeIds");
  });

  it("round-trips a mailbox connector binding without losing its governed mirror", () => {
    const existingBinding = {
      toolName: QUERY_CONNECTION_RECORDS_TOOL_NAME,
      description: "Read recent parent communications",
      config: {
        capability: "mail.read",
        connectionScope: "current_project",
        sourceId: "source-personal-gmail",
        sourceName: "Personal Gmail communications",
        targetDatasetId: "gmail-message-mirror",
        datasetResourceId: "dataset-gmail-message-mirror",
        datasetResourceType: "dataset",
        maxRows: 15,
        freshnessSeconds: 900,
        previewFields: ["from", "subject", "snippet", "receivedAt"],
        timestampFields: ["receivedAt", "internalDate"]
      }
    };
    const mailboxConfig = queryConnectionRecordsConfigFromBindings([existingBinding]);

    const bindings = agentToolBindingsFromState(
      [QUERY_CONNECTION_RECORDS_TOOL_NAME],
      queryConfig(),
      mailboxConfig,
      emptyCallFunctionConfig(),
      emptyApplyActionConfig(),
      emptyUpdateVariableConfig(),
      { activeCommandId: "", commands: [] },
      []
    );

    expect(bindings).toEqual([existingBinding]);
  });

  it("preserves governed configuration and evidence phase for catalog tools without a dedicated editor", () => {
    const existingBinding = {
      toolName: "agent.cad",
      phase: "evidence" as const,
      required: true,
      config: {
        allowDiscoveredDrawings: true,
        maxDiscoveryRows: 200
      }
    };

    const bindings = agentToolBindingsFromState(
      ["agent.cad"],
      queryConfig(),
      defaultQueryConnectionRecordsToolConfig(),
      emptyCallFunctionConfig(),
      emptyApplyActionConfig(),
      emptyUpdateVariableConfig(),
      { activeCommandId: "", commands: [] },
      [],
      "evidence_first",
      [existingBinding]
    );

    expect(bindings).toEqual([existingBinding]);
  });

  it("uses the editor-normalized state as the autosave baseline", () => {
    const state = persistedAgentStateFromRecord({
      agentId: "agent-windchill",
      name: "Windchill Agent",
      description: "",
      agentType: "standard",
      status: "draft",
      projectId: "project-windchill",
      resourceId: "agent-windchill",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-windchill",
        resourceId: "agent-windchill",
        resourceType: "runtime-agent"
      },
      locationPath: "/agents/agent-windchill",
      createdAt: "2026-07-22T00:00:00.000Z",
      updatedAt: "2026-07-22T00:00:00.000Z",
      createdBy: "test-user",
      updatedBy: "test-user",
      version: 1,
      model: "deepseek-v4-flash",
      temperature: 0,
      instructions: "Query parts.",
      toolNames: ["agent.list_project_resources", QUERY_OBJECTS_TOOL_NAME, "agent.call_function"],
      toolBindings: [
        { toolName: "agent.list_project_resources" },
        { toolName: QUERY_OBJECTS_TOOL_NAME, mode: "sql", config: { objectTypeIds: ["WindchillPart"], maxRows: 100 } },
        { toolName: "agent.call_function", config: {} }
      ],
      objectSetIds: ["stale-object-set-id"],
      variables: [],
      governance: {
        citationsRequired: true,
        approvalRequiredForWrites: true,
        feedbackEnabled: true
      },
      publishSettings: { function: { enabled: false } }
    } satisfies PlatformAgentDraftRecord);

    expect(state.toolNames).toEqual([
      "agent.call_function",
      QUERY_OBJECTS_TOOL_NAME,
      "agent.list_project_resources"
    ]);
    expect(state.toolBindings.map((binding) => binding.toolName)).toEqual(state.toolNames);
    expect(state.objectSetIds).toEqual([]);
  });

  it("normalizes Notepad knowledge sources in publish settings", () => {
    const input: unknown = {
      function: { enabled: false },
      knowledgeSources: [
        {
          sourceType: "notepad",
          sourceId: "notepad:project-a:doc-1",
          title: "Company Support Policy",
          projectId: "project-a",
          resourceId: "doc-1",
          resourceType: "runtime-notepad",
          content: "# Support Policy"
        },
        {
          sourceType: "notepad",
          sourceId: "notepad:project-a:doc-1",
          title: "Duplicate"
        },
        { sourceType: "notepad", title: "Missing source" }
      ]
    };
    const settings = normalizeAgentPublishSettings(input as never, { function: { enabled: false } });

    expect(settings.knowledgeSources).toEqual([{
      sourceType: "notepad",
      sourceId: "notepad:project-a:doc-1",
      title: "Company Support Policy",
      projectId: "project-a",
      resourceId: "doc-1",
      resourceType: "runtime-notepad",
      content: "# Support Policy"
    }]);
  });

  it("preserves persisted Ontology retrieval contexts for the editor and runtime", () => {
    const settings = normalizeAgentPublishSettings({
      function: { enabled: false },
      retrievalContexts: [{
        contextId: "port-ontology-context",
        sourceType: "ontology",
        title: "Port call readiness",
        ontologyInputMode: "variable",
        ontologyRetrievalMode: "semantic",
        objectTypeId: "PortCall",
        inputVariableId: "selectedPortCall",
        propertyIds: ["status", "risk", "status"],
        projectId: "project-singapore",
        resourceId: "agent-singapore",
        resourceType: "runtime-agent",
        limit: 25,
        maxContextChars: 25000
      }]
    }, { function: { enabled: false } });

    expect(settings.retrievalContexts).toEqual([{
      contextId: "port-ontology-context",
      sourceType: "ontology",
      title: "Port call readiness",
      ontologyInputMode: "variable",
      ontologyRetrievalMode: "semantic",
      objectTypeId: "PortCall",
      inputVariableId: "selectedPortCall",
      propertyIds: ["status", "risk"],
      projectId: "project-singapore",
      resourceId: "agent-singapore",
      resourceType: "runtime-agent",
      limit: 20,
      maxContextChars: 20000
    }]);
  });

  it("preserves governed Function-backed retrieval bindings and incomplete editor state", () => {
    const settings = normalizeAgentPublishSettings({
      function: { enabled: false },
      retrievalContexts: [{
        contextId: "function-context",
        sourceType: "function",
        title: "Port retrieval",
        functionId: "logic-port-retrieval",
        applicationVariableIds: ["selected-port", "selected-port", ""],
        projectId: "project-singapore",
        maxContextChars: 25000
      }, {
        contextId: "missing-function",
        sourceType: "function",
        title: "Ignored"
      }]
    }, { function: { enabled: false } });

    expect(settings.retrievalContexts).toEqual([{
      contextId: "function-context",
      sourceType: "function",
      title: "Port retrieval",
      functionId: "logic-port-retrieval",
      applicationVariableIds: ["selected-port"],
      projectId: "project-singapore",
      maxContextChars: 20000
    }, {
      contextId: "missing-function",
      sourceType: "function",
      title: "Ignored"
    }]);
  });

  it("normalizes conversation starters and clears fallback values when an empty configuration is explicit", () => {
    const settings = normalizeAgentPublishSettings({
      function: { enabled: false },
      conversation: {
        inputPlaceholder: "  Ask about port readiness  ",
        suggestedPrompts: ["  Summarize risks  ", "Summarize risks", "", "List blockers"]
      }
    }, { function: { enabled: false } });

    expect(settings.conversation).toEqual({
      inputPlaceholder: "Ask about port readiness",
      suggestedPrompts: ["Summarize risks", "List blockers"]
    });

    const cleared = normalizeAgentPublishSettings(
      { function: { enabled: false }, conversation: {} },
      {
        function: { enabled: false },
        conversation: {
          inputPlaceholder: "Legacy placeholder",
          suggestedPrompts: ["Legacy prompt"]
        }
      }
    );
    expect(cleared.conversation).toBeUndefined();
  });
});

function queryConfig(patch: Partial<QueryObjectsToolConfig> = {}): QueryObjectsToolConfig {
  return {
    description: "",
    maxRows: 100,
    selectionMode: "fixed",
    objectTypeIds: [],
    allowedObjectTypeIds: [],
    objectProjectId: "",
    objectResourceId: "",
    objectResourceType: "",
    ...patch
  };
}

function emptyCallFunctionConfig() {
  return {
    description: "",
    functionId: "",
    functionProjectId: "",
    functionResourceId: "",
    functionResourceType: ""
  };
}

function emptyApplyActionConfig() {
  return {
    description: "",
    actionTypeId: "",
    objectTypeId: ""
  };
}

function emptyUpdateVariableConfig() {
  return {
    description: "",
    variableId: ""
  };
}
