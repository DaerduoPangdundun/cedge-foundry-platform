import { useEffect, useId, useRef, useState } from "react";
import type { I18nApi } from "../../../i18n";
import { workflowEditorLabel } from "./WorkflowEditorLabels";
import { workflowNumberDraft, workflowNumberFromText, type WorkflowEditableScalar, type WorkflowEditableValueRef, type WorkflowNumberDraft } from "./WorkflowEditorModel";

export function WorkflowScalarEditor({ value, onChange, i18n, label, numericRequired = false, textRequired = false }: { value: WorkflowEditableScalar; onChange: (value: WorkflowEditableScalar) => void; i18n: I18nApi; label: string; numericRequired?: boolean; textRequired?: boolean }) {
  const t = (key: string) => workflowEditorLabel(i18n, key);
  const textFocus = useRef(false), editor = useRef<HTMLDivElement>(null);
  const errorId = useId();
  useEffect(() => {
    if (textFocus.current && typeof value === "string") {
      textFocus.current = false;
      const input = editor.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>('textarea, input[type="text"]');
      input?.scrollIntoView?.({ block: "nearest" }); input?.focus({ preventScroll: true });
    }
  }, [value]);
  const type = workflowNumberDraft(value) ? "number" : value === null ? "null" : typeof value;
  const message = textRequired && typeof value === "string";
  return <div ref={editor} className={`workflow-editor-scalar${message ? " is-agent-text" : ""}`}>
    {!message ? <select aria-label={`${label} · ${t("type")}`} aria-invalid={numericRequired && typeof value !== "number" || textRequired && typeof value !== "string"} aria-describedby={textRequired && typeof value !== "string" ? errorId : undefined} value={type} onChange={event => onChange(event.target.value === "boolean" ? true : event.target.value === "number" ? 0 : event.target.value === "null" ? null : "")}>
      {["string", "number", "boolean", "null"].map(kind => <option key={kind} value={kind} disabled={textRequired && kind !== "string"}>{t(kind)}</option>)}
    </select> : null}
    {textRequired && typeof value !== "string" ? <div className="workflow-editor-input-error"><p role="alert" id={errorId}>{i18n.t("workflowLineage.editor.problem.agentText")}</p><button type="button" onClick={() => { textFocus.current = true; onChange(workflowNumberDraft(value) ? value.$workflowNumberInput : String(value)); }}>{t("useText")}</button></div> : null}
    {typeof value === "boolean" ? <select aria-label={label} value={String(value)} onChange={event => onChange(event.target.value === "true")}><option value="true">{i18n.t("workflowLineage.run.inputTrue")}</option><option value="false">{i18n.t("workflowLineage.run.inputFalse")}</option></select>
      : typeof value === "number" || workflowNumberDraft(value) ? <WorkflowNumberInput value={value} onChange={onChange} label={label} error={i18n.t("workflowLineage.editor.problem.numericValue")} />
      : message ? <textarea aria-label={label} rows={4} value={value} onChange={event => onChange(event.target.value)} />
      : value !== null ? <input aria-label={label} type="text" value={value} onChange={event => onChange(event.target.value)} /> : null}
  </div>;
}

export function WorkflowValueEditor({ value, onChange, steps, i18n, label, numericRequired = false, textRequired = false }: {
  value: WorkflowEditableValueRef; onChange: (value: WorkflowEditableValueRef) => void; steps: Array<{ id: string; label: string }>; i18n: I18nApi; label: string;
  numericRequired?: boolean; textRequired?: boolean;
}) {
  const t = (key: string) => workflowEditorLabel(i18n, key);
  return <div className="workflow-editor-value">
    <select aria-label={`${label} · ${t("source")}`} value={value.source} onChange={event => onChange(event.target.value === "literal" ? { source: "literal", value: "" } : event.target.value === "step" ? { source: "step", nodeId: steps[0]?.id ?? "", path: [] } : { source: "input", path: [] })}>
      <option value="input">{t("workflowInput")}</option><option value="step">{t("stepOutput")}</option><option value="literal">{t("fixedValue")}</option>
    </select>
    {value.source === "literal" ? <WorkflowScalarEditor value={value.value} onChange={next => onChange({ source: "literal", value: next })} i18n={i18n} label={label} numericRequired={numericRequired} textRequired={textRequired} /> : <>
      {value.source === "step" ? <select aria-label={`${label} · ${t("step")}`} aria-invalid={!steps.some(step => step.id === value.nodeId)} value={value.nodeId} onChange={event => onChange({ ...value, nodeId: event.target.value })}>
        <option value="">{t("chooseStep")}</option>{!steps.some(step => step.id === value.nodeId) && value.nodeId ? <option value={value.nodeId}>{value.nodeId} · {t("unavailable")}</option> : null}{steps.map(step => <option key={step.id} value={step.id}>{step.label}</option>)}
      </select> : null}
      {value.source === "step" && !steps.some(step => step.id === value.nodeId) ? <p role="alert">{i18n.t("workflowLineage.editor.problem.binding")}</p> : null}
      <input aria-label={`${label} · ${t("path")}`} placeholder={t("pathHint")} value={value.path.join(".")} onChange={event => onChange({ ...value, path: event.target.value ? event.target.value.split(".").map(part => part.trim()) : [] })} />
    </>}
  </div>;
}

function WorkflowNumberInput({ value, onChange, label, error }: { value: number | WorkflowNumberDraft; onChange: (value: WorkflowEditableScalar) => void; label: string; error: string }) {
  const text = (value: number | WorkflowNumberDraft) => workflowNumberDraft(value) ? value.$workflowNumberInput : String(value);
  const [raw, setRaw] = useState(() => text(value));
  const latest = useRef(value);
  const errorId = useId();
  useEffect(() => {
    if (!Object.is(latest.current, value)) { latest.current = value; setRaw(text(value)); }
  }, [value]);
  const invalid = workflowNumberDraft(value);
  return <div className="workflow-editor-number">
    <input type="text" inputMode="decimal" aria-label={label} aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined} value={raw} onChange={event => {
      const next = workflowNumberFromText(event.target.value);
      setRaw(event.target.value); latest.current = next; onChange(next);
    }} />
    {invalid ? <p id={errorId} role="alert">{error}</p> : null}
  </div>;
}
