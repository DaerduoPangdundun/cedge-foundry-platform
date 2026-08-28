import { Button, Callout, Card, Checkbox, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, NumericInput, Spinner, Tag, TextArea } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type {
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryIngestJobMetricsResponse,
  PlatformLongTurnMemoryIngestJobRecord,
  PlatformLongTurnMemorySearchResponse
} from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import { compactDateTimeLabel } from "../shared/utils";
import { TUTORIAL_SAMPLE_DATASET_ID } from "./longTurnMemoryRuntime";

const JOB_STATUS_INTENT: Record<PlatformLongTurnMemoryIngestJobRecord["status"], Intent> = {
  queued: Intent.PRIMARY,
  running: Intent.WARNING,
  completed: Intent.SUCCESS,
  failed: Intent.DANGER
};

export function LongTurnMemoryRuntimeDataSection({
  createJob,
  datasetId,
  datasetOptions,
  documentText,
  documentTitle,
  drainJobs,
  embed,
  index,
  jobs,
  latestJob,
  loading,
  maxChunksPerRun,
  metrics,
  replayJob,
  runSearch,
  scopeReady,
  searchQuery,
  searchResponse,
  selectedDatasetId,
  setDatasetId,
  setDocumentText,
  setDocumentTitle,
  setEmbed,
  setMaxChunksPerRun,
  setSearchQuery,
  setSelectedDatasetId,
  useTutorialSample,
  working
}: {
  createJob: (drainAfterCreate?: boolean, searchAfterDrain?: boolean) => void | Promise<void>;
  datasetId: string;
  datasetOptions: string[];
  documentText: string;
  documentTitle: string;
  drainJobs: (limit?: number) => void | Promise<void>;
  embed: boolean;
  index: PlatformLongTurnMemoryIndexResponse | null;
  jobs: PlatformLongTurnMemoryIngestJobRecord[];
  latestJob?: PlatformLongTurnMemoryIngestJobRecord;
  loading: boolean;
  maxChunksPerRun: number;
  metrics: PlatformLongTurnMemoryIngestJobMetricsResponse | null;
  replayJob: (jobId: string) => void | Promise<void>;
  runSearch: () => void | Promise<void>;
  scopeReady: boolean;
  searchQuery: string;
  searchResponse: PlatformLongTurnMemorySearchResponse | null;
  selectedDatasetId: string;
  setDatasetId: Dispatch<SetStateAction<string>>;
  setDocumentText: Dispatch<SetStateAction<string>>;
  setDocumentTitle: Dispatch<SetStateAction<string>>;
  setEmbed: Dispatch<SetStateAction<boolean>>;
  setMaxChunksPerRun: Dispatch<SetStateAction<number>>;
  setSearchQuery: Dispatch<SetStateAction<string>>;
  setSelectedDatasetId: Dispatch<SetStateAction<string>>;
  useTutorialSample: () => void;
  working: boolean;
}) {
  const i18n = useI18n();

  return (
    <>
      <section className="control-panel-home-panel">
        <header>
          <h2>{i18n.t("aipControl.longTurnMemory.ingestTitle")}</h2>
          <span>{latestJob ? i18n.t("aipControl.longTurnMemory.latestJob", { status: latestJob.status }) : i18n.t("aipControl.longTurnMemory.noJobs")}</span>
        </header>
        <div className="aip-control-long-turn-form">
          <FormGroup label={i18n.t("aipControl.longTurnMemory.datasetId")} labelFor="long-turn-memory-dataset">
            <InputGroup id="long-turn-memory-dataset" value={datasetId} onChange={(event) => setDatasetId(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.longTurnMemory.documentTitle")} labelFor="long-turn-memory-title">
            <InputGroup id="long-turn-memory-title" value={documentTitle} onChange={(event) => setDocumentTitle(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.longTurnMemory.maxChunks")} labelFor="long-turn-memory-max-chunks">
            <NumericInput id="long-turn-memory-max-chunks" fill min={1} max={1000} value={maxChunksPerRun} onValueChange={(value) => setMaxChunksPerRun(Number.isFinite(value) ? value : 10)} />
          </FormGroup>
          <Checkbox checked={embed} label={i18n.t("aipControl.longTurnMemory.embed")} onChange={(event) => setEmbed(event.currentTarget.checked)} />
        </div>
        <FormGroup label={i18n.t("aipControl.longTurnMemory.documentText")} labelFor="long-turn-memory-text">
          <TextArea id="long-turn-memory-text" fill rows={6} value={documentText} onChange={(event) => setDocumentText(event.currentTarget.value)} />
        </FormGroup>
        <div className="control-panel-page-actions">
          <Button icon="manual" disabled={working} onClick={useTutorialSample}>
            {i18n.t("aipControl.longTurnMemory.useTutorialSample")}
          </Button>
          <Button icon="upload" intent={Intent.PRIMARY} loading={working} disabled={!scopeReady || !documentText.trim()} onClick={() => void createJob(false)}>
            {i18n.t("aipControl.longTurnMemory.createJob")}
          </Button>
          <Button icon="send-to-graph" loading={working} disabled={!scopeReady || !documentText.trim()} onClick={() => void createJob(true)}>
            {i18n.t("aipControl.longTurnMemory.createAndDrain")}
          </Button>
          <Button icon="search" loading={working} disabled={!scopeReady || !documentText.trim() || !searchQuery.trim()} onClick={() => void createJob(true, true)}>
            {i18n.t("aipControl.longTurnMemory.createDrainSearch")}
          </Button>
          <Button icon="fast-forward" loading={working} disabled={!scopeReady} onClick={() => void drainJobs(5)}>
            {i18n.t("aipControl.longTurnMemory.drainFive")}
          </Button>
        </div>
      </section>

      <section className="control-panel-home-panel">
        <header>
          <h2>{i18n.t("aipControl.longTurnMemory.datasets")}</h2>
          <span>{index?.generatedAt ? i18n.t("aipControl.modules.updatedAt", { time: compactDateTimeLabel(index.generatedAt) }) : i18n.t("common.notAvailable")}</span>
        </header>
        {loading ? (
          <div className="aip-control-runtime-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
        ) : index?.datasets.length ? (
          <div className="aip-control-long-turn-dataset-grid">
            {index.datasets.map((dataset) => (
              <Card className="aip-control-runtime-capability-card" key={dataset.datasetId} interactive onClick={() => setSelectedDatasetId(dataset.datasetId)}>
                <span className="control-panel-task-card-icon"><Icon icon="database" /></span>
                <span>
                  <strong>{dataset.datasetId}</strong>
                  <em>{dataset.documents} {i18n.t("aipControl.longTurnMemory.documents")} / {dataset.chunks} {i18n.t("aipControl.longTurnMemory.chunks")}</em>
                </span>
                <Tag minimal intent={dataset.embedded ? Intent.SUCCESS : Intent.NONE}>{dataset.embedded}</Tag>
              </Card>
            ))}
          </div>
        ) : (
          <NonIdealState icon="database" title={i18n.t("aipControl.longTurnMemory.noDatasets")} description={i18n.t("aipControl.longTurnMemory.noDatasetsDescription")} />
        )}
      </section>

      <section className="control-panel-home-panel">
        <header>
          <h2>{i18n.t("aipControl.longTurnMemory.jobs")}</h2>
          <span>{metrics ? `${metrics.completed} ${i18n.t("status.completed")} / ${metrics.failed} ${i18n.t("status.failed")}` : i18n.t("common.notAvailable")}</span>
        </header>
        {jobs.length ? (
          <div className="aip-control-long-turn-job-list">
            {jobs.map((job) => (
              <Card className="aip-control-runtime-business-card" key={job.jobId}>
                <header>
                  <div>
                    <h3>{job.datasetId}</h3>
                    <p>{job.jobId}</p>
                  </div>
                  <Tag minimal intent={JOB_STATUS_INTENT[job.status]}>{job.status}</Tag>
                </header>
                <div className="aip-control-runtime-business-meta">
                  <span>{i18n.t("aipControl.longTurnMemory.documents")}: <strong>{job.completedDocuments}/{job.requestedDocuments}</strong></span>
                  <span>{i18n.t("aipControl.longTurnMemory.chunks")}: <strong>{job.chunks}</strong></span>
                  <span>{i18n.t("aipControl.longTurnMemory.embedded")}: <strong>{job.embedded}</strong></span>
                  <span>{i18n.t("aipControl.longTurnMemory.failedAttempts")}: <strong>{job.failedAttempts ?? 0}</strong></span>
                  <span>{i18n.t("aipControl.longTurnMemory.updated")}: <strong>{compactDateTimeLabel(job.updatedAt)}</strong></span>
                </div>
                {job.error ? <Callout intent={Intent.DANGER}>{job.error}</Callout> : null}
                {job.status === "failed" ? (
                  <Button icon="reset" small loading={working} onClick={() => void replayJob(job.jobId)}>
                    {i18n.t("aipControl.longTurnMemory.replay")}
                  </Button>
                ) : null}
              </Card>
            ))}
          </div>
        ) : (
          <NonIdealState icon="time" title={i18n.t("aipControl.longTurnMemory.noJobs")} description={i18n.t("aipControl.longTurnMemory.noJobsDescription")} />
        )}
      </section>

      <section className="control-panel-home-panel">
        <header>
          <h2>{i18n.t("aipControl.longTurnMemory.searchTitle")}</h2>
          <span>{searchResponse?.retrieval ?? i18n.t("common.notAvailable")}</span>
        </header>
        <Card className="aip-control-runtime-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="long-turn-memory-search">
            <InputGroup id="long-turn-memory-search" leftIcon="search" value={searchQuery} onChange={(event) => setSearchQuery(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.longTurnMemory.datasetId")} labelFor="long-turn-memory-search-dataset">
            <HTMLSelect id="long-turn-memory-search-dataset" fill value={selectedDatasetId} onChange={(event) => setSelectedDatasetId(event.currentTarget.value)}>
              <option value="">{i18n.t("aipControl.longTurnMemory.allDatasets")}</option>
              {datasetOptions.map((value) => <option key={value} value={value}>{value}</option>)}
            </HTMLSelect>
          </FormGroup>
          <Button icon="search" intent={Intent.PRIMARY} loading={working} disabled={!scopeReady || !searchQuery.trim()} onClick={runSearch}>
            {i18n.t("common.search")}
          </Button>
        </Card>
        {searchResponse?.results.length ? (
          <div className="aip-control-long-turn-results">
            {searchResponse.results.map((result) => (
              <Card className="aip-control-runtime-business-card" key={result.chunkId}>
                <header>
                  <div>
                    <h3>{result.title}</h3>
                    <p>{result.datasetId} / {result.documentId} / #{result.chunkIndex + 1}</p>
                  </div>
                  <Tag minimal>{result.score.toFixed(2)}</Tag>
                </header>
                <p>{result.text}</p>
                <div className="aip-control-runtime-business-meta">
                  <span>{i18n.t("aipControl.longTurnMemory.retrieval")}: <strong>{searchResponse.retrieval}</strong></span>
                  <span>{i18n.t("aipControl.longTurnMemory.model")}: <strong>{result.embedding?.modelId ?? result.embedding?.model ?? "-"}</strong></span>
                  <span>{i18n.t("aipControl.longTurnMemory.dimension")}: <strong>{result.embedding?.dim ?? "-"}</strong></span>
                </div>
              </Card>
            ))}
          </div>
        ) : searchResponse ? (
          <NonIdealState icon="search" title={i18n.t("aipControl.longTurnMemory.noResults")} description={i18n.t("aipControl.longTurnMemory.noResultsDescription")} />
        ) : null}
      </section>
    </>
  );
}
