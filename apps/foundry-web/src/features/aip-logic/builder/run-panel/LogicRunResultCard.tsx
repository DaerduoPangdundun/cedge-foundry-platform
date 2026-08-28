import { Icon, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { JsonBlock } from "../../../../components/common";
import type { I18nApi } from "../../../../i18n";
import { useI18n } from "../../../../i18n/context";
import type { LogicFunctionDefinition, LogicFunctionRunRecord } from "../../../../shared/types";
import { formatRunDuration } from "../logic-run-utils";
import { displayProposalSummaries, previewValue, summarizeRunResult } from "./LogicRunPanelModel";
import type { LogicRunProposalSummary } from "./LogicRunPanelModel";

export function LogicRunResultCard({
  compact = false,
  defaultExpanded,
  definition,
  proposalPreview = false,
  run,
  title
}: {
  compact?: boolean;
  defaultExpanded?: boolean;
  definition?: LogicFunctionDefinition;
  proposalPreview?: boolean;
  run: LogicFunctionRunRecord;
  title?: string | null;
}) {
  const i18n = useI18n();
  const result = summarizeRunResult(run, title, definition);
  const [detailsOpen, setDetailsOpen] = useState(defaultExpanded ?? !compact);
  const visibleProposalSummaries = displayProposalSummaries(run, result.proposalSummaries, {
    compact,
    dedupeObjectLabels: proposalPreview,
    definition
  });
  const runOverviewRows = runDetailRows(run, i18n);
  const loopSummaries = loopResultSummaries(run);

  useEffect(() => {
    setDetailsOpen(defaultExpanded ?? !compact);
  }, [compact, defaultExpanded, run.runId]);

  if (proposalPreview && visibleProposalSummaries.length) {
    return (
      <article className="logic-run-result-card is-proposal-preview">
        <div className="logic-run-result-body">
          <ProposalPreviewSummary proposals={visibleProposalSummaries} />
        </div>
      </article>
    );
  }

  const hasDetails = result.rawOutputRows.length > 0 || result.blockSummaries.length > 0;
  const showOutputRows = result.rawOutputRows.length > 0 &&
    (detailsOpen || (!result.featuredOutputRows.length && !visibleProposalSummaries.length));
  return (
    <article className={`logic-run-result-card${compact ? " is-compact" : ""}`}>
      <header>
        <strong>{result.title}</strong>
        <Tag minimal>{statusLabel(result.status, i18n)}</Tag>
      </header>
      <div className="logic-run-result-body">
        <SummarySection icon="dashboard" title={i18n.t("logic.runDetails")}>
          <dl className="logic-run-summary-grid logic-run-detail-grid">
            {runOverviewRows.map((row) => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </SummarySection>

        {result.featuredOutputRows.length ? (
          <SummarySection
            icon="data-lineage"
            title={i18n.t(result.featuredOutputKind === "llm" ? "logic.llmOutput" : "logic.functionOutput")}
          >
            <dl className="logic-run-summary-grid">
              {result.featuredOutputRows.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </SummarySection>
        ) : null}

        {visibleProposalSummaries.length ? (
          <SummarySection icon="clean" title={i18n.t("logic.proposedOntologyEdits")}>
            <div className="logic-run-proposal-list">
              {visibleProposalSummaries.map((proposal) => (
                <div className={`logic-run-proposal-row${proposal.skipped ? " is-skipped" : ""}`} key={proposal.key}>
                  <Icon icon={proposal.skipped ? "disable" : "document"} />
                  <div>
                    <strong>{proposal.objectLabel || proposal.rationale || proposal.key}</strong>
                    <small>{proposal.skipped ? statusLabel("skipped", i18n) : i18n.t("logic.added")}</small>
                    {proposal.inputRows.length ? (
                      <div className="logic-run-proposal-properties">
                        <Tag minimal icon="properties">{i18n.t("logic.modifiedProperties")}</Tag>
                        <dl>
                          {proposal.inputRows.map((row) => (
                            <div key={row.label}>
                              <dt>{row.label}</dt>
                              <dd>{row.value}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </SummarySection>
        ) : null}

        {loopSummaries.length ? (
          <SummarySection icon="repeat" title={i18n.t("logic.loopResultSummary")}>
            <div className="logic-run-loop-result-list">
              {loopSummaries.map((summary) => (
                <article key={summary.blockId}>
                  <header>
                    <strong>{summary.label}</strong>
                    <Tag minimal>{i18n.t("logic.loopIterationCount", { count: i18n.number(summary.iterationCount) })}</Tag>
                  </header>
                  <div>
                    {summary.items.map((item) => (
                      <span key={`${summary.blockId}:${item.index}`}>
                        <b>{i18n.t("logic.loopIterationLabel", { index: i18n.number(item.index) })}</b>
                        <em>{item.value}</em>
                      </span>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </SummarySection>
        ) : null}

        {showOutputRows ? (
          <SummarySection icon="properties" title={i18n.t("logic.functionOutput")}>
            <dl className="logic-run-summary-grid">
              {result.rawOutputRows.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </SummarySection>
        ) : null}

        {detailsOpen ? (
          <>
            <SummarySection icon="timeline-events" title={i18n.t("logic.blocks")}>
              <ol className="logic-run-path-list">
                {result.blockSummaries.map((block) => (
                  <li key={block.id}>
                    <span>
                      <strong>{block.label}</strong>
                      <Tag minimal>{statusLabel(block.status, i18n)}</Tag>
                    </span>
                    <small>{block.summary}</small>
                  </li>
                ))}
              </ol>
            </SummarySection>

            <details className="logic-run-raw-details">
              <summary>JSON</summary>
              <JsonBlock data={result.primaryOutput} />
            </details>
          </>
        ) : null}
      </div>
      {hasDetails ? (
        <button className="logic-run-result-more" onClick={() => setDetailsOpen((current) => !current)} type="button">
          <Icon icon={detailsOpen ? "chevron-up" : "chevron-down"} />
          {detailsOpen ? i18n.t("logic.hide") : i18n.t("logic.showMore")}
        </button>
      ) : null}
    </article>
  );
}

function runDetailRows(run: LogicFunctionRunRecord, i18n: I18nApi): Array<{ label: string; value: string }> {
  return [
    { label: i18n.t("logic.runStatus"), value: statusLabel(run.status, i18n) },
    { label: i18n.t("logic.input"), value: previewValue(run.input) },
    { label: i18n.t("logic.blocks"), value: i18n.number(run.blocks.length) },
    { label: i18n.t("logic.problems"), value: i18n.number(run.problems.length) },
    { label: i18n.t("logic.duration"), value: formatRunDuration(run) }
  ];
}

function loopResultSummaries(run: LogicFunctionRunRecord): Array<{
  blockId: string;
  iterationCount: number;
  items: Array<{ index: number; value: string }>;
  label: string;
}> {
  return run.blocks.flatMap((block) => {
    if (block.kind !== "loop" || !isRecord(block.outputPreview) || !Array.isArray(block.outputPreview.iterations)) return [];
    const iterations = block.outputPreview.iterations.flatMap((iteration, fallbackIndex) => {
      if (!isRecord(iteration)) return [];
      const index = typeof iteration.index === "number" ? iteration.index : fallbackIndex;
      const value = Object.prototype.hasOwnProperty.call(iteration, "transformedValue")
        ? iteration.transformedValue
        : iteration.element;
      return [{ index, value: previewValue(value) }];
    });
    return [{
      blockId: block.blockId,
      iterationCount: iterations.length,
      items: iterations.slice(0, 4),
      label: block.label ?? block.blockId
    }];
  });
}

function ProposalPreviewSummary({ proposals }: { proposals: LogicRunProposalSummary[] }) {
  const i18n = useI18n();
  const [popover, setPopover] = useState<{
    key: string;
    left: number;
    proposal: LogicRunProposalSummary;
    top: number;
  } | null>(null);
  const openPopover = (proposal: LogicRunProposalSummary, target: HTMLElement) => {
    const rect = target.getBoundingClientRect();
    setPopover({
      key: proposal.key,
      left: Math.max(12, rect.left - 10),
      proposal,
      top: rect.top + rect.height / 2
    });
  };
  return (
    <section className="logic-run-proposal-preview">
      <h4>{i18n.t("logic.proposedOntologyEdits")}</h4>
      <p>{i18n.t("logic.previewRunOntologyNotice")}</p>
      <div className="logic-run-proposal-preview-list">
        {proposals.map((proposal) => (
          <div className="logic-run-proposal-preview-item" key={proposal.key}>
            <small>{proposal.skipped ? statusLabel("skipped", i18n) : i18n.t("logic.added")}</small>
            <div
              className="logic-run-proposal-object-row"
              tabIndex={0}
              onBlur={() => setPopover(null)}
              onFocus={(event) => openPopover(proposal, event.currentTarget)}
              onMouseEnter={(event) => openPopover(proposal, event.currentTarget)}
              onMouseLeave={() => setPopover(null)}
            >
              <Icon icon={proposal.skipped ? "disable" : "help"} />
              <strong>{proposal.objectLabel || proposal.rationale || proposal.key}</strong>
            </div>
          </div>
        ))}
      </div>
      {popover?.proposal.inputRows.length ? (
        <div
          className="logic-run-proposal-popover"
          role="tooltip"
          style={{ left: popover.left, top: popover.top }}
        >
          <h5>{i18n.t("logic.modifiedProperties")}</h5>
          <dl>
            {popover.proposal.inputRows.map((row) => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </section>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function SummarySection({ children, icon, title }: { children: ReactNode; icon: string; title: string }) {
  return (
    <section className="logic-run-summary-section">
      <h4><Icon icon={icon as never} />{title}</h4>
      {children}
    </section>
  );
}

function statusLabel(status: LogicFunctionRunRecord["status"] | "proposed" | "skipped", i18n: I18nApi): string {
  switch (status) {
    case "completed":
      return i18n.t("status.complete");
    case "proposed":
      return i18n.t("status.proposal");
    case "skipped":
      return i18n.status("skipped");
    default:
      return i18n.status(status);
  }
}
