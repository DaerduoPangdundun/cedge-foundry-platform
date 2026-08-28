import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OFFICIAL_DEMO_PROJECT_ID } from "#shared";
import type {
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryIngestJobMetricsResponse,
  PlatformLongTurnMemoryIngestJobRecord,
  PlatformLongTurnMemorySearchResponse
} from "../../../shared/types";
import { serviceAccountErrorMessage } from "../shared/utils";
import {
  drainLongTurnMemoryJobs,
  getLongTurnMemoryMetrics,
  listLongTurnMemory,
  listLongTurnMemoryJobs,
  replayLongTurnMemoryJob,
  searchLongTurnMemory,
  startLongTurnMemoryJob,
  type LongTurnMemoryScopeInput
} from "./client";

export const LONG_TURN_MEMORY_DEFAULT_INDEX_ID = "platform_long_turn_memory";

export const DEMO_SOURCE_MEDIA_SCOPE: LongTurnMemoryScopeInput = {
  projectId: OFFICIAL_DEMO_PROJECT_ID,
  indexId: LONG_TURN_MEMORY_DEFAULT_INDEX_ID
};

export const TUTORIAL_SAMPLE_DATASET_ID = "video-frame-groups";
export const TUTORIAL_SAMPLE_TITLE = "Long-turn memory tutorial video frame groups";
export const TUTORIAL_SAMPLE_SEARCH = "Find the long-turn memory tutorial frame groups that describe the video timeline and generated one-second frame coverage.";
export const TUTORIAL_FOLLOWUP_SEARCH = "Which video frame groups should the agent inspect before explaining the long-turn memory workflow?";
export const TUTORIAL_AGENT_TEST_PROMPT = "Which video frame groups should the agent inspect before explaining the long-turn memory workflow?";
export const TUTORIAL_SAMPLE_TEXT = [
  "The howtoaddlongturnmemory video has been sampled into one-second frames.",
  "Those frames are grouped into ten-second frame-memory documents in the video-frame-groups dataset.",
  "Each group records its time range, frame coverage, contact sheet reference, and generated workflow summary.",
  "Future agent answers should retrieve the relevant frame groups before explaining the workflow."
].join("\n\n");

export type LongTurnMemoryRuntimeLabels = {
  loadFailed: string;
  searchFailed: string;
  jobCreateFailed: string;
  drainFailed: string;
  replayFailed: string;
};

export function longTurnMemoryScopeFromProject(projectId: string | null | undefined): LongTurnMemoryScopeInput {
  return {
    projectId: projectId?.trim() ?? "",
    indexId: LONG_TURN_MEMORY_DEFAULT_INDEX_ID
  };
}

export function useLongTurnMemoryRuntime(labels: LongTurnMemoryRuntimeLabels, projectId: string | null | undefined) {
  const initialProjectId = projectId?.trim() ?? "";
  const initialProjectIdRef = useRef(initialProjectId);
  const [scope, setScope] = useState<LongTurnMemoryScopeInput>(() => longTurnMemoryScopeFromProject(initialProjectId));
  const [index, setIndex] = useState<PlatformLongTurnMemoryIndexResponse | null>(null);
  const [jobs, setJobs] = useState<PlatformLongTurnMemoryIngestJobRecord[]>([]);
  const [metrics, setMetrics] = useState<PlatformLongTurnMemoryIngestJobMetricsResponse | null>(null);
  const [searchResponse, setSearchResponse] = useState<PlatformLongTurnMemorySearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [datasetId, setDatasetId] = useState(TUTORIAL_SAMPLE_DATASET_ID);
  const [documentTitle, setDocumentTitle] = useState(TUTORIAL_SAMPLE_TITLE);
  const [documentText, setDocumentText] = useState("");
  const [embed, setEmbed] = useState(true);
  const [maxChunksPerRun, setMaxChunksPerRun] = useState(10);
  const [searchQuery, setSearchQuery] = useState(TUTORIAL_SAMPLE_SEARCH);
  const [composerText, setComposerText] = useState("");
  const [selectedDatasetId, setSelectedDatasetId] = useState("");
  const [sourcesExpanded, setSourcesExpanded] = useState(true);
  const [autoSearchStarted, setAutoSearchStarted] = useState(false);
  const selectedDatasetIdRef = useRef(selectedDatasetId);

  const scopeReady = Boolean(scope.projectId.trim());
  const datasetOptions = useMemo(() => index?.datasets.map((dataset) => dataset.datasetId) ?? [], [index]);
  const latestJob = jobs[0];
  const workspaceResult = searchResponse?.results[0];
  const activeDataset = index?.datasets.find((dataset) => dataset.datasetId === selectedDatasetId);
  const workspaceCitations = searchResponse?.results.slice(0, 3) ?? [];

  useEffect(() => {
    const previousInitialProjectId = initialProjectIdRef.current;
    initialProjectIdRef.current = initialProjectId;
    setScope((current) => {
      const currentProjectId = current.projectId.trim();
      if (currentProjectId && currentProjectId !== previousInitialProjectId) return current;
      if (currentProjectId === initialProjectId && current.indexId?.trim()) return current;
      return {
        ...current,
        projectId: initialProjectId,
        indexId: current.indexId?.trim() || LONG_TURN_MEMORY_DEFAULT_INDEX_ID
      };
    });
  }, [initialProjectId]);

  useEffect(() => {
    selectedDatasetIdRef.current = selectedDatasetId;
  }, [selectedDatasetId]);

  const refresh = useCallback(async () => {
    if (!scopeReady) return;
    setLoading(true);
    setError(null);
    try {
      const [nextIndex, nextJobs, nextMetrics] = await Promise.all([
        listLongTurnMemory(scope),
        listLongTurnMemoryJobs(scope, 25),
        getLongTurnMemoryMetrics(scope)
      ]);
      setIndex(nextIndex);
      setJobs(nextJobs.jobs);
      setMetrics(nextMetrics);
      if (!selectedDatasetIdRef.current && nextIndex.datasets[0]?.datasetId) {
        const preferredDatasetId = nextIndex.datasets.some((dataset) => dataset.datasetId === TUTORIAL_SAMPLE_DATASET_ID)
          ? TUTORIAL_SAMPLE_DATASET_ID
          : nextIndex.datasets[0].datasetId;
        selectedDatasetIdRef.current = preferredDatasetId;
        setSelectedDatasetId(preferredDatasetId);
        setDatasetId(preferredDatasetId);
      }
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, labels.loadFailed));
    } finally {
      setLoading(false);
    }
  }, [labels.loadFailed, scope, scopeReady]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!scopeReady || autoSearchStarted || searchResponse || !index?.datasets.length) return;
    const preferredDatasetId = index.datasets.some((dataset) => dataset.datasetId === TUTORIAL_SAMPLE_DATASET_ID)
      ? TUTORIAL_SAMPLE_DATASET_ID
      : index.datasets[0].datasetId;
    const query = searchQuery.trim() || TUTORIAL_SAMPLE_SEARCH;
    setAutoSearchStarted(true);
    setSelectedDatasetId(preferredDatasetId);
    setDatasetId(preferredDatasetId);
    setSearchQuery(query);
    setComposerText((current) => current.trim() ? current : TUTORIAL_FOLLOWUP_SEARCH);
    setWorking(true);
    setError(null);
    void searchLongTurnMemory(scope, query, preferredDatasetId, 8)
      .then((response) => {
        setSearchResponse(response);
        setSourcesExpanded(true);
      })
      .catch((searchError) => {
        setError(serviceAccountErrorMessage(searchError, labels.searchFailed));
      })
      .finally(() => setWorking(false));
  }, [autoSearchStarted, index?.datasets, labels.searchFailed, scope, scopeReady, searchQuery, searchResponse]);

  async function createJob(drainAfterCreate = false, searchAfterDrain = false) {
    if (!scopeReady || !documentText.trim()) return;
    setWorking(true);
    setError(null);
    try {
      const nextDatasetId = datasetId;
      await startLongTurnMemoryJob(scope, {
        datasetId: nextDatasetId,
        documents: [{
          documentId: `${nextDatasetId}-manual`,
          title: documentTitle,
          text: documentText
        }],
        embed,
        maxChunksPerRun
      });
      if (drainAfterCreate) {
        await drainLongTurnMemoryJobs(scope, 1);
      }
      if (searchAfterDrain && searchQuery.trim()) {
        setSelectedDatasetId(nextDatasetId);
        setSearchResponse(await searchLongTurnMemory(scope, searchQuery, nextDatasetId, 8));
      }
      await refresh();
    } catch (jobError) {
      setError(serviceAccountErrorMessage(jobError, labels.jobCreateFailed));
    } finally {
      setWorking(false);
    }
  }

  async function drainJobs(limit = 1) {
    if (!scopeReady) return;
    setWorking(true);
    setError(null);
    try {
      await drainLongTurnMemoryJobs(scope, limit);
      await refresh();
    } catch (drainError) {
      setError(serviceAccountErrorMessage(drainError, labels.drainFailed));
    } finally {
      setWorking(false);
    }
  }

  async function replayJob(jobId: string) {
    setWorking(true);
    setError(null);
    try {
      await replayLongTurnMemoryJob(scope, jobId, true);
      await refresh();
    } catch (replayError) {
      setError(serviceAccountErrorMessage(replayError, labels.replayFailed));
    } finally {
      setWorking(false);
    }
  }

  async function runSearch() {
    if (!scopeReady || !searchQuery.trim()) return;
    setWorking(true);
    setError(null);
    try {
      setSearchResponse(await searchLongTurnMemory(scope, searchQuery, selectedDatasetId || undefined, 8));
      setSourcesExpanded(true);
    } catch (searchError) {
      setError(serviceAccountErrorMessage(searchError, labels.searchFailed));
    } finally {
      setWorking(false);
    }
  }

  async function runComposerSearch() {
    const query = composerText.trim() || searchQuery.trim();
    if (!scopeReady || !query) return;
    setWorking(true);
    setError(null);
    try {
      setSearchQuery(query);
      setSearchResponse(await searchLongTurnMemory(scope, query, selectedDatasetId || undefined, 8));
      setSourcesExpanded(true);
    } catch (searchError) {
      setError(serviceAccountErrorMessage(searchError, labels.searchFailed));
    } finally {
      setWorking(false);
    }
  }

  return {
    activeDataset,
    autoSearchStarted,
    composerText,
    createJob,
    datasetId,
    datasetOptions,
    documentText,
    documentTitle,
    drainJobs,
    embed,
    error,
    index,
    jobs,
    latestJob,
    loading,
    maxChunksPerRun,
    metrics,
    refresh,
    replayJob,
    runComposerSearch,
    runSearch,
    scope,
    scopeReady,
    searchQuery,
    searchResponse,
    selectedDatasetId,
    setAutoSearchStarted,
    setComposerText,
    setDatasetId,
    setDocumentText,
    setDocumentTitle,
    setEmbed,
    setError,
    setIndex,
    setJobs,
    setMaxChunksPerRun,
    setMetrics,
    setScope,
    setSearchQuery,
    setSearchResponse,
    setSelectedDatasetId,
    setSourcesExpanded,
    setWorking,
    sourcesExpanded,
    working,
    workspaceCitations,
    workspaceResult
  };
}
