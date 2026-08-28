import { Icon } from "@blueprintjs/core";
import { lazy, Suspense } from "react";
import { useI18n } from "../../../i18n/context";
import { AGENT_DETAILS_TOOL_PRESENTATION } from "./agentEditorPresentation";
import {
  compactCellValue,
  compactToolCallResult,
  longTurnMemoryFrameRows,
  longTurnMemoryFrameUrl,
  platformCatalogPreview,
  resourceFileEvidencePreview,
  stringValue,
  toolChartArtifact,
  toolResultColumns,
  toolResultRows,
  toolSqlQuery,
  type AgentToolCallPreview,
  type AgentToolCallRenderItem
} from "./AgentRunPanelModel";

const AgentRunVegaChartPreview = lazy(() =>
  import("./AgentRunVegaChartPreview").then((module) => ({
    default: module.AgentRunVegaChartPreview
  }))
);

export function AgentRunToolCallList({
  items,
  loadingToolResultId,
  runId,
  selectedToolResultId,
  onOpenToolResult
}: {
  items: AgentToolCallRenderItem[];
  loadingToolResultId: string | null;
  runId: string;
  selectedToolResultId: string | null;
  onOpenToolResult: (resultId: string) => void;
}) {
  const i18n = useI18n();
  const toolDetailsLabel = (toolName: string) => {
    const presentation = AGENT_DETAILS_TOOL_PRESENTATION[toolName];
    return presentation ? i18n.t(presentation.titleKey) : toolName;
  };
  const toolRunLabel = (toolName: string) =>
    toolName === "agent.query_objects"
      ? i18n.t("agentStudio.queriedObjectsWithSql")
      : toolDetailsLabel(toolName);
  const toolCallRunLabel = (call: AgentToolCallPreview) =>
    toolChartArtifact(call)
      ? i18n.t("agentStudio.command.visualizeWithVega")
      : toolRunLabel(call.name);
  const toolCallIcon = (call: AgentToolCallPreview) =>
    toolChartArtifact(call)
      ? "timeline-area-chart"
      : AGENT_DETAILS_TOOL_PRESENTATION[call.name]?.icon ?? "build";

  return (
    <>
      {items.map((item) => {
                  if (item.kind === "collapsed") {
                    return (
                      <details
                        className="agent-studio-editor__palantir-step agent-studio-editor__tool-call-group"
                        key={`${runId}-${item.key}`}
                      >
                        <summary>
                          <Icon icon="layers" />
                          <strong>
                            {i18n.t("agentStudio.collapsedSqlExploration", {
                              count: i18n.number(item.calls.length),
                            })}
                          </strong>
                          <small>
                            {i18n.t("agentStudio.collapsedSqlExplorationHint")}
                          </small>
                          <Icon icon="caret-down" size={11} />
                        </summary>
                        <div className="agent-studio-editor__collapsed-tool-calls">
                          {item.calls.map(({ call: collapsedCall, index }) => (
                            <div
                              className="agent-studio-editor__collapsed-tool-call"
                              key={`${runId}-${collapsedCall.name}-${index}`}
                            >
                              <code>{toolSqlQuery(collapsedCall)}</code>
                              <span>
                                {compactToolCallResult(collapsedCall)}
                              </span>
                              {collapsedCall.resultRef ? (
                                <button
                                  className={
                                    collapsedCall.resultRef.resultId ===
                                    selectedToolResultId
                                      ? "active"
                                      : ""
                                  }
                                  onClick={() =>
                                    onOpenToolResult(
                                      collapsedCall.resultRef?.resultId ?? "",
                                    )
                                  }
                                  type="button"
                                >
                                  {loadingToolResultId ===
                                  collapsedCall.resultRef.resultId
                                    ? i18n.t("agentStudio.loadingResult")
                                    : i18n.t("agentStudio.viewRaw")}
                                </button>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </details>
                    );
                  }
                  const call = item.call;
                  const chart = toolChartArtifact(call);
                  const platformCatalog = platformCatalogPreview(call, i18n);
                  const fileEvidence = resourceFileEvidencePreview(call, i18n);
                  const columns = toolResultColumns(call);
                  const rows = toolResultRows(call);
                  const frameRows = longTurnMemoryFrameRows(call);
                  const localizedResultSummary = platformCatalog
                    ? i18n.t("agentStudio.platformCatalog.structuredSummary")
                    : fileEvidence
                      ? i18n.t("agentStudio.platformEvidence.structuredSummary")
                      : call.resultSummary;
                  return (
                    <details
                      className="agent-studio-editor__palantir-step tool"
                      data-tool-name={call.name}
                      key={`${runId}-${call.name}-${item.index}`}
                    >
                      <summary className="agent-studio-editor__palantir-step-title">
                        <Icon
                          icon={
                            (call.ok === false
                              ? "warning-sign"
                              : toolCallIcon(call)) as never
                          }
                        />
                        <strong>{toolCallRunLabel(call)}</strong>
                        <Icon
                          className="agent-studio-editor__step-caret"
                          icon="caret-down"
                          size={11}
                        />
                        {call.resultRef ? (
                          <button
                            className={
                              call.resultRef.resultId === selectedToolResultId
                                ? "active"
                                : ""
                            }
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              onOpenToolResult(call.resultRef?.resultId ?? "");
                            }}
                            type="button"
                          >
                            {loadingToolResultId === call.resultRef.resultId
                              ? i18n.t("agentStudio.loadingResult")
                              : i18n.t("agentStudio.viewRaw")}
                          </button>
                        ) : null}
                      </summary>
                      <p>
                        {toolSqlQuery(call)
                          ? i18n.t("agentStudio.queryObjectsToolIntent")
                          : localizedResultSummary}
                      </p>
                      {chart ? (
                        <Suspense
                          fallback={
                            <div
                              className="agent-studio-editor__vega-chart"
                              aria-busy="true"
                            />
                          }
                        >
                          <AgentRunVegaChartPreview chart={chart} />
                        </Suspense>
                      ) : null}
                      {platformCatalog ? (
                        <div
                          className={[
                            "agent-studio-editor__platform-catalog",
                            platformCatalog.className,
                          ]
                            .filter(Boolean)
                            .join(" ")}
                        >
                          <div className="agent-studio-editor__platform-catalog-metrics">
                            {platformCatalog.metrics.map(({ label, value }) => (
                              <span key={label}>
                                <strong>{i18n.number(value)}</strong>
                                <small>{label}</small>
                              </span>
                            ))}
                          </div>
                          {platformCatalog.validationText ? (
                            <p className="agent-studio-editor__platform-catalog-validation">
                              {platformCatalog.validationText}
                            </p>
                          ) : null}
                          {platformCatalog.sections
                            .filter((section) => section.rows.length)
                            .map((section) => (
                              <section key={section.title}>
                                <h4>{section.title}</h4>
                                {section.rows.map((row) => (
                                  <article key={row.key}>
                                    <strong>{row.title}</strong>
                                    <span>{row.meta}</span>
                                    <code>{row.code}</code>
                                  </article>
                                ))}
                              </section>
                            ))}
                        </div>
                      ) : null}
                      {fileEvidence ? (
                        <div className="agent-studio-editor__platform-catalog agent-studio-editor__file-evidence">
                          {fileEvidence.metrics.length ? (
                            <div className="agent-studio-editor__platform-catalog-metrics">
                              {fileEvidence.metrics.map(({ label, value }) => (
                                <span key={label}>
                                  <strong>{i18n.number(value)}</strong>
                                  <small>{label}</small>
                                </span>
                              ))}
                            </div>
                          ) : null}
                          <section>
                            <h4>
                              {i18n.t("agentStudio.platformEvidence.file")}
                            </h4>
                            <article>
                              <strong>{fileEvidence.title}</strong>
                              <span>{fileEvidence.meta}</span>
                              <code>{fileEvidence.code}</code>
                            </article>
                          </section>
                          {fileEvidence.textPreview ? (
                            <section>
                              <h4>
                                {i18n.t(
                                  "agentStudio.platformEvidence.filePreview",
                                )}
                              </h4>
                              <pre>{fileEvidence.textPreview}</pre>
                            </section>
                          ) : null}
                        </div>
                      ) : null}
                      {frameRows.length ? (
                        <div className="agent-studio-editor__memory-frame-results">
                          {frameRows.map((row, rowIndex) => {
                            const imageUrl = longTurnMemoryFrameUrl(call, row);
                            return (
                              <figure
                                className="agent-studio-editor__memory-frame-result"
                                key={`${call.name}-${item.index}-${rowIndex}`}
                              >
                                {imageUrl ? (
                                  <img
                                    alt={compactCellValue(
                                      row.title ||
                                        row.documentId ||
                                        row.sourceUri,
                                    )}
                                    loading="lazy"
                                    src={imageUrl}
                                  />
                                ) : null}
                                <figcaption>
                                  <strong>
                                    {compactCellValue(
                                      row.title ||
                                        row.documentId ||
                                        row.chunkId,
                                    )}
                                  </strong>
                                  <span>
                                    {compactCellValue(row.score)}
                                    {stringValue(row.embeddingModelId)
                                      ? ` · ${stringValue(row.embeddingModelId)}`
                                      : ""}
                                  </span>
                                  {imageUrl ? (
                                    <a
                                      className="agent-studio-editor__memory-frame-source"
                                      href={imageUrl}
                                      rel="noreferrer"
                                      target="_blank"
                                    >
                                      <Icon icon="share" size={11} />
                                      {i18n.t("agentStudio.openSourceEvidence")}
                                    </a>
                                  ) : null}
                                </figcaption>
                              </figure>
                            );
                          })}
                        </div>
                      ) : null}
                      {toolSqlQuery(call) ? (
                        <div className="agent-studio-editor__sql-preview">
                          <div className="agent-studio-editor__sql-line">
                            <Icon icon="flows" size={12} />
                            <span>{i18n.t("agentStudio.sqlLabel")}</span>
                            <code>{toolSqlQuery(call)}</code>
                          </div>
                          {columns.length && rows.length ? (
                            <table>
                              <thead>
                                <tr>
                                  <th />
                                  {columns.map((column) => (
                                    <th key={column}>{column}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {rows.map((row, rowIndex) => (
                                  <tr key={`${call.name}-${rowIndex}`}>
                                    <td>{rowIndex + 1}</td>
                                    {columns.map((column) => (
                                      <td key={column}>
                                        {compactCellValue(row[column])}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : null}
                        </div>
                      ) : null}
                      {!toolSqlQuery(call) &&
                      !chart &&
                      !platformCatalog &&
                      !fileEvidence ? (
                        <small>{call.resultSummary}</small>
                      ) : null}
                    </details>
                  );
                })}
    </>
  );
}
