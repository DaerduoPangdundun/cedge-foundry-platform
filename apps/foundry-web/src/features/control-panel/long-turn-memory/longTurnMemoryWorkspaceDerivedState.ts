import type { useI18n } from "../../../i18n/context";
import type {
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryIngestJobRecord,
  PlatformLongTurnMemorySearchResponse
} from "../../../shared/types";
import { compactDateTimeLabel } from "../shared/utils";
import {
  TUTORIAL_SAMPLE_DATASET_ID,
  TUTORIAL_SAMPLE_TEXT,
  TUTORIAL_SAMPLE_TITLE
} from "./longTurnMemoryRuntime";

type LongTurnMemoryI18n = ReturnType<typeof useI18n>;
type WorkspaceCitation = PlatformLongTurnMemorySearchResponse["results"][number];

export type LongTurnMemoryRecommendationSource = {
  id: string;
  meta: string;
  score: number | null;
  sourceUri?: string;
  text: string;
  title: string;
};

export type LongTurnMemorySessionItem = {
  datasetId: string;
  icon: "database" | "error" | "tick-circle" | "time";
  id: string;
  meta: string;
  title: string;
};

export function buildRecommendationSources({
  datasetId,
  documentTitle,
  selectedDatasetId,
  workspaceCitations
}: {
  datasetId: string;
  documentTitle: string;
  selectedDatasetId: string;
  workspaceCitations: WorkspaceCitation[];
}): LongTurnMemoryRecommendationSource[] {
  return workspaceCitations.length
    ? workspaceCitations.map((result) => ({
      id: result.chunkId,
      title: result.title,
      meta: `${result.datasetId} / #${result.chunkIndex + 1}`,
      text: result.text,
      sourceUri: result.sourceUri,
      score: result.score
    }))
    : [{
      id: "tutorial-video-frame-groups",
      title: documentTitle || TUTORIAL_SAMPLE_TITLE,
      meta: selectedDatasetId || datasetId || TUTORIAL_SAMPLE_DATASET_ID,
      text: TUTORIAL_SAMPLE_TEXT,
      sourceUri: undefined,
      score: null
    }];
}

export function buildSessionItems({
  datasets,
  i18n,
  jobs
}: {
  datasets: PlatformLongTurnMemoryIndexResponse["datasets"] | undefined;
  i18n: LongTurnMemoryI18n;
  jobs: PlatformLongTurnMemoryIngestJobRecord[];
}): LongTurnMemorySessionItem[] {
  const jobItems = jobs.slice(0, 5).map((job) => ({
    id: `job:${job.jobId}`,
    datasetId: job.datasetId,
    title: job.datasetId,
    meta: `${job.status} / ${compactDateTimeLabel(job.updatedAt)}`,
    icon: job.status === "failed" ? "error" as const : job.status === "completed" ? "tick-circle" as const : "time" as const
  }));
  const datasetItems = (datasets ?? []).slice(0, 5).map((dataset) => ({
    id: `dataset:${dataset.datasetId}`,
    datasetId: dataset.datasetId,
    title: dataset.datasetId,
    meta: `${dataset.documents} ${i18n.t("aipControl.longTurnMemory.documents")} / ${dataset.chunks} ${i18n.t("aipControl.longTurnMemory.chunks")}`,
    icon: "database" as const
  }));
  return [...jobItems, ...datasetItems].slice(0, 8);
}

export function buildWorkspaceAnswerText(i18n: LongTurnMemoryI18n, recommendationSources: LongTurnMemoryRecommendationSource[]): string {
  return [
    i18n.t("aipControl.longTurnMemory.videoFrameAnswerIntro"),
    ...recommendationSources.map((source) => `${source.title}: ${source.text}`)
  ].join("\n");
}

export function buildAgentAnswerText({
  agentQueryRunDatasetId,
  agentQuerySources,
  i18n,
  recommendationSources
}: {
  agentQueryRunDatasetId?: string;
  agentQuerySources: WorkspaceCitation[];
  i18n: LongTurnMemoryI18n;
  recommendationSources: LongTurnMemoryRecommendationSource[];
}): string {
  const agentQuerySourceCount = agentQuerySources.length;
  return agentQuerySourceCount
    ? [
        i18n.t("aipControl.longTurnMemory.agentAnswerFromRetrievedFrames", {
          count: agentQuerySourceCount,
          dataset: agentQueryRunDatasetId ?? TUTORIAL_SAMPLE_DATASET_ID
        }),
        ...agentQuerySources.map((source) => `${source.documentTitle || source.title}: ${source.text}`)
      ].join("\n")
    : [
        i18n.t("aipControl.longTurnMemory.answerPreparedFrameMemory"),
        i18n.t("aipControl.longTurnMemory.videoFrameAnswerIntro"),
        ...recommendationSources.map((source) => `${source.title}: ${source.text}`),
        i18n.t("aipControl.longTurnMemory.videoFrameRecommendationReason")
      ].join("\n");
}

