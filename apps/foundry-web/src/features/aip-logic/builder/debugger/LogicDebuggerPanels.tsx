import { Button, Icon, Intent, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { JsonBlock } from "../../../../components/common";
import { useI18n } from "../../../../i18n/context";
import type { LogicBlockDefinition, LogicBlockRunRecord, LogicFunctionDefinition, LogicFunctionRunRecord, LogicRunProblem } from "../../../../shared/types";
import { statusIntent } from "../../../../shared/utils";
import { LogicProblemsPanel } from "../../shared/LogicProblemsPanel";
import { formatDurationMs, logicDisplayText } from "../../shared/logic-format";
import { blockStatusIcon, buildTraceTicks, formatRunDuration } from "../logic-run-utils";
import { LogicRunResultCard } from "../run-panel/LogicRunResultCard";
import { previewValue, summaryRowsForValue } from "../run-panel/LogicRunPanelModel";
import { blockDefinitionsById, displayedRunProblems, draftRunBlockTree, traceLayoutRows } from "./LogicDebuggerModel";
import type { LogicBlockRunTreeNode } from "./LogicDebuggerModel";

interface LlmPromptRunPreview {
  generatedPrompt?: string;
  input?: unknown;
  promptingStrategy?: string;
  systemPrompt?: string;
  taskPrompt?: string;
  toolUse: Array<{
    actionTypeId?: string;
    blockId?: string;
    label: string;
    mode?: string;
    reviewPolicy?: string;
  }>;
}

export function LogicBuilderBottomPanel({
  definition,
  problems = [],
  run
}: {
  definition: LogicFunctionDefinition;
  problems?: LogicRunProblem[];
  run: LogicFunctionRunRecord | null;
}) {
  const [activeTab, setActiveTab] = useState<"problems" | "trace">("trace");
  const [open, setOpen] = useState(Boolean(run));
  const i18n = useI18n();
  const ticks = buildTraceTicks(run);
  const blockDefinitions = blockDefinitionsById(definition);
  const displayedProblems = displayedRunProblems(problems, run);
  const traceRows = traceLayoutRows(run, (blockId, fallback) => {
    const block = blockDefinitions.get(blockId);
    return block ? logicDisplayText(block.label, i18n, fallback) : fallback;
  });
  useEffect(() => {
    if (!run) return;
    setActiveTab("trace");
    setOpen(true);
  }, [run?.runId]);
  return (
    <section className={`logic-builder-trace-panel${open ? "" : " is-collapsed"}`} aria-label={i18n.t("logic.trace")}>
      <header>
        <button className={activeTab === "problems" ? "is-active" : undefined} onClick={() => setActiveTab("problems")} type="button">
          <Icon icon="tick" />
          {i18n.t("logic.problems")}
          <Tag minimal>{displayedProblems.length}</Tag>
        </button>
        <button className={activeTab === "trace" ? "is-active" : undefined} onClick={() => setActiveTab("trace")} type="button">
          <Icon icon="timeline-events" />
          {i18n.t("logic.trace")}
        </button>
        <button className="logic-builder-trace-toggle" aria-label={open ? i18n.t("logic.collapsePanel") : i18n.t("logic.expandPanel")} onClick={() => setOpen((current) => !current)} type="button">
          <Icon icon={open ? "chevron-down" : "chevron-up"} />
        </button>
      </header>
      {open ? (
        activeTab === "problems" ? (
          <LogicProblemsPanel problems={displayedProblems} />
        ) : (
          <div className="logic-builder-trace-grid">
            <div className="logic-builder-trace-scale">
              {ticks.map((tick) => (
                <span key={tick}>{tick}</span>
              ))}
            </div>
            <div className="logic-builder-trace-lane">
              {traceRows.length ? traceRows.map((event) => {
                return (
                  <button
                    className={`logic-builder-trace-bar is-${event.kind}${event.lane === "model" ? " is-model" : ""}`}
                    key={event.id}
                    style={{
                      left: `${event.left}%`,
                      top: `${event.top}px`,
                      width: `${event.width}%`
                    }}
                    title={event.detail ?? event.label}
                    type="button"
                  >
                    {event.label}
                  </button>
                );
              }) : (
                <div className="logic-builder-trace-empty">
                  <strong>{i18n.t("logic.noTrace")}</strong>
                  <small>{i18n.t("logic.noTraceDescription")}</small>
                </div>
              )}
            </div>
          </div>
        )
      ) : null}
    </section>
  );
}

export function DraftDebuggerPanel({
  definition,
  run,
  onClose
}: {
  definition: LogicFunctionDefinition;
  run: LogicFunctionRunRecord | null;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const [expandedBlockId, setExpandedBlockId] = useState<string | null>(run?.blocks[0]?.blockId ?? null);
  const runTree = draftRunBlockTree(definition, run);
  const firstRunBlockId = runTree[0]?.runBlock.blockId ?? null;

  useEffect(() => {
    setExpandedBlockId(firstRunBlockId);
  }, [firstRunBlockId, run?.runId]);

  return (
    <>
      <header className="logic-builder-panel-heading logic-draft-debugger-heading">
        <div>
          <h2>{i18n.t("logic.debugger")}</h2>
          <p>{i18n.t("logic.debuggerDescription")}</p>
        </div>
        <div className="logic-draft-debugger-actions">
          <Button icon="chevron-up" minimal small />
          <Button icon="chevron-down" minimal small />
          <Tag minimal>{run ? run.blocks.length + 1 : 0}</Tag>
          <Button icon="filter" minimal small />
          <Button icon="double-chevron-right" minimal onClick={onClose} small />
        </div>
      </header>

      <div className="logic-draft-debugger-body">
        <div className="logic-draft-execution-row">
          <span>{i18n.t("logic.executionStarted")}</span>
          <Icon icon="duplicate" />
        </div>
        {runTree.map((node) => (
          <DraftDebuggerStep
            expandedBlockId={expandedBlockId}
            key={node.runBlock.blockId}
            node={node}
            onToggleBlock={(blockId) => setExpandedBlockId((current) => current === blockId ? null : blockId)}
          />
        ))}

        <section className="logic-draft-debugger-success">
          <header>
            <Icon icon={run?.status === "failed" ? "error" : "tick-circle"} intent={run?.status === "failed" ? Intent.DANGER : Intent.SUCCESS} />
            <strong>{run?.status === "failed" ? i18n.status("failed") : i18n.t("logic.successfullyRan")}</strong>
          </header>
          {run ? <LogicRunResultCard compact definition={definition} run={run} /> : null}
          <div className="logic-draft-debugger-token-row">
            <Button icon="panel-table" outlined small>{i18n.t("logic.tokenUsageByModel")}</Button>
            <small>{i18n.t("logic.inDuration", { duration: run ? formatRunDuration(run) : "0s" })}</small>
          </div>
        </section>
      </div>
    </>
  );
}

function DraftDebuggerStep({
  expandedBlockId,
  node,
  onToggleBlock
}: {
  expandedBlockId: string | null;
  node: LogicBlockRunTreeNode;
  onToggleBlock: (blockId: string) => void;
}) {
  const i18n = useI18n();
  const { block, runBlock } = node;
  const expanded = expandedBlockId === runBlock.blockId;
  return (
    <article className={`logic-draft-debugger-step is-${runBlock.status}${expanded ? " is-expanded" : ""}`}>
      <button className="logic-draft-debugger-step-main" onClick={() => onToggleBlock(runBlock.blockId)} type="button">
        <Icon icon={blockStatusIcon(runBlock.status) as never} />
        <div>
          <strong>{block ? logicDisplayText(block.label, i18n, runBlock.blockId) : runBlock.label ?? runBlock.blockId}</strong>
          <small>{runBlock.summary}</small>
        </div>
        <small>{i18n.t("logic.inDuration", { duration: formatDurationMs(runBlock.durationMs ?? 0) })}</small>
        <Icon icon="git-branch" />
        <Icon icon={expanded ? "chevron-up" : "chevron-down"} />
      </button>
      {expanded ? (
        <>
          <LogicDebuggerStepDetails block={block} runBlock={runBlock} />
          {node.children.length ? (
            <div className="logic-draft-debugger-child-steps">
              {node.children.map((childNode) => (
                <DraftDebuggerStep
                  expandedBlockId={expandedBlockId}
                  key={childNode.runBlock.blockId}
                  node={childNode}
                  onToggleBlock={onToggleBlock}
                />
              ))}
            </div>
          ) : null}
        </>
      ) : null}
    </article>
  );
}

export function LogicRunDebugger({
  definition,
  outputKey,
  run,
  taskPrompt
}: {
  definition: LogicFunctionDefinition;
  outputKey: string;
  run: LogicFunctionRunRecord | null;
  taskPrompt: string;
}) {
  const i18n = useI18n();
  const [expandedBlockId, setExpandedBlockId] = useState<string | null>(run?.blocks[0]?.blockId ?? definition.blocks[0]?.id ?? null);
  const blockDefinitions = blockDefinitionsById(definition);

  useEffect(() => {
    setExpandedBlockId(run?.blocks[0]?.blockId ?? definition.blocks[0]?.id ?? null);
  }, [definition.id, run?.runId, run?.blocks]);

  if (!run) {
    return (
      <div className="logic-debug-card is-empty">
        <header>
          <Icon icon="timeline-events" />
          <div>
            <strong>{outputKey}</strong>
            <small>{i18n.t("logic.debuggerNoRunDescription")}</small>
          </div>
        </header>
        <DebuggerSection icon="manually-entered-data" title={i18n.t("logic.generatedPrompt")}>
          <label>{i18n.t("logic.taskPrompt")}</label>
          <textarea readOnly value={taskPrompt} />
        </DebuggerSection>
        <div className="logic-debug-empty">
          <strong>{i18n.t("logic.debuggerNoRun")}</strong>
          <small>{i18n.t("logic.outputPlaceholder")}</small>
        </div>
      </div>
    );
  }

  return (
    <div className="logic-debug-card">
      <header>
        <Icon icon={run.status === "failed" ? "error" : "tick-circle"} intent={statusIntent(run.status)} />
        <div>
          <strong>{outputKey}</strong>
          <small>{i18n.t("logic.inDuration", { duration: formatRunDuration(run) })}</small>
        </div>
        <Tag minimal intent={statusIntent(run.status)}>{i18n.status(run.status)}</Tag>
        <Icon icon="chevron-up" />
      </header>

      <div className="logic-debugger-step-list">
        {run.blocks.map((block) => (
          <LogicDebuggerStep
            block={blockDefinitions.get(block.blockId)}
            expanded={expandedBlockId === block.blockId}
            key={block.blockId}
            runBlock={block}
            onToggle={() => setExpandedBlockId((current) => current === block.blockId ? null : block.blockId)}
          />
        ))}
      </div>

      <DebuggerSection icon="data-lineage" title={i18n.t("logic.llmOutput")}>
        <div className="logic-debug-output">
          <JsonBlock data={run.outputs} />
        </div>
      </DebuggerSection>

      <LogicProblemsPanel compact problems={run.problems} />
    </div>
  );
}

function LogicDebuggerStep({
  block,
  expanded,
  runBlock,
  onToggle
}: {
  block?: LogicBlockDefinition;
  expanded: boolean;
  runBlock: LogicBlockRunRecord;
  onToggle: () => void;
}) {
  const i18n = useI18n();
  return (
    <article className={`logic-debugger-step is-${runBlock.status}${expanded ? " is-expanded" : ""}`}>
      <button className="logic-debugger-step-main" onClick={onToggle} type="button">
        <Icon icon={blockStatusIcon(runBlock.status) as never} intent={statusIntent(runBlock.status)} />
        <div>
          <strong>{block ? logicDisplayText(block.label, i18n, runBlock.blockId) : runBlock.label ?? runBlock.blockId}</strong>
          <small>{runBlock.summary}</small>
        </div>
        <small>{i18n.t("logic.inDuration", { duration: formatDurationMs(runBlock.durationMs ?? 0) })}</small>
        <Icon icon="git-branch" />
        <Icon icon={expanded ? "chevron-up" : "chevron-down"} />
      </button>
      {expanded ? <LogicDebuggerStepDetails block={block} runBlock={runBlock} /> : null}
    </article>
  );
}

function LogicDebuggerStepDetails({
  block,
  runBlock
}: {
  block?: LogicBlockDefinition;
  runBlock: LogicBlockRunRecord;
}) {
  const i18n = useI18n();
  const [rawOpen, setRawOpen] = useState(false);
  const llmPreview = runBlock.kind === "use_llm" ? llmPromptRunPreview(runBlock.inputPreview) : null;
  const inputRows = summaryRowsForValue(llmPreview?.input ?? runBlock.inputPreview ?? { inputRefs: block?.inputRefs ?? [] }, { maxRows: 4 });
  const outputRows = summaryRowsForValue(runBlock.outputPreview ?? null, { maxRows: 4 });
  return (
    <div className="logic-debugger-step-details">
      {llmPreview ? <LlmPromptRunPreviewCard preview={llmPreview} /> : null}
      <div className="logic-debugger-summary-grid">
        <PreviewRows title={i18n.t("logic.inputPreview")} rows={inputRows} />
        <PreviewRows title={i18n.t("logic.outputPreview")} rows={outputRows} />
      </div>
      <LoopIterationSummary runBlock={runBlock} />
      <button className="logic-debugger-raw-toggle" onClick={() => setRawOpen((current) => !current)} type="button">
        <Icon icon={rawOpen ? "chevron-up" : "chevron-down"} />
        {rawOpen ? i18n.t("logic.hide") : i18n.t("logic.showMore")}
      </button>
      {rawOpen ? (
        <div className="logic-debugger-detail-grid">
          <section>
            <h4>{i18n.t("logic.inputPreview")}</h4>
            <JsonBlock data={runBlock.inputPreview ?? { inputRefs: block?.inputRefs ?? [] }} />
          </section>
          <section>
            <h4>{i18n.t("logic.outputPreview")}</h4>
            <JsonBlock data={runBlock.outputPreview ?? null} />
          </section>
        </div>
      ) : null}
      {runBlock.tokenUsage ? (
        <div className="logic-debugger-token-usage">
          <Button icon="panel-table" outlined small>{i18n.t("logic.tokenUsageByModel")}</Button>
          <span>
            {i18n.t("logic.tokensUsed", {
              duration: formatDurationMs(runBlock.durationMs ?? 0),
              tokens: i18n.number(runBlock.tokenUsage.totalTokens)
            })}
          </span>
          <Tag minimal>{runBlock.tokenUsage.model}</Tag>
        </div>
      ) : null}
      {runBlock.diagnostics?.length ? (
        <LogicProblemsPanel compact problems={runBlock.diagnostics} />
      ) : null}
    </div>
  );
}

function LlmPromptRunPreviewCard({ preview }: { preview: LlmPromptRunPreview }) {
  const i18n = useI18n();
  return (
    <section className="logic-debugger-llm-preview">
      <header>
        <Icon icon="manually-entered-data" />
        <strong>{i18n.t("logic.prompt")}</strong>
        {preview.promptingStrategy ? <Tag minimal>{preview.promptingStrategy}</Tag> : null}
      </header>
      <div className="logic-debugger-prompt-grid">
        {preview.systemPrompt ? (
          <article>
            <span>{i18n.t("logic.systemPrompt")}</span>
            <p>{preview.systemPrompt}</p>
          </article>
        ) : null}
        {preview.taskPrompt ? (
          <article>
            <span>{i18n.t("logic.taskPrompt")}</span>
            <p>{preview.taskPrompt}</p>
          </article>
        ) : null}
      </div>
      {preview.generatedPrompt ? (
        <details className="logic-debugger-generated-prompt">
          <summary>{i18n.t("logic.generatedPrompt")}</summary>
          <pre>{preview.generatedPrompt}</pre>
        </details>
      ) : null}
      {preview.toolUse.length ? (
        <div className="logic-debugger-tool-use">
          <strong>{i18n.t("logic.llmToolUse")}</strong>
          {preview.toolUse.map((tool) => (
            <div key={`${tool.blockId ?? tool.actionTypeId ?? tool.label}`}>
              <Icon icon="build" />
              <span>{tool.label}</span>
              {tool.mode ? <Tag minimal>{tool.mode}</Tag> : null}
              {tool.reviewPolicy ? <Tag minimal>{tool.reviewPolicy}</Tag> : null}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function LoopIterationSummary({ runBlock }: { runBlock: LogicBlockRunRecord }) {
  const i18n = useI18n();
  const iterations = loopIterationsFromPreview(runBlock.outputPreview);
  if (!iterations.length) return null;
  return (
    <section className="logic-debugger-loop-iterations">
      <header>
        <Icon icon="repeat" />
        <strong>{i18n.t("logic.loopIterations")}</strong>
        <Tag minimal>{i18n.t("logic.loopIterationCount", { count: i18n.number(iterations.length) })}</Tag>
      </header>
      <div>
        {iterations.slice(0, 6).map((iteration, index) => (
          <article key={`${iteration.index}:${index}`}>
            <span>{i18n.t("logic.loopIterationLabel", { index: i18n.number(iteration.index) })}</span>
            <dl>
              <div>
                <dt>{i18n.t("logic.loopElementVariable")}</dt>
                <dd>{iteration.element}</dd>
              </div>
              <div>
                <dt>{i18n.t("logic.loopTransformedValue")}</dt>
                <dd>{iteration.transformedValue}</dd>
              </div>
              <div>
                <dt>{i18n.t("logic.loopChildBlocks")}</dt>
                <dd>{i18n.number(iteration.childBlockCount)}</dd>
              </div>
            </dl>
          </article>
        ))}
      </div>
    </section>
  );
}

function PreviewRows({ rows, title }: { rows: Array<{ label: string; value: string }>; title: string }) {
  return (
    <section className="logic-debugger-preview-summary">
      <h4>{title}</h4>
      <dl>
        {rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function loopIterationsFromPreview(value: unknown): Array<{
  childBlockCount: number;
  element: string;
  index: number;
  transformedValue: string;
}> {
  if (!isRecord(value) || !Array.isArray(value.iterations)) return [];
  return value.iterations.flatMap((iteration, fallbackIndex) => {
    if (!isRecord(iteration)) return [];
    const rawIndex = typeof iteration.index === "number" ? iteration.index : fallbackIndex;
    const childBlocks = Array.isArray(iteration.childBlocks) ? iteration.childBlocks : [];
    return [{
      childBlockCount: childBlocks.length,
      element: previewValue(iteration.element),
      index: rawIndex,
      transformedValue: previewValue(iteration.transformedValue)
    }];
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function llmPromptRunPreview(value: unknown): LlmPromptRunPreview | null {
  if (!isRecord(value)) return null;
  const systemPrompt = stringField(value, "systemPrompt");
  const taskPrompt = stringField(value, "taskPrompt");
  const generatedPrompt = stringField(value, "generatedPrompt");
  if (!systemPrompt && !taskPrompt && !generatedPrompt) return null;
  return {
    generatedPrompt,
    input: value.input,
    promptingStrategy: stringField(value, "promptingStrategy"),
    systemPrompt,
    taskPrompt,
    toolUse: toolUsePreviewItems(value.toolUse)
  };
}

function stringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function toolUsePreviewItems(value: unknown): LlmPromptRunPreview["toolUse"] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!isRecord(item)) return [];
    const label = stringField(item, "label") ?? stringField(item, "actionTypeId") ?? stringField(item, "blockId");
    if (!label) return [];
    return [{
      actionTypeId: stringField(item, "actionTypeId"),
      blockId: stringField(item, "blockId"),
      label,
      mode: stringField(item, "mode"),
      reviewPolicy: stringField(item, "reviewPolicy")
    }];
  });
}

function DebuggerSection({ icon, title, children }: { icon?: string; title: string; children: ReactNode }) {
  return (
    <section className="logic-debug-section">
      <h3>{icon ? <Icon icon={icon as never} /> : null}{title}</h3>
      {children}
    </section>
  );
}
