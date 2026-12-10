import type {NotepadAiJobRecord} from "#shared/notepad-ai";
import type {PlatformOperationJobRef} from "#shared/platform-operations";
import {notepadAuthorityDigest as hash} from "../../notepad/documents/platform_notepad_document_authority.js";

export const managedNotepadAiJobId = (authority: {actor:string;projectId:string;documentId:string}, idempotencyKey: string, retryOf?: string) =>
  `notepad-ai-${hash({actor: authority.actor, projectId: authority.projectId, documentId: authority.documentId, idempotencyKey, retryOf})}`;
export function publicNotepadAiJob(job: NotepadAiJobRecord): PlatformOperationJobRef {
  return {provider: "platform.notepad-ai.v1", jobId: job.jobId, status: job.error === "native_unknown_dispatch_outcome" ? "interrupted" : job.cancellationRequestedAt && job.status === "running" ? "cancel_requested" : job.status === "succeeded" ? "completed" : job.status,
    attempt: job.attempt, createdAt: job.requestedAt, updatedAt: job.updatedAt,
    ...(job.cancellationRequestedAt ? {cancellationRequestedAt: job.cancellationRequestedAt} : {}),
    ...(job.status === "canceled" && job.finishedAt ? {cancellationCompletedAt: job.finishedAt} : {})};
}
