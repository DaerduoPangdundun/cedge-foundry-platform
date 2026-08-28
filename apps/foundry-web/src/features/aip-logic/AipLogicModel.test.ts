import { describe, expect, it } from "vitest";
import { createI18n } from "../../i18n";
import type { LogicFunctionDefinition } from "../../shared/types";
import {
  applyDraftBuilderConfig,
  builderStageFromDraftDefinition,
  defaultDraftBuilderConfig,
  draftBuilderConfigFromDefinition,
  draftBuilderConfigFromRecord,
  draftLogicFunctionDefinition,
  filterLogicFunctions,
  FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID,
  FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID,
  localizeDraftDefinition,
  resolveActiveLogicFunction
} from "./AipLogicModel";

const i18n = createI18n("en-US");
const semanticSearchDraftLogicFunctionDefinition: LogicFunctionDefinition = {
  ...draftLogicFunctionDefinition,
  id: "logic.draft.semantic_search",
  outputs: [{
    id: "semanticSearch",
    label: "logic.semanticSearch",
    type: "object_set",
    required: true,
    description: "logic.semanticSearchDescription"
  }],
  blocks: [{
    id: "semantic-search",
    kind: "execute_function",
    label: "logic.semanticSearch",
    outputKey: "semanticSearch"
  }]
};
const useLlmDraftLogicFunctionDefinition: LogicFunctionDefinition = {
  ...draftLogicFunctionDefinition,
  id: "logic.draft.use_llm",
  outputs: [{
    id: "llmAnswer",
    label: "logic.useLlm",
    type: "object",
    required: true,
    description: "logic.useLlmDescription"
  }],
  blocks: [{
    id: "use-llm",
    kind: "use_llm",
    label: "logic.useLlm",
    inputRefs: [],
    model: "",
    outputKey: "llmAnswer"
  }],
  actionBindings: [],
  tags: ["aip-logic"]
};

describe("AipLogicModel", () => {
  it("detects the builder stage from draft definition shape", () => {
    expect(builderStageFromDraftDefinition(draftLogicFunctionDefinition)).toBe("initial");
    expect(builderStageFromDraftDefinition(semanticSearchDraftLogicFunctionDefinition)).toBe("semanticSearch");
    expect(builderStageFromDraftDefinition(useLlmDraftLogicFunctionDefinition)).toBe("useLlm");
  });

  it("validates and normalizes saved draft config records", () => {
    expect(draftBuilderConfigFromRecord({ systemPrompt: "prompt" })).toBeNull();
    expect(draftBuilderConfigFromRecord({
      evidenceToolEnabled: true,
      llmTemperature: 0.2,
      llmMaxTokens: 4096,
      llmThinkingMode: "disabled",
      model: "unknown-model",
      outputStructFields: [{ id: "category", name: "category", type: "string" }, { id: "", name: "severity", type: "invalid" }],
      outputType: "object",
      outputTypeMenuItemId: "struct",
      systemPrompt: "prompt",
      taskPrompt: "task"
    }, ["registered-chat-model-mini"])).toEqual({
      evidenceToolEnabled: true,
      llmTemperature: 0.2,
      llmMaxTokens: 4096,
      llmThinkingMode: "disabled",
      model: "registered-chat-model-mini",
      outputStructFields: [{ id: "category", name: "category", type: "string" }, { id: "field-2", name: "severity", type: "string" }],
      outputType: "object",
      outputTypeMenuItemId: "struct",
      systemPrompt: "prompt",
      taskPrompt: "task"
    });
  });

  it("builds default draft config without browser-local state", () => {
    expect(defaultDraftBuilderConfig(i18n, ["registered-chat-model-mini"], "registered-chat-model-mini")).toMatchObject({
      model: "registered-chat-model-mini",
      systemPrompt: "",
      taskPrompt: ""
    });
  });

  it("keeps local staged draft fixtures free of case-specific inputs and actions", () => {
    expect(semanticSearchDraftLogicFunctionDefinition.inputs).toEqual([]);
    expect(semanticSearchDraftLogicFunctionDefinition.ontologyBinding.objectTypeIds).toEqual([]);
    expect(useLlmDraftLogicFunctionDefinition.inputs).toEqual([]);
    expect(useLlmDraftLogicFunctionDefinition.actionBindings).toEqual([]);
    expect(useLlmDraftLogicFunctionDefinition.blocks.map((block) => block.id)).toEqual(["use-llm"]);
  });

  it("applies use LLM draft settings to the generated draft definition", () => {
    const configured = applyDraftBuilderConfig(useLlmDraftLogicFunctionDefinition, {
      evidenceToolEnabled: true,
      llmTemperature: 0.1,
      llmMaxTokens: 8192,
      llmThinkingMode: "enabled",
      model: "registered-chat-model-mini",
      outputType: "object_set",
      systemPrompt: "  classify incident  ",
      taskPrompt: "Summarize the report"
    }, i18n);

    expect(configured.description).toBe("Summarize the report");
    expect(configured.outputs.find((output) => output.id === "llmAnswer")?.type).toBe("object_set");
    expect(configured.toolBindings).toHaveLength(1);
    expect(configured.blocks.map((block) => block.id)).toEqual(["use-llm"]);
    expect(configured.blocks.find((block) => block.id === "use-llm")).toMatchObject({
      inputRefs: [],
      llmConfiguration: { temperature: 0.1, maxTokens: 8192, thinkingMode: "enabled" },
      model: "registered-chat-model-mini",
      prompt: "classify incident"
    });
    expect(configured.actionBindings).toEqual([]);
  });

  it("routes semantic search through formatted search context before the LLM", () => {
    const configured = applyDraftBuilderConfig({
      ...useLlmDraftLogicFunctionDefinition,
      outputs: [
        ...semanticSearchDraftLogicFunctionDefinition.outputs,
        {
          id: FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID,
          label: "logic.findRelevantPartsFormatted",
          type: "string",
          required: true
        },
        ...useLlmDraftLogicFunctionDefinition.outputs
      ],
      blocks: [
        ...semanticSearchDraftLogicFunctionDefinition.blocks,
        {
          id: FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID,
          kind: "create_variable",
          label: "logic.findRelevantPartsFormatted",
          inputRefs: ["semanticSearch"],
          outputKey: FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID
        },
        ...useLlmDraftLogicFunctionDefinition.blocks
      ]
    }, {
      evidenceToolEnabled: true,
      llmTemperature: 0.35,
      llmMaxTokens: 12_000,
      llmThinkingMode: "disabled",
      model: "registered-chat-model-mini",
      outputType: "object",
      systemPrompt: "  classify incident  ",
      taskPrompt: "reported text and relevant semantic search context"
    }, i18n);

    expect(configured.blocks.find((block) => block.id === "semantic-search")).toMatchObject({
      toolName: "search.evidence",
      functionId: "search.evidence"
    });
    expect(configured.blocks.find((block) => block.id === FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID)).toMatchObject({
      inputRefs: ["semanticSearch"],
      outputKey: FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID
    });
    expect(configured.blocks.find((block) => block.id === "use-llm")).toMatchObject({
      inputRefs: [FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID]
    });
  });

  it("passes configured struct fields into the generated LLM output definition", () => {
    const configured = applyDraftBuilderConfig(useLlmDraftLogicFunctionDefinition, {
      evidenceToolEnabled: false,
      model: "registered-chat-model-mini",
      outputStructFields: [
        { id: "category", name: "category", type: "string" },
        { id: "severity", name: "severity", type: "string" }
      ],
      outputType: "object",
      outputTypeMenuItemId: "struct",
      systemPrompt: "classify incident",
      taskPrompt: ""
    }, i18n);

    expect(configured.outputs.find((output) => output.id === "llmAnswer")).toMatchObject({
      type: "object",
      structFields: [
        { id: "category", name: "category", type: "string", required: true },
        { id: "severity", name: "severity", type: "string", required: true }
      ]
    });
  });

  it("hydrates draft builder config from an existing Use LLM definition", () => {
    const baseConfig = defaultDraftBuilderConfig(i18n, ["registered-chat-model-mini"], "registered-chat-model-mini");
    const definition = applyDraftBuilderConfig(useLlmDraftLogicFunctionDefinition, {
      evidenceToolEnabled: true,
      llmTemperature: 0.35,
      llmMaxTokens: 12_000,
      llmThinkingMode: "disabled",
      model: "registered-chat-model-mini",
      outputStructFields: [{ id: "severity", name: "severity", type: "string" }],
      outputType: "object",
      outputTypeMenuItemId: "struct",
      systemPrompt: "Classify the incident.",
      taskPrompt: "Return severity and rationale."
    }, i18n);

    expect(draftBuilderConfigFromDefinition(definition, baseConfig, ["registered-chat-model-mini"])).toMatchObject({
      evidenceToolEnabled: true,
      llmTemperature: 0.35,
      llmMaxTokens: 12_000,
      llmThinkingMode: "disabled",
      model: "registered-chat-model-mini",
      outputStructFields: [{ id: "severity", name: "severity", type: "string" }],
      outputType: "object",
      outputTypeMenuItemId: "struct",
      systemPrompt: "Classify the incident.",
      taskPrompt: "Return severity and rationale."
    });
  });

  it("applies use LLM settings to named drafts with edited inputs", () => {
    const configured = applyDraftBuilderConfig({
      ...useLlmDraftLogicFunctionDefinition,
      id: "logic.draft.customer_triage",
      title: "Customer Triage",
      inputs: [
        {
          id: "customerNote",
          label: "customerNote",
          type: "string",
          required: true
        },
        {
          id: "priority",
          label: "priority",
          type: "number",
          required: false
        }
      ]
    }, {
      evidenceToolEnabled: false,
      model: "registered-chat-model-mini",
      outputType: "number",
      systemPrompt: "  route the case  ",
      taskPrompt: ""
    }, i18n);

    expect(configured.outputs.find((output) => output.id === "llmAnswer")?.type).toBe("number");
    expect(configured.blocks.find((block) => block.id === "use-llm")).toMatchObject({
      inputRefs: ["customerNote", "priority"],
      model: "registered-chat-model-mini",
      prompt: "route the case"
    });
  });

  it("preserves custom Use LLM block labels when localizing draft templates", () => {
    const localizedDefault = localizeDraftDefinition(useLlmDraftLogicFunctionDefinition, i18n);
    expect(localizedDefault.blocks.find((block) => block.id === "use-llm")?.label).toBe("Use LLM");

    const localizedCustom = localizeDraftDefinition({
      ...useLlmDraftLogicFunctionDefinition,
      blocks: useLlmDraftLogicFunctionDefinition.blocks.map((block) =>
        block.id === "use-llm" ? { ...block, label: "Categorize and Determine Severity" } : block
      )
    }, i18n);

    expect(localizedCustom.blocks.find((block) => block.id === "use-llm")?.label)
      .toBe("Categorize and Determine Severity");
  });

  it("filters and resolves function list selection deterministically", () => {
    const stableFunction = {
      ...draftLogicFunctionDefinition,
      id: "logic.release_checker",
      title: "Release Checker",
      description: "Checks release readiness",
      status: "stable" as const,
      tags: ["quality"]
    };
    const draftFunction = {
      ...draftLogicFunctionDefinition,
      id: "logic.change_triage",
      title: "Change Triage",
      description: "Routes change requests",
      tags: ["workflow"]
    };
    const functions = [stableFunction, draftFunction];

    const filtered = filterLogicFunctions(functions, "quality", i18n);

    expect(filtered).toEqual([stableFunction]);
    expect(resolveActiveLogicFunction(functions, filtered, "logic.change_triage")).toBe(draftFunction);
    expect(resolveActiveLogicFunction(functions, filtered, null)).toBe(stableFunction);
  });

  it("keeps SQL Studio and code-authored Functions out of the AIP Logic authoring surface", () => {
    const aipFunction = {
      ...draftLogicFunctionDefinition,
      id: "logic.aip",
      source: { kind: "aip_logic" as const, language: "aip_logic" as const }
    };
    const sqlFunction = {
      ...draftLogicFunctionDefinition,
      id: "logic.sql",
      source: { kind: "sql_studio" as const, language: "ontology_sql" as const },
      runtime: {
        kind: "ontology_sql" as const,
        deployment: "in_process" as const,
        language: "ontology_sql" as const,
        supportsConfiguration: false,
        configurableResources: [],
        isolated: false
      }
    };

    expect(filterLogicFunctions([sqlFunction, aipFunction], "", i18n)).toEqual([aipFunction]);
    expect(resolveActiveLogicFunction([sqlFunction, aipFunction], [sqlFunction], "logic.sql"))
      .toBe(aipFunction);
  });
});
