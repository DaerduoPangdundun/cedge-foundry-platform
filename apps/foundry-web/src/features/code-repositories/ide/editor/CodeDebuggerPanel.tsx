import { Button, Callout, FormGroup, HTMLSelect, InputGroup, Tag, TextArea } from "@blueprintjs/core";
import "../../../../styles/vendor/blueprint-deferred-forms.scss";
import type { CodeDebugCommand, CodeDebugSession } from "../../../../shared/types";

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
  if (!session && !error && !functionEntrypoint) return null;
  const selectedFrame = session?.frames.find((frame) => frame.frameId === selectedFrameId)
    ?? session?.frames[0];
  const paused = session?.status === "paused";
  return (
    <section className="code-debugger-panel" aria-label="Function debugger">
      <header>
        <strong>Debugger</strong>
        {session ? <Tag minimal intent={session.status === "failed" ? "danger" : paused ? "warning" : "primary"}>{session.status}</Tag> : null}
        <div className="code-debugger-controls">
          <Button disabled={!paused || busy} icon="play" minimal small title="Resume" onClick={() => onCommand("resume")} />
          <Button disabled={!paused || busy} icon="arrow-right" minimal small title="Step over" onClick={() => onCommand("stepOver")} />
          <Button disabled={!paused || busy} icon="log-in" minimal small title="Step into" onClick={() => onCommand("stepInto")} />
          <Button disabled={!paused || busy} icon="log-out" minimal small title="Step out" onClick={() => onCommand("stepOut")} />
          <Button disabled={!session || busy || ["completed", "failed", "stopped"].includes(session.status)} icon="stop" minimal small title="Stop" onClick={() => onCommand("stop")} />
          <Button disabled={!session || busy} icon="clean" minimal small title="Remove breakpoints" onClick={() => onCommand("removeBreakpoints")} />
          <Button
            active={debugEnabled}
            icon="settings"
            minimal
            small
            title="Toggle debugger without clearing breakpoints"
            onClick={() => onDebugEnabledChange(!debugEnabled)}
          />
        </div>
      </header>
      {error ? <Callout intent="danger">{error}</Callout> : null}
      {session?.error ? <Callout intent="danger">{session.error}</Callout> : null}
      {functionEntrypoint && !session ? (
        <div className="code-debugger-launcher">
          <FormGroup label="Entrypoint">
            <InputGroup disabled value={functionEntrypoint} />
          </FormGroup>
          <FormGroup label="Function export">
            <InputGroup value={functionName} onChange={(event) => onFunctionNameChange(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup label="Input JSON">
            <TextArea fill rows={5} value={functionInput} onChange={(event) => onFunctionInputChange(event.currentTarget.value)} />
          </FormGroup>
          <Button icon="play" intent="primary" loading={busy} onClick={onStartFunction}>Run and debug</Button>
        </div>
      ) : null}
      {session ? (
      <div className="code-debugger-body">
        <div className="code-debugger-stack">
          <h4>Frames</h4>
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
          <h4>Variables</h4>
          <div className="code-debugger-variables">
            {selectedFrame?.variables.map((variable, index) => (
              <div key={`${variable.name}-${index}`}>
                <code>{variable.name}</code>
                <span>{renderDebugValue(variable.value, variable.description, variable.type)}</span>
              </div>
            ))}
            {paused && !selectedFrame?.variables.length ? <span>No local variables.</span> : null}
          </div>
        </div>
        <div className="code-debugger-console">
          <h4>Console</h4>
          <div className="code-debugger-console-output">
            {session?.logs.map((log, index) => (
              <div className={`level-${log.level}`} key={`${log.timestamp}-${index}`}>
                <time>{new Date(log.timestamp).toLocaleTimeString()}</time> {log.message}
              </div>
            ))}
            {consoleResults.map((line, index) => <div key={`${line}-${index}`}>{line}</div>)}
          </div>
          <InputGroup
            disabled={!paused || busy}
            placeholder="Evaluate in selected frame"
            value={consoleExpression}
            onChange={(event) => onConsoleExpressionChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onEvaluate();
            }}
            rightElement={<Button disabled={!paused || busy} icon="key-enter" minimal onClick={onEvaluate} />}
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
