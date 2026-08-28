// @vitest-environment happy-dom

import { act } from "react";
import type { HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RegisteredToolDescriptor } from "#shared";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import {
  deleteLongTurnMemoryDataset,
  drainLongTurnMemoryJobs,
  getLongTurnMemoryJob,
  listLongTurnProjectResourceFiles,
  listLongTurnProjectResources,
  listLongTurnMemory,
  startLongTurnMemoryProjectFilesJob
} from "../../control-panel/long-turn-memory/client";
import { EditorConfigurationPanel } from "./EditorConfigurationPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  function Alert({
    children,
    confirmButtonText,
    isOpen,
    loading,
    onCancel,
    onConfirm
  }: {
    cancelButtonText?: ReactNode;
    children?: ReactNode;
    confirmButtonText?: ReactNode;
    icon?: string;
    intent?: string;
    isOpen?: boolean;
    loading?: boolean;
    onCancel?: () => void;
    onConfirm?: () => void;
  }) {
    return isOpen ? (
      <div role="alertdialog">
        {children}
        <button disabled={loading} onClick={onCancel}>cancel</button>
        <button disabled={loading} onClick={onConfirm}>{confirmButtonText}</button>
      </div>
    ) : null;
  }
  function Button(props: HTMLAttributes<HTMLButtonElement> & {
    disabled?: boolean;
    fill?: boolean;
    icon?: string;
    loading?: boolean;
    minimal?: boolean;
    small?: boolean;
    text?: ReactNode;
  }) {
    const {
      disabled,
      fill: _fill,
      icon: _icon,
      loading,
      minimal: _minimal,
      small: _small,
      text,
      children,
      ...buttonProps
    } = props;
    return <button {...buttonProps} disabled={disabled || loading}>{text ?? children}</button>;
  }
  function Callout({
    children,
    title
  }: {
    children?: ReactNode;
    icon?: string;
    intent?: string;
    title?: ReactNode;
  }) {
    return <section>{title ? <strong>{title}</strong> : null}{children}</section>;
  }
  function Checkbox(props: InputHTMLAttributes<HTMLInputElement> & {
    indeterminate?: boolean;
    label?: ReactNode;
  }) {
    const { indeterminate: _indeterminate, label, ...inputProps } = props;
    return <label><input {...inputProps} type="checkbox" />{label}</label>;
  }
  function Dialog({
    children,
    isOpen,
    title
  }: {
    children?: ReactNode;
    className?: string;
    icon?: string;
    isOpen?: boolean;
    title?: ReactNode;
    onClose?: () => void;
  }) {
    return isOpen ? <div role="dialog">{title ? <h2>{title}</h2> : null}{children}</div> : null;
  }
  function FormGroup({
    children,
    className,
    helperText,
    label
  }: {
    children?: ReactNode;
    className?: string;
    helperText?: ReactNode;
    label?: ReactNode;
  }) {
    return (
      <label className={className}>
        {label ? <span>{label}</span> : null}
        {helperText ? <small>{helperText}</small> : null}
        {children}
      </label>
    );
  }
  function HTMLSelect(props: SelectHTMLAttributes<HTMLSelectElement> & {
    fill?: boolean;
  }) {
    const { fill: _fill, ...selectProps } = props;
    return <select {...selectProps} />;
  }
  function Icon({ icon }: { icon: string }) {
    return <span>{icon}</span>;
  }
  function InputGroup(props: HTMLAttributes<HTMLInputElement> & {
    disabled?: boolean;
    fill?: boolean;
    leftIcon?: string;
    small?: boolean;
    value?: string;
  }) {
    const { fill: _fill, leftIcon: _leftIcon, small: _small, ...inputProps } = props;
    return <input {...inputProps} />;
  }
  function NumericInput(props: InputHTMLAttributes<HTMLInputElement> & {
    fill?: boolean;
    minorStepSize?: number;
    onValueChange?: (valueAsNumber: number, valueAsString: string) => void;
    stepSize?: number;
  }) {
    const { fill: _fill, minorStepSize: _minorStepSize, onChange, onValueChange, stepSize, ...inputProps } = props;
    return (
      <input
        {...inputProps}
        step={stepSize}
        type="number"
        onChange={(event) => {
          onChange?.(event);
          onValueChange?.(Number(event.currentTarget.value), event.currentTarget.value);
        }}
      />
    );
  }
  function ProgressBar({ value }: { animate?: boolean; intent?: string; stripes?: boolean; value?: number }) {
    return <progress max={1} value={value} />;
  }
  function Spinner() {
    return <span>loading</span>;
  }
  function Tag({ children }: { children: ReactNode; intent?: string; minimal?: boolean }) {
    return <span>{children}</span>;
  }
  const Intent = {
    DANGER: "danger",
    PRIMARY: "primary",
    SUCCESS: "success",
    WARNING: "warning"
  };
  return {
    Alert,
    Button,
    Callout,
    Checkbox,
    Dialog,
    FormGroup,
    HTMLSelect,
    Icon,
    InputGroup,
    Intent,
    NumericInput,
    ProgressBar,
    Spinner,
    Tag
  };
});

vi.mock("../../control-panel/long-turn-memory/client", () => ({
  deleteLongTurnMemoryDataset: vi.fn(async () => ({
    ok: true,
    kind: "long_turn_memory_delete",
    datasetId: "codex-recovery-test-current-agent-knowledge-base",
    entriesDeleted: 4,
    chunksDeleted: 4,
    vectorStore: {
      status: "deleted",
      collectionName: "platform_long_turn_memory",
      deleted: 4
    }
  })),
  drainLongTurnMemoryJobs: vi.fn(async () => ({
    ok: true,
    generatedAt: "2026-07-04T00:00:01.000Z",
    processed: 1,
    completed: 1,
    failed: 0,
    jobs: [{
      jobId: "project-files-job",
      datasetId: "codex-recovery-test-current-agent-knowledge-base",
      organizationId: "platform",
      spaceId: "platform-default",
      projectId: "official-demo-project",
      resourceId: "codex-recovery-test",
      resourceType: "runtime-agent",
      indexId: "platform_long_turn_memory",
      status: "completed",
      createdAt: "2026-07-04T00:00:00.000Z",
      updatedAt: "2026-07-04T00:00:01.000Z",
      finishedAt: "2026-07-04T00:00:01.000Z",
      requestedDocuments: 2,
      completedDocuments: 2,
      chunks: 4,
      embedded: 4,
      failedEmbeddings: 0
    }]
  })),
  getLongTurnMemoryJob: vi.fn(async () => ({
    ok: true,
    job: {
      jobId: "project-files-job",
      datasetId: "codex-recovery-test-current-agent-knowledge-base",
      organizationId: "platform",
      spaceId: "platform-default",
      projectId: "official-demo-project",
      resourceId: "codex-recovery-test",
      resourceType: "runtime-agent",
      indexId: "platform_long_turn_memory",
      status: "completed",
      createdAt: "2026-07-04T00:00:00.000Z",
      updatedAt: "2026-07-04T00:00:01.000Z",
      finishedAt: "2026-07-04T00:00:01.000Z",
      requestedDocuments: 2,
      completedDocuments: 2,
      chunks: 4,
      embedded: 4,
      failedEmbeddings: 0
    }
  })),
  listLongTurnMemory: vi.fn(async () => ({
    ok: true,
    generatedAt: "2026-07-04T00:00:00.000Z",
    datasets: [{
      datasetId: "school-policy",
      title: "School policy memory",
      projectId: "official-demo-project",
      indexId: "platform_long_turn_memory",
      documents: 1,
      chunks: 3,
      embedded: 3,
      updatedAt: "2026-07-04T00:00:00.000Z"
    }]
  })),
  listLongTurnProjectResources: vi.fn(async () => ({
    ok: true,
    kind: "platform_project_resources",
    generatedAt: "2026-07-04T00:00:00.000Z",
    total: 2,
    items: [{
      projectId: "official-demo-project",
      resourceId: "resource-policy",
      name: "School policy folder",
      kind: "folder",
      resourceType: "upload-files",
      status: "active",
      icon: "folder-open",
      fileCount: 2,
      createdAt: "2026-07-04T00:00:00.000Z",
      createdBy: "project-member",
      updatedAt: "2026-07-04T00:00:00.000Z",
      updatedBy: "project-member",
      tags: ["policy"]
    }, {
      projectId: "official-demo-project",
      resourceId: "resource-scans",
      name: "Scanned attachments",
      kind: "folder",
      resourceType: "upload-files",
      status: "active",
      icon: "folder-open",
      fileCount: 1,
      createdAt: "2026-07-04T00:00:00.000Z",
      createdBy: "project-member",
      updatedAt: "2026-07-04T00:00:00.000Z",
      updatedBy: "project-member",
      tags: ["scan"]
    }], page: { limit: 100, nextCursor: null }
  })),
  listLongTurnProjectResourceFiles: vi.fn(async (_projectId: string, resourceId: string) => ({
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-07-04T00:00:00.000Z",
    total: resourceId === "resource-policy" ? 2 : 1,
    items: resourceId === "resource-policy" ? [{
            projectId: "official-demo-project",
            resourceId,
            fileId: "file-policy-pdf",
            fileName: "school-policy.pdf",
            mimeType: "application/pdf",
            sizeBytes: 2048,
            sha256: "sha256-policy",
            createdAt: "2026-07-04T00:00:00.000Z",
            createdBy: "project-member"
        }, {
            projectId: "official-demo-project",
            resourceId,
            fileId: "file-guide-docx",
            fileName: "teacher-guide.docx",
            mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            sizeBytes: 4096,
            sha256: "sha256-guide",
            createdAt: "2026-07-04T00:00:00.000Z",
            createdBy: "project-member"
        }] : [{
            projectId: "official-demo-project",
            resourceId,
            fileId: "file-scan-png",
            fileName: "classroom-scan.png",
            mimeType: "image/png",
            sizeBytes: 8192,
            sha256: "sha256-scan",
            createdAt: "2026-07-04T00:00:00.000Z",
            createdBy: "project-member"
        }],
    page: { limit: 500, nextCursor: null }
})),
  startLongTurnMemoryProjectFilesJob: vi.fn(async () => ({
    ok: true,
    kind: "long_turn_memory_project_files_ingest",
    datasetId: "codex-recovery-test-current-agent-knowledge-base",
    title: "Current chatbot knowledge base",
    documents: 2,
    skipped: 1,
    resourcesScanned: 1,
    filesScanned: 3,
    skippedFiles: [],
    job: {
      jobId: "project-files-job",
      datasetId: "codex-recovery-test-current-agent-knowledge-base",
      organizationId: "platform",
      spaceId: "platform-default",
      projectId: "official-demo-project",
      resourceId: "codex-recovery-test",
      resourceType: "runtime-agent",
      indexId: "platform_long_turn_memory",
      status: "queued",
      createdAt: "2026-07-04T00:00:00.000Z",
      updatedAt: "2026-07-04T00:00:00.000Z",
      requestedDocuments: 2,
      completedDocuments: 0,
      chunks: 0,
      embedded: 0,
      failedEmbeddings: 0
    }
  }))
}));

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

const searchToolDescriptor: RegisteredToolDescriptor = {
  name: "agent.search_platform_context",
  description: "Search current project context.",
  permission: "read",
  category: "platform",
  toolboxId: "platform.agent-studio"
};

const inspectExcelToolDescriptor: RegisteredToolDescriptor = {
  name: "agent.inspect_excel",
  description: "Inspect a configured spreadsheet or pasted table snippet.",
  permission: "read",
  category: "document",
  toolboxId: "platform.agent-studio"
};

const inspectPdfToolDescriptor: RegisteredToolDescriptor = {
  name: "agent.inspect_pdf",
  description: "Inspect a configured PDF or OCR text excerpt.",
  permission: "read",
  category: "document",
  toolboxId: "platform.agent-studio"
};

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

function renderEditorConfigurationPanel(overrides: Partial<Parameters<typeof EditorConfigurationPanel>[0]> = {}) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });

  const props: Parameters<typeof EditorConfigurationPanel>[0] = {
    activeAgentModel: "registered-chat-model",
    aipControl: aipControlSettings(),
    activeApplicationVariableId: null,
    activeToolboxId: null,
    agentGovernance: {
      approvalRequiredForWrites: false,
      citationsRequired: false,
      feedbackEnabled: false
    },
    agentModelOptions: ["registered-chat-model"],
    agentSpeechModel: "",
    agentSpeechModelOptions: [],
    agentPublishSettings: { function: { enabled: false } },
    agentToolNames: [],
    agentVariables: [],
    actionTypeOptions: [],
    applicationVariableMenuOpen: false,
    applyActionToolConfig: { actionTypeId: "", description: "", objectTypeId: "" },
    callFunctionToolConfig: {
      description: "",
      functionId: "",
      functionProjectId: "",
      functionResourceId: "",
      functionResourceType: ""
    },
    commandsToolConfig: { activeCommandId: "", commands: [] },
    currentAgentResourceId: "codex-recovery-test",
    currentAgentResourceType: "runtime-agent",
    currentProjectId: "official-demo-project",
    instructions: "Base instructions",
    loadingActionTypes: false,
    loadingLogicFunctions: false,
    loadingToolboxId: null,
    logicFunctionOptions: [],
    objectTypeOptions: [],
    queryObjectsToolConfig: {
      allowedObjectTypeIds: [],
      description: "",
      maxRows: 100,
      objectProjectId: "",
      objectResourceId: "",
      objectResourceType: "",
      objectTypeIds: [],
      selectionMode: "fixed"
    },
    queryConnectionRecordsToolConfig: {
      datasetResourceId: "",
      datasetResourceType: "dataset",
      description: "",
      freshnessSeconds: 300,
      maxRows: 12,
      previewFields: ["from", "to", "subject", "snippet", "receivedAt"],
      sourceId: "",
      sourceName: "",
      targetDatasetId: "",
      timestampFields: ["receivedAt", "internalDate", "date"]
    },
    temperature: 0.2,
    toolPickerOpen: false,
    toolboxes: [],
    toolboxTools: {},
    updateApplicationVariableToolConfig: { description: "", variableId: "" },
    onAgentGovernanceChange: vi.fn(),
    onAgentModelChange: vi.fn(),
    onAgentSpeechModelChange: vi.fn(),
    onAgentPublishSettingsChange: vi.fn(),
    onApplyActionToolConfigChange: vi.fn(),
    onCallFunctionToolConfigChange: vi.fn(),
    onCollapsePanel: vi.fn(),
    onCommandsToolConfigChange: vi.fn(),
    onFlushActiveAgentDraft: vi.fn(),
    onInstructionsChange: vi.fn(),
    onOpenApplicationVariable: vi.fn(),
    onOpenDetailsPanel: vi.fn(),
    onQueryObjectsToolConfigChange: vi.fn(),
    onQueryConnectionRecordsToolConfigChange: vi.fn(),
    onRefreshActionTypes: vi.fn(),
    onRefreshLogicFunctions: vi.fn(),
    onRefreshObjectTypes: vi.fn(),
    onSelectApplicationVariable: vi.fn(),
    onTemperatureChange: vi.fn(),
    onToggleAgentTool: vi.fn(),
    onToggleApplicationVariableMenu: vi.fn(),
    onToggleToolPicker: vi.fn(),
    onUpdateApplicationVariableToolConfigChange: vi.fn(),
    ...overrides
  };

  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <EditorConfigurationPanel {...props} />
      </I18nProvider>
    );
  });

  return {
    container,
    props,
    rerender: (nextOverrides: Partial<Parameters<typeof EditorConfigurationPanel>[0]> = {}) => {
      const nextProps = { ...props, ...nextOverrides };
      act(() => {
        root.render(
          <I18nProvider value={createI18n("en-US")}>
            <EditorConfigurationPanel {...nextProps} />
          </I18nProvider>
        );
      });
      return nextProps;
    }
  };
}

describe("EditorConfigurationPanel", () => {
  it("persists the official conversation placeholder and suggested prompts configuration", () => {
    const onAgentPublishSettingsChange = vi.fn();
    const onFlushActiveAgentDraft = vi.fn();
    const { container } = renderEditorConfigurationPanel({
      onAgentPublishSettingsChange,
      onFlushActiveAgentDraft
    });

    const placeholder = container.querySelector<HTMLInputElement>('input[aria-label="Input placeholder"]');
    expect(placeholder).toBeTruthy();
    act(() => {
      if (!placeholder) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        placeholder,
        "Ask about vessel readiness"
      );
      placeholder.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onAgentPublishSettingsChange).toHaveBeenLastCalledWith({
      function: { enabled: false },
      conversation: { inputPlaceholder: "Ask about vessel readiness" }
    });
    expect(onFlushActiveAgentDraft).toHaveBeenLastCalledWith("Base instructions", {
      publishSettings: {
        function: { enabled: false },
        conversation: { inputPlaceholder: "Ask about vessel readiness" }
      }
    });

    const newPrompt = container.querySelector<HTMLInputElement>('input[aria-label="New suggested prompt"]');
    expect(newPrompt).toBeTruthy();
    act(() => {
      if (!newPrompt) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        newPrompt,
        "List current blockers"
      );
      newPrompt.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const addPrompt = container.querySelector<HTMLButtonElement>('button[aria-label="Add suggested prompt"]');
    expect(addPrompt?.disabled).toBe(false);
    onAgentPublishSettingsChange.mockClear();
    onFlushActiveAgentDraft.mockClear();
    act(() => addPrompt?.click());
    expect(onAgentPublishSettingsChange).toHaveBeenCalledWith({
      function: { enabled: false },
      conversation: { suggestedPrompts: ["List current blockers"] }
    });
    expect(onFlushActiveAgentDraft).toHaveBeenCalledWith("Base instructions", {
      publishSettings: {
        function: { enabled: false },
        conversation: { suggestedPrompts: ["List current blockers"] }
      }
    });
  });

  it("places an agent-level TTS selector after the chat model and defaults it to none", () => {
    const onAgentSpeechModelChange = vi.fn();
    const { container } = renderEditorConfigurationPanel({
      agentSpeechModel: "",
      agentSpeechModelOptions: ["cosyvoice-tts"],
      onAgentSpeechModelChange
    });

    const selects = Array.from(container.querySelectorAll<HTMLSelectElement>(".agent-studio-editor__model-select"));
    expect(selects[0]?.value).toBe("registered-chat-model");
    expect(selects[1]?.getAttribute("aria-label")).toBe("TTS");
    expect(selects[1]?.value).toBe("");
    expect(Array.from(selects[1]?.options ?? []).map((option) => option.text)).toEqual(["None", "cosyvoice-tts"]);

    act(() => {
      if (!selects[1]) return;
      selects[1].value = "cosyvoice-tts";
      selects[1].dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onAgentSpeechModelChange).toHaveBeenCalledWith("cosyvoice-tts");
  });

  it("surfaces the empty temporary-knowledge state without treating project datasets as conversation state", async () => {
    vi.mocked(listLongTurnMemory).mockResolvedValueOnce({
      ok: true,
      generatedAt: "2026-07-04T00:00:00.000Z",
      datasets: []
    });
    const { container } = renderEditorConfigurationPanel({
      agentPublishSettings: {
        function: { enabled: false },
        retrievalContexts: [{
          contextId: "primary-long-turn-memory",
          sourceType: "long_turn_memory",
          title: "Long-term memory vector search",
          projectId: "official-demo-project",
          indexId: "platform_long_turn_memory",
          limit: 5,
          scoreThreshold: 0,
          maxContextChars: 6000
        }]
      }
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("No temporary knowledge in this conversation");
    expect(container.textContent).toContain(
      "Uploaded files remain private to this conversation and do not change project files."
    );
  });

  it("does not reload automatic retrieval datasets when the context object is recreated with the same scope", async () => {
    vi.mocked(listLongTurnMemory).mockClear();
    const retrievalContext = {
      contextId: "primary-long-turn-memory",
      sourceType: "long_turn_memory" as const,
      title: "Long-term memory vector search",
      projectId: "legacy-project",
      resourceId: "legacy-agent-resource",
      resourceType: "runtime-agent",
      indexId: "platform_long_turn_memory",
      limit: 5,
      scoreThreshold: 0,
      maxContextChars: 6000
    };
    const { rerender } = renderEditorConfigurationPanel({
      agentPublishSettings: {
        function: { enabled: false },
        retrievalContexts: [retrievalContext]
      }
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(listLongTurnMemory).toHaveBeenCalledTimes(1);
    expect(listLongTurnMemory).toHaveBeenLastCalledWith({
      projectId: "official-demo-project",
      resourceId: "codex-recovery-test",
      resourceType: "runtime-agent",
      indexId: "platform_long_turn_memory"
    });

    rerender({
      agentPublishSettings: {
        function: { enabled: false },
        retrievalContexts: [{ ...retrievalContext }]
      }
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(listLongTurnMemory).toHaveBeenCalledTimes(1);

    rerender({
      agentPublishSettings: {
        function: { enabled: false },
        retrievalContexts: [{ ...retrievalContext, indexId: "alternate_memory_index" }]
      }
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(listLongTurnMemory).toHaveBeenCalledTimes(2);
  });

  it("keeps Ontology retrieval context in the editor without querying long-turn memory", async () => {
    vi.mocked(listLongTurnMemory).mockClear();
    const { container } = renderEditorConfigurationPanel({
      agentPublishSettings: {
        function: { enabled: false },
        retrievalContexts: [{
          contextId: "port-ontology-context",
          sourceType: "ontology",
          title: "Port call readiness",
          ontologyInputMode: "variable",
          ontologyRetrievalMode: "semantic",
          objectTypeId: "PortCall",
          inputVariableId: "selectedPortCall",
          propertyIds: ["status", "risk"],
          projectId: "official-demo-project",
          resourceId: "codex-recovery-test",
          resourceType: "runtime-agent"
        }]
      }
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(listLongTurnMemory).not.toHaveBeenCalled();
    const configureButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Advanced retrieval settings"));
    act(() => configureButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    const sourceSelect = container.querySelector<HTMLSelectElement>("#agent-retrieval-source");
    expect(sourceSelect?.value).toBe("ontology");
    expect(Array.from(sourceSelect?.options ?? []).map((option) => option.value)).toEqual([
      "long_turn_memory",
      "ontology",
      "function"
    ]);
  });

  it("configures an official Function-backed retrieval context and selected variables", () => {
    const onAgentPublishSettingsChange = vi.fn();
    const onFlushActiveAgentDraft = vi.fn();
    const { container } = renderEditorConfigurationPanel({
      agentPublishSettings: {
        function: { enabled: false },
        retrievalContexts: [{
          contextId: "function-context",
          sourceType: "function",
          title: "Function-backed context",
          functionId: "logic-port-retrieval",
          applicationVariableIds: []
        }]
      },
      agentVariables: [{
        variableId: "selected-port",
        kind: "string",
        name: "Selected port"
      }],
      logicFunctionOptions: [{
        id: "logic-port-retrieval",
        label: "Port retrieval",
        description: "Retrieves port readiness context.",
        functionInterfaceDecorator: "AipAgentsContextRetrieval",
        inputCount: 1,
        outputCount: 1,
        objectTypeIds: []
      }],
      onAgentPublishSettingsChange,
      onFlushActiveAgentDraft
    });
    const configureButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Advanced retrieval settings"));
    act(() => configureButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const functionSelect = container.querySelector<HTMLSelectElement>("select:not(#agent-retrieval-source)");
    expect(functionSelect).toBeTruthy();
    act(() => {
      if (!functionSelect) return;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(functionSelect, "logic-port-retrieval");
      functionSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const variableCheckbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(variableCheckbox).toBeTruthy();
    act(() => variableCheckbox?.click());
    expect(onAgentPublishSettingsChange).toHaveBeenLastCalledWith(expect.objectContaining({
      retrievalContexts: [expect.objectContaining({
        sourceType: "function",
        functionId: "logic-port-retrieval",
        applicationVariableIds: ["selected-port"]
      })]
    }));
    expect(onFlushActiveAgentDraft).toHaveBeenCalled();
  });

  it("does not expose project-file ingestion while Function-backed context is active", () => {
    const { container } = renderEditorConfigurationPanel({
      agentPublishSettings: {
        function: { enabled: false },
        retrievalContexts: [{
          contextId: "function-context",
          sourceType: "function",
          title: "Function-backed context",
          functionId: "logic-port-retrieval"
        }]
      }
    });

    expect(container.textContent).toContain("Function-backed context is active");
    expect(container.textContent).toContain("Project-file ingestion is unavailable");
    expect(container.textContent).not.toContain("Or choose project files");
  });

  it("shows the system default embedding model in automatic retrieval settings", () => {
    const { container } = renderEditorConfigurationPanel({
      agentPublishSettings: {
        function: { enabled: false },
        retrievalContexts: [{
          contextId: "primary-long-turn-memory",
          sourceType: "long_turn_memory",
          title: "Long-term memory vector search",
          projectId: "official-demo-project",
          indexId: "platform_long_turn_memory",
          limit: 5,
          scoreThreshold: 0,
          maxContextChars: 6000
        }]
      }
    });

    const configureButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Advanced retrieval settings"));
    expect(configureButton).toBeTruthy();

    act(() => configureButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(container.textContent).toContain("Default embedding model: embedding-test");
    expect(container.textContent).toContain("Endpoint model: text-embedding-test-v1");
    expect(container.textContent).toContain("1 enabled embedding model(s)");
    expect(container.textContent).toContain("Source: AIP Control");
    expect(container.textContent).toContain("Provider: openai_compatible");
    expect(container.textContent).toContain("Vector index");
    expect(container.textContent).toContain("Top K chunks");
    expect(container.textContent).toContain("Score threshold");
    expect(container.textContent).toContain("Context budget");
  });

  it("configures full document text mode separately from relevant chunks", () => {
    const onAgentPublishSettingsChange = vi.fn();
    const { container } = renderEditorConfigurationPanel({
      agentPublishSettings: {
        function: { enabled: false },
        retrievalContexts: [{
          contextId: "primary-document-context",
          sourceType: "long_turn_memory",
          title: "Document context",
          mode: "full_text",
          projectId: "official-demo-project",
          datasetId: "document-context",
          maxContextChars: 10000
        }]
      },
      onAgentPublishSettingsChange
    });

    const configureButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Advanced retrieval settings"));
    act(() => configureButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(container.textContent).toContain("Full document text mode");
    expect(container.querySelector("#agent-retrieval-index")).toBeNull();
    expect(container.querySelector("#agent-retrieval-limit")).toBeNull();
    expect(container.querySelector("#agent-retrieval-score-threshold")).toBeNull();
    expect(container.querySelector("#agent-retrieval-context-budget")).toBeTruthy();

    const modeSelect = container.querySelector<HTMLSelectElement>("#agent-retrieval-mode");
    act(() => {
      if (!modeSelect) return;
      modeSelect.value = "relevant_chunks";
      modeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onAgentPublishSettingsChange).toHaveBeenCalledWith(expect.objectContaining({
      retrievalContexts: [expect.objectContaining({ mode: "relevant_chunks" })]
    }));
  });

  it("configures governed Ontology context from object types and ObjectSet variables", () => {
    const onAgentPublishSettingsChange = vi.fn();
    const { container } = renderEditorConfigurationPanel({
      agentPublishSettings: {
        function: { enabled: false },
        retrievalContexts: [{
          contextId: "ontology-context",
          sourceType: "ontology",
          title: "Ontology context",
          ontologyInputMode: "static",
          ontologyRetrievalMode: "fixed",
          objectTypeId: "Port",
          projectId: "official-demo-project"
        }]
      },
      agentVariables: [{
        variableId: "selected-ports",
        kind: "objectSet",
        name: "Selected ports",
        objectTypeId: "Port",
        savedObjectSetId: "ports-ready"
      }],
      objectTypeOptions: [{
        id: "Port",
        label: "Port",
        icon: "cube",
        properties: [
          { id: "status", label: "Status", type: "string" },
          { id: "eta", label: "ETA", type: "timestamp" }
        ]
      }],
      onAgentPublishSettingsChange
    });

    const configureButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Advanced retrieval settings"));
    act(() => configureButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(container.textContent).toContain("Ontology context");
    const statusCheckbox = Array.from(container.querySelectorAll<HTMLInputElement>("input[type=checkbox]"))
      .find((checkbox) => checkbox.parentElement?.textContent?.includes("Status"));
    act(() => statusCheckbox?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(onAgentPublishSettingsChange).toHaveBeenLastCalledWith(expect.objectContaining({
      retrievalContexts: [expect.objectContaining({
        sourceType: "ontology",
        objectTypeId: "Port",
        propertyIds: ["status"]
      })]
    }));
  });

  it("persists Blueprint advanced retrieval parameter changes", () => {
    const onAgentPublishSettingsChange = vi.fn();
    const { container } = renderEditorConfigurationPanel({
      agentPublishSettings: {
        function: { enabled: false },
        retrievalContexts: [{
          contextId: "primary-long-turn-memory",
          sourceType: "long_turn_memory",
          title: "Long-term memory vector search",
          projectId: "official-demo-project",
          indexId: "platform_long_turn_memory",
          limit: 8,
          scoreThreshold: 0,
          maxContextChars: 10000
        }]
      },
      onAgentPublishSettingsChange
    });

    const configureButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Advanced retrieval settings"));
    act(() => configureButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    const limitInput = container.querySelector<HTMLInputElement>("#agent-retrieval-limit");
    expect(limitInput).toBeTruthy();
    act(() => {
      if (!limitInput) return;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setValue?.call(limitInput, "12");
      limitInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(onAgentPublishSettingsChange).toHaveBeenCalledWith(expect.objectContaining({
      retrievalContexts: [expect.objectContaining({ limit: 12 })]
    }));
  });

  it("does not persist an automatic retrieval context until a setting changes", async () => {
    const onAgentPublishSettingsChange = vi.fn();
    const onFlushActiveAgentDraft = vi.fn();
    const { container } = renderEditorConfigurationPanel({
      onAgentPublishSettingsChange,
      onFlushActiveAgentDraft
    });

    const addButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Advanced retrieval settings"));
    expect(addButton).toBeTruthy();

    await act(async () => {
      addButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onAgentPublishSettingsChange).not.toHaveBeenCalled();
    expect(onFlushActiveAgentDraft).not.toHaveBeenCalled();

    const indexInput = container.querySelector<HTMLInputElement>("#agent-retrieval-index");
    act(() => {
      if (!indexInput) return;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setValue?.call(indexInput, "alternate_memory_index");
      indexInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(onAgentPublishSettingsChange).toHaveBeenCalledWith(expect.objectContaining({
      retrievalContexts: [expect.objectContaining({
        sourceType: "long_turn_memory",
        projectId: "official-demo-project",
        resourceId: "codex-recovery-test",
        resourceType: "runtime-agent",
        indexId: "alternate_memory_index",
        limit: 8,
        scoreThreshold: 0,
        maxContextChars: 10000
      })]
    }));
    expect(onFlushActiveAgentDraft).toHaveBeenCalledWith("Base instructions", expect.objectContaining({
      publishSettings: expect.objectContaining({
        retrievalContexts: [expect.objectContaining({
          sourceType: "long_turn_memory",
          resourceId: "codex-recovery-test",
          resourceType: "runtime-agent"
        })]
      })
    }));
  });

  it("persists selected project files as deterministic document retrieval context", async () => {
    vi.mocked(drainLongTurnMemoryJobs).mockClear();
    vi.mocked(getLongTurnMemoryJob).mockClear();
    vi.mocked(listLongTurnProjectResourceFiles).mockClear();
    vi.mocked(listLongTurnProjectResources).mockClear();
    vi.mocked(startLongTurnMemoryProjectFilesJob).mockClear();
    const onAgentPublishSettingsChange = vi.fn();
    const onFlushActiveAgentDraft = vi.fn();
    const { container } = renderEditorConfigurationPanel({
      agentPublishSettings: {
        function: { enabled: false },
        retrievalContexts: [{
          contextId: "primary-long-turn-memory",
          sourceType: "long_turn_memory",
          title: "Long-term memory vector search",
          projectId: "legacy-project",
          indexId: "platform_long_turn_memory",
          limit: 5,
          scoreThreshold: 0,
          maxContextChars: 6000
        }]
      },
      onAgentPublishSettingsChange,
      onFlushActiveAgentDraft,
    });

    expect(container.textContent).not.toContain("Knowledge dataset");
    expect(container.textContent).not.toContain("Choose a long-term memory dataset");
    expect(container.textContent).not.toContain("Vector index");
    expect(container.textContent).not.toContain("Top K chunks");
    expect(container.textContent).not.toContain("Score threshold");
    expect(container.textContent).not.toContain("Context budget");

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(listLongTurnProjectResources).toHaveBeenCalledWith(
      "official-demo-project",
      20,
      undefined,
      expect.any(AbortSignal)
    );
    expect(listLongTurnProjectResourceFiles).toHaveBeenCalledWith(
      "official-demo-project",
      "resource-policy",
      100,
      undefined,
      expect.any(AbortSignal)
    );
    expect(listLongTurnProjectResourceFiles).toHaveBeenCalledWith(
      "official-demo-project",
      "resource-scans",
      100,
      undefined,
      expect.any(AbortSignal)
    );
    expect(container.textContent).toContain("Upload to this conversation");
    expect(container.textContent).toContain("Or choose project files");
    expect(container.textContent).toContain("teacher-guide.docx");
    expect(container.textContent).not.toContain("school-policy.pdf");
    expect(container.textContent).not.toContain("classroom-scan.png");
    expect(container.textContent).not.toContain("Unsupported");
    expect(container.textContent).not.toContain("Scanned attachments");
    expect(container.textContent).toContain("1/1 supported file(s) selected");

    const startButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Add document context"));
    expect(startButton).toBeTruthy();

    await act(async () => {
      startButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(startLongTurnMemoryProjectFilesJob).toHaveBeenCalledWith(
      {
        projectId: "official-demo-project",
        resourceId: "codex-recovery-test",
        resourceType: "runtime-agent",
        indexId: "platform_long_turn_memory"
      },
      {
        datasetId: "codex-recovery-test-document-context",
        title: "Current chatbot knowledge base",
        files: [{
          resourceId: "resource-policy",
          fileId: "file-guide-docx"
        }],
        limit: 1,
        embed: true
      }
    );
    expect(drainLongTurnMemoryJobs).toHaveBeenCalledWith(expect.objectContaining({
      projectId: "official-demo-project",
      resourceId: "codex-recovery-test"
    }), 1);
    expect(getLongTurnMemoryJob).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "official-demo-project",
        resourceId: "codex-recovery-test"
      }),
      "project-files-job"
    );
    expect(onAgentPublishSettingsChange).toHaveBeenCalledWith(expect.objectContaining({
      retrievalContexts: [expect.objectContaining({
        contextId: "primary-long-turn-memory",
        title: "Document context",
        projectId: "official-demo-project",
        resourceId: "codex-recovery-test",
        resourceType: "runtime-agent",
        datasetId: "codex-recovery-test-current-agent-knowledge-base"
      })]
    }));
    expect(onFlushActiveAgentDraft).toHaveBeenCalledWith(
      "Base instructions",
      expect.objectContaining({
        publishSettings: expect.objectContaining({
          retrievalContexts: [expect.objectContaining({
            title: "Document context",
            datasetId: "codex-recovery-test-current-agent-knowledge-base"
          })]
        })
      })
    );
  });

  it("deletes current-agent knowledge datasets before removing automatic retrieval", async () => {
    vi.mocked(deleteLongTurnMemoryDataset).mockClear();
    const onAgentPublishSettingsChange = vi.fn();
    const onFlushActiveAgentDraft = vi.fn();
    const { container } = renderEditorConfigurationPanel({
      agentPublishSettings: {
        function: { enabled: false },
        retrievalContexts: [{
          contextId: "primary-long-turn-memory",
          sourceType: "long_turn_memory",
          title: "Long-term memory vector search",
          projectId: "official-demo-project",
          resourceId: "codex-recovery-test",
          resourceType: "runtime-agent",
          indexId: "platform_long_turn_memory",
          limit: 5,
          scoreThreshold: 0,
          maxContextChars: 6000
        }]
      },
      onAgentPublishSettingsChange,
      onFlushActiveAgentDraft
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const configureButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Advanced retrieval settings"));
    expect(configureButton).toBeTruthy();

    await act(async () => {
      configureButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const deleteButton = container.querySelector('button[aria-label="Delete retrieval context"]');
    expect(deleteButton).toBeTruthy();

    await act(async () => {
      deleteButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(container.textContent).toContain("Delete 1 knowledge dataset(s) from this chatbot");

    const confirmButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Delete knowledge base"));
    expect(confirmButton).toBeTruthy();

    await act(async () => {
      confirmButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(deleteLongTurnMemoryDataset).toHaveBeenCalledWith({
      projectId: "official-demo-project",
      resourceId: "codex-recovery-test",
      resourceType: "runtime-agent",
      indexId: "platform_long_turn_memory"
    }, "school-policy");
    expect(onAgentPublishSettingsChange).toHaveBeenCalledWith(expect.objectContaining({
      retrievalContexts: []
    }));
    expect(onFlushActiveAgentDraft).toHaveBeenCalledWith("Base instructions", expect.objectContaining({
      publishSettings: expect.objectContaining({
        retrievalContexts: []
      })
    }));
  });

  it("renders saved instructions inside the editable prompt box", () => {
    const { container } = renderEditorConfigurationPanel({
      instructions: "Use the support policy before answering."
    });

    const editor = container.querySelector(".agent-studio-editor__instructions-editor");
    expect(editor?.textContent).toBe("Use the support policy before answering.");
    expect(editor?.getAttribute("data-empty")).toBe("false");
    expect(container.textContent).toContain("Chatbot instructions orchestrate the conversation");
    expect(container.textContent).toContain("Put repeatable business logic, field comparisons, and output contracts inside AIP Logic functions.");
  });

  it("normalizes deprecated tool reference labels inside saved instructions", () => {
    const onInstructionsChange = vi.fn();
    const { container } = renderEditorConfigurationPanel({
      instructions: "Use Call function before answering.",
      onInstructionsChange
    });

    const editor = container.querySelector(".agent-studio-editor__instructions-editor");
    expect(editor?.textContent).toBe("Use Call AIP Logic function before answering.");
    expect(onInstructionsChange).toHaveBeenCalledWith("Use Call AIP Logic function before answering.");
  });

  it("restores saved instructions after returning from a tool config panel", () => {
    const { container } = renderEditorConfigurationPanel({
      agentToolNames: ["agent.call_function"],
      instructions: "Keep this prompt visible after tool edits."
    });

    const toolButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Call AIP Logic function"));
    expect(toolButton).toBeTruthy();

    act(() => toolButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(container.querySelector(".agent-studio-editor__instructions-editor")).toBeNull();
    expect(container.textContent).toContain("How this reaches the model");
    expect(container.textContent).toContain("they are not merged into the chatbot instructions");

    const backButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Back");
    expect(backButton).toBeTruthy();

    act(() => backButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    const restoredEditor = container.querySelector(".agent-studio-editor__instructions-editor");
    expect(restoredEditor?.textContent).toBe("Keep this prompt visible after tool edits.");
    expect(restoredEditor?.getAttribute("data-empty")).toBe("false");
  });

  it("shows project resource tool status separately from curated reference bindings", () => {
    const resourceTools = renderEditorConfigurationPanel({
      agentToolNames: ["agent.list_project_resources", "agent.read_resource_file"]
    });
    expect(resourceTools.container.textContent).toContain("Project file access");
    expect(resourceTools.container.textContent).toContain("Current project files are available on demand through List project resources, Read resource file.");
    expect(resourceTools.container.textContent).not.toContain("No fixed reference sources are available for this project.");
    mountedRoots.splice(0).forEach(({ root, container }) => {
      act(() => root.unmount());
      container.remove();
    });

    const missingTools = renderEditorConfigurationPanel();
    expect(missingTools.container.textContent).toContain("Add List project resources and Read resource file if this chatbot should inspect current project files.");
    expect(missingTools.container.textContent).toContain("No fixed reference sources are available for this project.");
    mountedRoots.splice(0).forEach(({ root, container }) => {
      act(() => root.unmount());
      container.remove();
    });

    const bound = renderEditorConfigurationPanel({
      agentPublishSettings: {
        function: { enabled: false },
        knowledgeSources: [{
          sourceType: "dataset",
          sourceId: "dataset:project-a:equipment",
          title: "Equipment Dataset Guidance",
          description: "Operational thresholds"
        }]
      }
    });

    expect(bound.container.textContent).toContain("1 fixed reference source(s) will also be injected into this chatbot at runtime.");
    expect(bound.container.textContent).toContain("Bound source");
    expect(bound.container.textContent).toContain("Equipment Dataset Guidance");
  });

  it("closes the tool picker when clicking outside it", () => {
    const onToggleToolPicker = vi.fn();
    const { container } = renderEditorConfigurationPanel({
      onToggleToolPicker,
      toolPickerOpen: true,
      toolboxTools: {
        "platform.agent-studio": [searchToolDescriptor]
      }
    });

    const picker = container.querySelector(".agent-studio-editor__tool-picker");
    expect(picker).toBeTruthy();

    act(() => picker?.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(onToggleToolPicker).not.toHaveBeenCalled();

    act(() => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(onToggleToolPicker).toHaveBeenCalledTimes(1);
  });

  it("lists document tools in Add tool without presenting a hidden native tool mode", () => {
    const { container } = renderEditorConfigurationPanel({
      toolPickerOpen: true,
      toolboxTools: {
        "platform.agent-studio": [inspectExcelToolDescriptor, inspectPdfToolDescriptor]
      }
    });

    expect(container.textContent).toContain("Inspect Excel/table");
    expect(container.textContent).toContain("Inspect PDF/OCR text");
    expect(container.textContent).not.toContain("Native tool calling");
  });

  it("removes bound knowledge sources without changing instructions", () => {
    const onFlushActiveAgentDraft = vi.fn();
    const onAgentPublishSettingsChange = vi.fn();
    const { container } = renderEditorConfigurationPanel({
      agentPublishSettings: {
        function: { enabled: false },
        knowledgeSources: [{
          sourceType: "dataset",
          sourceId: "dataset:project-a:equipment",
          title: "Equipment Dataset Guidance",
          description: "Operational thresholds"
        }]
      },
      onAgentPublishSettingsChange,
      onFlushActiveAgentDraft
    });

    const unbindButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Unbind");
    expect(unbindButton).toBeTruthy();

    act(() => unbindButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(onAgentPublishSettingsChange).toHaveBeenCalledWith({
      function: { enabled: false },
      knowledgeSources: []
    });
    expect(onFlushActiveAgentDraft).toHaveBeenCalledWith("Base instructions", {
      publishSettings: {
      function: { enabled: false },
        knowledgeSources: []
      }
    });
  });
});

function aipControlSettings(): NonNullable<Parameters<typeof EditorConfigurationPanel>[0]["aipControl"]> {
  return {
    ok: true,
    kind: "aip_control_settings",
    generatedAt: "2026-07-04T00:00:00.000Z",
    settings: {
      version: 1,
      aipEnabled: true,
      palantirModelAccess: { mode: "everyone", groupIds: [] },
      registeredModelAccess: { mode: "everyone", groupIds: [] },
      allowExperimentalModels: false,
      geoRestriction: "global",
      defaultChatModelId: "runtime-default",
      defaultEmbeddingModelId: "embedding-test",
      defaultSpeechModelId: "",
      providerConnections: [{
        id: "openai_compatible",
        kind: "embedding",
        provider: "openai_compatible",
        displayName: "OpenAI-compatible",
        status: "enabled",
        apiBase: "https://api.example.test",
        updatedAt: "2026-07-04T00:00:00.000Z"
      }],
      registeredModels: [{
        id: "embedding-test",
        kind: "embedding",
        displayName: "Embedding Test",
        provider: "openai_compatible",
        model: "text-embedding-test-v1",
        status: "enabled",
        capabilities: ["embeddings"],
        updatedAt: "2026-07-04T00:00:00.000Z"
      }],
      updatedAt: "2026-07-04T00:00:00.000Z"
    },
    effective: {
      chatModelOptions: [],
      embeddingModelOptions: ["embedding-test"],
      defaultChatModel: null,
      defaultEmbeddingModel: "embedding-test",
      speechModelOptions: [],
      defaultSpeechModel: null,
      providerConnectionCount: 1,
      configuredProviderConnectionCount: 0,
      registeredModelCount: 1,
      enabledModelCount: 1,
      enabledChatModelCount: 0,
      enabledEmbeddingModelCount: 1,
      enabledSpeechModelCount: 0,
      registeredModelAccess: { mode: "everyone", groupIds: [] }
    }
  };
}
