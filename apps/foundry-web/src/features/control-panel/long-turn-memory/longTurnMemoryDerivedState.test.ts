import { describe, expect, it } from "vitest";
import type { useI18n } from "../../../i18n/context";
import type {
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryIngestJobRecord,
  PlatformLongTurnMemorySearchResponse
} from "../../../shared/types";
import {
  AGENT_MEMORY_LOGIC_BLOCK_OPTIONS,
  AGENT_ONTOLOGY_CONTEXT_OPTIONS,
  RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID
} from "./longTurnMemoryDemoModel";
import {
  addAgentOntologyContext,
  addAgentInputVariable,
  addAgentKnowledgeSource,
  appendAgentTestRun,
  appendLogicPreviewRun,
  addUniqueAgentBuilderTool,
  addUniqueAgentRetrievalContext,
  applyAgentKnowledgeSourceSelection,
  buildAgentAnswerText,
  buildAgentKnowledgePickerOptions,
  buildAgentLaunchItems,
  buildLogicInputProblems,
  buildLongTurnMemoryLogicWorkspaceModel,
  buildAgentMemoryDraft,
  buildAgentVariablePrompt,
  buildConfiguredSourceDatasetOptions,
  buildKnowledgeSourceSelectOptions,
  buildLogicActionTypeApiName,
  buildRecommendationSources,
  buildSelectedAgentToolCards,
  buildSessionItems,
  buildVisibleAgentActionTypeOptions,
  buildWorkspaceAnswerText,
  canRunLogicPreview,
  filterAgentKnowledgePickerOptions,
  filterAgentOntologyContextOptions,
  filterLogicBlockOptions,
  groupLogicBlockOptions,
  isLogicFunctionBlock,
  logicActionBindingsForInsertedBlock,
  logicExpressionLabel,
  logicInsertedBlockExpression,
  logicActionBindingOptions,
  moveLogicInputOrder,
  nextAgentStudioVersion,
  primaryAgentKnowledgeDataset,
  selectAgentOntologyContextOption,
  selectLogicBlockDetailOption,
  selectVisibleLogicInputOrder,
  updateAgentInputVariable,
  updateAgentKnowledgeSource
} from "./longTurnMemoryDerivedState";
import {
  TUTORIAL_SAMPLE_DATASET_ID,
  TUTORIAL_SAMPLE_TEXT,
  TUTORIAL_SAMPLE_TITLE
} from "./longTurnMemoryRuntime";

type SearchResult = PlatformLongTurnMemorySearchResponse["results"][number];

const i18n = {
  t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key
} as ReturnType<typeof useI18n>;

const citation = {
  chunkId: "chunk-1",
  chunkIndex: 2,
  datasetId: "dataset-a",
  documentId: "doc-1",
  documentTitle: "Document A",
  score: 0.92,
  sourceUri: "https://example.test/source.png",
  text: "Retrieved frame evidence",
  title: "Frame 20-30"
} as SearchResult;

describe("longTurnMemoryDerivedState", () => {
  it("filters and groups logic block options with demo search aliases", () => {
    const filtered = filterLogicBlockOptions(AGENT_MEMORY_LOGIC_BLOCK_OPTIONS, "all", "ada");

    expect(filtered.map((option) => option.id)).toContain(`${RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID}-primary`);
    expect(filtered.some((option) => option.id.includes("rule-metadata"))).toBe(true);
    expect(groupLogicBlockOptions(filtered)[0]).toMatchObject({
      section: filtered[0]?.section
    });
    expect(selectLogicBlockDetailOption(filtered[0] ?? null, filtered)).toBe(filtered[0]);
  });

  it("builds stable action api names", () => {
    expect(buildLogicActionTypeApiName("Create & Embed Agent Memory!")).toBe("create-embed-agent-memory");
    expect(buildLogicActionTypeApiName("")).toBe("create-and-embed-agent-memory");
    expect(nextAgentStudioVersion("v2.9")).toBe("v2.10");
    expect(nextAgentStudioVersion("draft")).toBe("v0.2");
  });

  it("builds logic input diagnostics and preview readiness", () => {
    expect(selectVisibleLogicInputOrder(["memoryText", "memoryTitle"], false)).toEqual(["memoryText"]);
    expect(selectVisibleLogicInputOrder(["memoryText", "memoryTitle"], true)).toEqual(["memoryText", "memoryTitle"]);
    expect(buildLogicInputProblems({
      logicAssistantAppliedFixes: {
        memoryText: false,
        memoryTitle: true
      },
      logicInputVariableName: "",
      logicMemoryTitleInput: "memoryTitle",
      visibleLogicInputOrder: ["memoryText", "memoryTitle"]
    })).toEqual([{
      inputKey: "memoryText",
      label: "memoryText",
      messageKey: "logicProblemInputUnused"
    }]);
    expect(canRunLogicPreview({
      logicMemoryTitleInputAdded: true,
      logicMemoryTitleRequired: "Required",
      logicPreviewMemoryText: "remember this",
      logicPreviewMemoryTitle: ""
    })).toBe(false);
    expect(canRunLogicPreview({
      logicMemoryTitleInputAdded: true,
      logicMemoryTitleRequired: "Optional",
      logicPreviewMemoryText: "remember this",
      logicPreviewMemoryTitle: ""
    })).toBe(true);
  });

  it("builds the logic workspace model from demo state", () => {
    const embeddingBlock = AGENT_MEMORY_LOGIC_BLOCK_OPTIONS.find((option) => option.id === `${RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID}-primary`) ?? null;
    const createMemoryBlock = AGENT_MEMORY_LOGIC_BLOCK_OPTIONS.find((option) => option.id === "create-agent-memory") ?? null;
    const model = buildLongTurnMemoryLogicWorkspaceModel({
      i18n,
      logicActionTypeName: "",
      logicAssistantAppliedFixes: {
        memoryText: true,
        memoryTitle: false
      },
      logicBlockCategory: "all",
      logicBlockPreviewOption: createMemoryBlock,
      logicBlockSearch: "create",
      logicDebuggerVisible: true,
      logicInputOrder: ["memoryText", "memoryTitle"],
      logicInputVariableName: "memoryText",
      logicInsertedBlock: createMemoryBlock,
      logicMemoryTitleInput: "memoryTitle",
      logicMemoryTitleInputAdded: true,
      logicMemoryTitleRequired: "Required",
      logicPreviewMemoryText: "remember this",
      logicPreviewMemoryTitle: "Title",
      logicPreviewOutputValue: "",
      logicPreviewRuns: [{
        memoryText: "remember this",
        memoryTitle: "Title",
        output: "{\"ok\":true}",
        completedAt: "2026-06-18T00:00:00.000Z"
      }],
      logicPublishedAt: "2026-06-18T00:00:00.000Z",
      logicSelectedFunctionBlock: embeddingBlock
    });

    expect(model.logicActionTypeApiName).toBe("aipcontrol-longturnmemory-createandembedagentmemory");
    expect(model.logicDebuggerOpen).toBe(true);
    expect(model.logicPreviewCanRun).toBe(true);
    expect(model.logicPreviewOutput).toBe("{\"ok\":true}");
    expect(model.logicInputProblems).toEqual([{
      inputKey: "memoryTitle",
      label: "memoryTitle",
      messageKey: "logicProblemTitleUnused"
    }]);
    expect(model.actionBindingOptionsByKey.embedding[0]).toMatchObject({
      id: "embedding-output",
      value: `${embeddingBlock?.title}.embeddings`
    });
    expect(model.logicBlockDetailOption?.id).toBe(createMemoryBlock?.id);
  });

  it("builds tool cards and filters action type options", () => {
    const cards = buildSelectedAgentToolCards({
      agentSelectedTools: ["createMemoryAction", "queryObjects"],
      i18n,
      logicActionTypeTitle: "Create Memory"
    });

    expect(cards[0]).toMatchObject({
      icon: "clean",
      title: "Create Memory"
    });
    expect(cards[1]).toMatchObject({
      id: "queryObjects"
    });
    expect(buildVisibleAgentActionTypeOptions({
      agentActionPickerQuery: "create memory",
      i18n,
      logicActionTypeApiName: "create-memory",
      logicActionTypeDescription: "",
      logicActionTypeTitle: "Create Memory"
    })).toHaveLength(1);
  });

  it("filters and selects ontology context options", () => {
    const visible = filterAgentOntologyContextOptions(AGENT_ONTOLOGY_CONTEXT_OPTIONS, "user memory");

    expect(visible.map((option) => option.id)).toContain("user-memory");
    expect(selectAgentOntologyContextOption({
      selectedContextId: "missing",
      visibleOptions: visible
    })).toBe(visible[0]);
  });

  it("adds agent builder selections without duplicates", () => {
    expect(addUniqueAgentBuilderTool(["queryObjects"], "queryObjects")).toEqual(["queryObjects"]);
    expect(addUniqueAgentBuilderTool(["queryObjects"], "requestClarification")).toEqual(["queryObjects", "requestClarification"]);
    expect(addUniqueAgentRetrievalContext(["document"], "document")).toEqual(["document"]);
    expect(addUniqueAgentRetrievalContext(["document"], "ontology")).toEqual(["document", "ontology"]);
  });

  it("adds ontology contexts while preserving locale metadata", () => {
    const selected = AGENT_ONTOLOGY_CONTEXT_OPTIONS.find((option) => option.id === "user-memory") ?? AGENT_ONTOLOGY_CONTEXT_OPTIONS[0];
    const contexts = addAgentOntologyContext([], selected);

    expect(contexts).toEqual([{
      id: selected.id,
      title: selected.title,
      titleKey: selected.titleKey,
      group: selected.group,
      retrievalMode: selected.retrievalMode,
      retrievalModeKey: selected.retrievalModeKey
    }]);
    expect(addAgentOntologyContext(contexts, selected)).toEqual(contexts);
  });

  it("builds recommendation sources from citations or tutorial fallback", () => {
    const fromCitation = buildRecommendationSources({
      datasetId: "dataset-a",
      documentTitle: "Ignored",
      selectedDatasetId: "",
      workspaceCitations: [citation]
    });

    expect(fromCitation[0]).toMatchObject({
      id: "chunk-1",
      meta: "dataset-a / #3",
      sourceUri: "https://example.test/source.png"
    });

    const fallback = buildRecommendationSources({
      datasetId: "",
      documentTitle: "",
      selectedDatasetId: "",
      workspaceCitations: []
    });

    expect(fallback[0]).toMatchObject({
      id: "tutorial-video-frame-groups",
      meta: TUTORIAL_SAMPLE_DATASET_ID,
      text: TUTORIAL_SAMPLE_TEXT,
      title: TUTORIAL_SAMPLE_TITLE
    });
  });

  it("builds workspace and agent answer text from shared recommendation sources", () => {
    const recommendationSources = buildRecommendationSources({
      datasetId: "dataset-a",
      documentTitle: "Ignored",
      selectedDatasetId: "",
      workspaceCitations: [citation]
    });

    expect(buildWorkspaceAnswerText(i18n, recommendationSources)).toContain("Frame 20-30: Retrieved frame evidence");
    expect(buildAgentAnswerText({
      agentQueryRunDatasetId: "dataset-a",
      agentQuerySources: [citation],
      i18n,
      recommendationSources
    })).toContain("Document A: Retrieved frame evidence");
  });

  it("builds agent launch and session items from datasets and jobs", () => {
    const datasets = [{
      datasetId: TUTORIAL_SAMPLE_DATASET_ID,
      documents: 2,
      chunks: 8
    }] as PlatformLongTurnMemoryIndexResponse["datasets"];
    const jobs = [{
      jobId: "job-1",
      datasetId: TUTORIAL_SAMPLE_DATASET_ID,
      status: "completed",
      updatedAt: "2026-06-18T00:00:00.000Z"
    }] as PlatformLongTurnMemoryIngestJobRecord[];

    expect(buildAgentLaunchItems({ datasets, generatedAt: "2026-06-17T00:00:00.000Z", i18n, jobs })[0]).toMatchObject({
      datasetId: TUTORIAL_SAMPLE_DATASET_ID,
      status: "completed"
    });
    expect(buildSessionItems({ datasets, i18n, jobs })[0]).toMatchObject({
      id: "job:job-1",
      icon: "tick-circle"
    });
  });

  it("builds knowledge picker options from datasets and notepad sources", () => {
    const configuredSourceDatasetOptions = buildConfiguredSourceDatasetOptions("customer-memory", ["customer-memory", "orders"]);
    const notepadSources = [{
      datasetId: "notepad:demo",
      id: "notepad:project-a:doc-a",
      body: "Demo notes body",
      projectId: "project-a",
      resourceId: "doc-a",
      resourceType: "runtime.notepad",
      sourceType: "notepad" as const,
      subtitle: "Notepad documentation",
      title: "Demo notes"
    }];
    const options = buildAgentKnowledgePickerOptions({
      configuredDatasetId: "customer-memory",
      configuredSourceDatasetOptions,
      i18n,
      notepadKnowledgeSources: notepadSources
    });

    expect(configuredSourceDatasetOptions).toEqual([TUTORIAL_SAMPLE_DATASET_ID, "customer-memory", "orders"]);
    expect(buildKnowledgeSourceSelectOptions({
      agentKnowledgeSources: [{ datasetId: "extra-memory" }],
      configuredSourceDatasetOptions,
      notepadKnowledgeSources: notepadSources
    })).toContain("notepad:demo");
    expect(options.find((option) => option.id === "notepad:demo")).toMatchObject({
      icon: "document",
      sourceType: "notepad"
    });
    expect(filterAgentKnowledgePickerOptions(options, "demo notes")).toHaveLength(1);
  });

  it("applies selected knowledge source metadata to the primary source", () => {
    const selectedOption = {
      icon: "document" as const,
      id: "notepad:demo",
      projectId: "project-a",
      resourceId: "doc-a",
      sourceType: "notepad" as const,
      subtitle: "aipControl.longTurnMemory.sourceTypeNotepad",
      title: "Demo notes"
    };

    const sources = applyAgentKnowledgeSourceSelection({
      nextDatasetId: "notepad:demo",
      selectedOption,
      sources: [{
        id: "primary-memory",
        datasetId: "old-memory",
        role: "longTermMemory",
        topK: 3,
        enabled: false
      }, {
        id: "secondary-memory",
        datasetId: "secondary",
        role: "sessionContext",
        topK: 1,
        enabled: true
      }]
    });

    expect(sources[0]).toMatchObject({
      datasetId: "notepad:demo",
      enabled: true,
      projectId: "project-a",
      resourceId: "doc-a",
      role: "referenceKnowledge",
      sourceType: "notepad",
      title: "Demo notes"
    });
    expect(sources[1]).toMatchObject({
      id: "secondary-memory",
      datasetId: "secondary"
    });
  });

  it("updates and appends agent knowledge sources through pure reducers", () => {
    const sources = [{
      id: "primary-memory",
      datasetId: "old-memory",
      role: "longTermMemory" as const,
      topK: 3,
      enabled: false
    }];

    expect(updateAgentKnowledgeSource(sources, "primary-memory", {
      datasetId: "new-memory",
      enabled: true
    })[0]).toMatchObject({
      datasetId: "new-memory",
      enabled: true
    });

    const appended = addAgentKnowledgeSource({
      configuredDatasetId: "configured-memory",
      id: "knowledge-source-1",
      sources
    });

    expect(appended[1]).toMatchObject({
      id: "knowledge-source-1",
      datasetId: "configured-memory",
      role: "referenceKnowledge",
      topK: 3,
      enabled: true
    });
    expect(primaryAgentKnowledgeDataset(appended, "fallback-memory")).toBe("configured-memory");
    expect(primaryAgentKnowledgeDataset([{ ...sources[0], datasetId: "" }], "fallback-memory")).toBe("fallback-memory");
  });

  it("updates and appends agent input variables through pure reducers", () => {
    const variables = [{
      id: "workflowTopic",
      name: "workflowTopic",
      type: "text" as const,
      value: "memory",
      required: true
    }];

    expect(updateAgentInputVariable(variables, "workflowTopic", {
      value: "frame groups"
    })[0]).toMatchObject({
      value: "frame groups"
    });

    expect(addAgentInputVariable({
      id: "variable-2",
      variables
    })[1]).toEqual({
      id: "variable-2",
      name: "input2",
      type: "text",
      value: "",
      required: false
    });
  });

  it("builds agent memory drafts and variable prompts", () => {
    expect(buildAgentMemoryDraft("remember: I like pomegranates", i18n)).toMatchObject({
      memoryTitle: "aipControl.longTurnMemory.agentTestFruitMemoryTitle",
      memoryText: "aipControl.longTurnMemory.agentTestFruitMemoryText"
    });
    expect(buildAgentMemoryDraft("remember: keep this custom note", i18n)).toMatchObject({
      memoryText: "keep this custom note"
    });
    expect(buildAgentVariablePrompt([
      { name: "preferenceTopic", value: "frame groups" },
      { name: "recommendationStyle", value: "ranked summary" },
      { name: "reuseLongTermMemory", value: "false" }
    ], i18n)).toContain("variablePromptWithoutMemory");
  });

  it("builds action binding options from the selected function block", () => {
    const options = logicActionBindingOptions({
      bindingKey: "embedding",
      embeddingOutputReference: "text-embedding-ada-002.embeddings",
      i18n,
      logicInputVariableName: "memoryText",
      logicMemoryTitleInput: "memoryTitle",
      logicMemoryTitleInputAdded: true,
      logicSelectedFunctionBlock: AGENT_MEMORY_LOGIC_BLOCK_OPTIONS.find((option) => option.id === `${RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID}-primary`) ?? null
    });

    expect(options[0]).toMatchObject({
      id: "embedding-output",
      value: "text-embedding-ada-002.embeddings"
    });
  });

  it("derives logic block insertion and binding state", () => {
    const functionBlock = AGENT_MEMORY_LOGIC_BLOCK_OPTIONS.find((option) => option.id === `${RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID}-primary`) ?? AGENT_MEMORY_LOGIC_BLOCK_OPTIONS[0];
    const createMemoryBlock = AGENT_MEMORY_LOGIC_BLOCK_OPTIONS.find((option) => option.id === "create-agent-memory") ?? AGENT_MEMORY_LOGIC_BLOCK_OPTIONS[0];

    expect(logicExpressionLabel({
      inputKey: "memoryText",
      logicInputVariableName: "memoryBody",
      logicMemoryTitleInput: "memoryTitle"
    })).toBe("memoryBody");
    expect(logicExpressionLabel({
      inputKey: "memoryTitle",
      logicInputVariableName: "memoryBody",
      logicMemoryTitleInput: ""
    })).toBe("memoryTitle");
    expect(moveLogicInputOrder(["memoryText", "memoryTitle"], "memoryTitle", true)).toEqual(["memoryTitle", "memoryText"]);
    expect(moveLogicInputOrder(["memoryText", "memoryTitle"], "memoryTitle", false)).toEqual(["memoryText", "memoryTitle"]);
    expect(isLogicFunctionBlock(functionBlock)).toBe(true);
    expect(isLogicFunctionBlock(createMemoryBlock)).toBe(false);
    expect(logicInsertedBlockExpression(createMemoryBlock)).toBe("memoryText, memoryTitle");
    expect(logicInsertedBlockExpression(functionBlock)).toBe("memoryText");

    expect(logicActionBindingsForInsertedBlock({
      bindings: {
        memoryText: "",
        embedding: "existing.embeddings",
        memoryTitle: ""
      },
      embeddingOutputReference: "generated.embeddings",
      logicInputVariableName: "memoryBody",
      logicMemoryTitleInput: "memoryTitle",
      logicMemoryTitleInputAdded: true
    })).toEqual({
      memoryText: "memoryBody",
      embedding: "existing.embeddings",
      memoryTitle: "memoryTitle"
    });
  });

  it("appends bounded logic preview runs and replaces duplicate agent test memory titles", () => {
    const previewRuns = ["old-1", "old-2", "old-3"].map((memoryTitle) => ({
      memoryText: memoryTitle,
      memoryTitle,
      output: "{}",
      completedAt: "2026-06-18T00:00:00.000Z"
    }));

    expect(appendLogicPreviewRun(previewRuns, {
      memoryText: "new",
      memoryTitle: "new",
      output: "{}",
      completedAt: "2026-06-18T01:00:00.000Z"
    }).map((run) => run.memoryTitle)).toEqual(["new", "old-1", "old-2"]);

    const agentRuns = [{
      prompt: "remember: old",
      datasetId: "memory",
      memoryTitle: "Reusable title",
      memoryText: "old",
      completedAt: "2026-06-18T00:00:00.000Z"
    }];

    expect(appendAgentTestRun(agentRuns, {
      prompt: "remember: new",
      datasetId: "memory",
      memoryTitle: "Reusable title",
      memoryText: "new",
      completedAt: "2026-06-18T01:00:00.000Z"
    })).toEqual([{
      prompt: "remember: new",
      datasetId: "memory",
      memoryTitle: "Reusable title",
      memoryText: "new",
      completedAt: "2026-06-18T01:00:00.000Z"
    }]);
  });
});
