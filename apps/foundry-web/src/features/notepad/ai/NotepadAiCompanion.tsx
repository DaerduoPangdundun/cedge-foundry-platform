import { Button, Callout, Checkbox, HTMLSelect, Icon, Switch, Tag, TextArea } from "@blueprintjs/core";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  NOTEPAD_AI_PROTOCOL_VERSION,
  NOTEPAD_AI_REQUEST_KIND,
  type NotepadAiIntent,
  type NotepadAiAuditListResponse,
  type NotepadAiJobRecord,
  type NotepadAiProgressEvent,
  type NotepadAiProposal,
  type NotepadAiRequest
} from "#shared/notepad-ai";
import { useI18n } from "../../../i18n/context";
import { apiPost } from "../../../shared/api";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse
} from "../../../shared/types";
import type {
  NotepadAiInlineSuggestionPort,
  NotepadEditorContextSnapshot
} from "../editor/notepadEditorContracts";
import type { NotepadDocument } from "../model/notepadProjectResources";
import {
  cancelNotepadAiJob,
  createNotepadAiJob,
  generateNotepadAiProposal,
  generateNotepadAiProposalStream,
  getNotepadAiAudit,
  getNotepadAiJob,
  NotepadAiStreamingUnavailableError,
  recordNotepadAiProposalApplication,
  recordNotepadAiProposalApplicationPreparation
} from "./notepadAiClient";
import type { NotepadAiProposalApplicationPort } from "./notepadAiProposalModel";
import {
  notepadAiInlineCompletionCandidate,
  notepadAiInlineCompletionSignature,
  notepadAiInlineCompletionTarget
} from "./notepadAiInlineCompletion";
import { notepadAiProposalReviewItems } from "./notepadAiProposalReview";

const NOTEPAD_AI_ENABLED_STORAGE_KEY = "foundry.notepad.ai.enabled.v1";
const NOTEPAD_AI_AUDIT_READBACK_ATTEMPTS = 3;
const NOTEPAD_AI_REFERENCE_UPLOAD_MAX_FILES = 5;
const NOTEPAD_AI_REFERENCE_UPLOAD_MAX_BYTES = 7 * 1024 * 1024;
const NOTEPAD_AI_QUICK_ACTIONS = [
  { intent: "draft", label: "notepad.ai.quickContinue", instruction: "notepad.ai.quickContinueInstruction", selectionRequired: false },
  { intent: "rewrite", label: "notepad.ai.quickPolish", instruction: "notepad.ai.quickPolishInstruction", selectionRequired: true }
] as const satisfies ReadonlyArray<{
  intent: NotepadAiIntent;
  label: `notepad.ai.${string}`;
  instruction: `notepad.ai.${string}`;
  selectionRequired: boolean;
}>;

interface NotepadAiGenerateOverrides {
  intent: NotepadAiIntent;
  instruction: string;
  requestContext?: NotepadEditorContextSnapshot;
  retainProposal?: boolean;
  previousSuggestionTexts?: string[];
}

interface NotepadAiProposalRecipe {
  intent: NotepadAiIntent;
  instruction: string;
}

interface NotepadAiReferenceCandidate {
  projectId: string;
  resourceId: string;
  resourceType: string;
  title: string;
}

function isSupportedReferenceUpload(file: File): boolean {
  return file.type.startsWith("text/")
    || /\.(?:csv|docx|html?|json|md|markdown|odt|pdf|pptx|rtf|txt|xlsx|xml)$/iu.test(file.name);
}

async function referenceUploadFilePayload(file: File) {
  const contentBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read reference file."));
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      resolve(value.includes(",") ? value.slice(value.indexOf(",") + 1) : value);
    };
    reader.readAsDataURL(file);
  });
  return {
    fileName: file.name,
    ...(file.type ? { mimeType: file.type } : {}),
    sizeBytes: file.size,
    contentBase64
  };
}

function externalReferenceCandidate(resource: PlatformProjectResourceRecord): NotepadAiReferenceCandidate | null {
  if (resource.resourceType !== "upload-files" || resource.status === "archived") return null;
  if (resource.metadata?.notepadAiReference !== true || typeof resource.metadata?.plainText !== "string") return null;
  if (!resource.metadata.plainText.trim()) return null;
  return {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType,
    title: resource.name
  };
}

function readNotepadAiEnabled(): boolean {
  try {
    return globalThis.localStorage?.getItem(NOTEPAD_AI_ENABLED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function persistNotepadAiEnabled(enabled: boolean): void {
  try {
    globalThis.localStorage?.setItem(NOTEPAD_AI_ENABLED_STORAGE_KEY, String(enabled));
  } catch {
    // The capability still works for this session when browser storage is unavailable.
  }
}

async function readNotepadAiAuditUntil(
  projectId: string,
  documentId: string,
  containsRecord: (audit: NotepadAiAuditListResponse) => boolean,
  signal?: AbortSignal
): Promise<NotepadAiAuditListResponse> {
  let audit: NotepadAiAuditListResponse | null = null;
  for (let attempt = 0; attempt < NOTEPAD_AI_AUDIT_READBACK_ATTEMPTS; attempt += 1) {
    audit = await getNotepadAiAudit(projectId, documentId, signal);
    if (containsRecord(audit)) return audit;
    if (attempt + 1 < NOTEPAD_AI_AUDIT_READBACK_ATTEMPTS) {
      await waitForNotepadAiAuditReadback(25 * (attempt + 1), signal);
    }
  }
  return audit!;
}

async function waitForNotepadAiAuditReadback(delayMs: number, signal?: AbortSignal): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException("Notepad AI audit readback was canceled.", "AbortError"));
    };
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function NotepadAiCompanion({
  applicationPort,
  context,
  document,
  inlineSuggestionPort,
  referenceDocuments = []
}: {
  applicationPort: NotepadAiProposalApplicationPort | null;
  context: NotepadEditorContextSnapshot | null;
  document: NotepadDocument;
  inlineSuggestionPort: NotepadAiInlineSuggestionPort | null;
  referenceDocuments?: NotepadDocument[];
}) {
  const i18n = useI18n();
  const [enabled, setEnabled] = useState(readNotepadAiEnabled);
  const [open, setOpen] = useState(false);
  const [intent, setIntent] = useState<NotepadAiIntent>("draft");
  const [instruction, setInstruction] = useState("");
  const [allowPlatformTools, setAllowPlatformTools] = useState(false);
  const [selectedReferenceIds, setSelectedReferenceIds] = useState<string[]>([]);
  const [referenceScopeOpen, setReferenceScopeOpen] = useState(false);
  const [externalReferences, setExternalReferences] = useState<NotepadAiReferenceCandidate[]>([]);
  const [uploadingReference, setUploadingReference] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<NotepadAiProgressEvent | null>(null);
  const [proposal, setProposal] = useState<NotepadAiProposal | null>(null);
  const [proposalContext, setProposalContext] = useState<NotepadEditorContextSnapshot | null>(null);
  const [proposalRecipe, setProposalRecipe] = useState<NotepadAiProposalRecipe | null>(null);
  const [job, setJob] = useState<NotepadAiJobRecord | null>(null);
  const [selectedOperationIds, setSelectedOperationIds] = useState<string[]>([]);
  const [applying, setApplying] = useState(false);
  const [inlineRunning, setInlineRunning] = useState(false);
  const [inlineFailed, setInlineFailed] = useState(false);
  const [applicationMessage, setApplicationMessage] = useState<string | null>(null);
  const [auditSummary, setAuditSummary] = useState<{ proposals: number; applications: number } | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enabledRef = useRef(enabled);
  const aiRequestEpochRef = useRef(0);
  const activeGenerationAbortRef = useRef<AbortController | null>(null);
  const activeApplicationAbortRef = useRef<AbortController | null>(null);
  const inlineGenerationAbortRef = useRef<AbortController | null>(null);
  const inlineSuggestionPortRef = useRef(inlineSuggestionPort);
  const referenceUploadInputRef = useRef<HTMLInputElement | null>(null);
  const contextRef = useRef(context);
  const lastInlineContextSignatureRef = useRef<string | null>(null);
  const lastInlineSuggestionRef = useRef<{ signature: string; text: string } | null>(null);
  const resourceId = document.resourceId;
  const eligibleReferenceResources = useMemo<NotepadAiReferenceCandidate[]>(
    () => [
      ...referenceDocuments
        .filter((candidate) => candidate.resourceId && candidate.resourceId !== resourceId)
        .map((candidate) => ({
          projectId: candidate.projectId,
          resourceId: candidate.resourceId!,
          resourceType: "runtime-notepad",
          title: candidate.title
        })),
      ...externalReferences
    ],
    [externalReferences, referenceDocuments, resourceId]
  );
  const proposalCheck = proposal && applicationPort ? applicationPort.check(proposal) : null;
  const proposalReviewItems = useMemo(
    () => proposal ? notepadAiProposalReviewItems(proposal, proposalContext) : [],
    [proposal, proposalContext]
  );
  const jobTerminal = job ? ["succeeded", "failed", "canceled"].includes(job.status) : false;
  const hasSelection = Boolean(context?.selectionReplacements?.length && context.selection.selectedText.trim());
  const continuationTarget = useMemo(
    () => notepadAiInlineCompletionTarget(context),
    [context]
  );
  const inlineContextSignature = useMemo(
    () => notepadAiInlineCompletionSignature(resourceId, context),
    [context, resourceId]
  );
  enabledRef.current = enabled;
  inlineSuggestionPortRef.current = inlineSuggestionPort;
  contextRef.current = context;

  useEffect(() => {
    const eligibleIds = new Set(eligibleReferenceResources.map((candidate) => candidate.resourceId));
    setSelectedReferenceIds((current) => {
      const filtered = current.filter((id) => eligibleIds.has(id));
      return allowPlatformTools && !filtered.length ? [...eligibleIds] : filtered;
    });
  }, [allowPlatformTools, eligibleReferenceResources]);

  useEffect(() => {
    aiRequestEpochRef.current += 1;
    activeGenerationAbortRef.current?.abort();
    activeGenerationAbortRef.current = null;
    activeApplicationAbortRef.current?.abort();
    activeApplicationAbortRef.current = null;
    setRunning(false);
    setProgress(null);
    setProposal(null);
    setProposalContext(null);
    setProposalRecipe(null);
    setJob(null);
    setSelectedOperationIds([]);
    setApplying(false);
    setApplicationMessage(null);
    setAuditSummary(null);
    setAuditLoading(false);
    setReferenceScopeOpen(false);
    setExternalReferences([]);
    setUploadingReference(false);
    setError(null);
    lastInlineContextSignatureRef.current = null;
    lastInlineSuggestionRef.current = null;
    inlineGenerationAbortRef.current?.abort();
    inlineGenerationAbortRef.current = null;
    setInlineRunning(false);
    setInlineFailed(false);
    inlineSuggestionPortRef.current?.clear();
  }, [resourceId]);

  useEffect(() => () => {
    aiRequestEpochRef.current += 1;
    activeGenerationAbortRef.current?.abort();
    activeApplicationAbortRef.current?.abort();
    inlineGenerationAbortRef.current?.abort();
    inlineSuggestionPortRef.current?.clear();
  }, []);

  useEffect(() => {
    inlineGenerationAbortRef.current?.abort();
    inlineGenerationAbortRef.current = null;
    setInlineRunning(false);
    setInlineFailed(false);
    inlineSuggestionPort?.clear();
    const requestContext = contextRef.current;
    if (!enabled || running || applying || !inlineContextSignature || !requestContext
      || !resourceId || !inlineSuggestionPort || !applicationPort) return;
    if (lastInlineContextSignatureRef.current === inlineContextSignature) return;
    const controller = new AbortController();
    inlineGenerationAbortRef.current = controller;
    const timer = globalThis.setTimeout(() => {
      if (!enabledRef.current || controller.signal.aborted) return;
      lastInlineContextSignatureRef.current = inlineContextSignature;
      void requestInlineCompletion(
        requestContext,
        inlineContextSignature,
        inlineSuggestionPort,
        applicationPort,
        controller
      );
    }, 1_200);
    return () => {
      globalThis.clearTimeout(timer);
      controller.abort();
      if (inlineGenerationAbortRef.current === controller) inlineGenerationAbortRef.current = null;
      inlineSuggestionPort.clear();
    };
  }, [
    applicationPort,
    applying,
    document.projectId,
    enabled,
    i18n.locale,
    inlineContextSignature,
    inlineSuggestionPort,
    resourceId,
    running
  ]);

  useEffect(() => {
    if (!inlineRunning) return;
    const cancelInlineContinuation = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target;
      if (!(target instanceof Element) || !target.closest(".notepad-prosemirror")) return;
      event.preventDefault();
      event.stopPropagation();
      lastInlineContextSignatureRef.current = inlineContextSignature;
      inlineGenerationAbortRef.current?.abort();
      inlineGenerationAbortRef.current = null;
      setInlineRunning(false);
      setInlineFailed(false);
      inlineSuggestionPortRef.current?.clear();
    };
    globalThis.document.addEventListener("keydown", cancelInlineContinuation, true);
    return () => globalThis.document.removeEventListener("keydown", cancelInlineContinuation, true);
  }, [inlineContextSignature, inlineRunning]);

  useEffect(() => {
    if (!open || !proposal) return;
    const handleProposalShortcut = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || event.key !== "Enter"
        || (!event.ctrlKey && !event.metaKey) || event.altKey) return;
      if (event.shiftKey) {
        if (running || applying || !proposalRecipe || proposalCheck?.status !== "applicable") return;
        event.preventDefault();
        event.stopPropagation();
        regenerateProposal();
        return;
      }
      if (running || applying || !selectedOperationIds.length || proposalCheck?.status !== "applicable") return;
      event.preventDefault();
      event.stopPropagation();
      void applySelectedOperations();
    };
    globalThis.document.addEventListener("keydown", handleProposalShortcut, true);
    return () => globalThis.document.removeEventListener("keydown", handleProposalShortcut, true);
  }, [
    applying,
    open,
    proposal,
    proposalCheck?.status,
    proposalRecipe,
    running,
    selectedOperationIds.length
  ]);

  async function requestInlineCompletion(
    requestContext: NotepadEditorContextSnapshot,
    requestSignature: string,
    suggestionPort: NotepadAiInlineSuggestionPort,
    proposalApplicationPort: NotepadAiProposalApplicationPort,
    controller: AbortController
  ): Promise<void> {
    const target = notepadAiInlineCompletionTarget(requestContext);
    if (!target || !resourceId) return;
    const previousSuggestion = lastInlineSuggestionRef.current?.signature === requestSignature
      ? lastInlineSuggestionRef.current.text
      : null;
    setInlineRunning(true);
    setInlineFailed(false);
    setError(null);
    const request: NotepadAiRequest = {
      kind: NOTEPAD_AI_REQUEST_KIND,
      protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
      requestId: `notepad-ai-inline-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`,
      projectId: document.projectId,
      documentId: resourceId,
      runMode: "quick",
      intent: "draft",
      instruction: i18n.t("notepad.ai.quickContinueInstruction"),
      locale: i18n.locale,
      revision: requestContext.revision,
      selection: requestContext.selection,
      nearbyText: requestContext.nearbyText,
      outline: requestContext.outline,
      targetNodes: requestContext.targetNodes.filter((node) => node.nodeId === target.nodeId),
      cursorInsertion: target,
      ...(previousSuggestion ? { previousSuggestionTexts: [previousSuggestion] } : {}),
      allowedOperations: ["replaceText"],
      allowPlatformTools: false,
      maxProposalOperations: 1
    };
    let retryAttempted = false;
    try {
      let nextProposal: NotepadAiProposal | null = null;
      let activeRequest = request;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          try {
            nextProposal = await generateNotepadAiProposalStream(activeRequest, () => undefined, controller.signal);
          } catch (cause) {
            if (!(cause instanceof NotepadAiStreamingUnavailableError)) throw cause;
            if (controller.signal.aborted) return;
            nextProposal = await generateNotepadAiProposal(activeRequest, controller.signal);
          }
          break;
        } catch (cause) {
          const requestIsCurrent = enabledRef.current
            && !controller.signal.aborted
            && lastInlineContextSignatureRef.current === requestSignature;
          if (attempt !== 0 || !requestIsCurrent || !isNotepadAiRecoverableContinuationError(cause)) {
            throw cause;
          }
          retryAttempted = true;
          activeRequest = {
            ...request,
            requestId: `notepad-ai-inline-retry-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`,
            instruction: `${request.instruction}\n\n${i18n.t("notepad.ai.inlineRetryInstruction")}`
          };
        }
      }
      if (!nextProposal) return;
      if (!enabledRef.current || controller.signal.aborted
        || lastInlineContextSignatureRef.current !== requestSignature) return;
      const check = proposalApplicationPort.check(nextProposal);
      const candidate = notepadAiInlineCompletionCandidate(nextProposal, requestContext, check);
      if (!candidate) {
        setInlineFailed(true);
        setError(i18n.t("notepad.ai.inlineRejected"));
        return;
      }
      const shown = suggestionPort.show({
        id: nextProposal.proposalId,
        keyboardHint: i18n.t("notepad.ai.inlineKeyboardHint"),
        text: candidate.text,
        expectedPosition: requestContext.selection.from,
        onAccept: () => {
          if (!enabledRef.current) return;
          lastInlineSuggestionRef.current = null;
          void applyInlineOperation(nextProposal, candidate.operationId, proposalApplicationPort);
        },
        onDismiss: () => {
          lastInlineContextSignatureRef.current = requestSignature;
        }
      });
      if (shown) {
        lastInlineSuggestionRef.current = { signature: requestSignature, text: candidate.text };
      }
    } catch (cause) {
      if (controller.signal.aborted || isAbortError(cause)) return;
      setInlineFailed(true);
      setError(retryAttempted
        ? i18n.t("notepad.ai.inlineRetryFailed")
        : isNotepadAiUngroundedContinuationError(cause)
          ? i18n.t("notepad.ai.inlineUngrounded")
          : notepadAiErrorMessage(
            cause,
            i18n.t("notepad.ai.credentialMissing"),
            i18n.t("notepad.ai.error")
          ));
    } finally {
      if (inlineGenerationAbortRef.current === controller) {
        inlineGenerationAbortRef.current = null;
        setInlineRunning(false);
      }
    }
  }

  function requestManualInlineCompletion(): void {
    const requestContext = contextRef.current;
    const requestSignature = notepadAiInlineCompletionSignature(resourceId, requestContext);
    const suggestionPort = inlineSuggestionPortRef.current;
    if (!enabledRef.current || running || applying || inlineRunning || !requestContext
      || !requestSignature || !suggestionPort || !applicationPort) return;
    setIntent("draft");
    setInstruction(i18n.t("notepad.ai.quickContinueInstruction"));
    lastInlineContextSignatureRef.current = requestSignature;
    inlineGenerationAbortRef.current?.abort();
    suggestionPort.clear();
    const controller = new AbortController();
    inlineGenerationAbortRef.current = controller;
    void requestInlineCompletion(
      requestContext,
      requestSignature,
      suggestionPort,
      applicationPort,
      controller
    );
  }

  async function generate(overrides?: NotepadAiGenerateOverrides): Promise<void> {
    const requestedIntent = overrides?.intent ?? intent;
    const requestedInstruction = overrides?.instruction ?? instruction;
    const requestContext = overrides?.requestContext ?? context;
    const selectionReplacementTargets = requestedIntent === "rewrite"
      ? requestContext?.selectionReplacements ?? null
      : null;
    const normalizedInstruction = requestedInstruction.trim();
    if (!enabledRef.current || !requestContext || !resourceId || !normalizedInstruction || running
      || (requestedIntent === "rewrite" && !selectionReplacementTargets?.length)) return;
    const normalized = normalizedInstruction;
    const requestAllowsPlatformTools = selectionReplacementTargets ? false : allowPlatformTools;
    lastInlineContextSignatureRef.current = inlineContextSignature;
    inlineGenerationAbortRef.current?.abort();
    inlineGenerationAbortRef.current = null;
    setInlineRunning(false);
    setInlineFailed(false);
    inlineSuggestionPortRef.current?.clear();
    if (overrides) {
      setIntent(requestedIntent);
      setInstruction(requestedInstruction);
    }
    const requestEpoch = aiRequestEpochRef.current;
    const controller = new AbortController();
    activeGenerationAbortRef.current?.abort();
    activeGenerationAbortRef.current = controller;
    const requestIsCurrent = (): boolean => enabledRef.current
      && aiRequestEpochRef.current === requestEpoch
      && !controller.signal.aborted;
    setRunning(true);
    setError(null);
    if (!overrides?.retainProposal) {
      setProposal(null);
      setProposalContext(null);
      setProposalRecipe(null);
    }
    setJob(null);
    setApplicationMessage(null);
    setProgress(null);
    let polishRetryAttempted = false;
    try {
      let request: NotepadAiRequest = {
        kind: NOTEPAD_AI_REQUEST_KIND,
        protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
        requestId: `notepad-ai-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`,
        projectId: document.projectId,
        documentId: resourceId,
        runMode: requestedIntent === "research" ? "job" : "quick",
        intent: requestedIntent,
        instruction: normalized,
        locale: i18n.locale,
        revision: requestContext.revision,
        selection: requestContext.selection,
        nearbyText: requestContext.nearbyText,
        outline: requestContext.outline,
        targetNodes: selectionReplacementTargets
          ? requestContext.targetNodes.filter((node) => selectionReplacementTargets
            .some((target) => target.nodeId === node.nodeId))
          : requestContext.targetNodes,
        ...(selectionReplacementTargets ? { selectionReplacements: selectionReplacementTargets } : {}),
        ...(selectionReplacementTargets && overrides?.previousSuggestionTexts
          ? { previousSuggestionTexts: overrides.previousSuggestionTexts }
          : {}),
        ...(requestAllowsPlatformTools ? {
          referencedResources: eligibleReferenceResources
            .filter((candidate) => selectedReferenceIds.includes(candidate.resourceId))
        } : {}),
        allowedOperations: selectionReplacementTargets
          ? ["replaceText"]
          : requestedIntent === "research"
          ? ["insertBlocks"]
          : requestedIntent === "draft" || requestedIntent === "expand"
            ? ["insertBlocks", "replaceText"]
            : ["replaceText"],
        allowPlatformTools: requestAllowsPlatformTools,
        maxProposalOperations: selectionReplacementTargets?.length ?? 8
      };
      if (request.runMode === "job") {
        const nextJob = await createNotepadAiJob(request, controller.signal);
        if (!requestIsCurrent()) return;
        setJob(nextJob);
        setApplicationMessage(i18n.t("notepad.ai.jobQueued"));
        return;
      }
      const requestProposal = async (candidate: NotepadAiRequest): Promise<NotepadAiProposal> => {
        try {
          return await generateNotepadAiProposalStream(candidate, (event) => {
            if (requestIsCurrent()) setProgress(event);
          }, controller.signal);
        } catch (cause) {
          if (!(cause instanceof NotepadAiStreamingUnavailableError)) throw cause;
          if (!requestIsCurrent()) throw new DOMException("Notepad AI generation was canceled.", "AbortError");
          return await generateNotepadAiProposal(candidate, controller.signal);
        }
      };
      let nextProposal: NotepadAiProposal;
      try {
        nextProposal = await requestProposal(request);
      } catch (cause) {
        const currentContext = contextRef.current;
        if (requestedIntent !== "rewrite"
          || !isNotepadAiRecoverablePolishError(cause)
          || !requestIsCurrent()
          || !applicationPort
          || !notepadAiPolishRetryContextMatches(
            requestContext,
            currentContext,
            applicationPort.currentRevision()
          )) throw cause;
        setApplicationMessage(i18n.t("notepad.ai.polishRetrying"));
        setProgress(null);
        polishRetryAttempted = true;
        const unchangedSourceSegments = isNotepadAiPolishNoChangeError(cause)
          && !request.previousSuggestionTexts
          ? notepadAiPolishSourceSegments(request)
          : null;
        request = {
          ...request,
          requestId: `notepad-ai-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`,
          instruction: `${normalized}\n\n${i18n.t("notepad.ai.polishRetryInstruction")}`,
          ...(unchangedSourceSegments ? { previousSuggestionTexts: unchangedSourceSegments } : {})
        };
        nextProposal = await requestProposal(request);
      }
      if (!requestIsCurrent()) return;
      setProposal(nextProposal);
      setProposalContext(requestContext);
      setProposalRecipe({ intent: requestedIntent, instruction: normalized });
      const check = applicationPort?.check(nextProposal);
      setSelectedOperationIds(check?.applicableOperationIds ?? []);
      setApplicationMessage(null);
    } catch (cause) {
      if (!requestIsCurrent() || (cause instanceof DOMException && cause.name === "AbortError")) return;
      const message = cause instanceof Error ? cause.message : "";
      setApplicationMessage(null);
      setError(polishRetryAttempted
        ? i18n.t("notepad.ai.polishRetryFailed")
        : isNotepadAiPolishSemanticDriftError(cause)
          ? i18n.t("notepad.ai.polishSemanticDrift")
        : isNotepadAiPolishNoChangeError(cause)
          ? i18n.t("notepad.ai.polishNoChange")
        : /api key|credential|凭据/iu.test(message)
          ? i18n.t("notepad.ai.credentialMissing")
          : message || i18n.t("notepad.ai.error"));
    } finally {
      if (activeGenerationAbortRef.current === controller) activeGenerationAbortRef.current = null;
      if (aiRequestEpochRef.current === requestEpoch) setRunning(false);
    }
  }

  function cancelGeneration(): void {
    const controller = activeGenerationAbortRef.current;
    if (!controller || controller.signal.aborted) return;
    controller.abort();
    setRunning(false);
    setProgress(null);
    setError(null);
    setApplicationMessage(i18n.t("notepad.ai.generationCanceled"));
  }

  async function refreshJob(): Promise<void> {
    if (!enabledRef.current || !job || running) return;
    const requestEpoch = aiRequestEpochRef.current;
    const requestIsCurrent = (): boolean => enabledRef.current && aiRequestEpochRef.current === requestEpoch;
    setRunning(true);
    setError(null);
    try {
      const next = await getNotepadAiJob(job.projectId, job.documentId, job.jobId);
      if (!requestIsCurrent()) return;
      setJob(next);
      if (next.status === "succeeded" && next.proposalId) {
        const audit = await getNotepadAiAudit(next.projectId, next.documentId);
        if (!requestIsCurrent()) return;
        const completedProposal = audit.proposals.find((record) => record.proposal.proposalId === next.proposalId)?.proposal;
        if (!completedProposal) throw new Error("Completed Notepad AI job proposal audit was not found");
        setProposal(completedProposal);
        setProposalContext(context);
        setProposalRecipe(null);
        const check = applicationPort?.check(completedProposal);
        setSelectedOperationIds(check?.applicableOperationIds ?? []);
        setAuditSummary({ proposals: audit.proposals.length, applications: audit.applications.length });
      }
    } catch (cause) {
      if (!requestIsCurrent()) return;
      setError(cause instanceof Error ? cause.message : i18n.t("notepad.ai.error"));
    } finally {
      if (requestIsCurrent()) setRunning(false);
    }
  }

  async function cancelJob(): Promise<void> {
    if (!enabledRef.current || !job || running || ["succeeded", "failed", "canceled"].includes(job.status)) return;
    const requestEpoch = aiRequestEpochRef.current;
    const requestIsCurrent = (): boolean => enabledRef.current && aiRequestEpochRef.current === requestEpoch;
    setRunning(true);
    setError(null);
    try {
      const canceledJob = await cancelNotepadAiJob(job.projectId, job.documentId, job.jobId);
      if (requestIsCurrent()) setJob(canceledJob);
    } catch (cause) {
      if (!requestIsCurrent()) return;
      setError(cause instanceof Error ? cause.message : i18n.t("notepad.ai.error"));
    } finally {
      if (requestIsCurrent()) setRunning(false);
    }
  }

  async function applySelectedOperations(): Promise<void> {
    if (!enabledRef.current || !proposal || !applicationPort || !selectedOperationIds.length || applying) return;
    setApplying(true);
    setApplicationMessage(null);
    try {
      const result = await applyGovernedProposal(proposal, selectedOperationIds, applicationPort);
      if (!enabledRef.current) return;
      if (result.appliedOperationIds.length) {
        setApplicationMessage(i18n.t("notepad.ai.appliedAndAudited", { count: result.appliedOperationIds.length }));
        setSelectedOperationIds([]);
        setProposal(null);
        setProposalContext(null);
        setProposalRecipe(null);
      } else {
        setApplicationMessage(i18n.t("notepad.ai.noLongerApplicable"));
      }
    } catch (cause) {
      if (!enabledRef.current || isAbortError(cause)) return;
      setError(cause instanceof Error ? cause.message : i18n.t("notepad.ai.error"));
      setSelectedOperationIds([]);
      setProposal(null);
      setProposalContext(null);
      setProposalRecipe(null);
    } finally {
      setApplying(false);
    }
  }

  function discardProposal(): void {
    setProposal(null);
    setProposalContext(null);
    setProposalRecipe(null);
    setSelectedOperationIds([]);
    setApplicationMessage(null);
  }

  function regenerateProposal(): void {
    if (!proposal || !proposalContext || !proposalRecipe || !applicationPort || running || applying) return;
    if (applicationPort.check(proposal).status !== "applicable") {
      setApplicationMessage(i18n.t("notepad.ai.regenerateUnavailable"));
      return;
    }
    const previousSuggestionTexts = proposalRecipe.intent === "rewrite"
      ? proposal.operations.map((operation) => operation.type === "replaceText" ? operation.text : null)
      : null;
    if (previousSuggestionTexts?.some((text) => text === null)) {
      setApplicationMessage(i18n.t("notepad.ai.regenerateUnavailable"));
      return;
    }
    void generate({
      intent: proposalRecipe.intent,
      instruction: proposalRecipe.instruction,
      requestContext: proposalContext,
      retainProposal: true,
      ...(previousSuggestionTexts
        ? { previousSuggestionTexts: previousSuggestionTexts as string[] }
        : {})
    });
  }

  async function applyInlineOperation(
    inlineProposal: NotepadAiProposal,
    operationId: string,
    proposalApplicationPort: NotepadAiProposalApplicationPort
  ): Promise<void> {
    if (!enabledRef.current) return;
    setApplying(true);
    setApplicationMessage(null);
    try {
      const result = await applyGovernedProposal(inlineProposal, [operationId], proposalApplicationPort);
      if (!enabledRef.current) return;
      if (result.appliedOperationIds.length) {
        setApplicationMessage(i18n.t("notepad.ai.appliedAndAudited", { count: result.appliedOperationIds.length }));
      } else {
        setApplicationMessage(i18n.t("notepad.ai.noLongerApplicable"));
      }
    } catch (cause) {
      if (!enabledRef.current || isAbortError(cause)) return;
      setError(cause instanceof Error ? cause.message : i18n.t("notepad.ai.error"));
    } finally {
      setApplying(false);
    }
  }

  async function applyGovernedProposal(
    reviewedProposal: NotepadAiProposal,
    operationIds: readonly string[],
    proposalApplicationPort: NotepadAiProposalApplicationPort
  ) {
    const applicationId = `notepad-ai-application-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`;
    const controller = new AbortController();
    activeApplicationAbortRef.current?.abort();
    activeApplicationAbortRef.current = controller;
    try {
      await recordNotepadAiProposalApplicationPreparation({
        applicationId,
        proposalId: reviewedProposal.proposalId,
        projectId: reviewedProposal.projectId,
        documentId: reviewedProposal.documentId,
        acceptedOperationIds: [...operationIds],
        baseRevision: reviewedProposal.baseRevision,
        preparedAt: new Date().toISOString()
      }, controller.signal);
      const preparedAudit = await readNotepadAiAuditUntil(
        reviewedProposal.projectId,
        reviewedProposal.documentId,
        (audit) => audit.applicationPreparations.some((preparation) => preparation.applicationId === applicationId),
        controller.signal
      );
      if (!preparedAudit.applicationPreparations.some((preparation) => preparation.applicationId === applicationId)) {
        throw new Error("Notepad AI application preparation could not be read back");
      }
      if (!enabledRef.current || controller.signal.aborted) {
        throw new DOMException("The AI continuation was disabled before document commit.", "AbortError");
      }
      const result = await proposalApplicationPort.apply(
        reviewedProposal,
        operationIds,
        { signal: controller.signal }
      );
      if (!result.appliedOperationIds.length) return result;

      // Once the document transaction is committed, disabling AI must not leave
      // the accepted mutation without its immutable final audit record.
      if (activeApplicationAbortRef.current === controller) activeApplicationAbortRef.current = null;
      await recordNotepadAiProposalApplication({
        applicationId,
        proposalId: reviewedProposal.proposalId,
        projectId: reviewedProposal.projectId,
        documentId: reviewedProposal.documentId,
        acceptedOperationIds: result.appliedOperationIds,
        baseRevision: reviewedProposal.baseRevision,
        appliedRevision: proposalApplicationPort.currentRevision(),
        appliedAt: new Date().toISOString()
      });
      const audit = await readNotepadAiAuditUntil(
        reviewedProposal.projectId,
        reviewedProposal.documentId,
        (candidate) => candidate.applications.some((application) => application.applicationId === applicationId)
      );
      if (!audit.applications.some((application) => application.applicationId === applicationId)) {
        throw new Error("Notepad AI application audit could not be read back");
      }
      if (enabledRef.current) {
        setAuditSummary({ proposals: audit.proposals.length, applications: audit.applications.length });
      }
      return result;
    } finally {
      if (activeApplicationAbortRef.current === controller) activeApplicationAbortRef.current = null;
    }
  }

  async function loadAuditSummary(): Promise<void> {
    if (!enabledRef.current || !resourceId || auditLoading) return;
    const requestEpoch = aiRequestEpochRef.current;
    const requestIsCurrent = (): boolean => enabledRef.current && aiRequestEpochRef.current === requestEpoch;
    setAuditLoading(true);
    setError(null);
    try {
      const audit = await getNotepadAiAudit(document.projectId, resourceId);
      if (requestIsCurrent()) {
        setAuditSummary({ proposals: audit.proposals.length, applications: audit.applications.length });
      }
    } catch (cause) {
      if (!requestIsCurrent()) return;
      setError(cause instanceof Error ? cause.message : i18n.t("notepad.ai.error"));
    } finally {
      if (requestIsCurrent()) setAuditLoading(false);
    }
  }

  function setAiEnabled(next: boolean): void {
    enabledRef.current = next;
    setEnabled(next);
    persistNotepadAiEnabled(next);
    if (!next) {
      aiRequestEpochRef.current += 1;
      activeGenerationAbortRef.current?.abort();
      activeGenerationAbortRef.current = null;
      activeApplicationAbortRef.current?.abort();
      activeApplicationAbortRef.current = null;
      inlineGenerationAbortRef.current?.abort();
      inlineGenerationAbortRef.current = null;
      setInlineRunning(false);
      setInlineFailed(false);
      inlineSuggestionPortRef.current?.clear();
      lastInlineContextSignatureRef.current = null;
      lastInlineSuggestionRef.current = null;
      if (job && !["succeeded", "failed", "canceled"].includes(job.status)) {
        void cancelNotepadAiJob(job.projectId, job.documentId, job.jobId).catch(() => undefined);
      }
      setRunning(false);
      setProgress(null);
      setProposal(null);
      setProposalContext(null);
      setProposalRecipe(null);
      setJob(null);
      setSelectedOperationIds([]);
      setApplying(false);
      setApplicationMessage(null);
      setAuditSummary(null);
      setAuditLoading(false);
      setAllowPlatformTools(false);
      setSelectedReferenceIds([]);
      setReferenceScopeOpen(false);
      setError(null);
    }
  }

  function togglePlatformKnowledge(): void {
    if (!enabledRef.current) return;
    const next = !allowPlatformTools;
    setAllowPlatformTools(next);
    if (!next) setReferenceScopeOpen(false);
    if (next && !selectedReferenceIds.length) {
      setSelectedReferenceIds(eligibleReferenceResources.map((candidate) => candidate.resourceId));
    }
  }

  async function handleReferenceUpload(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!files.length || uploadingReference) return;
    const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    if (files.length > NOTEPAD_AI_REFERENCE_UPLOAD_MAX_FILES
      || totalBytes > NOTEPAD_AI_REFERENCE_UPLOAD_MAX_BYTES
      || files.some((file) => !isSupportedReferenceUpload(file))) {
      setError(i18n.t("notepad.ai.referenceUploadUnsupported"));
      return;
    }
    const requestEpoch = aiRequestEpochRef.current;
    const requestIsCurrent = (): boolean => enabledRef.current && aiRequestEpochRef.current === requestEpoch;
    setUploadingReference(true);
    setError(null);
    try {
      const response = await apiPost<PlatformProjectResourceResponse>(
        `/api/projects/${encodeURIComponent(document.projectId)}/resources/${encodeURIComponent(resourceId!)}/notepad-ai/references`,
        {
          files: await Promise.all(files.map(referenceUploadFilePayload))
        }
      );
      if (!requestIsCurrent()) return;
      const candidate = externalReferenceCandidate(response.resource);
      if (!candidate) throw new Error(i18n.t("notepad.ai.referenceUploadUnsupported"));
      setExternalReferences((current) => [...current.filter((item) => item.resourceId !== candidate.resourceId), candidate]);
      setSelectedReferenceIds((current) => current.includes(candidate.resourceId)
        ? current
        : [...current, candidate.resourceId]);
      setAllowPlatformTools(true);
      setReferenceScopeOpen(true);
      setApplicationMessage(i18n.t("notepad.ai.referenceUploadReady", { count: files.length }));
    } catch (uploadError) {
      if (!requestIsCurrent()) return;
      setError(uploadError instanceof Error ? uploadError.message : i18n.t("notepad.ai.referenceUploadFailed"));
    } finally {
      if (requestIsCurrent()) setUploadingReference(false);
    }
  }

  return (
    <div className="notepad-ai-companion">
      <Button
        aria-label={i18n.t(!enabled
          ? "notepad.ai.statusOff"
          : inlineRunning
            ? "notepad.ai.statusContinuing"
            : inlineFailed
              ? "notepad.ai.statusFailed"
            : "notepad.ai.statusOn")}
        className={`notepad-ai-status-button${enabled ? " is-enabled" : ""}${inlineRunning ? " is-generating" : ""}${inlineFailed ? " has-failed" : ""}`}
        minimal
        small
        icon="predictive-analysis"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="notepad-ai-status-dot" aria-hidden="true" />
        <span>{i18n.t(!enabled
          ? "notepad.ai.statusOff"
          : inlineRunning
            ? "notepad.ai.statusContinuing"
            : inlineFailed
              ? "notepad.ai.statusFailed"
            : "notepad.ai.statusOn")}</span>
      </Button>
      {open ? (
        <section className="notepad-ai-panel" aria-label={i18n.t("notepad.ai.panel")}>
          <header>
            <div className="notepad-ai-panel-heading">
              <strong>{i18n.t("notepad.ai.title")}</strong>
              <span>{i18n.t("notepad.ai.subtitle")}</span>
            </div>
            <div className="notepad-ai-panel-actions">
              <Switch
                aria-label={i18n.t("notepad.ai.masterSwitch")}
                checked={enabled}
                className="notepad-ai-master-switch"
                onChange={(event) => setAiEnabled(event.currentTarget.checked)}
              />
              <Button minimal small icon="cross" aria-label={i18n.t("notepad.ai.close")} onClick={() => setOpen(false)} />
            </div>
          </header>
          {enabled ? <div className="notepad-ai-panel-body">
            <section className="notepad-ai-quick-actions" aria-label={i18n.t("notepad.ai.quickActions")}>
              <strong>{i18n.t("notepad.ai.quickActions")}</strong>
              <div>
                {NOTEPAD_AI_QUICK_ACTIONS.map((action) => (
                  <Button
                    key={action.intent}
                    small
                    disabled={running || applying || (action.intent === "draft" && inlineRunning)
                      || !context || !resourceId
                      || (action.intent === "draft" && !continuationTarget)
                      || (action.selectionRequired && !hasSelection)}
                    text={i18n.t(action.label)}
                    onClick={() => action.intent === "draft"
                      ? requestManualInlineCompletion()
                      : void generate({
                        intent: action.intent,
                        instruction: i18n.t(action.instruction)
                      })}
                  />
                ))}
              </div>
              {!hasSelection ? <span>{i18n.t(context?.selectionPolishUnavailableReason === "structured-inline-content"
                ? "notepad.ai.quickStructuredSelectionHint"
                : "notepad.ai.quickSelectionHint")}</span> : null}
            </section>
            <HTMLSelect
              fill
              aria-label={i18n.t("notepad.ai.intent")}
              value={intent}
              onChange={(event) => setIntent(event.currentTarget.value as NotepadAiIntent)}
            >
              <option value="draft">{i18n.t("notepad.ai.intentDraft")}</option>
              <option value="rewrite">{i18n.t("notepad.ai.intentRewrite")}</option>
              <option value="expand">{i18n.t("notepad.ai.intentExpand")}</option>
              <option value="summarize">{i18n.t("notepad.ai.intentSummarize")}</option>
              <option value="changeTone">{i18n.t("notepad.ai.intentTone")}</option>
              <option value="translate">{i18n.t("notepad.ai.intentTranslate")}</option>
              <option value="review">{i18n.t("notepad.ai.intentReview")}</option>
              <option value="research">{i18n.t("notepad.ai.intentResearch")}</option>
            </HTMLSelect>
            <TextArea
              aria-label={i18n.t("notepad.ai.instruction")}
              fill
              placeholder={i18n.t("notepad.ai.placeholder")}
              rows={2}
              value={instruction}
              onChange={(event) => setInstruction(event.currentTarget.value)}
            />
            <section className="notepad-ai-knowledge-setting" aria-label={i18n.t("notepad.ai.platformKnowledge")}>
              <div className="notepad-ai-knowledge-setting-row">
                <Icon icon="database" aria-hidden="true" />
                <span>
                  <strong>{i18n.t("notepad.ai.platformKnowledge")}</strong>
                  <small>{eligibleReferenceResources.length
                    ? i18n.t(allowPlatformTools ? "notepad.ai.referenceCount" : "notepad.ai.platformKnowledgeHint", {
                        count: allowPlatformTools ? selectedReferenceIds.length : eligibleReferenceResources.length
                      })
                    : i18n.t("notepad.ai.noReferenceDocuments")}</small>
                </span>
                <input
                  ref={referenceUploadInputRef}
                  hidden
                  type="file"
                  multiple
                  aria-label={i18n.t("notepad.ai.referenceUpload")}
                  accept=".csv,.docx,.html,.htm,.json,.md,.markdown,.odt,.pdf,.pptx,.rtf,.txt,.xlsx,.xml,text/*,application/json,application/pdf,application/xml,application/rtf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.text"
                  onChange={(event) => void handleReferenceUpload(event)}
                />
                <Button
                  minimal
                  small
                  loading={uploadingReference}
                  icon="upload"
                  aria-label={i18n.t("notepad.ai.referenceUpload")}
                  title={i18n.t("notepad.ai.referenceUpload")}
                  onClick={() => referenceUploadInputRef.current?.click()}
                />
                <Switch
                  aria-label={i18n.t("notepad.ai.platformKnowledge")}
                  checked={allowPlatformTools}
                  disabled={!eligibleReferenceResources.length}
                  onChange={togglePlatformKnowledge}
                />
              </div>
              {allowPlatformTools && eligibleReferenceResources.length ? (
                <>
                  <Button
                    minimal
                    small
                    alignText="left"
                    className="notepad-ai-reference-scope-toggle"
                    rightIcon={referenceScopeOpen ? "chevron-up" : "chevron-down"}
                    text={i18n.t("notepad.ai.referenceScope")}
                    onClick={() => setReferenceScopeOpen((value) => !value)}
                  />
                  {referenceScopeOpen ? (
                    <div className="notepad-ai-reference-scope">
                      {eligibleReferenceResources.map((candidate) => (
                        <Checkbox
                          key={candidate.resourceId}
                          checked={selectedReferenceIds.includes(candidate.resourceId)}
                          label={candidate.title}
                          onChange={() => setSelectedReferenceIds((current) => current.includes(candidate.resourceId)
                            ? current.filter((id) => id !== candidate.resourceId)
                            : [...current, candidate.resourceId])}
                        />
                      ))}
                    </div>
                  ) : null}
                </>
              ) : null}
            </section>
            <div className="notepad-ai-context-summary">
              <Tag minimal>{i18n.t("notepad.ai.selectionCharacters", { count: context?.selection.selectedText.length ?? 0 })}</Tag>
              <Tag minimal>{i18n.t("notepad.ai.contextBounded")}</Tag>
              <Tag minimal>{i18n.t("notepad.ai.reviewRequired")}</Tag>
            </div>
            <div className="notepad-ai-audit-summary">
              <Button
                minimal
                small
                icon="history"
                loading={auditLoading}
                text={i18n.t("notepad.ai.auditRecords")}
                onClick={() => void loadAuditSummary()}
              />
              {auditSummary ? (
                <span>{i18n.t("notepad.ai.auditSummary", auditSummary)}</span>
              ) : null}
            </div>
            <Button
              fill
              intent={running ? "danger" : "primary"}
              icon={running ? "stop" : undefined}
              disabled={!running && (!context || !resourceId || !instruction.trim()
                || (intent === "rewrite" && !context.selectionReplacements?.length)
                || (allowPlatformTools && intent !== "rewrite" && !selectedReferenceIds.length))}
              text={i18n.t(running ? "notepad.ai.cancelGeneration" : "notepad.ai.generate")}
              onClick={() => running ? cancelGeneration() : void generate()}
            />
            {progress ? (
              <Callout className="notepad-ai-progress" icon="pulse">
                <strong>{i18n.t(`notepad.ai.progress.${progress.phase}`)}</strong>
                <span>{progress.message}</span>
              </Callout>
            ) : null}
            {error ? <Callout intent="danger">{error}</Callout> : null}
            {applicationMessage ? <Callout intent="primary">{applicationMessage}</Callout> : null}
            {job ? (
              <article className="notepad-ai-job-status">
                <header>
                  <strong>{i18n.t("notepad.ai.job")}</strong>
                  <Tag>{i18n.t(`notepad.ai.jobStatus.${job.status}`)}</Tag>
                </header>
                {job.progress ? <span>{job.progress.message}</span> : null}
                {job.error ? <Callout intent="danger">{job.error}</Callout> : null}
                <div>
                  <Button small icon="refresh" loading={running} text={i18n.t("notepad.ai.jobRefresh")} onClick={() => void refreshJob()} />
                  {!jobTerminal ? (
                    <Button small minimal intent="danger" text={i18n.t("notepad.ai.jobCancel")} onClick={() => void cancelJob()} />
                  ) : null}
                </div>
              </article>
            ) : null}
            {proposal ? (
              <article className="notepad-ai-proposal-preview">
                <header><strong>{i18n.t("notepad.ai.proposal")}</strong><Tag intent="warning">{i18n.t("notepad.ai.pendingReview")}</Tag></header>
                <p>{proposal.summary}</p>
                {proposal.evidence.length ? (
                  <section className="notepad-ai-reference-evidence">
                    <strong>{i18n.t("notepad.ai.references")}</strong>
                    {proposal.evidence.map((item) => (
                      <article key={item.evidenceId}>
                        <span>{item.title}</span>
                        {item.excerpt ? <p>{item.excerpt}</p> : null}
                      </article>
                    ))}
                  </section>
                ) : null}
                <div className="notepad-ai-operation-review">
                  {proposalReviewItems.map((item, index) => {
                    const applicable = proposalCheck?.applicableOperationIds.includes(item.operationId) === true;
                    const operationLabel = item.type === "replaceText"
                      ? i18n.t("notepad.ai.reviewTextChange")
                      : item.type === "insertBlocks"
                        ? i18n.t("notepad.ai.reviewNewContent")
                        : i18n.t("notepad.ai.reviewUnsupportedChange");
                    return (
                      <article
                        className={`notepad-ai-review-card${applicable ? "" : " is-unavailable"}`}
                        key={item.operationId}
                      >
                        <header>
                          <Checkbox
                            checked={selectedOperationIds.includes(item.operationId)}
                            disabled={!applicable || applying}
                            label={`${index + 1}. ${operationLabel}`}
                            onChange={() => setSelectedOperationIds((current) => current.includes(item.operationId)
                              ? current.filter((id) => id !== item.operationId)
                              : [...current, item.operationId])}
                          />
                        </header>
                        <div className="notepad-ai-review-comparison">
                          <section data-review-side="original">
                            <span>{i18n.t("notepad.ai.reviewOriginal")}</span>
                            {item.before === null
                              ? <p className="is-placeholder">{i18n.t("notepad.ai.reviewContextUnavailable")}</p>
                              : item.before
                                ? <p>{item.before}</p>
                                : <p className="is-placeholder">{i18n.t("notepad.ai.reviewInsertionPoint")}</p>}
                          </section>
                          <section data-review-side="suggestion">
                            <span>{i18n.t("notepad.ai.reviewSuggestion")}</span>
                            {item.after
                              ? <p>{item.after}</p>
                              : <p className="is-placeholder">{i18n.t("notepad.ai.reviewContextUnavailable")}</p>}
                          </section>
                        </div>
                        {item.rationale ? <p className="notepad-ai-review-rationale">{item.rationale}</p> : null}
                        {item.truncated ? <Tag minimal>{i18n.t("notepad.ai.reviewTruncated")}</Tag> : null}
                      </article>
                    );
                  })}
                </div>
                {proposalCheck?.status === "rebaseRequired" ? (
                  <Callout className="notepad-ai-stale-proposal" icon="warning-sign" intent="warning">
                    {i18n.t("notepad.ai.regenerateUnavailable")}
                  </Callout>
                ) : proposalCheck?.reasons.map((reason) => <Callout key={reason} intent="warning">{reason}</Callout>)}
                <span className="notepad-ai-review-keyboard-hint">
                  {i18n.t("notepad.ai.reviewKeyboardHint")}
                </span>
                <div className="notepad-ai-review-actions">
                  <Button
                    disabled={running || applying}
                    minimal
                    text={i18n.t("notepad.ai.discardProposal")}
                    onClick={discardProposal}
                  />
                  <Button
                    disabled={running || applying || !proposalRecipe || proposalCheck?.status !== "applicable"}
                    aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter"
                    icon="refresh"
                    minimal
                    title={proposalRecipe && proposalCheck?.status === "applicable"
                      ? undefined
                      : i18n.t("notepad.ai.regenerateUnavailable")}
                    text={i18n.t("notepad.ai.regenerateProposal")}
                    onClick={regenerateProposal}
                  />
                  <Button
                    disabled={running || !selectedOperationIds.length || proposalCheck?.status !== "applicable"}
                    aria-keyshortcuts="Control+Enter Meta+Enter"
                    intent="primary"
                    loading={applying}
                    text={i18n.t("notepad.ai.applySelected")}
                    onClick={() => void applySelectedOperations()}
                  />
                </div>
              </article>
            ) : null}
          </div> : (
            <div className="notepad-ai-disabled-state" role="status">
              <Callout icon="disable" title={i18n.t("notepad.ai.disabledTitle")}>
                {i18n.t("notepad.ai.disabledDescription")}
              </Callout>
            </div>
          )}
          <footer>{i18n.t("notepad.ai.disclaimer")}</footer>
        </section>
      ) : null}
    </div>
  );
}

function isAbortError(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === "AbortError";
}

function isNotepadAiUngroundedContinuationError(cause: unknown): boolean {
  return cause instanceof Error && cause.message.includes("NOTEPAD_AI_UNGROUNDED_CONTINUATION");
}

function isNotepadAiRecoverableContinuationError(cause: unknown): boolean {
  if (!(cause instanceof Error)) return false;
  return isNotepadAiUngroundedContinuationError(cause) || [
    "Platform writing model returned an invalid single-paragraph cursor continuation",
    "Platform writing model returned a cursor continuation without terminal punctuation",
    "Platform writing model repeated the previous cursor continuation",
    "Platform writing model returned meta or repeated text instead of a document continuation",
    "Platform writing model did not return valid JSON",
    "Platform AI output is not a valid Notepad proposal",
    "Platform writing model proposed a non-text operation for an exact text replacement",
    "Platform writing model proposed an operation outside the governed Notepad AI contract"
  ].some((message) => cause.message.includes(message));
}

function isNotepadAiPolishSemanticDriftError(cause: unknown): boolean {
  return cause instanceof Error && cause.message.includes("NOTEPAD_AI_POLISH_SEMANTIC_DRIFT");
}

function isNotepadAiPolishNoChangeError(cause: unknown): boolean {
  return cause instanceof Error
    && cause.message.includes("Platform writing model returned the selected text without polishing it");
}

function isNotepadAiRecoverablePolishError(cause: unknown): boolean {
  if (!(cause instanceof Error)) return false;
  return isNotepadAiPolishSemanticDriftError(cause) || [
    "Platform writing model did not return one polished replacement per selected segment",
    "Platform writing model proposed a non-text operation for an exact text replacement",
    "Platform writing model proposed an operation outside the governed Notepad AI contract",
    "Platform writing model returned an invalid single-paragraph selection polish",
    "Platform writing model returned meta text instead of a polished selection",
    "Platform writing model returned the selected text without polishing it",
    "Platform writing model repeated the previous polished suggestion",
    "Platform writing model returned a polished selection with an unsafe length change",
    "Platform writing model wrapped the polished selection instead of returning replacement text",
    "Platform writing model changed or removed the selection quotation wrapper",
    "Platform writing model changed or removed protected selection token",
    "Platform writing model did not return valid JSON",
    "Platform AI output is not a valid Notepad proposal"
  ].some((message) => cause.message.includes(message));
}

function notepadAiPolishSourceSegments(request: NotepadAiRequest): string[] | null {
  if (!request.selectionReplacements?.length || !request.targetNodes?.length) return null;
  const nodes = new Map(request.targetNodes.map((node) => [node.nodeId, node]));
  const segments = request.selectionReplacements.map((target) => {
    const node = nodes.get(target.nodeId);
    return node && !node.truncated && target.toOffset <= node.text.length
      ? node.text.slice(target.fromOffset, target.toOffset)
      : null;
  });
  return segments.every((segment): segment is string => Boolean(segment)) ? segments : null;
}

function notepadAiPolishRetryContextMatches(
  captured: NotepadEditorContextSnapshot,
  current: NotepadEditorContextSnapshot | null,
  currentRevision: NotepadEditorContextSnapshot["revision"]
): boolean {
  if (!current
    || captured.revision.editorSchemaVersion !== currentRevision.editorSchemaVersion
    || captured.revision.collaborationProtocolVersion !== currentRevision.collaborationProtocolVersion
    || captured.revision.yjsStateVector !== currentRevision.yjsStateVector
    || captured.revision.editorSchemaVersion !== current.revision.editorSchemaVersion
    || captured.revision.collaborationProtocolVersion !== current.revision.collaborationProtocolVersion
    || captured.revision.yjsStateVector !== current.revision.yjsStateVector
    || captured.selection.selectedText !== current.selection.selectedText) return false;
  const capturedTargets = captured.selectionReplacements ?? [];
  const currentTargets = current.selectionReplacements ?? [];
  return capturedTargets.length > 0
    && capturedTargets.length === currentTargets.length
    && capturedTargets.every((target, index) => {
      const candidate = currentTargets[index];
      return candidate?.nodeId === target.nodeId
        && candidate.fromOffset === target.fromOffset
        && candidate.toOffset === target.toOffset;
    });
}

function notepadAiErrorMessage(cause: unknown, credentialMissing: string, fallback: string): string {
  const message = cause instanceof Error ? cause.message : "";
  return /api key|credential|凭据/iu.test(message)
    ? credentialMissing
    : message || fallback;
}
