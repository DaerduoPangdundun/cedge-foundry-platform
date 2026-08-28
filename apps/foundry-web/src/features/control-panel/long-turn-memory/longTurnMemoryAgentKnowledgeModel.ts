import type { useI18n } from "../../../i18n/context";
import type {
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryIngestJobRecord
} from "../../../shared/types";
import type { NotepadKnowledgeSource } from "../../notepad/model/notepadKnowledgeSources";
import {
  type AgentKnowledgeSource
} from "./longTurnMemoryAgentDemoModel";
import {
  type BlueprintIcon
} from "./longTurnMemoryDemoSharedModel";
import {
  TUTORIAL_SAMPLE_DATASET_ID,
  TUTORIAL_SAMPLE_TITLE
} from "./longTurnMemoryRuntime";

type LongTurnMemoryI18n = ReturnType<typeof useI18n>;

export type LongTurnMemoryAgentLaunchItem = {
  datasetId: string;
  description: string;
  id: string;
  status: "queued" | "running" | "completed" | "failed" | "ready" | "sample";
  title: string;
  updatedAt?: string;
};

export type LongTurnMemoryKnowledgeSourcePickerOption = {
  icon: BlueprintIcon;
  id: string;
  projectId?: string;
  resourceId?: string;
  sourceType: "dataset" | "notepad";
  subtitle: string;
  title: string;
};

export function buildAgentLaunchItems({
  datasets,
  generatedAt,
  i18n,
  jobs
}: {
  datasets: PlatformLongTurnMemoryIndexResponse["datasets"] | undefined;
  generatedAt?: string;
  i18n: LongTurnMemoryI18n;
  jobs: PlatformLongTurnMemoryIngestJobRecord[];
}): LongTurnMemoryAgentLaunchItem[] {
  const datasetAgents = (datasets ?? []).slice(0, 4).map((dataset) => {
    const relatedJob = jobs.find((job) => job.datasetId === dataset.datasetId);
    const status = (relatedJob?.status ?? "ready") as LongTurnMemoryAgentLaunchItem["status"];
    return {
      id: `dataset-agent:${dataset.datasetId}`,
      datasetId: dataset.datasetId,
      title: dataset.datasetId === TUTORIAL_SAMPLE_DATASET_ID ? i18n.t("aipControl.longTurnMemory.agentName") : dataset.datasetId,
      description: i18n.t("aipControl.longTurnMemory.agentCardDescription", {
        documents: dataset.documents,
        chunks: dataset.chunks
      }),
      status,
      updatedAt: relatedJob?.updatedAt ?? generatedAt
    };
  });
  return datasetAgents.length ? datasetAgents : [{
    id: "tutorial-agent",
    datasetId: TUTORIAL_SAMPLE_DATASET_ID,
    title: i18n.t("aipControl.longTurnMemory.agentName"),
    description: i18n.t("aipControl.longTurnMemory.tutorialAgentDescription"),
    status: "sample",
    updatedAt: undefined
  }];
}

export function buildConfiguredSourceDatasetOptions(configuredDatasetId: string, datasetOptions: string[]): string[] {
  return Array.from(new Set([TUTORIAL_SAMPLE_DATASET_ID, configuredDatasetId, ...datasetOptions].filter(Boolean)));
}

export function buildKnowledgeSourceSelectOptions({
  agentKnowledgeSources,
  configuredSourceDatasetOptions,
  notepadKnowledgeSources
}: {
  agentKnowledgeSources: Array<{ datasetId: string }>;
  configuredSourceDatasetOptions: string[];
  notepadKnowledgeSources: NotepadKnowledgeSource[];
}): string[] {
  return Array.from(new Set([
    ...configuredSourceDatasetOptions,
    ...notepadKnowledgeSources.map((source) => source.datasetId),
    ...agentKnowledgeSources.map((source) => source.datasetId)
  ].filter(Boolean)));
}

export function buildAgentKnowledgePickerOptions({
  configuredDatasetId,
  configuredSourceDatasetOptions,
  i18n,
  notepadKnowledgeSources
}: {
  configuredDatasetId: string;
  configuredSourceDatasetOptions: string[];
  i18n: LongTurnMemoryI18n;
  notepadKnowledgeSources: NotepadKnowledgeSource[];
}): LongTurnMemoryKnowledgeSourcePickerOption[] {
  return [
    ...configuredSourceDatasetOptions.map((option) => ({
      id: option,
      title: option === TUTORIAL_SAMPLE_DATASET_ID ? TUTORIAL_SAMPLE_TITLE : option,
      subtitle: option === configuredDatasetId ? i18n.t("aipControl.longTurnMemory.currentMemoryRepository") : i18n.t("aipControl.longTurnMemory.sourceTypeDataset"),
      icon: "database" as BlueprintIcon,
      sourceType: "dataset" as const,
      projectId: undefined,
      resourceId: undefined
    })),
    ...notepadKnowledgeSources.map((source) => ({
      id: source.datasetId,
      title: source.title,
      subtitle: i18n.t("aipControl.longTurnMemory.sourceTypeNotepad"),
      icon: "document" as BlueprintIcon,
      sourceType: "notepad" as const,
      projectId: source.projectId,
      resourceId: source.resourceId
    }))
  ];
}

export function filterAgentKnowledgePickerOptions(
  options: LongTurnMemoryKnowledgeSourcePickerOption[],
  query: string
): LongTurnMemoryKnowledgeSourcePickerOption[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return options;
  return options.filter((option) => `${option.id} ${option.title} ${option.subtitle}`.toLowerCase().includes(normalizedQuery));
}

export function applyAgentKnowledgeSourceSelection({
  nextDatasetId,
  selectedOption,
  sources
}: {
  nextDatasetId: string;
  selectedOption?: LongTurnMemoryKnowledgeSourcePickerOption;
  sources: AgentKnowledgeSource[];
}): AgentKnowledgeSource[] {
  const [primary, ...rest] = sources;
  return [
    {
      ...(primary ?? {
        id: "primary-memory",
        role: "longTermMemory" as const,
        topK: 5
      }),
      datasetId: nextDatasetId,
      sourceType: selectedOption?.sourceType,
      title: selectedOption?.title,
      subtitle: selectedOption?.subtitle,
      projectId: selectedOption?.projectId,
      resourceId: selectedOption?.resourceId,
      role: selectedOption?.sourceType === "notepad" ? "referenceKnowledge" : primary?.role ?? "longTermMemory",
      enabled: true
    },
    ...rest
  ];
}

export function updateAgentKnowledgeSource(
  sources: AgentKnowledgeSource[],
  id: string,
  patch: Partial<AgentKnowledgeSource>
): AgentKnowledgeSource[] {
  return sources.map((source) => source.id === id ? { ...source, ...patch } : source);
}

export function addAgentKnowledgeSource({
  configuredDatasetId,
  id,
  sources
}: {
  configuredDatasetId: string;
  id: string;
  sources: AgentKnowledgeSource[];
}): AgentKnowledgeSource[] {
  return [
    ...sources,
    {
      id,
      datasetId: configuredDatasetId,
      role: "referenceKnowledge",
      topK: 3,
      enabled: true
    }
  ];
}

export function primaryAgentKnowledgeDataset(
  sources: AgentKnowledgeSource[],
  configuredDatasetId: string
): string {
  const primarySource = sources.find((source) => source.enabled && source.datasetId.trim())
    ?? sources.find((source) => source.datasetId.trim());
  return primarySource?.datasetId || configuredDatasetId;
}
