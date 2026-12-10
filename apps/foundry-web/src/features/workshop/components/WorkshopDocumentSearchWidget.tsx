// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type {
  WorkshopDocumentSearchResponse,
  WorkshopDocumentSearchResult
} from "#shared/workshop";
import { useI18n } from "../../../i18n/context";
import type { ObjectType } from "../../../shared/types";
import { objectTypeDisplayName } from "../../../shared/foundry-model";
import { searchWorkshopDocuments } from "../clients/workshopClient";
import type { WorkshopResourceBinding } from "../model";
import {
  defaultDocumentSearchQuery,
  documentSearchWorkshopDataSource,
  normalizedTerms
} from "../model/documentSearchRuntime";
import type { ObjectSetVariable } from "../workshopTypes";

export function WorkshopDocumentSearchWidget({
  objectType,
  resourceBinding,
  variable
}: {
  objectType: ObjectType | null;
  resourceBinding: WorkshopResourceBinding | null;
  variable: ObjectSetVariable | null;
}) {
  const i18n = useI18n();
  const [query, setQuery] = useState(defaultDocumentSearchQuery);
  const [committedQuery, setCommittedQuery] = useState(defaultDocumentSearchQuery);
  const [remoteResponse, setRemoteResponse] = useState<WorkshopDocumentSearchResponse | null>(null);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [sourceZoom, setSourceZoom] = useState(125);
  const [sourceFindOpen, setSourceFindOpen] = useState(false);
  const [sourceFindQuery, setSourceFindQuery] = useState("");
  const searchSeqRef = useRef(0);
  const results = useMemo(() => (
    remoteResponse?.query === committedQuery && remoteResponse.results.length
      ? remoteResponse.results
      : []
  ), [committedQuery, remoteResponse]);
  const [selectedResultId, setSelectedResultId] = useState<string | null>(results[0]?.id ?? null);
  const selectedResult = results.find((result) => result.id === selectedResultId) ?? results[0] ?? null;
  const searchTerms = useMemo(() => normalizedTerms(committedQuery), [committedQuery]);
  const sourceFindTerms = useMemo(() => normalizedTerms(sourceFindQuery), [sourceFindQuery]);
  const sourceFindMatches = useMemo(
    () => selectedResult
      ? countTermMatches(`${selectedResult.heading} ${selectedResult.text}`, sourceFindTerms)
      : 0,
    [selectedResult, sourceFindTerms]
  );
  const retrievalLabel = remoteLoading
    ? "Searching vector index"
    : remoteResponse?.query === committedQuery
      ? remoteResponse.retrieval === "vector"
        ? "Vector backend"
        : "Unavailable"
      : "Ready";

  useEffect(() => {
    if (!selectedResultId || !results.some((result) => result.id === selectedResultId)) {
      setSelectedResultId(results[0]?.id ?? null);
    }
  }, [results, selectedResultId]);

  useEffect(() => {
    if (!resourceBinding) return;
    void loadRemoteSearch(defaultDocumentSearchQuery);
  }, [resourceBinding?.projectId, resourceBinding?.resourceId]);

  function commitSearch(nextQuery: string) {
    const resolvedQuery = nextQuery.trim() || defaultDocumentSearchQuery;
    setCommittedQuery(resolvedQuery);
    setSelectedResultId(null);
    void loadRemoteSearch(resolvedQuery);
  }

  async function loadRemoteSearch(nextQuery: string) {
    if (!resourceBinding) {
      setRemoteResponse(null);
      setRemoteError(null);
      return;
    }
    const requestSeq = ++searchSeqRef.current;
    setRemoteLoading(true);
    setRemoteError(null);
    try {
      const response = await searchWorkshopDocuments({
        binding: resourceBinding,
        request: {
          ensureIndex: true,
          query: nextQuery,
          datasetId: documentSearchWorkshopDataSource.id,
          indexId: "workshop-document-search",
          limit: variable?.vectorSearchK ?? 4
        }
      });
      if (requestSeq !== searchSeqRef.current) return;
      setRemoteResponse(response);
      if (response.results.length) setSelectedResultId(response.results[0]?.id ?? null);
    } catch (error) {
      if (requestSeq !== searchSeqRef.current) return;
      setRemoteError(error instanceof Error ? error.message : String(error));
    } finally {
      if (requestSeq === searchSeqRef.current) setRemoteLoading(false);
    }
  }

  function runSearch() {
    commitSearch(query);
  }

  function runThunderstormSearch() {
    const nextQuery = "What hazards are associated with thunderstorms?";
    setQuery(nextQuery);
    commitSearch(nextQuery);
  }

  return (
    <div className="workshop-document-search-widget">
      <section className="workshop-document-search-left">
        <label>
          <span>{i18n.t("workshop.documentSearch.questionLabel")}</span>
          <textarea
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                runSearch();
              }
            }}
          />
        </label>
        <div className="workshop-document-search-command-row">
          <Button small icon="search" intent="primary" onClick={(event) => {
            event.stopPropagation();
            runSearch();
          }}>
            {i18n.t("common.search")}
          </Button>
          <Button small minimal onClick={(event) => {
            event.stopPropagation();
            runThunderstormSearch();
          }}>
            {i18n.t("workshop.documentSearch.example.thunderstorms")}
          </Button>
        </div>
        <div className="workshop-document-search-results">
          <div className="workshop-document-search-runtime-chip">
            <Tag minimal intent={remoteResponse?.retrieval === "vector" && remoteResponse.results.length ? "success" : undefined}>
              {retrievalLabel}
            </Tag>
            {remoteResponse?.reason ? <small>{remoteResponse.reason}</small> : remoteError ? <small>{remoteError}</small> : null}
          </div>
          {results.map((result) => (
            <button
              className={result.id === selectedResult?.id ? "active" : ""}
              key={result.id}
              onClick={(event) => {
                event.stopPropagation();
                setSelectedResultId(result.id);
              }}
              type="button"
            >
              <span className="workshop-document-result-badge"><Icon icon="document" size={12} /></span>
              <span>
                <strong>{result.heading}</strong>
                <small>{highlightResultText(result.text, result.highlights, searchTerms)}</small>
                <em>{i18n.t("workshop.documentSearch.pageReference", { file: result.source.fileName, page: result.pageNumber })}</em>
              </span>
              <Tag minimal>{result.score.toFixed(1)}</Tag>
            </button>
          ))}
          {!results.length ? <p className="workshop-config-muted">{i18n.t("common.notAvailable")}</p> : null}
        </div>
      </section>

      <section
        className="workshop-document-source-pane"
        data-zoom={sourceZoom}
        style={{ "--workshop-document-zoom": sourceZoom / 100 } as CSSProperties}
      >
        <header>
          <div>
            <strong>{i18n.t("workshop.documentSearch.viewSource")}</strong>
            <span>{selectedResult?.source.title ?? i18n.t("workshop.documentSearch.noSourceSelected")}</span>
          </div>
          <div>
            <Button
              disabled={sourceZoom <= 75}
              small
              minimal
              icon="minus"
              aria-label={i18n.t("workshop.documentSearch.zoomOut")}
              onClick={(event) => {
                event.stopPropagation();
                setSourceZoom((zoom) => Math.max(75, zoom - 25));
              }}
            />
            <span>{sourceZoom}%</span>
            <Button
              disabled={sourceZoom >= 200}
              small
              minimal
              icon="plus"
              aria-label={i18n.t("workshop.documentSearch.zoomIn")}
              onClick={(event) => {
                event.stopPropagation();
                setSourceZoom((zoom) => Math.min(200, zoom + 25));
              }}
            />
            <Button
              active={sourceFindOpen}
              small
              minimal
              icon="search"
              aria-label={i18n.t("workshop.documentSearch.findInSource")}
              onClick={(event) => {
                event.stopPropagation();
                setSourceFindOpen((open) => !open);
                if (sourceFindOpen) setSourceFindQuery("");
              }}
            />
          </div>
        </header>
        {sourceFindOpen ? (
          <div className="workshop-document-find-row">
            <InputGroup
              aria-label={i18n.t("workshop.documentSearch.findInSource")}
              autoFocus
              leftIcon="search"
              small
              value={sourceFindQuery}
              onChange={(event) => setSourceFindQuery(event.currentTarget.value)}
            />
            <Tag minimal>{sourceFindMatches}</Tag>
          </div>
        ) : null}
        {selectedResult ? <DocumentSourcePreview result={selectedResult} searchTerms={[...searchTerms, ...sourceFindTerms]} /> : null}
      </section>

      <section className="workshop-document-runtime-meta">
        <strong>{objectType ? objectTypeDisplayName(objectType, i18n) : i18n.t("workshop.documentSearch.documentChunks")}</strong>
        <span>
          {variable?.name ?? i18n.t("workshop.documentSearch.documentChunks")} / {remoteResponse?.retrieval === "vector" && remoteResponse.results.length
            ? i18n.t("workshop.documentSearch.vectorHits", { count: i18n.number(remoteResponse.results.length) })
            : i18n.t("common.notAvailable")}
        </span>
        <dl>
          <span><dt>{i18n.t("workshop.documentSearch.chunkNumber")}</dt><dd>{i18n.t("workshop.documentSearch.type.integer")}</dd></span>
          <span><dt>{i18n.t("workshop.documentSearch.extractedText")}</dt><dd>{i18n.t("workshop.documentSearch.type.string")}</dd></span>
          <span><dt>{i18n.t("workshop.documentSearch.embedding")}</dt><dd>{i18n.t("workshop.documentSearch.type.array")}</dd></span>
          <span><dt>{i18n.t("workshop.documentSearch.mediaReference")}</dt><dd>PDF</dd></span>
        </dl>
        <small>
          {remoteResponse?.embedding.status === "embedded"
            ? i18n.t("workshop.documentSearch.embeddingRuntime", {
              model: remoteResponse.embedding.modelId ?? remoteResponse.embedding.model ?? "runtime-default",
              dims: i18n.number(remoteResponse.embedding.dim ?? 0)
            })
            : remoteResponse?.embedding.status === "provided"
              ? i18n.t("workshop.documentSearch.embeddingProvided", { dims: i18n.number(remoteResponse.embedding.dim ?? 0) })
              : i18n.t("common.notAvailable")}
          {remoteResponse?.vectorStore?.indexed ? ` / ${i18n.t("workshop.documentSearch.indexedChunks", { count: i18n.number(remoteResponse.vectorStore.upserted ?? 0) })}` : ""}
        </small>
        {selectedResult?.source.pdfUrl ? (
          <a href={selectedResult.source.pdfUrl} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>
            <Icon icon="document-open" size={12} />
            {i18n.t("workshop.documentSearch.openSourcePdf")}
          </a>
        ) : null}
      </section>
    </div>
  );
}

function DocumentSourcePreview({
  result,
  searchTerms
}: {
  result: WorkshopDocumentSearchResult;
  searchTerms: string[];
}) {
  return (
    <div className="workshop-document-page-shell">
      <article className="workshop-document-page">
        <span className="workshop-document-page-kicker">{result.source.fileName}</span>
        <h3>{result.heading}</h3>
        <p>{highlightResultText(result.text, result.highlights, searchTerms)}</p>
        <div className={`workshop-document-figure is-${result.sourceId === "faa-phak-ch7" ? "carburetor" : "storm"}`} aria-hidden="true">
          <span />
          <span />
          <span />
          <strong>{result.sourceId === "faa-phak-ch7" ? "Carburetor heat" : "Thunderstorm hazards"}</strong>
        </div>
        <p>
          {result.sourceId === "faa-phak-ch7"
            ? "The selected result is tied back to the extracted text, source PDF path, media reference, and embedding vector for this chunk."
            : "The selected result keeps the answer grounded in a source page so the operator can inspect the original advisory text."}
        </p>
        <footer>{result.source.pageCount
          ? i18n.t("workshop.documentSearch.pageOf", { page: result.pageNumber, total: result.source.pageCount })
          : i18n.t("workshop.documentSearch.page", { page: result.pageNumber })}</footer>
      </article>
    </div>
  );
}

function highlightResultText(text: string, highlights: string[], terms: string[]) {
  const phrases = [...highlights, ...terms]
    .map((phrase) => phrase.trim())
    .filter((phrase) => phrase.length > 2)
    .sort((left, right) => right.length - left.length);
  if (!phrases.length) return text;
  const pattern = new RegExp(`(${phrases.map(escapeRegExp).join("|")})`, "ig");
  return text.split(pattern).map((part, index) => {
    const isMatch = phrases.some((phrase) => part.toLocaleLowerCase() === phrase.toLocaleLowerCase());
    return isMatch ? <mark key={`${part}-${index}`}>{part}</mark> : part;
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function countTermMatches(text: string, terms: string[]): number {
  if (!terms.length) return 0;
  const normalizedText = text.toLocaleLowerCase();
  return terms.reduce((total, term) => {
    const normalizedTerm = term.toLocaleLowerCase();
    let offset = 0;
    let matches = 0;
    while ((offset = normalizedText.indexOf(normalizedTerm, offset)) >= 0) {
      matches += 1;
      offset += normalizedTerm.length;
    }
    return total + matches;
  }, 0);
}
