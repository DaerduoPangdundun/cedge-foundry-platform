import { Button, Callout, FormGroup, HTMLSelect, InputGroup, Tag, TextArea } from "@blueprintjs/core";
import "../../../../styles/vendor/blueprint-deferred-forms.scss";
import type { CodeDebugCommand, CodeDebugSession } from "../../../../shared/types";
import { useI18n } from "../../../../i18n/context";

export function CodeDebuggerPanel({
  busy,
  consoleExpression,
  consoleResults,
  debugEnabled,
  error,
  functionEntrypoint,
  functionInput,
  functionName,
  selectedFrameId,
  session,
  onCommand,
  onConsoleExpressionChange,
  onDebugEnabledChange,
  onEvaluate,
  onFrameChange,
  onFunctionInputChange,
  onFunctionNameChange,
  onStartFunction
}: {
  busy: boolean;
  consoleExpression: string;
  consoleResults: string[];
  debugEnabled: boolean;
  error: string | null;
  functionEntrypoint: string | null;
  functionInput: string;
  functionName: string;
  selectedFrameId: string | null;
  session: CodeDebugSession | null;
  onCommand: (command: CodeDebugCommand) => void;
  onConsoleExpressionChange: (value: string) => void;
  onDebugEnabledChange: (value: boolean) => void;
  onEvaluate: () => void;
  onFrameChange: (frameId: string) => void;
  onFunctionInputChange: (value: string) => void;
  onFunctionNameChange: (value: string) => void;
  onStartFunction: () => void;
}) {
  const i18n = useI18n();
  if (!session && !error && !functionEntrypoint) return null;
  const selectedFrame = session?.frames.find((frame) => frame.frameId === selectedFrameId)
    ?? session?.frames[0];
  const paused = session?.status === "paused";
  return (
    <section className="code-debugger-panel" aria-label={i18n.t("code.debugger.functionDebugger")}>
      <header>
        <strong>{i18n.t("code.status.debugger")}</strong>
        {session ? <Tag minimal intent={session.status === "failed" ? "danger" : paused ? "warning" : "primary"}>{i18n.t(`code.debugger.status.${session.status}`)}</Tag> : null}
        <div className="code-debugger-controls">
          <Button disabled={!paused || busy} icon="play" minimal small title={i18n.t("code.debugger.resume")} onClick={() => onCommand("resume")} />
          <Button disabled={!paused || busy} icon="arrow-right" minimal small title={i18n.t("code.debugger.stepOver")} onClick={() => onCommand("stepOver")} />
          <Button disabled={!paused || busy} icon="log-in" minimal small title={i18n.t("code.debugger.stepInto")} onClick={() => onCommand("stepInto")} />
          <Button disabled={!paused || busy} icon="log-out" minimal small title={i18n.t("code.debugger.stepOut")} onClick={() => onCommand("stepOut")} />
          <Button disabled={!session || busy || ["completed", "failed", "stopped"].includes(session.status)} icon="stop" minimal small title={i18n.t("code.debugger.stop")} onClick={() => onCommand("stop")} />
          <Button disabled={!session || busy} icon="clean" minimal small title={i18n.t("code.debugger.removeBreakpoints")} onClick={() => onCommand("removeBreakpoints")} />
          <Button
            active={debugEnabled}
            icon="settings"
            minimal
            small
            title={i18n.t("code.debugger.toggleWithoutClearing")}
            onClick={() => onDebugEnabledChange(!debugEnabled)}
          />
        </div>
      </header>
      {error ? <Callout intent="danger">{error}</Callout> : null}
      {session?.error ? <Callout intent="danger">{session.error}</Callout> : null}
      {functionEntrypoint && !session ? (
        <div className="code-debugger-launcher">
          <FormGroup label={i18n.t("code.debugger.entrypoint")}>
            <InputGroup disabled value={functionEntrypoint} />
          </FormGroup>
          <FormGroup label={i18n.t("code.debugger.functionExport")}>
            <InputGroup value={functionName} onChange={(event) => onFunctionNameChange(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup label={i18n.t("code.debugger.inputJson")}>
            <TextArea fill rows={5} value={functionInput} onChange={(event) => onFunctionInputChange(event.currentTarget.value)} />
          </FormGroup>
          <Button icon="play" intent="primary" loading={busy} onClick={onStartFunction}>{i18n.t("code.debugger.runAndDebug")}</Button>
        </div>
      ) : null}
      {session ? (
      <div className="code-debugger-body">
        <div className="code-debugger-stack">
          <h4>{i18n.t("code.debugger.frames")}</h4>
          <HTMLSelect
            disabled={!session?.frames.length}
            fill
            value={selectedFrame?.frameId ?? ""}
            onChange={(event) => onFrameChange(event.currentTarget.value)}
          >
            {session?.frames.map((frame) => (
              <option key={frame.frameId} value={frame.frameId}>
                {frame.functionName} — {frame.path}:{frame.line}
              </option>
            ))}
          </HTMLSelect>
          <h4>{i18n.t("code.debugger.variables")}</h4>
          <div className="code-debugger-variables">
            {selectedFrame?.variables.map((variable, index) => (
              <div key={`${variable.name}-${index}`}>
                <code>{variable.name}</code>
                <span>{renderDebugValue(variable.value, variable.description, variable.type)}</span>
              </div>
            ))}
            {paused && !selectedFrame?.variables.length ? <span>{i18n.t("code.debugger.noLocalVariables")}</span> : null}
          </div>
        </div>
        <div className="code-debugger-console">
          <h4>{i18n.t("code.debugger.console")}</h4>
          <div className="code-debugger-console-output">
            {session?.logs.map((log, index) => (
              <div className={`level-${log.level}`} key={`${log.timestamp}-${index}`}>
                <time>{i18n.dateTime(log.timestamp, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</time> {log.message}
              </div>
            ))}
            {consoleResults.map((line, index) => <div key={`${line}-${index}`}>{line}</div>)}
          </div>
          <InputGroup
            disabled={!paused || busy}
            placeholder={i18n.t("code.debugger.evaluatePlaceholder")}
            value={consoleExpression}
            onChange={(event) => onConsoleExpressionChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onEvaluate();
            }}
            rightElement={<Button disabled={!paused || busy} icon="key-enter" minimal title={i18n.t("code.debugger.evaluate")} onClick={onEvaluate} />}
          />
        </div>
      </div>
      ) : null}
    </section>
  );
}

function renderDebugValue(value: unknown, description: string | undefined, type: string): string {
  if (value !== undefined) return typeof value === "string" ? `"${value}"` : JSON.stringify(value);
  return description ?? type;
}
