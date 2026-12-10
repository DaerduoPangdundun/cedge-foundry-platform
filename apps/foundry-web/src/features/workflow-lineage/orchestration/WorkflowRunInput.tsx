import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { WorkflowDefinition } from "#shared/workflow-orchestration";
import type { I18nApi } from "../../../i18n";
import { loadWorkflowVersion } from "./workflowCatalogClient";
import { parseWorkflowRunInput, workflowGuidedInput, workflowGuidedInputCompatible, workflowRunInputFields, type WorkflowPendingInput, type WorkflowRunInputField } from "./WorkflowRunInputModel";

export function WorkflowRunInput({ projectId, workflowId, version, value, onChange, onValidChange, pendingInput, onPendingInputChange, i18n }: {
  projectId: string; workflowId: string; version: number | null; value: string; onChange: (value: string) => void; onValidChange: (valid: boolean) => void; i18n: I18nApi;
  pendingInput?: WorkflowPendingInput; onPendingInputChange?: (pending: WorkflowPendingInput) => void;
}) {
  const t = (key: string) => i18n.t(`workflowLineage.run.${key}` as never);
  const [definition, setDefinition] = useState<WorkflowDefinition | null>(null), [loading, setLoading] = useState(Boolean(workflowId)), [failed, setFailed] = useState(false);
  const inputId = useId(), region = useRef<HTMLDivElement>(null), focusMode = useRef(false);
  const [reloadEpoch, setReloadEpoch] = useState(0);
  const [manual, setManual] = useState(false), [valid, setValid] = useState(true);
  useEffect(() => {
    if (!workflowId || version === null) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true); setDefinition(null);
    loadWorkflowVersion(projectId, workflowId, version, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      const published = response.version;
      if (published.version !== version || published.definition.id !== workflowId || published.definition.projectId !== projectId) throw new Error("publication scope mismatch");
      workflowRunInputFields(published.definition);
      setDefinition(published.definition); setFailed(false);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [projectId, workflowId, version, reloadEpoch]);
  const parsedInput = useMemo(() => { try { return { value: parseWorkflowRunInput(value), valid: true }; } catch { return { value: undefined, valid: false }; } }, [value]);
  const fields = useMemo(() => definition ? workflowRunInputFields(definition, parsedInput.valid ? parsedInput.value : undefined) : null, [definition, parsedInput]);
  const compatible = fields !== null && workflowGuidedInputCompatible(value, fields);
  const guided = !loading && compatible && !manual;
  const pending = pendingInput?.value === value ? pendingInput : undefined;
  useLayoutEffect(() => {
    if (!focusMode.current || loading) return;
    focusMode.current = false;
    const field = (failed ? region.current?.querySelector<HTMLElement>('.workflow-run-input-retry') : null) ?? region.current?.querySelector<HTMLElement>('input, select, textarea') ?? region.current?.querySelector<HTMLElement>('.workflow-run-input-mode button[aria-pressed="true"]') ?? region.current?.querySelector<HTMLElement>('.workflow-run-input-mode button');
    field?.scrollIntoView?.({ block: "nearest" }); field?.focus({ preventScroll: true });
  }, [guided, loading, failed]);
  function changeMode(advanced: boolean) {
    if (advanced === !guided) return;
    focusMode.current = true; setManual(advanced);
  }
  const parsed = parsedInput.value, jsonValid = parsedInput.valid;
  const missing = jsonValid ? fields?.filter(field => field.required && (!parsed || typeof parsed !== "object" || !Object.hasOwn(parsed, field.name))).map(field => field.name) ?? [] : [];
  useLayoutEffect(() => { onValidChange(!loading && !pending && (guided ? valid : jsonValid) && !missing.length); }, [loading, pending, guided, valid, jsonValid, missing.length, onValidChange]);
  if (!workflowId) return null;
  return <div ref={region} className="workflow-run-input" role="group" aria-label={t("inputMode")} aria-busy={loading}>
    {loading ? <p role="status">{t("inputFieldsLoading")}</p> : null}
    {failed ? <div className="workflow-run-note"><p role="status">{t(pending ? "inputDraftRetained" : "inputFieldsFailed")}</p><button type="button" className="workflow-run-input-retry" aria-disabled={loading} onClick={() => { if (loading) return; focusMode.current = true; setLoading(true); setReloadEpoch(epoch => epoch + 1); }}>{t("inputFieldsRetry")}</button></div> : null}
    {fields && !loading ? <div className="workflow-run-input-mode"><span>{t("inputMode")}</span>{fields.length || !guided ? <button type="button" aria-pressed={guided} disabled={!compatible || !valid} onClick={() => changeMode(false)}>{t("inputSimple")}</button> : null}<button type="button" aria-pressed={!guided} disabled={!valid} onClick={() => changeMode(true)}>{t("inputAdvanced")}</button></div> : null}
    {loading || failed && pending ? null : guided && fields!.length === 0 ? <p className="workflow-run-no-input">{t("inputNone")}</p> : guided ? <WorkflowGuidedFields fields={fields!} value={value} pendingInput={pending} onPendingInputChange={onPendingInputChange} onChange={onChange} onValidChange={setValid} i18n={i18n} /> : <label htmlFor={`${inputId}-json`}><span id={`${inputId}-label`}>{t("input")}</span><textarea id={`${inputId}-json`} aria-labelledby={`${inputId}-label`} aria-invalid={!jsonValid || Boolean(missing.length)} aria-describedby={`${inputId}-hint${!jsonValid ? ` ${inputId}-error` : ""}${missing.length ? ` ${inputId}-required` : ""}`} rows={6} value={value} onChange={event => { setManual(true); onChange(event.target.value); }} spellCheck={false} /></label>}
    {!loading && missing.length ? <p id={`${inputId}-required`} role="status">{t("inputRequiredFields").replace("{fields}", missing.join(", "))}</p> : null}
    {!loading && !guided && !jsonValid ? <p id={`${inputId}-error`} role="alert">{t("invalidInput")}</p> : null}
    {!loading && !(failed && pending) && (!guided || fields!.length) ? <p id={`${inputId}-hint`}>{t(guided ? "inputSimpleHint" : "inputHint")}</p> : null}
  </div>;
}

function WorkflowGuidedFields({ fields, value, onChange, onValidChange, pendingInput, onPendingInputChange, i18n }: { fields: WorkflowRunInputField[]; value: string; pendingInput?: WorkflowPendingInput; onPendingInputChange?: (pending: WorkflowPendingInput) => void; onChange: (value: string) => void; onValidChange: (valid: boolean) => void; i18n: I18nApi }) {
  const t = (key: string) => i18n.t(`workflowLineage.run.${key}` as never);
  const errorId = useId();
  const [raw, setRaw] = useState<Record<string, string>>(() => { const parsed = JSON.parse(value); return Object.fromEntries(fields.map(field => [field.name, pendingInput && Object.hasOwn(pendingInput.raw, field.name) ? pendingInput.raw[field.name] : Object.hasOwn(parsed, field.name) ? String(parsed[field.name]) : ""])); });
  const [preservedEmptyText, setPreservedEmptyText] = useState(() => { const parsed = JSON.parse(value); return new Set(pendingInput ? pendingInput.preservedEmptyText : fields.filter(field => field.type === "string" && parsed[field.name] === "").map(field => field.name)); });
  const result = workflowGuidedInput(fields, raw, preservedEmptyText);
  useLayoutEffect(() => { onValidChange(result.invalid.length === 0); }, [JSON.stringify(result.invalid), onValidChange]);
  function change(name: string, text: string) {
    const next = { ...raw, [name]: text }, preserved = new Set(preservedEmptyText); preserved.delete(name);
    const parsed = workflowGuidedInput(fields, next, preserved);
    setRaw(next); setPreservedEmptyText(preserved); onValidChange(parsed.invalid.length === 0);
    if (!parsed.invalid.length) onChange(JSON.stringify(parsed.value, null, 2));
    else onPendingInputChange?.({ value, raw: next, preservedEmptyText: [...preserved] });
  }
  return <div className="workflow-run-input-fields">{fields.map((field, index) => <label key={field.name}>
    <span>{field.name} <small id={`${errorId}-${index}-type`}>{t(field.type === "string" ? "inputText" : field.type === "number" ? "inputNumber" : "inputBoolean")}</small>{field.required ? <small>{" · "}{t("inputRequired")}</small> : null}</span>
    {field.type === "string" ? <textarea aria-label={field.name} aria-required={field.required || undefined} rows={3} value={raw[field.name]} aria-describedby={`${errorId}-${index}-type`} onChange={event => change(field.name, event.target.value)} /> : field.type === "number" ? <input type="text" inputMode="decimal" aria-label={field.name} aria-required={field.required || undefined} value={raw[field.name]} aria-invalid={result.invalid.includes(field.name)} aria-describedby={`${errorId}-${index}-type${result.invalid.includes(field.name) ? ` ${errorId}-${index}` : ""}`} onChange={event => change(field.name, event.target.value)} /> : <select aria-label={field.name} aria-required={field.required || undefined} aria-describedby={`${errorId}-${index}-type`} value={raw[field.name]} onChange={event => change(field.name, event.target.value)}><option value="">{t("inputUnset")}</option><option value="true">{t("inputTrue")}</option><option value="false">{t("inputFalse")}</option></select>}
    {result.invalid.includes(field.name) ? <small id={`${errorId}-${index}`} role="alert">{t("inputNumberError")}</small> : null}
  </label>)}</div>;
}
