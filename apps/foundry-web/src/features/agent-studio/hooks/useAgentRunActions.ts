import { useRef, type MutableRefObject } from "react";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentInteractionMode,
  PlatformAgentParameterInputValue,
  PlatformAgentRunResponse,
  PlatformAgentTestRunResponse,
  PlatformAgentConversationTurn
} from "#shared/agents";
import type { Selection } from "../../../shared/types";
import type { AipChatContentPart, AipSpeechSynthesisRequest } from "#shared/aip-control";
import {
  runtimeAgentBindingFromDraft,
  runtimeAgentRequestScope,
  type RuntimeAgentResourceBinding
} from "../model/resourceBinding";
import type { AgentRunProgressEvent } from "../model/types";
import { runAgentDraftStream } from "../services/agentStudioPersistence";
import {useAgentSupervision} from "./useAgentSupervision";

function officialStringParameterInputs(
  draft: PlatformAgentDraftRecord,
  values: Record<string, unknown> | undefined
): Record<string, PlatformAgentParameterInputValue> | undefined {
  if (!values || !Object.keys(values).length) return undefined;
  const inputs: Record<string, PlatformAgentParameterInputValue> = {};
  for (const [variableId, value] of Object.entries(values)) {
    const variable = draft.variables.find((candidate) => candidate.variableId === variableId);
    if (!variable || variable.kind !== "string" || typeof value !== "string") return undefined;
    inputs[variableId] = { type: "string", value };
  }
  return inputs;
}

export function useAgentRunActions({
  activeAgent,
  activeConversationId,
  activeKnowledgeSessionId = null,
  supervisionEnabled = false,
  supervisionIdentity = "",
  debugVariables,
  agentName,
  persistedEditorSnapshot,
  previewInput,
  runTranscriptTurns = [],
  projectRequiredMessage,
  testFailedMessage,
  isAutosaveBaseline,
  beginRunTranscript,
  clearRunSelection,
  failRunTranscript,
  finishRunTranscript,
  recordRunProgress,
  loadAgentRunHistory,
  onRunVariableUpdates,
  requestScopeStillCurrent,
  runRequestRef,
  saveActiveAgent,
  setAgentNotice,
  setLastTestRun,
  setPreviewInput,
  setTestingAgent
}: {
  activeAgent: PlatformAgentDraftRecord | null;
  activeConversationId: string;
  activeKnowledgeSessionId?: string | null;
  supervisionEnabled?: boolean;
  supervisionIdentity?: string;
  debugVariables?: Record<string, unknown>;
  agentName: string;
  persistedEditorSnapshot: string;
  previewInput: string;
  runTranscriptTurns?: Array<{ run?: PlatformAgentRunResponse | PlatformAgentTestRunResponse }>;
  projectRequiredMessage: string;
  testFailedMessage: string;
  isAutosaveBaseline: (snapshot: string) => boolean;
  beginRunTranscript: (input: string, toolNames: string[], imageUrls?: string[]) => void;
  clearRunSelection: () => void;
  failRunTranscript: (error: string) => void;
  finishRunTranscript: (run?: PlatformAgentTestRunResponse | PlatformAgentRunResponse) => void;
  recordRunProgress: (event: AgentRunProgressEvent) => void;
  loadAgentRunHistory: (agentId: string, binding: RuntimeAgentResourceBinding) => Promise<unknown>;
  onRunVariableUpdates?: (run: PlatformAgentRunResponse | PlatformAgentTestRunResponse) => void;
  requestScopeStillCurrent: (projectId: string | null, resourceId?: string) => boolean;
  runRequestRef: MutableRefObject<number>;
  saveActiveAgent: () => Promise<PlatformAgentDraftRecord | null>;
  setAgentNotice: (notice: string | null) => void;
  setLastTestRun: (run: PlatformAgentTestRunResponse | PlatformAgentRunResponse | null) => void;
  setPreviewInput: (input: string) => void;
  setTestingAgent: (testing: boolean) => void;
}) {
  const activeRunAbortRef = useRef<AbortController | null>(null);
  const latestPreviewInput = useRef(previewInput); latestPreviewInput.current = previewInput;
  const selectedScope = JSON.stringify([supervisionIdentity, activeAgent?.agentId, activeAgent?.projectId, activeAgent?.resourceId, activeConversationId, activeKnowledgeSessionId]);
  const latestScope = useRef(selectedScope); latestScope.current = selectedScope;
  const goalPreparation = useRef<symbol | null>(null);
  const preparationScope = useRef(selectedScope);
  if (preparationScope.current !== selectedScope) {preparationScope.current = selectedScope; goalPreparation.current = null;}
  const supervision = useAgentSupervision(activeAgent,activeConversationId,activeKnowledgeSessionId, {enabled: supervisionEnabled, identity: supervisionIdentity, prepareCreate: prepareGoalCreation, onAcceptedInput: text => {if (latestPreviewInput.current === text) setPreviewInput("");}});

  async function prepareGoalCreation(): Promise<boolean> {
    if (goalPreparation.current) return false;
    const binding = runtimeAgentBindingFromDraft(activeAgent);
    if (!binding) {supervision.rejectSubmission("binding"); return false;}
    if (isAutosaveBaseline(persistedEditorSnapshot)) return true;
    const preparation = Symbol("goal-save"); goalPreparation.current = preparation;
    try {
      const saved = await saveActiveAgent();
      if (latestScope.current !== selectedScope) return false;
      if (!saved) {supervision.rejectSubmission("save"); return false;}
      if (saved.agentId !== activeAgent?.agentId || saved.projectId !== binding.projectId || saved.resourceId !== binding.resourceId) {supervision.rejectSubmission("binding"); return false;}
      // Saving creates a draft; only the user's explicit publish makes it runnable as a Goal.
      if (saved.status !== "published") {supervision.rejectSubmission("publication"); return false;}
      return true;
    } catch {
      if (latestScope.current === selectedScope) supervision.rejectSubmission("save");
      return false;
    } finally {if (goalPreparation.current === preparation) goalPreparation.current = null;}
  }

  function cancelAgentRun(): void {
    runRequestRef.current += 1;
    activeRunAbortRef.current?.abort();
    activeRunAbortRef.current = null;
    setTestingAgent(false);
  }

  async function runAgentTest(options: {
    contentParts?: AipChatContentPart[];
    interactionMode?: PlatformAgentInteractionMode;
    input?: string;
    speech?: AipSpeechSynthesisRequest;
    transcriptInput?: string;
  } = {}): Promise<PlatformAgentRunResponse | PlatformAgentTestRunResponse | null> {
    if (options.interactionMode !== "voice") {
      const submittedInput = options.input ?? previewInput;
      const result = await supervision.submit(submittedInput);
      if (result.handled) {
        if (result.accepted && latestPreviewInput.current === submittedInput) setPreviewInput("");
        return null;
      }
    }
    cancelAgentRun();
    const requestId = runRequestRef.current;
    const draft = !activeAgent || !isAutosaveBaseline(persistedEditorSnapshot)
      ? await saveActiveAgent()
      : activeAgent;
    if (!draft || requestId !== runRequestRef.current) return null;
    const binding = runtimeAgentBindingFromDraft(draft);
    if (!binding) {
      setAgentNotice(projectRequiredMessage);
      return null;
    }
    const abortController = new AbortController();
    activeRunAbortRef.current = abortController;
    const requestProjectId = binding.projectId;
    const requestResourceId = binding.resourceId;
    const input = options.interactionMode === "voice"
      ? undefined
      : options.input?.trim() || previewInput.trim() || `Preview ${agentName}`;
    const transcriptInput = options.transcriptInput?.trim() || input || agentName;
    const conversationHistory: PlatformAgentConversationTurn[] = runTranscriptTurns
      .flatMap((turn) => turn.run && turn.run.input.trim() && turn.run.answer.trim()
        ? [{ input: turn.run.input, answer: turn.run.answer }]
        : [])
      .slice(-12);
    const imageUrls = options.contentParts?.flatMap(part => part.type === "image_url" ? [part.image_url.url] : []);
    beginRunTranscript(transcriptInput, draft.toolNames, imageUrls?.length ? imageUrls : undefined);
    setPreviewInput("");
    setLastTestRun(null);
    clearRunSelection();
    setAgentNotice(null);
    setTestingAgent(true);
    try {
      const parameterInputs = officialStringParameterInputs(draft, debugVariables);
      const response = await runAgentDraftStream({
        agentId: draft.agentId,
        binding,
        conversationId: activeConversationId,
        sessionId: activeKnowledgeSessionId ?? undefined,
        contentParts: options.contentParts,
        conversationHistory,
        interactionMode: options.interactionMode,
        input,
        onProgress: recordRunProgress,
        published: draft.status === "published",
        speech: options.speech,
        signal: abortController.signal,
        ...(parameterInputs ? { parameterInputs } : { variables: debugVariables })
      });
      if (
        requestId !== runRequestRef.current ||
        !requestScopeStillCurrent(requestProjectId, requestResourceId)
      ) return null;
      const scopedResponse = { ...response, ...runtimeAgentRequestScope(binding) };
      onRunVariableUpdates?.(scopedResponse);
      finishRunTranscript(scopedResponse);
      setLastTestRun(scopedResponse);
      if (scopedResponse.kind === "agent_run") {
        void loadAgentRunHistory(draft.agentId, binding).catch(() => {
          // The completed run response is authoritative. A secondary history refresh
          // must not delay or discard its answer or media outputs from the caller.
        });
      }
      return scopedResponse;
    } catch (error) {
      if (abortController.signal.aborted) return null;
      if (
        requestId !== runRequestRef.current ||
        !requestScopeStillCurrent(requestProjectId, requestResourceId)
      ) return null;
      const message = error instanceof Error ? error.message : testFailedMessage;
      failRunTranscript(message);
      setAgentNotice(message);
      return null;
    } finally {
      if (activeRunAbortRef.current === abortController) activeRunAbortRef.current = null;
      if (requestId === runRequestRef.current) setTestingAgent(false);
    }
  }

  function selectRunHistory({
    binding,
    run,
    onSelect
  }: {
    binding: RuntimeAgentResourceBinding | null;
    run: PlatformAgentRunResponse;
    onSelect: (selection: Selection) => void;
  }) {
    finishRunTranscript();
    setLastTestRun(run);
    setPreviewInput(run.input);
    clearRunSelection();
    onSelect({
      type: "agentRun",
      id: run.runId,
      payload: binding ? { ...run, ...runtimeAgentRequestScope(binding) } : run
    });
  }

  return {
    supervision,
    cancelAgentRun,
    runAgentTest,
    selectRunHistory
  };
}
