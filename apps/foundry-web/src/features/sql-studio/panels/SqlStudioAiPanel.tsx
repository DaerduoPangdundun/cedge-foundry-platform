import { Button, Callout, Intent, Menu, MenuItem, Popover, Tag } from "@blueprintjs/core";
import { WatsonxAi } from "@carbon/icons-react";
import { useEffect, useRef, type KeyboardEvent } from "react";
import type {
  SqlStudioAiModelSelection,
  SqlStudioAiSuggestionResponse
} from "#shared/sql-studio";
import { useI18n } from "../../../i18n/context";
import type { SqlStudioSourceMode } from "../model/sqlStudioTypes";

export type SqlStudioSqlContext = "selection" | "worksheet" | "scratchpad";

export interface SqlAiExchange {
  id: string;
  question: string;
  suggestion: SqlStudioAiSuggestionResponse["suggestion"] | null;
}

export function SqlAiPanel({
  loading,
  applyRunning,
  exchanges,
  question,
  model,
  enabled,
  disabledReason,
  focusTick,
  contextResourceCount,
  sqlContext,
  sourceMode,
  onApply,
  onApplyAndRun,
  onAppend,
  onInsert,
  onQuestionChange,
  onSuggestedQuestion,
  onSubmit
}: {
  loading: boolean;
  applyRunning: boolean;
  exchanges: SqlAiExchange[];
  question: string;
  model: SqlStudioAiModelSelection | null;
  enabled: boolean;
  disabledReason?: string;
  focusTick: number;
  contextResourceCount: number;
  sqlContext: SqlStudioSqlContext;
  sourceMode: SqlStudioSourceMode;
  onApply: (suggestion: SqlStudioAiSuggestionResponse["suggestion"]) => void;
  onApplyAndRun: (suggestion: SqlStudioAiSuggestionResponse["suggestion"]) => void;
  onAppend: (suggestion: SqlStudioAiSuggestionResponse["suggestion"]) => void;
  onInsert: (suggestion: SqlStudioAiSuggestionResponse["suggestion"]) => void;
  onQuestionChange: (value: string) => void;
  onSuggestedQuestion: (value: string) => void;
  onSubmit: () => void;
}) {
  const i18n = useI18n();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const hasThread = exchanges.length > 0;
  const modelLabel = model?.label?.trim() || i18n.t("sqlStudio.ai.runtimeDefaultModel");
  const sourceModeLabel = sourceMode === "datasources" ? i18n.t("sqlStudio.mode.data") : i18n.t("sqlStudio.mode.object");
  const contextLabel = sqlContext === "selection"
    ? i18n.t("sqlStudio.ai.context.selection")
    : sqlContext === "scratchpad"
      ? i18n.t("sqlStudio.ai.context.scratchpad")
      : i18n.t("sqlStudio.ai.context.worksheet");
  const modelProvider = model?.provider?.trim() || i18n.t("sqlStudio.ai.modelProviderUnknown");
  const modelName = model?.model?.trim() || model?.id?.trim() || modelLabel;
  const modelUnavailable = model?.source === "unavailable";
  const interactionDisabled = !enabled || modelUnavailable;
  const interactionDisabledReason = disabledReason
    || model?.error
    || i18n.t("sqlStudio.error.aiUnavailable");
  const contextResourceLabel = sourceMode === "datasources"
    ? i18n.t("sqlStudio.ai.schemaTables", { count: contextResourceCount })
    : i18n.t("sqlStudio.ai.objectTypes", { count: contextResourceCount });
  const askPlaceholder = sqlContext === "selection"
    ? i18n.t("sqlStudio.ai.askSelectionPlaceholder")
    : i18n.t("sqlStudio.ai.askPlaceholder");
  const modelStatus = modelUnavailable
    ? i18n.t("sqlStudio.ai.modelStatusUnavailable")
    : i18n.t("sqlStudio.ai.modelStatusRuntime");
  const suggestedQuestions = sqlContext === "selection"
    ? [
      i18n.t("sqlStudio.ai.suggestion.selectionExplain"),
      i18n.t("sqlStudio.ai.suggestion.selectionDebug"),
      i18n.t("sqlStudio.ai.suggestion.selectionRewrite")
    ]
    : sourceMode === "objectTypes"
      ? [
        i18n.t("sqlStudio.ai.suggestion.objectExplainCurrent"),
        i18n.t("sqlStudio.ai.suggestion.objectListInstances"),
        i18n.t("sqlStudio.ai.suggestion.objectDebugCurrent")
      ]
    : [
      i18n.t("sqlStudio.ai.suggestion.explainCurrent"),
      i18n.t("sqlStudio.ai.suggestion.completionRate"),
      i18n.t("sqlStudio.ai.suggestion.debugCurrent")
    ];

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const body = bodyRef.current;
      if (body) body.scrollTop = body.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [exchanges, loading]);

  useEffect(() => {
    if (focusTick <= 0) return undefined;
    const frame = window.requestAnimationFrame(() => composerRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [focusTick]);

  function handleQuestionKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && question.trim() && !loading && !interactionDisabled) {
      event.preventDefault();
      onSubmit();
    }
  }

  return (
    <div className="sql-studio-ai-panel" aria-busy={loading}>
      <div className="sql-studio-ai-grounding">
        <div className="sql-studio-ai-context-group" aria-label={i18n.t("sqlStudio.ai.contextLabel")}>
          <span className="sql-studio-ai-footer-label">{i18n.t("sqlStudio.ai.contextLabel")}</span>
          <div className="sql-studio-ai-context-bar">
            <Tag minimal icon={sqlContext === "selection" ? "selection" : sqlContext === "scratchpad" ? "edit" : "document"}>{contextLabel}</Tag>
            <Tag minimal icon={sourceMode === "datasources" ? "panel-table" : "cube"}>{sourceModeLabel}</Tag>
            <Tag minimal icon={sourceMode === "datasources" ? "diagram-tree" : "cube"}>{contextResourceLabel}</Tag>
          </div>
        </div>
        <div className="sql-studio-model-select">
          <span className="sql-studio-ai-footer-label">{i18n.t("sqlStudio.ai.model")}</span>
          <Popover
            content={
              <Menu className="sql-studio-model-menu">
                <MenuItem icon={modelUnavailable ? "warning-sign" : "tick-circle"} text={modelStatus} />
                <MenuItem icon="predictive-analysis" text={modelLabel} label={i18n.t("sqlStudio.ai.modelDefault")} />
                <MenuItem icon="cloud" text={modelProvider} label={i18n.t("sqlStudio.ai.modelProvider")} />
                <MenuItem icon="code" text={modelName} label={i18n.t("sqlStudio.ai.modelId")} />
                {model?.error ? <MenuItem icon="error" intent="warning" text={model.error} /> : null}
              </Menu>
            }
            placement="bottom-start"
          >
            <Button rightIcon={modelUnavailable ? "warning-sign" : "caret-down"} small title={model?.error}>
              <span className="sql-studio-model-badge" aria-hidden="true"><WatsonxAi /></span>
              {modelLabel}
            </Button>
          </Popover>
          <small>{modelStatus}</small>
        </div>
      </div>
      {interactionDisabled ? (
        <Callout
          className="sql-studio-ai-unavailable"
          icon="warning-sign"
          intent={Intent.WARNING}
          title={i18n.t("sqlStudio.ai.modelStatusUnavailable")}
        >
          {interactionDisabledReason}
        </Callout>
      ) : null}
      <div className="sql-studio-ai-body" ref={bodyRef}>
        {hasThread ? (
          <div className="sql-studio-ai-thread" aria-live="polite">
            {exchanges.map((exchange, index) => {
              const isPending = loading && !exchange.suggestion && index === exchanges.length - 1;
              return (
                <div className="sql-studio-ai-exchange" key={exchange.id}>
                  <div className="sql-studio-ai-user-prompt">
                    {exchange.question.split("\n").map((line, lineIndex) => <p key={lineIndex}>{line}</p>)}
                  </div>
                  <div className="sql-studio-ai-response">
                    <strong>{i18n.t("sqlStudio.tool.sqlAi")}</strong>
                    {isPending ? (
                      <div className="sql-studio-ai-generating" role="status">
                        {i18n.t("sqlStudio.ai.generatingResponse")}
                      </div>
                    ) : null}
                    {exchange.suggestion ? (
                      <div className="sql-studio-ai-suggestion">
                        <p>{exchange.suggestion.summary}</p>
                        <pre>{exchange.suggestion.sql}</pre>
                        <div className="sql-studio-ai-actions">
                          <Button disabled={applyRunning} icon="tick" onClick={() => onApply(exchange.suggestion!)}>{i18n.t("sqlStudio.ai.apply")}</Button>
                          <Button disabled={applyRunning} icon="insert" onClick={() => onInsert(exchange.suggestion!)}>{i18n.t("sqlStudio.ai.insert")}</Button>
                          <Button disabled={applyRunning} icon="add" onClick={() => onAppend(exchange.suggestion!)}>{i18n.t("sqlStudio.ai.append")}</Button>
                          <Button disabled={applyRunning} icon="play" intent="primary" loading={applyRunning} onClick={() => onApplyAndRun(exchange.suggestion!)}>{i18n.t("sqlStudio.ai.applyAndRun")}</Button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="sql-studio-ai-empty">
            <WatsonxAi className="sql-studio-ai-empty-icon" />
            <strong>{i18n.t("sqlStudio.tool.sqlAi")}</strong>
            <span>{askPlaceholder}</span>
            <div className="sql-studio-ai-suggestions" aria-label={i18n.t("sqlStudio.ai.suggestionsLabel")}>
              {suggestedQuestions.map((item) => (
                <button disabled={loading || interactionDisabled} key={item} type="button" onClick={() => onSuggestedQuestion(item)}>
                  {item}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <form className="sql-studio-ai-composer" onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}>
        <textarea
          ref={composerRef}
          aria-label={i18n.t("sqlStudio.ai.askLabel")}
          disabled={interactionDisabled}
          placeholder={askPlaceholder}
          value={question}
          onChange={(event) => onQuestionChange(event.currentTarget.value)}
          onKeyDown={handleQuestionKeyDown}
        />
        <Button
          aria-label={loading ? i18n.t("sqlStudio.ai.generatingResponse") : i18n.t("sqlStudio.ai.askLabel")}
          disabled={loading || interactionDisabled || !question.trim()}
          icon="send-message"
          loading={loading}
          type="submit"
        />
      </form>
    </div>
  );
}
