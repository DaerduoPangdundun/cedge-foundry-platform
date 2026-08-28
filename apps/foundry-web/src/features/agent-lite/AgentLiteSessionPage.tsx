import { Button, Callout, Icon, Spinner, Tag, TextArea, type IconName } from "@blueprintjs/core";
import "../../styles/vendor/blueprint-deferred-forms.scss";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent
} from "react";
import type {
  PlatformAgentLiteSessionFileRecord,
  PlatformAgentLiteSessionIngestJobSummary,
  PlatformAgentLiteSessionRecord,
  PlatformAgentSessionFileRecord,
  PlatformAgentSessionIngestJobSummary,
  PlatformAgentSessionRecord
} from "#shared/agents";
import { useI18n } from "../../i18n/context";
import { useVisibilityAwarePolling } from "../../shared/useVisibilityAwarePolling";
import {
  KnowledgeBuildPanel,
  type KnowledgeBuildResourceGroup,
  type KnowledgeBuildStatus,
  type KnowledgeBuildStatusKind,
  type KnowledgeBuildTagIntent
} from "../agent-knowledge/KnowledgeBuildPanel";
import { AgentRunAnswer } from "../agent-studio/editor/AgentRunAnswer";
import { AgentRunCadPreview } from "../agent-studio/editor/AgentRunCadPreview";
import {
  toolCadPreviewArtifact,
  type CadPreviewArtifact,
} from "../agent-studio/editor/AgentRunToolResultModel";
import {
  closeAgentLiteSession,
  closeAgentLiteSessionKeepalive,
  createAgentLiteSession,
  heartbeatAgentLiteSession,
  loadAgentLitePublishedApp,
  pollAgentLiteIngestJob,
  runAgentLiteSession,
  uploadAgentLiteSessionFiles,
  type AgentLiteRunResponse,
  type AgentRunStreamProgressEvent
} from "./agentLiteSessionClient";
import "../agent-studio/editor/EditorRunPanel.css";
import { AgentLiteLiveProcess, AgentLiteRunProcess } from "./AgentLiteRunProcess";
import { AgentLiteI18nBoundary } from "./AgentLiteI18nBoundary";
import { agentLiteRouteParams } from "./agentLiteRoute";
import {
  agentLiteErrorMessage,
  agentLiteFileSizeLabel,
  conversationTitle,
  inactiveAgentLiteSessionLabel,
  randomAgentLiteId,
  UNTITLED_CONVERSATION
} from "./AgentLiteSessionPageModel";
import "./AgentLiteSessionPage.css";

const DEFAULT_SESSION_TTL_SECONDS = 60 * 60 * 2;
const HEARTBEAT_INTERVAL_MS = 60 * 1000;
const MAX_UPLOAD_FILES = 8;
const MAX_UPLOAD_BYTES = 7 * 1024 * 1024;
const MAX_INPUT_CHARS = 20_000;

type AgentLiteSessionRecord = PlatformAgentLiteSessionRecord | PlatformAgentSessionRecord;
type AgentLiteSessionFileRecord = PlatformAgentLiteSessionFileRecord | PlatformAgentSessionFileRecord;
type AgentLiteSessionIngestJobSummary =
  | PlatformAgentLiteSessionIngestJobSummary
  | PlatformAgentSessionIngestJobSummary;

type LiteMessage = {
  id: string;
  role: "assistant" | "user";
  run?: AgentLiteRunResponse;
  progressEvents?: AgentRunStreamProgressEvent[];
  startedAtMs?: number;
  text: string;
  status: "done" | "error" | "pending";
};

type LiteConversation = {
  ended: boolean;
  files: AgentLiteSessionFileRecord[];
  ingestJobs: Record<string, AgentLiteSessionIngestJobSummary>;
  messages: LiteMessage[];
  session: AgentLiteSessionRecord;
  title: string;
};

type AgentLiteAppMeta = {
  model?: string;
  version?: number | null;
};

function cadPreviewsFromRun(run: AgentLiteRunResponse | undefined): CadPreviewArtifact[] {
  if (!run || !("toolCalls" in run)) return [];
  return run.toolCalls
    .map(toolCadPreviewArtifact)
    .filter((preview): preview is CadPreviewArtifact => preview !== null);
}

type AgentLiteFileDisplayStatus = AgentLiteSessionFileRecord["status"] | "indexing" | "indexed" | "failed";

function ingestJobIsActive(status: string | undefined): boolean {
  return status === "queued" || status === "running";
}

function fileDisplayStatus(
  file: AgentLiteSessionFileRecord,
  ingestJobs: Record<string, AgentLiteSessionIngestJobSummary>
): AgentLiteFileDisplayStatus {
  if (file.status !== "queued") return file.status;
  const job = file.ingestJobId ? ingestJobs[file.ingestJobId] : undefined;
  if (job?.status === "completed") return "indexed";
  if (job?.status === "failed") return "failed";
  if (job?.status === "running") return "indexing";
  return "queued";
}

function fileStatusIntent(status: AgentLiteFileDisplayStatus): KnowledgeBuildTagIntent {
  if (status === "queued" || status === "indexing") return "primary";
  if (status === "indexed") return "success";
  if (status === "failed") return "danger";
  if (status === "skipped") return "warning";
  return "none";
}

function fileStatusLabel(status: AgentLiteFileDisplayStatus): string {
  if (status === "indexing") return "indexing";
  if (status === "indexed") return "indexed";
  return status;
}


function sessionFileIcon(file: AgentLiteSessionFileRecord, status: AgentLiteFileDisplayStatus): IconName {
  if (status === "skipped" || status === "failed") return "warning-sign";
  if (status === "indexed") return "tick-circle";
  const fileName = file.fileName.trim().toLowerCase();
  const mimeType = file.mimeType?.trim().toLowerCase() ?? "";
  if (fileName.endsWith(".pdf") || mimeType === "application/pdf") return "document";
  if (/\.(xlsx|csv|tsv)$/i.test(fileName)) return "th";
  if (/\.(png|jpe?g|webp|tiff?|bmp)$/i.test(fileName) || mimeType.startsWith("image/")) return "media";
  return "document";
}

function ingestJobStatusKind(status: string | undefined): KnowledgeBuildStatusKind {
  if (status === "completed" || status === "failed" || status === "running" || status === "queued") return status;
  return "queued";
}

function ingestJobProgress(job: AgentLiteSessionIngestJobSummary): number {
  const requestedDocuments = Math.max(1, job.requestedDocuments);
  if (job.status === "completed") return 1;
  const documentProgress = Math.min(1, Math.max(0, (job.completedDocuments ?? 0) / requestedDocuments));
  if (job.status === "failed") return Math.max(0.05, documentProgress);
  if (job.status === "running") return Math.min(0.95, Math.max(0.12, documentProgress));
  return Math.min(0.1, Math.max(0.04, documentProgress));
}

function ingestJobSummary(job: AgentLiteSessionIngestJobSummary): string {
  const completed = job.completedDocuments ?? 0;
  const chunks = job.chunks ?? 0;
  const embedded = job.embedded ?? 0;
  return `${completed}/${job.requestedDocuments} docs / ${chunks} chunks / ${embedded} embedded`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file."));
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      resolve(value.includes(",") ? value.slice(value.indexOf(",") + 1) : value);
    };
    reader.readAsDataURL(file);
  });
}

async function uploadedFilePayload(file: File) {
  return {
    fileName: file.name,
    ...(file.type ? { mimeType: file.type } : {}),
    contentBase64: await readFileAsBase64(file)
  };
}

function AgentLiteSessionContent() {
  const i18n = useI18n();
  const route = useMemo(() => agentLiteRouteParams(), []);
  const [appTitle, setAppTitle] = useState("Agent");
  const [appDescription, setAppDescription] = useState("");
  const [appMeta, setAppMeta] = useState<AgentLiteAppMeta>({});
  const [session, setSession] = useState<AgentLiteSessionRecord | null>(null);
  const [conversations, setConversations] = useState<LiteConversation[]>([]);
  const [files, setFiles] = useState<AgentLiteSessionFileRecord[]>([]);
  const [ingestJobs, setIngestJobs] = useState<Record<string, AgentLiteSessionIngestJobSummary>>({});
  const [messages, setMessages] = useState<LiteMessage[]>([]);
  const [input, setInput] = useState("");
  const [knowledgeQuery, setKnowledgeQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [running, setRunning] = useState(false);
  const [runClockNowMs, setRunClockNowMs] = useState(() => Date.now());
  const [ending, setEnding] = useState(false);
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [deletingConversationId, setDeletingConversationId] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sessionRef = useRef<AgentLiteSessionRecord | null>(null);
  const conversationsRef = useRef<LiteConversation[]>([]);
  const bootstrapRef = useRef<Promise<{
    appResponse: Awaited<ReturnType<typeof loadAgentLitePublishedApp>>;
    sessionResponse: Awaited<ReturnType<typeof createAgentLiteSession>>;
  }> | null>(null);
  const pageClosingRef = useRef(false);

  const ingestJobList = useMemo(
    () => Object.values(ingestJobs).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
    [ingestJobs]
  );
  const activeIngestJobIds = useMemo(
    () => ingestJobList.filter((job) => ingestJobIsActive(job.status)).map((job) => job.jobId),
    [ingestJobList]
  );
  const sessionId = session?.sessionId;

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    if (!session) return;
    setConversations((current) => current.map((conversation) => conversation.session.sessionId === session.sessionId
      ? { ...conversation, ended, files, ingestJobs, messages, session }
      : conversation));
  }, [ended, files, ingestJobs, messages, session]);

  useEffect(() => {
    if (!running) return undefined;
    setRunClockNowMs(Date.now());
    const timer = window.setInterval(() => setRunClockNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    if (!route) {
      setLoading(false);
      setError("Agent Lite link is missing its project or resource scope.");
      return;
    }

    const activeRoute = route;
    let ignore = false;
    async function bootstrapSession() {
      setLoading(true);
      setError(null);
      try {
        const bootstrap = bootstrapRef.current ?? (bootstrapRef.current = (async () => {
          const appResponse = await loadAgentLitePublishedApp(activeRoute).catch((err) => {
            throw new Error(`Could not load published Agent app: ${agentLiteErrorMessage(err, "request failed")}`);
          });
          if (!appResponse.app) {
            throw new Error("Published Agent app was not found. Publish the Agent before opening the Lite link.");
          }
          const sessionResponse = await createAgentLiteSession(activeRoute, DEFAULT_SESSION_TTL_SECONDS).catch((err) => {
            throw new Error(`Could not start Agent Lite session: ${agentLiteErrorMessage(err, "request failed")}`);
          });
          return { appResponse, sessionResponse };
        })());
        const { appResponse, sessionResponse } = await bootstrap;
        if (ignore) return;
        const app = appResponse.app;
        setAppTitle(app?.title || (app && "name" in app ? app.name : "") || "Agent");
        setAppDescription(app?.description?.trim() ?? "");
        setAppMeta(app && "model" in app ? {
          ...(app.model ? { model: app.model } : {}),
          version: app.version ?? null
        } : {});
        setSession(sessionResponse.session);
        setConversations([{
          ended: false,
          files: [],
          ingestJobs: {},
          messages: [],
          session: sessionResponse.session,
          title: UNTITLED_CONVERSATION
        }]);
        setNotice(null);
      } catch (err) {
        bootstrapRef.current = null;
        if (!ignore) setError(err instanceof Error ? err.message : "Failed to start the session.");
      } finally {
        if (!ignore) setLoading(false);
      }
    }

    void bootstrapSession();
    return () => {
      ignore = true;
    };
  }, [route]);

  useVisibilityAwarePolling({
    enabled: Boolean(route && sessionId && session?.status === "active" && !ended),
    intervalMs: HEARTBEAT_INTERVAL_MS,
    leading: false,
    pauseWhenHidden: false,
    requestKey: sessionId,
    poll: async (signal) => {
      if (!route || !sessionId) return;
      const response = await heartbeatAgentLiteSession(
        route,
        sessionId,
        DEFAULT_SESSION_TTL_SECONDS,
        signal
      );
      if (!signal.aborted) setSession(response.session);
    }
  });

  useVisibilityAwarePolling({
    enabled: Boolean(route && sessionId && session?.status === "active" && !ended && activeIngestJobIds.length),
    intervalMs: 3_000,
    requestKey: `${sessionId ?? ""}:${activeIngestJobIds.join("\0")}`,
    poll: async (signal) => {
      if (!route || !sessionId) return;
      const updates: AgentLiteSessionIngestJobSummary[] = [];
      for (const jobId of activeIngestJobIds) {
        try {
          const response = await pollAgentLiteIngestJob(route, sessionId, jobId, signal);
          if (signal.aborted) return;
          updates.push(response.job);
          setSession(response.session);
        } catch {
          if (signal.aborted) return;
          // A transient poll failure should not interrupt the session.
        }
      }
      if (signal.aborted || !updates.length) return;
      setIngestJobs((current) => {
        const next = { ...current };
        for (const job of updates) {
          next[job.jobId] = job;
        }
        return next;
      });
    }
  });

  const closeSessionKeepalive = useCallback(() => {
    if (!route || pageClosingRef.current) return;
    pageClosingRef.current = true;
    const sessions = conversationsRef.current.length
      ? conversationsRef.current.map((conversation) => conversation.session)
      : sessionRef.current
        ? [sessionRef.current]
        : [];
    for (const openSession of sessions) {
      if (openSession.status === "active") closeAgentLiteSessionKeepalive(route, openSession.sessionId);
    }
  }, [route]);

  useEffect(() => {
    window.addEventListener("pagehide", closeSessionKeepalive);
    return () => window.removeEventListener("pagehide", closeSessionKeepalive);
  }, [closeSessionKeepalive]);

  async function handleEndSession() {
    if (!route || !session || ending) return;
    setEnding(true);
    setNotice(null);
    setError(null);
    try {
      const response = await closeAgentLiteSession(route, session.sessionId);
      setSession(response.session);
      setEnded(true);
      setNotice("Session ended");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to end the session.");
    } finally {
      setEnding(false);
    }
  }

  function selectConversation(conversation: LiteConversation) {
    setSession(conversation.session);
    setFiles(conversation.files);
    setIngestJobs(conversation.ingestJobs);
    setMessages(conversation.messages);
    setEnded(conversation.ended);
    setInput("");
    setKnowledgeQuery("");
    setNotice(null);
    setError(null);
  }

  async function handleCreateConversation() {
    if (!route || creatingConversation || running || uploading || ending || deletingConversationId) return;
    setCreatingConversation(true);
    setNotice(null);
    setError(null);
    try {
      const response = await createAgentLiteSession(route, DEFAULT_SESSION_TTL_SECONDS);
      const conversation: LiteConversation = {
        ended: false,
        files: [],
        ingestJobs: {},
        messages: [],
        session: response.session,
        title: UNTITLED_CONVERSATION
      };
      setConversations((current) => [conversation, ...current]);
      pageClosingRef.current = false;
      selectConversation(conversation);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create a conversation.");
    } finally {
      setCreatingConversation(false);
    }
  }

  async function handleDeleteConversation(conversationId: string) {
    if (!route || deletingConversationId || running || uploading || ending) return;
    const conversation = conversations.find((item) => item.session.sessionId === conversationId);
    if (!conversation) return;
    setDeletingConversationId(conversationId);
    setNotice(null);
    setError(null);
    try {
      if (conversation.session.status !== "deleted") {
        await closeAgentLiteSession(route, conversationId);
      }
      const remaining = conversations.filter((item) => item.session.sessionId !== conversationId);
      setConversations(remaining);
      if (session?.sessionId === conversationId) {
        if (remaining[0]) {
          selectConversation(remaining[0]);
        } else {
          const response = await createAgentLiteSession(route, DEFAULT_SESSION_TTL_SECONDS);
          const replacement: LiteConversation = {
            ended: false,
            files: [],
            ingestJobs: {},
            messages: [],
            session: response.session,
            title: UNTITLED_CONVERSATION
          };
          setConversations([replacement]);
          pageClosingRef.current = false;
          selectConversation(replacement);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete the conversation.");
    } finally {
      setDeletingConversationId(null);
    }
  }

  async function uploadSelectedFiles(selectedFiles: File[]) {
    if (!route || !session || session.status !== "active" || !selectedFiles.length || uploading) return;
    if (selectedFiles.length > MAX_UPLOAD_FILES) {
      setError(`Upload up to ${MAX_UPLOAD_FILES} files at a time.`);
      return;
    }
    const totalBytes = selectedFiles.reduce((total, file) => total + file.size, 0);
    if (totalBytes > MAX_UPLOAD_BYTES) {
      setError("Files in one upload must total 7 MB or less.");
      return;
    }
    setUploading(true);
    setNotice(null);
    setError(null);
    try {
      const response = await uploadAgentLiteSessionFiles(
        route,
        session.sessionId,
        await Promise.all(selectedFiles.map(uploadedFilePayload))
      );
      setFiles(response.files);
      setSession(response.session);
      const job = response.job;
      if (job) {
        setIngestJobs((current) => ({
          ...current,
          [job.jobId]: job
        }));
      }
      setNotice(`${response.queued} queued, ${response.skipped} skipped`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload files.");
    } finally {
      setUploading(false);
    }
  }

  async function handleFilesSelected(event: ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    await uploadSelectedFiles(selectedFiles);
  }

  function openFilePicker() {
    if (!canInteract || uploading || activeIngestJobs > 0) return;
    const fileInput = fileInputRef.current;
    if (!fileInput) return;
    fileInput.value = "";
    fileInput.click();
  }

  function handleUploadDragEnter(event: DragEvent<HTMLElement>) {
    if (!canInteract) return;
    event.preventDefault();
    setDraggingFiles(true);
  }

  function handleUploadDragOver(event: DragEvent<HTMLElement>) {
    if (!canInteract) return;
    event.preventDefault();
    setDraggingFiles(true);
  }

  function handleUploadDragLeave(event: DragEvent<HTMLElement>) {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return;
    setDraggingFiles(false);
  }

  function handleUploadDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDraggingFiles(false);
    void uploadSelectedFiles(Array.from(event.dataTransfer.files ?? []));
  }

  async function handleAsk() {
    const question = input.trim();
    if (!route || !session || !question || running || !canAsk) return;
    const userMessage: LiteMessage = {
      id: randomAgentLiteId("user"),
      role: "user",
      status: "done",
      text: question
    };
    const assistantMessageId = randomAgentLiteId("assistant");
    setConversations((current) => current.map((conversation) =>
      conversation.session.sessionId === session.sessionId && conversation.title === UNTITLED_CONVERSATION
        ? { ...conversation, title: conversationTitle(question) }
        : conversation
    ));
    setInput("");
    setMessages((current) => [
      ...current,
      userMessage,
      {
        id: assistantMessageId,
        role: "assistant",
        startedAtMs: Date.now(),
        status: "pending",
        text: "Running..."
      }
    ]);
    setRunning(true);
    setNotice(null);
    setError(null);
    try {
      const response = await runAgentLiteSession({
        route,
        sessionId: session.sessionId,
        input: question,
        onProgress: (event) => {
          setMessages((current) => current.map((message) => message.id === assistantMessageId
            ? {
                ...message,
                progressEvents: [...(message.progressEvents ?? []), event].slice(-60),
                text: event.message || message.text
              }
            : message));
        }
      });
      setMessages((current) => current.map((message) => message.id === assistantMessageId
        ? {
            ...message,
            run: response,
            progressEvents: message.progressEvents,
            status: response.status === "completed" ? "done" : "error",
            text: response.answer || "Run completed without an answer."
          }
        : message));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Agent run failed.";
      setMessages((current) => current.map((item) => item.id === assistantMessageId
        ? { ...item, status: "error", text: message }
        : item));
      setError(message);
    } finally {
      setRunning(false);
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void handleAsk();
    }
  }

  const inactiveLabel = inactiveAgentLiteSessionLabel(session, ended);
  const isPublicAccess = Boolean(route?.accessToken);
  const sessionStatusLabel = ended ? "ended" : session?.status ?? "starting";
  const canInteract = Boolean(route && session?.status === "active" && !ended && !loading);
  const activeIngestJobs = ingestJobList.filter((job) => ingestJobIsActive(job.status)).length;
  const failedIngestJobs = ingestJobList.filter((job) => job.status === "failed").length;
  const indexedFiles = files.filter((file) => fileDisplayStatus(file, ingestJobs) === "indexed").length;
  const skippedFiles = files.filter((file) => file.status === "skipped").length;
  const canAsk = canInteract && activeIngestJobs === 0;
  const latestIngestJob = ingestJobList[0] ?? null;
  const sessionKnowledgeGroups = useMemo<KnowledgeBuildResourceGroup[]>(() => {
    if (!files.length) return [];
    return [{
      id: "session-files",
      name: "Session files",
      icon: "folder-open",
      fileCountLabel: `${files.length} files`,
      items: files.map((file) => {
        const status = fileDisplayStatus(file, ingestJobs);
        return {
          id: file.fileId,
          name: file.fileName,
          meta: `${agentLiteFileSizeLabel(file.sizeBytes)}${file.skippedReason ? ` / ${file.skippedReason}` : ""}`,
          icon: sessionFileIcon(file, status),
          support: file.status === "deleted" ? "unsupported" : "ready",
          supportLabel: fileStatusLabel(status),
          statusIntent: fileStatusIntent(status),
          searchText: file.mimeType ?? ""
        };
      })
    }];
  }, [files, ingestJobs]);
  const sessionKnowledgeStatus = useMemo<KnowledgeBuildStatus>(() => {
    if (!session) {
      return {
        kind: "muted",
        title: "Starting session",
        detail: "Temporary knowledge will be scoped to this conversation."
      };
    }
    if (inactiveLabel) {
      return {
        kind: "muted",
        title: inactiveLabel,
        detail: "Temporary files are no longer available for this conversation."
      };
    }
    if (latestIngestJob && (ingestJobIsActive(latestIngestJob.status) || latestIngestJob.status === "failed")) {
      const status = ingestJobStatusKind(latestIngestJob.status);
      return {
        kind: "job",
        status,
        title: status === "failed" ? "Knowledge build failed" : "Building session knowledge",
        label: latestIngestJob.status,
        summary: ingestJobSummary(latestIngestJob),
        progress: ingestJobProgress(latestIngestJob),
        running: ingestJobIsActive(latestIngestJob.status),
        error: latestIngestJob.error
      };
    }
    if (indexedFiles > 0) {
      return {
        kind: "ready",
        title: "Session knowledge ready",
        label: "ready",
        summary: `${indexedFiles} indexed, ${failedIngestJobs} failed, ${skippedFiles} skipped`
      };
    }
    if (files.length > 0) {
      return {
        kind: "muted",
        title: "Files queued",
        detail: `${files.length} uploaded files are waiting for indexing status.`
      };
    }
    return {
      kind: "muted",
      title: "No session files uploaded",
      detail: "Build a temporary knowledge base from files for this conversation."
    };
  }, [failedIngestJobs, files.length, inactiveLabel, indexedFiles, latestIngestJob, session, skippedFiles]);
  const sessionKnowledgeSummary = `${files.length} uploaded, ${indexedFiles} indexed, ${failedIngestJobs} failed, ${skippedFiles} skipped`;

  return (
    <main className="agent-lite-shell">
      <input
        ref={fileInputRef}
        aria-label={i18n.t("agentStudio.lite.uploadFilesAria")}
        className="agent-lite-file-input"
        type="file"
        multiple
        disabled={!canInteract || uploading || activeIngestJobs > 0}
        onChange={handleFilesSelected}
      />
      <section className="agent-lite-session-panel" aria-label={i18n.t("agentStudio.lite.sessionAria")}>
        <header className="agent-lite-header">
          <div>
            <span className="agent-lite-kicker"><Icon icon="chat" /> {i18n.t("agentStudio.lite.kicker")}</span>
            <h1>{appTitle}</h1>
          </div>
          <div className="agent-lite-header__actions">
            <Tag minimal intent={canInteract ? "success" : session ? "warning" : "none"}>
              {sessionStatusLabel}
            </Tag>
            <Button
              icon="stop"
              intent="danger"
              minimal
              loading={ending}
              disabled={!session || ended || session.status === "deleted"}
              onClick={() => void handleEndSession()}
            >
              {i18n.t("agentStudio.lite.endSession")}
            </Button>
          </div>
        </header>

        <div className="agent-lite-session-meta">
          {!isPublicAccess ? <span><Icon icon="folder-close" />{route?.projectId ?? i18n.t("agentStudio.lite.missingProject")}</span> : null}
          {!isPublicAccess ? <span><Icon icon="cube" />{route?.resourceId ?? i18n.t("agentStudio.lite.missingResource")}</span> : null}
          {!isPublicAccess && appMeta.version !== undefined && appMeta.version !== null ? (
            <span><Icon icon="tag" />v{appMeta.version}</span>
          ) : null}
          {!isPublicAccess && appMeta.model ? (
            <span><Icon icon="predictive-analysis" />{appMeta.model}</span>
          ) : null}
          <span>
            <Icon icon="time" />
            {session
              ? isPublicAccess
                ? i18n.t("agentStudio.lite.expires", { date: new Date(session.expiresAt).toLocaleString() })
                : new Date(session.expiresAt).toLocaleString()
              : i18n.t("agentStudio.lite.pending")}
          </span>
        </div>

        {error ? <Callout intent="danger">{error}</Callout> : null}
        {notice ? <Callout intent="primary">{notice}</Callout> : null}

        <nav className="agent-lite-conversations" aria-label={i18n.t("agentStudio.lite.conversationsAria")}>
          <Button
            className="agent-lite-conversations__new"
            disabled={loading || running || uploading || ending || Boolean(deletingConversationId)}
            fill
            icon="add"
            intent="primary"
            loading={creatingConversation}
            onClick={() => void handleCreateConversation()}
          >
            {i18n.t("agentStudio.lite.newConversation")}
          </Button>
          <div className="agent-lite-conversations__list" role="list">
            {conversations.map((conversation) => {
              const conversationId = conversation.session.sessionId;
              const active = conversationId === session?.sessionId;
              return (
                <div
                  className={`agent-lite-conversations__item${active ? " is-active" : ""}`}
                  key={conversationId}
                  role="listitem"
                >
                  <button
                    aria-current={active ? "page" : undefined}
                    className="agent-lite-conversations__select"
                    disabled={running || uploading || ending || Boolean(deletingConversationId)}
                    onClick={() => selectConversation(conversation)}
                    type="button"
                  >
                    <Icon icon="chat" />
                    <span>{conversation.title === UNTITLED_CONVERSATION
                      ? i18n.t("agentStudio.lite.newConversation")
                      : conversation.title}</span>
                  </button>
                  <Button
                    aria-label={i18n.t("agentStudio.lite.deleteConversationAria", {
                      title: conversation.title === UNTITLED_CONVERSATION
                        ? i18n.t("agentStudio.lite.newConversation")
                        : conversation.title
                    })}
                    className="agent-lite-conversations__delete"
                    disabled={running || uploading || ending || Boolean(deletingConversationId)}
                    icon="trash"
                    loading={deletingConversationId === conversationId}
                    minimal
                    onClick={() => void handleDeleteConversation(conversationId)}
                    small
                  />
                </div>
              );
            })}
          </div>
        </nav>

        <details
          className={`agent-lite-knowledge${draggingFiles ? " is-dragging" : ""}`}
          open={knowledgeOpen || draggingFiles}
          onToggle={(event) => {
            if (!draggingFiles) setKnowledgeOpen(event.currentTarget.open);
          }}
          onDragEnter={handleUploadDragEnter}
          onDragLeave={handleUploadDragLeave}
          onDragOver={handleUploadDragOver}
          onDrop={handleUploadDrop}
        >
          <summary>
            <span><Icon icon="paperclip" /><strong>{i18n.t("agentStudio.lite.knowledge")}</strong></span>
            <span className="agent-lite-knowledge__summary">
              {activeIngestJobs > 0
                ? i18n.t("agentStudio.lite.indexingCount", { count: activeIngestJobs })
                : files.length
                  ? i18n.t("agentStudio.lite.fileCount", { count: files.length })
                  : i18n.t("agentStudio.lite.noFiles")}
              <Icon icon={knowledgeOpen || draggingFiles ? "chevron-up" : "chevron-down"} />
            </span>
          </summary>
          <div
          aria-disabled={!canInteract}
          aria-label={i18n.t("agentStudio.lite.uploadDropzoneAria")}
          className={`agent-lite-upload${draggingFiles ? " is-dragging" : ""}`}
          >
            <KnowledgeBuildPanel
              title={i18n.t("agentStudio.lite.knowledge")}
              titleIcon="paperclip"
              metadataTags={[
                i18n.t("agentStudio.lite.indexingCount", { count: activeIngestJobs }),
                i18n.t("agentStudio.lite.indexedCount", { count: indexedFiles }),
                i18n.t("agentStudio.lite.failedCount", { count: failedIngestJobs }),
                i18n.t("agentStudio.lite.skippedCount", { count: skippedFiles })
              ]}
              groups={sessionKnowledgeGroups}
              selectionMode="none"
              query={knowledgeQuery}
              selectedSummary={sessionKnowledgeSummary}
              helpText={i18n.t("agentStudio.lite.temporaryKnowledgeHelp")}
              copy={{
                searchPlaceholder: i18n.t("agentStudio.lite.searchFiles"),
                selectAll: i18n.t("agentStudio.lite.selectAll"),
                clearSelection: i18n.t("agentStudio.lite.clearSelection"),
                loadingTitle: i18n.t("agentStudio.lite.loadingFiles"),
                emptyTitle: i18n.t("agentStudio.lite.noFilesUploaded"),
                noMatchesTitle: i18n.t("agentStudio.lite.noMatchingFiles"),
                loadFailedTitle: i18n.t("agentStudio.lite.loadFilesFailed"),
                resourceLoadFailedPrefix: i18n.t("agentStudio.lite.loadFilesFailedPrefix"),
                build: i18n.t("agentStudio.lite.uploadAndBuild"),
                building: i18n.t("agentStudio.lite.uploadingFiles")
              }}
              status={sessionKnowledgeStatus}
              building={uploading || activeIngestJobs > 0}
              buildDisabled={!canInteract || uploading || activeIngestJobs > 0}
              actionIcon="upload"
              onQueryChange={setKnowledgeQuery}
              onBuild={openFilePicker}
            />
          </div>
        </details>
      </section>

      <section className="agent-lite-chat-panel" aria-label={i18n.t("agentStudio.lite.chatAria")}>
        {loading ? (
          <div className="agent-lite-loading"><Spinner size={28} /> {i18n.t("agentStudio.lite.startingSession")}</div>
        ) : (
          <>
            <div className="agent-lite-messages" aria-live="polite">
              {messages.length ? messages.map((message) => (
                <article className={`agent-lite-message agent-lite-message--${message.role}`} key={message.id}>
                  <div className="agent-lite-message__avatar">
                    <Icon icon={message.role === "user" ? "person" : "clean"} />
                  </div>
                  <div className="agent-lite-message__body">
                    <span>{message.role === "user" ? i18n.t("agentStudio.lite.you") : appTitle}</span>
                    {message.role === "assistant" && !isPublicAccess
                      && (message.run || message.status === "pending" || message.progressEvents?.length) ? (
                      <AgentLiteRunProcess
                        nowMs={runClockNowMs}
                        progressEvents={message.progressEvents}
                        run={message.run?.kind === "agent_run" ? message.run : undefined}
                        startedAtMs={message.startedAtMs}
                      />
                    ) : null}
                    {message.role === "assistant" && message.progressEvents?.length
                      && (!isPublicAccess || message.status === "pending") ? (
                      <AgentLiteLiveProcess events={message.progressEvents} />
                    ) : null}
                    {message.role === "assistant" ? (
                      <>
                      <AgentRunAnswer
                        className="agent-lite-answer"
                        content={message.text}
                        error={message.status === "error"}
                        pending={message.status === "pending"}
                      />
                      {cadPreviewsFromRun(message.run).map((preview, index) => (
                        <AgentRunCadPreview
                          key={`${message.id}-cad-${preview.drawingSourceSha256 || index}`}
                          preview={preview}
                        />
                      ))}
                      </>
                    ) : (
                      <p>{message.text}</p>
                    )}
                    {message.status === "pending" ? <Spinner size={16} /> : null}
                  </div>
                </article>
              )) : (
                <div className="agent-lite-chat-empty">
                  <Icon icon="chat" />
                  <strong>{i18n.t("agentStudio.lite.startConversation")}</strong>
                  {appDescription ? <p>{appDescription}</p> : null}
                </div>
              )}
            </div>

            <footer className="agent-lite-composer">
              <div className="agent-studio-editor__composer">
                <form
                  className="agent-studio-editor__command"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (canAsk && !running && input.trim()) void handleAsk();
                  }}
                >
                  <Button
                    aria-label={i18n.t("agentStudio.lite.addQuestionContext")}
                    className="agent-studio-editor__command-add"
                    disabled={!canInteract || running}
                    icon="plus"
                    minimal
                    onClick={openFilePicker}
                    small
                    type="button"
                  />
                  <TextArea
                    aria-label={i18n.t("agentStudio.lite.askChatbot")}
                    autoResize
                    className="agent-studio-editor__command-input"
                    fill
                    maxLength={MAX_INPUT_CHARS}
                    rows={1}
                    value={input}
                    disabled={!canInteract || running}
                    placeholder={inactiveLabel ?? (activeIngestJobs
                      ? i18n.t("agentStudio.lite.indexingFiles")
                      : i18n.t("agentStudio.lite.askQuestion"))}
                    onChange={(event) => setInput(event.currentTarget.value)}
                    onKeyDown={handleComposerKeyDown}
                  />
                  <Button
                    aria-label={i18n.t("agentStudio.lite.sendQuestion")}
                    className="agent-studio-editor__command-send"
                    icon="arrow-up"
                    intent="primary"
                    loading={running}
                    minimal
                    small
                    type="submit"
                    disabled={!canAsk || running || !input.trim()}
                  />
                </form>
                <small>{i18n.t("agentStudio.lite.temporarySessionHelp")}</small>
              </div>
            </footer>
          </>
        )}
      </section>
    </main>
  );
}

export function AgentLiteSessionPage() {
  return (
    <AgentLiteI18nBoundary>
      <AgentLiteSessionContent />
    </AgentLiteI18nBoundary>
  );
}
