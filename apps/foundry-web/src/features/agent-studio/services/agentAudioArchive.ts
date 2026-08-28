import { apiPost } from "../../../shared/api";
import { AbortableSingleFlight } from "../../../shared/abortableSingleFlight";
import { loadAllProjectResources } from "../../../shared/projectResourcePagination";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse
} from "../../../shared/types";

const AUDIO_REVIEW_QUEUE_SOURCE = "agent-studio-audio-review-queue";
const AUDIO_REVIEW_QUEUE_PAGE_LIMIT = 100;
const AUDIO_REVIEW_QUEUE_MAX_PAGES = 50;
const audioReviewQueueFlights = new AbortableSingleFlight<string>();

export interface AgentAudioArchiveInput {
  agentId?: string;
  contentBase64: string;
  fileName: string;
  mimeType: string;
  projectId: string;
  sizeBytes: number;
}

export async function archiveAgentAudioAttachment(input: AgentAudioArchiveInput): Promise<string> {
  const created = await apiPost<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(input.projectId)}/resources`,
    {
      name: `Parent recording - ${input.fileName}`,
      resourceType: "upload-files",
      kind: "file",
      icon: "music",
      status: "active",
      section: "data",
      metadata: {
        source: "agent-studio-audio-attachment",
        originalFileName: input.fileName,
        ...(input.agentId ? { agentId: input.agentId } : {}),
        humanReviewRequired: true,
        retentionReviewRequired: true,
        containsSensitiveEducationData: true
      },
      files: [{
        fileName: input.fileName,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        contentBase64: input.contentBase64
      }]
    }
  );
  return created.resource.resourceId;
}

export interface AgentAudioAnalysisArchiveInput {
  agentId?: string;
  evidenceResourceId: string;
  fileName: string;
  projectId: string;
  run: unknown;
}

/**
 * Keeps the model result and the review queue item beside the immutable source
 * recording. This is an evidence link, not an approved CRM/SIS mutation.
 */
export async function appendAgentAudioAnalysis(input: AgentAudioAnalysisArchiveInput): Promise<string> {
  const run = record(input.run);
  const runId = text(run.runId) || `unidentified-${Date.now()}`;
  const answer = text(run.answer);
  const safeRunId = runId.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 120);
  const createdAt = new Date().toISOString();
  const proposalId = `audio-review-${safeRunId}`;
  const reviewQueueResourceId = await ensureAgentAudioReviewQueue(input.projectId);
  const manifest = {
    schemaVersion: "foundry.agent-audio-evidence/v1",
    proposalId,
    sourceEvidenceResourceId: input.evidenceResourceId,
    sourceFileName: input.fileName,
    reviewQueueResourceId,
    ...(input.agentId ? { agentId: input.agentId } : {}),
    agentRunId: runId,
    runKind: text(run.kind),
    runStatus: text(run.status),
    transcriptionAvailable: Boolean(answer),
    createdAt,
    reviewProposal: {
      proposalType: "admissions_communication_review",
      status: "pending_human_review",
      approvalRequired: true,
      writebackEnabled: false,
      proposedChanges: [],
      nextStep: "A staff reviewer must verify identity, transcription and extracted facts before creating any CRM/SIS field-change proposal."
    }
  };
  await apiPost(
    `/api/projects/${encodeURIComponent(input.projectId)}/resources/${encodeURIComponent(input.evidenceResourceId)}/files`,
    {
      files: [{
        fileName: `transcript-${safeRunId}.txt`,
        mimeType: "text/plain; charset=utf-8",
        contentBase64: utf8Base64(answer)
      }, {
        fileName: `review-proposal-${safeRunId}.json`,
        mimeType: "application/json",
        contentBase64: utf8Base64(`${JSON.stringify(manifest, null, 2)}\n`)
      }]
    }
  );
  await apiPost(
    `/api/projects/${encodeURIComponent(input.projectId)}/resources/${encodeURIComponent(reviewQueueResourceId)}/files`,
    {
      files: [{
        fileName: `${proposalId}.csv`,
        mimeType: "text/csv; charset=utf-8",
        contentBase64: utf8Base64(audioReviewProposalCsv({
          proposalId,
          projectId: input.projectId,
          agentId: input.agentId ?? "",
          agentRunId: runId,
          sourceEvidenceResourceId: input.evidenceResourceId,
          sourceFileName: input.fileName,
          runKind: text(run.kind),
          runStatus: text(run.status),
          transcriptionAvailable: Boolean(answer),
          transcriptText: answer,
          createdAt
        }))
      }]
    }
  );
  return reviewQueueResourceId;
}

export function ensureAgentAudioReviewQueue(projectId: string, signal?: AbortSignal): Promise<string> {
  return audioReviewQueueFlights.run(
    projectId,
    (sharedSignal) => findOrCreateAgentAudioReviewQueue(projectId, sharedSignal),
    signal
  );
}

async function findOrCreateAgentAudioReviewQueue(projectId: string, signal: AbortSignal): Promise<string> {
  const resources = await loadAllProjectResources({
    context: "Agent audio review queue inventory",
    filters: { resourceType: "dataset" },
    maxPages: AUDIO_REVIEW_QUEUE_MAX_PAGES,
    pageSize: AUDIO_REVIEW_QUEUE_PAGE_LIMIT,
    projectId,
    signal,
    stopWhen: (items) => items.some(isAudioReviewQueue)
  });
  const existing = resources.find(isAudioReviewQueue);
  if (existing) return existing.resourceId;
  const created = await apiPost<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources`,
    {
      name: "Agent audio human-review queue",
      resourceType: "dataset",
      kind: "file",
      icon: "confirm",
      status: "active",
      section: "files",
      tags: ["agent-studio", "audio-evidence", "human-review", "governed"],
      metadata: {
        source: AUDIO_REVIEW_QUEUE_SOURCE,
        schemaVersion: "foundry.agent-audio-review-queue/v1",
        appendOnly: true,
        approvalRequired: true,
        writebackEnabled: false,
        containsSensitiveEducationData: true
      }
    },
    { signal }
  );
  return created.resource.resourceId;
}

function isAudioReviewQueue(resource: PlatformProjectResourceRecord): boolean {
  return resource.resourceType === "dataset"
    && resource.status !== "archived"
    && text(record(resource.metadata).source) === AUDIO_REVIEW_QUEUE_SOURCE;
}

function audioReviewProposalCsv(row: Record<string, unknown>): string {
  const governed: Record<string, unknown> = {
    ...row,
    status: "pending_human_review",
    approvalRequired: true,
    writebackEnabled: false,
    dataClass: "sensitive_education_data",
    synthetic: false,
    evidenceBoundary: "Model output is unverified until a staff reviewer confirms identity, transcript, and extracted facts. No CRM/SIS writeback is enabled."
  };
  const columns = Object.keys(governed);
  return `${columns.map(csvCell).join(",")}\r\n${columns.map((column) => csvCell(governed[column])).join(",")}\r\n`;
}

function csvCell(value: unknown): string {
  const rendered = value === undefined || value === null ? "" : String(value);
  return /[",\r\n]/.test(rendered) ? `"${rendered.replaceAll('"', '""')}"` : rendered;
}

function utf8Base64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
