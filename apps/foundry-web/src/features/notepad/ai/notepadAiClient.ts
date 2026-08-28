import {
  NOTEPAD_AI_APPLICATION_AUDIT_KIND,
  NOTEPAD_AI_APPLICATION_PREPARATION_KIND,
  NOTEPAD_AI_PROTOCOL_VERSION,
  isNotepadAiProgressEvent,
  isNotepadAiJobRecord,
  isNotepadAiProposal,
  isNotepadAiSessionMessageRecord,
  isNotepadAiSessionRecord,
  type NotepadAiApplicationAuditRecord,
  type NotepadAiApplicationAuditRequest,
  type NotepadAiApplicationPreparationRecord,
  type NotepadAiApplicationPreparationRequest,
  type NotepadAiAuditListResponse,
  type NotepadAiProposal,
  type NotepadAiJobRecord,
  type NotepadAiProgressEvent,
  type NotepadAiRequest,
  type NotepadAiSessionMessageRecord,
  type NotepadAiSessionRecord
} from "#shared/notepad-ai";
import { ApiError, apiFetch, apiGet, apiPost } from "../../../shared/api";
import { consumePlatformSse } from "../../../shared/sse";

export function notepadAiProposalPath(projectId: string, documentId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(documentId)}/notepad-ai/proposals`;
}

export function notepadAiJobsPath(projectId: string, documentId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(documentId)}/notepad-ai/jobs`;
}

export function notepadAiSessionsPath(projectId: string, documentId: string): string {
  return `${notepadAiProposalPath(projectId, documentId).replace(/\/proposals$/, "")}/sessions`;
}

export async function createNotepadAiSession(
  projectId: string,
  documentId: string,
  title: string
): Promise<NotepadAiSessionRecord> {
  const value = await apiPost<unknown>(notepadAiSessionsPath(projectId, documentId), { title });
  return validateSessionEnvelope(value, projectId, documentId).session;
}

export async function listNotepadAiSessions(projectId: string, documentId: string): Promise<NotepadAiSessionRecord[]> {
  const value = await apiGet<unknown>(notepadAiSessionsPath(projectId, documentId));
  if (!isRecord(value) || value.ok !== true || !Array.isArray(value.sessions)
    || value.sessions.some((session) => !isNotepadAiSessionRecord(session)
      || session.projectId !== projectId || session.documentId !== documentId)) {
    throw new Error("Notepad AI session list does not satisfy the active document scope");
  }
  return value.sessions;
}

export async function getNotepadAiSessionHistory(
  projectId: string,
  documentId: string,
  sessionId: string
): Promise<{ session: NotepadAiSessionRecord; messages: NotepadAiSessionMessageRecord[] }> {
  const value = await apiGet<unknown>(`${notepadAiSessionsPath(projectId, documentId)}/${encodeURIComponent(sessionId)}`);
  const { session } = validateSessionEnvelope(value, projectId, documentId, sessionId);
  if (!isRecord(value) || !Array.isArray(value.messages)
    || value.messages.some((message) => !isNotepadAiSessionMessageRecord(message)
      || message.sessionId !== sessionId || message.projectId !== projectId || message.documentId !== documentId)) {
    throw new Error("Notepad AI session history does not satisfy the active document scope");
  }
  return { session, messages: value.messages };
}

export async function archiveNotepadAiSession(
  projectId: string,
  documentId: string,
  sessionId: string
): Promise<NotepadAiSessionRecord> {
  const value = await apiPost<unknown>(
    `${notepadAiSessionsPath(projectId, documentId)}/${encodeURIComponent(sessionId)}/archive`,
    {}
  );
  return validateSessionEnvelope(value, projectId, documentId, sessionId).session;
}

export async function createNotepadAiJob(request: NotepadAiRequest, signal?: AbortSignal): Promise<NotepadAiJobRecord> {
  return validateJobResponse(
    signal
      ? await apiPost<unknown>(notepadAiJobsPath(request.projectId, request.documentId), request, { signal })
      : await apiPost<unknown>(notepadAiJobsPath(request.projectId, request.documentId), request),
    request.projectId,
    request.documentId
  );
}

export async function getNotepadAiJob(projectId: string, documentId: string, jobId: string): Promise<NotepadAiJobRecord> {
  return validateJobResponse(await apiGet<unknown>(`${notepadAiJobsPath(projectId, documentId)}/${encodeURIComponent(jobId)}`), projectId, documentId);
}

export async function cancelNotepadAiJob(projectId: string, documentId: string, jobId: string): Promise<NotepadAiJobRecord> {
  return validateJobResponse(await apiPost<unknown>(`${notepadAiJobsPath(projectId, documentId)}/${encodeURIComponent(jobId)}/cancel`, {}), projectId, documentId);
}

export async function generateNotepadAiProposal(request: NotepadAiRequest, signal?: AbortSignal): Promise<NotepadAiProposal> {
  const path = notepadAiProposalPath(request.projectId, request.documentId);
  const value = signal
    ? await apiPost<unknown>(path, request, { signal })
    : await apiPost<unknown>(path, request);
  return validateProposalResponse(value, request);
}

export class NotepadAiStreamingUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotepadAiStreamingUnavailableError";
  }
}

export async function generateNotepadAiProposalStream(
  request: NotepadAiRequest,
  onProgress: (event: NotepadAiProgressEvent) => void,
  signal?: AbortSignal
): Promise<NotepadAiProposal> {
  const path = `${notepadAiProposalPath(request.projectId, request.documentId)}/stream`;
  const response = await apiFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal
  });
  if ([404, 405, 501].includes(response.status)) {
    throw new NotepadAiStreamingUnavailableError(`Notepad AI progress stream is unavailable (${String(response.status)})`);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: unknown };
    throw new Error(typeof body.error === "string" ? body.error : `Notepad AI stream returned ${String(response.status)}`);
  }
  let proposal: NotepadAiProposal | null = null;
  let streamError: Error | null = null;
  await consumePlatformSse(response, (event) => {
    if (event.event === "progress") {
      if (!isNotepadAiProgressEvent(event.data)) throw new Error("Notepad AI progress event is invalid");
      onProgress(event.data);
    } else if (event.event === "result") {
      proposal = validateProposalResponse(event.data, request);
    } else if (event.event === "error") {
      const message = typeof event.data === "object" && event.data !== null && "error" in event.data
        ? String((event.data as { error: unknown }).error)
        : "Notepad AI stream failed";
      streamError = new Error(message);
    }
  });
  if (streamError) throw streamError;
  if (!proposal) throw new Error("Notepad AI progress stream ended without a proposal");
  return proposal;
}

function validateProposalResponse(value: unknown, request: NotepadAiRequest): NotepadAiProposal {
  if (!isNotepadAiProposal(value)) {
    throw new Error("Notepad AI proposal response does not satisfy the platform contract");
  }
  if (value.requestId !== request.requestId
    || value.projectId !== request.projectId
    || value.documentId !== request.documentId) {
    throw new Error("Notepad AI proposal response escaped the active document scope");
  }
  return value;
}

function validateJobResponse(value: unknown, projectId: string, documentId: string): NotepadAiJobRecord {
  if (!isNotepadAiJobRecord(value) || value.projectId !== projectId || value.documentId !== documentId) {
    throw new Error("Notepad AI job response does not satisfy the active document scope");
  }
  return value;
}

function validateSessionEnvelope(
  value: unknown,
  projectId: string,
  documentId: string,
  sessionId?: string
): { session: NotepadAiSessionRecord } {
  if (!isRecord(value) || value.ok !== true || !isNotepadAiSessionRecord(value.session)
    || value.session.projectId !== projectId || value.session.documentId !== documentId
    || (sessionId !== undefined && value.session.sessionId !== sessionId)) {
    throw new Error("Notepad AI session response does not satisfy the active document scope");
  }
  return { session: value.session };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function notepadAiApplicationAuditPath(
  projectId: string,
  documentId: string,
  proposalId: string
): string {
  return `${notepadAiProposalPath(projectId, documentId)}/${encodeURIComponent(proposalId)}/applications`;
}

export function notepadAiApplicationPreparationPath(
  projectId: string,
  documentId: string,
  proposalId: string
): string {
  return `${notepadAiProposalPath(projectId, documentId)}/${encodeURIComponent(proposalId)}/application-preparations`;
}

export function notepadAiAuditPath(projectId: string, documentId: string): string {
  return `${notepadAiProposalPath(projectId, documentId).replace(/\/proposals$/, "")}/audit`;
}

export async function getNotepadAiAudit(
  projectId: string,
  documentId: string,
  signal?: AbortSignal
): Promise<NotepadAiAuditListResponse> {
  const path = notepadAiAuditPath(projectId, documentId);
  const value = await retryNotepadAiAuditRequest(() => signal
    ? apiGet<NotepadAiAuditListResponse>(path, { signal })
    : apiGet<NotepadAiAuditListResponse>(path));
  if (value?.ok !== true
    || value.kind !== "foundry.notepad.ai.audit-list"
    || value.projectId !== projectId
    || value.documentId !== documentId
    || !Array.isArray(value.proposals)
    || !Array.isArray(value.applicationPreparations)
    || !Array.isArray(value.applications)) {
    throw new Error("Notepad AI audit response does not satisfy the active document scope");
  }
  return value;
}

export async function recordNotepadAiProposalApplicationPreparation(
  input: Omit<NotepadAiApplicationPreparationRequest, "kind" | "protocolVersion">,
  signal?: AbortSignal
): Promise<NotepadAiApplicationPreparationRecord> {
  const request: NotepadAiApplicationPreparationRequest = {
    kind: NOTEPAD_AI_APPLICATION_PREPARATION_KIND,
    protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
    ...input
  };
  const path = notepadAiApplicationPreparationPath(input.projectId, input.documentId, input.proposalId);
  return retryNotepadAiAuditRequest(() => signal
    ? apiPost<NotepadAiApplicationPreparationRecord>(path, request, { signal })
    : apiPost<NotepadAiApplicationPreparationRecord>(path, request));
}

export async function recordNotepadAiProposalApplication(
  input: Omit<NotepadAiApplicationAuditRequest, "kind" | "protocolVersion">,
  signal?: AbortSignal
): Promise<NotepadAiApplicationAuditRecord> {
  const request: NotepadAiApplicationAuditRequest = {
    kind: NOTEPAD_AI_APPLICATION_AUDIT_KIND,
    protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
    ...input
  };
  const path = notepadAiApplicationAuditPath(input.projectId, input.documentId, input.proposalId);
  return retryNotepadAiAuditRequest(() => signal
    ? apiPost<NotepadAiApplicationAuditRecord>(path, request, { signal })
    : apiPost<NotepadAiApplicationAuditRecord>(path, request));
}

async function retryNotepadAiAuditRequest<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (cause) {
    if (!isRetryableNotepadAiAuditError(cause)) throw cause;
    return request();
  }
}

function isRetryableNotepadAiAuditError(cause: unknown): boolean {
  if (cause instanceof ApiError) return cause.status >= 500;
  return !(cause instanceof DOMException && cause.name === "AbortError");
}
