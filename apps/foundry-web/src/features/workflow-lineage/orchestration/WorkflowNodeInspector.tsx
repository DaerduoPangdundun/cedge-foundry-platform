import { WorkflowInvocationContract } from "./WorkflowInvocationContract";
import { WorkflowOperationEditor } from "./WorkflowOperationEditor";
import { Icon } from "@blueprintjs/core";
import { useEffect, useId, useRef, useState } from "react";
import type { WorkflowDraftDefinition } from "#shared/workflow-orchestration";
import type { PlatformAgentPublishedAppSummary } from "#shared/agents";
import type { I18nApi } from "../../../i18n";
import { workflowAvailableOutputSteps, workflowBlockedDestinations, workflowKind, workflowKinds, workflowObject, workflowOutcomes, workflowRef, workflowScalar, workflowText, type WorkflowKind } from "./WorkflowEditorModel";
import { workflowEditorLabel } from "./WorkflowEditorLabels";
import { WorkflowScalarEditor, WorkflowValueEditor } from "./WorkflowValueEditor";

export interface WorkflowInvocationOption { id: string; label: string; version: string; kind: "agent" | "logic"; parameters?: PlatformAgentPublishedAppSummary["inputParameters"] }

export function WorkflowNodeInspector({ draft, index, options, roles, i18n, onPatch, onDestination, onInsert, onRemove, onNavigate, disabled, agentState = "ready", onReloadAgents }: {
  draft: WorkflowDraftDefinition; index: number; options: WorkflowInvocationOption[]; i18n: I18nApi; disabled: boolean;
  onPatch: (patch: Record<string, unknown>) => void; onDestination: (outcome: string, to: string) => void; onRemove: () => void;
  onInsert: (outcome: string, kind: WorkflowKind) => void;
  onNavigate?: (nodeId: string) => void;
  roles: Array<{ id: string; label: string }>;
  agentState?: "loading" | "ready" | "failed"; onReloadAgents?: () => void;
}) {
  const t = (key: string) => workflowEditorLabel(i18n, key);
  const [insertingOutcome, setInsertingOutcome] = useState<string | null>(null);
  const pickerId = useId();
  const inspector = useRef<HTMLElement>(null);
  const [focusBinding, setFocusBinding] = useState<string | null>(null);
  const node = workflowObject(draft.nodes[index]), kind = workflowKind(node), id = workflowText(node.id);
  const outcomeLabel = (outcome: string) => kind === "approval" && outcome === "rejected" ? i18n.t("workflowLineage.run.reject") : t(outcome);
  const steps = workflowAvailableOutputSteps(draft, id);
  const targets = draft.nodes.map(workflowObject).filter(row => row.id !== id && typeof row.id === "string");
  const blockedDestinations = workflowBlockedDestinations(draft, id);
  const inputs = workflowObject(node.inputs);
  useEffect(() => {
    if (!focusBinding || !Object.hasOwn(inputs, focusBinding)) return;
    const binding = [...(inspector.current?.querySelectorAll<HTMLElement>(".workflow-editor-binding") ?? [])].find(row => row.dataset.inputName === focusBinding);
    const control = binding?.querySelector<HTMLInputElement>(".workflow-editor-value input");
    control?.scrollIntoView?.({ block: "nearest" }); control?.focus({ preventScroll: true }); setFocusBinding(null);
  }, [focusBinding, inputs]);
  const numericComparison = kind === "condition" && ["gt", "gte", "lt", "lte"].includes(workflowText(node.operator));
  const numericComparisonInvalid = numericComparison && (typeof node.right !== "number" || (workflowObject(node.left).source === "literal" && typeof workflowObject(node.left).value !== "number"));
  const retry = workflowObject(node.retry);
  const attempts = Object.hasOwn(retry, "maxAttempts") ? retry.maxAttempts : 1;
  const backoff = Object.hasOwn(retry, "backoffMs") ? retry.backoffMs : 1000;
  const retryValid = typeof attempts === "number" && Number.isInteger(attempts) && attempts >= 1 && attempts <= 5 && typeof backoff === "number" && Number.isInteger(backoff) && backoff >= 0 && backoff <= 300000;
  const retrySummary = !retryValid ? t("retryNeedsAttention") : attempts === 1 ? t("retryOff") : t("retryCount").replace("{count}", i18n.number(attempts as number));
  const reviewers = Array.isArray(node.reviewerRoleIds) ? node.reviewerRoleIds.filter((role): role is string => typeof role === "string") : [];
  const singleAdmin = node.allowRequesterReview === true;
  function setReviewers(next: string[]) { onPatch({ reviewerRoleIds: next, allowRequesterReview: singleAdmin && next.includes("platform-admin") }); }
  function input(name: string, value: unknown, nextName = name) {
    if (nextName !== name && Object.hasOwn(inputs, nextName)) return;
    onPatch({ inputs: Object.fromEntries(Object.entries(inputs).map(([key, current]) => key === name ? [nextName, value] : [key, current])) });
  }
  return <aside ref={inspector} className="workflow-editor-inspector" aria-label={t("stepSettings")}>
    <h3>{t("stepSettings")}</h3>
    <fieldset disabled={disabled}>
      <label data-workflow-field="label">{t("name")}<input value={workflowText(node.label)} maxLength={200} onChange={event => onPatch({ label: event.target.value })} /></label>
      {!kind ? <p role="alert">{t("unsupportedNode")}</p> : <>
        {kind === "operation" ? <WorkflowOperationEditor draft={draft} index={index} i18n={i18n} disabled={disabled} onPatch={onPatch} /> : null}
        {(kind === "agent" || kind === "logic") ? <>
          <div data-workflow-field="resourceId"><label>{t(kind)}<select disabled={kind === "agent" && agentState !== "ready"} aria-describedby={kind === "agent" && agentState !== "ready" ? `${pickerId}-agent-state` : undefined} value={workflowText(node.resourceId)} onChange={event => { const selected = options.find(option => option.kind === kind && option.id === event.target.value); onPatch({ resourceId: event.target.value, version: selected?.version ?? "" }); }}>
            <option value="">{t("chooseResource")}</option>
            {node.resourceId && !options.some(option => option.kind === kind && option.id === node.resourceId) ? <option value={String(node.resourceId)}>{kind === "agent" && agentState !== "ready" ? t("selectedAgent") : `${t("unavailable")} · ${String(node.resourceId)}`}</option> : null}
            {options.filter(option => option.kind === kind).map(option => <option value={option.id} key={option.id}>{option.label} · v{option.version}</option>)}
          </select></label>
          {kind === "agent" ? <div className="workflow-editor-agent-state">{agentState !== "ready" ? <p id={`${pickerId}-agent-state`} tabIndex={-1} role={agentState === "failed" ? "alert" : "status"}>{t(agentState === "loading" ? "loadingAgents" : "agentsUnavailable")}</p> : null}{onReloadAgents ? <button type="button" aria-disabled={agentState === "loading"} aria-describedby={agentState !== "ready" ? `${pickerId}-agent-state` : undefined} onClick={() => { if (agentState !== "loading") onReloadAgents(); }}>{t("reloadAgents")}</button> : null}</div> : null}
          </div>
          <label data-workflow-field="version">{t("version")}<input value={workflowText(node.version)} onChange={event => onPatch({ version: event.target.value })} placeholder={t("versionHint")} /></label>
          <h4>{t("inputs")}</h4>
          <WorkflowInvocationContract projectId={draft.projectId} kind={kind} resourceId={workflowText(node.resourceId)} version={workflowText(node.version)} inputs={inputs} agentParameters={options.find(option => option.kind === "agent" && option.id === node.resourceId && option.version === node.version)?.parameters} i18n={i18n} onAdd={name => { if (!Object.hasOwn(inputs, name)) { setFocusBinding(name); onPatch({ inputs: { ...inputs, [name]: { source: "input", path: [name] } } }); } }} />
          {Object.entries(inputs).map(([name, ref], inputIndex) => <div className="workflow-editor-binding" key={inputIndex} data-input-name={name}>
            <input aria-label={`${t("parameter")} ${inputIndex + 1}`} value={name} onChange={event => input(name, ref, event.target.value)} />
            <WorkflowValueEditor value={workflowRef(ref)} onChange={value => input(name, value)} steps={steps} i18n={i18n} label={name || t("parameter")} textRequired={kind === "agent"} />
            <button type="button" onClick={() => onPatch({ inputs: Object.fromEntries(Object.entries(inputs).filter(([key]) => key !== name)) })}>{t("removeInput")}</button>
          </div>)}
          <button type="button" onClick={() => { let name = `input${Object.keys(inputs).length + 1}`; while (Object.hasOwn(inputs, name)) name += "_"; onPatch({ inputs: { ...inputs, [name]: { source: "input", path: [] } } }); }}>{t("addInput")}</button>

        </> : null}
        {kind === "condition" ? <>
          <h4>{t("compare")} </h4><div data-workflow-field="left"><WorkflowValueEditor value={workflowRef(node.left)} onChange={left => onPatch({ left })} steps={steps} i18n={i18n} label={t("leftValue")} numericRequired={numericComparison} /></div>
          <label data-workflow-field="operator">{t("operator")}<select value={workflowText(node.operator)} onChange={event => onPatch({ operator: event.target.value })}>{["eq", "neq", "gt", "gte", "lt", "lte"].map(operator => <option key={operator} value={operator}>{t(operator)}</option>)}</select></label>
          <div data-workflow-field="right"><WorkflowScalarEditor value={workflowScalar(node.right)} onChange={right => onPatch({ right })} i18n={i18n} label={t("rightValue")} numericRequired={numericComparison} /></div>
          {numericComparison ? <p role={numericComparisonInvalid ? "alert" : undefined}>{i18n.t("workflowLineage.editor.problem.numericComparison")}</p> : null}
        </> : null}
        {kind === "approval" ? <>
          <label data-workflow-field="instructions">{t("approvalInstructions")}<textarea rows={5} maxLength={2000} value={workflowText(node.instructions)} placeholder={t("approvalInstructionsHint")} onChange={event => onPatch({ instructions: event.target.value })} /></label>
          <small>{t("approvalInstructionsBoundary")}</small>
          <details key={id} data-workflow-field="reviewerRoleIds" className={`workflow-editor-confirmation-settings${reviewers.length ? "" : " is-empty"}`}>
            <summary><span>{t("reviewerSettings")}</span><small>{reviewers.length ? reviewers.map(id => roles.find(role => role.id === id)?.label || id).join(", ") : t("reviewerNone")}</small></summary>
          {roles.length ? <fieldset className="workflow-editor-reviewers"><legend>{t("reviewerRoles")}</legend>{[...roles, ...reviewers.filter(id => !roles.some(role => role.id === id)).map(id => ({ id, label: `${id} · ${t("unavailable")}` }))].map(role => <label key={role.id}><input type="checkbox" checked={reviewers.includes(role.id)} onChange={event => setReviewers(event.target.checked ? [...new Set([...reviewers, role.id])] : reviewers.filter(id => id !== role.id))} /><span>{role.label}</span></label>)}</fieldset> : <label>{t("reviewers")}<input placeholder={t("reviewersHint")} value={reviewers.join(", ")} onChange={event => setReviewers([...new Set(event.target.value.split(",").map(role => role.trim()).filter(Boolean))])} /></label>}
          <label data-workflow-field="allowRequesterReview" className="workflow-editor-single-review"><input type="checkbox" checked={singleAdmin} onChange={event => onPatch({ allowRequesterReview: event.target.checked, reviewerRoleIds: event.target.checked ? [...new Set([...reviewers, "platform-admin"])] : reviewers })} /><span>{t("singleAdmin")}</span></label>
          <p>{t(singleAdmin ? "singleAdminHint" : "noSelfReview")}</p>
          </details>
        </> : null}
        {kind === "end" ? <label data-workflow-field="outcome">{t("result")}<select value={workflowText(node.outcome)} onChange={event => onPatch({ outcome: event.target.value })}><option value="completed">{t("completed")}</option><option value="rejected">{t("rejected")}</option></select></label> : null}
        {workflowOutcomes(kind).length ? <h4>{t("destinations")}</h4> : null}
        {workflowOutcomes(kind).map(outcome => {
          const destination = workflowText(workflowObject(draft.edges.find(edge => { const row = workflowObject(edge); return row.from === id && row.outcome === outcome; })).to);
          const matches = targets.filter(target => target.id === destination);
          const destinationLabel = matches.length === 1 ? workflowText(matches[0].label) || t("unnamed") : null;
          const locateLabel = `${t("locateStep")}: ${outcomeLabel(outcome)} → ${destinationLabel}`;
          return <div className={`workflow-editor-destination${onNavigate && destinationLabel ? " has-navigation" : ""}`} key={outcome} data-outcome={outcome}>
            <label>{outcomeLabel(outcome)}<select value={destination} onChange={event => onDestination(outcome, event.target.value)}>
              <option value="">{t(outcome === "failure" ? "stopOnFailure" : "chooseStep")}</option>{targets.map((target, targetIndex) => <option key={`${String(target.id)}:${targetIndex}`} value={String(target.id)} disabled={blockedDestinations.has(String(target.id))}>{workflowText(target.label) || String(target.id)}{blockedDestinations.has(String(target.id)) ? ` · ${t("cycleDestination")}` : ""}</option>)}
            </select></label>
            {onNavigate && destinationLabel ? <button type="button" className="workflow-editor-locate" aria-label={locateLabel} title={locateLabel} onClick={() => onNavigate(destination)}><Icon icon="locate" size={14} aria-hidden="true" /></button> : null}
            <button type="button" aria-label={`${t("insertStep")} · ${outcomeLabel(outcome)}`} aria-expanded={insertingOutcome === outcome} aria-controls={`${pickerId}-${outcome}`} disabled={draft.nodes.length >= 200 || draft.edges.length >= 400} onClick={() => setInsertingOutcome(current => current === outcome ? null : outcome)}>+ {t("insertStep")}</button>
            {insertingOutcome === outcome ? <div className="workflow-editor-insert-picker" id={`${pickerId}-${outcome}`} role="group" aria-label={`${t("insertStep")} · ${outcomeLabel(outcome)}`}><p>{t(destination ? "insertContinuation" : "insertNewBranch")}</p><div>{workflowKinds.map(nextKind => <button key={nextKind} type="button" disabled={nextKind === "end" && Boolean(destination)} title={nextKind === "end" && destination ? t("insertEndBlocked") : undefined} onClick={() => onInsert(outcome, nextKind)}>{t(nextKind)}</button>)}</div></div> : null}
          </div>;
        })}
        {(kind === "agent" || kind === "logic") ? <details className={`workflow-editor-retry-settings${retryValid ? "" : " is-invalid"}`} onToggle={event => { if (event.currentTarget.open) event.currentTarget.scrollIntoView?.({ block: "nearest" }); }}>
          <summary><span>{t("retry")}</span><small>{retrySummary}</small></summary>
          <WorkflowRetryNumber label={t("attempts")} value={attempts} min={1} max={5} onChange={maxAttempts => onPatch({ retry: { ...retry, maxAttempts, backoffMs: backoff } })} />
          <WorkflowRetryNumber label={t("backoff")} value={backoff} min={0} max={300000} onChange={backoffMs => onPatch({ retry: { ...retry, maxAttempts: attempts, backoffMs } })} />
        </details> : null}
      </>}
      <button className="workflow-editor-remove" type="button" onClick={onRemove}>{t("removeStep")}</button>
    </fieldset>
  </aside>;
}

function WorkflowRetryNumber({ label, value, min, max, onChange }: { label: string; value: unknown; min: number; max: number; onChange: (value: number | "") => void }) {
  const valid = typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
  return <label>{label}<input type="number" min={min} max={max} step={1} aria-invalid={!valid} value={typeof value === "number" && Number.isFinite(value) ? value : ""} onChange={event => { const next = event.target.valueAsNumber; onChange(Number.isFinite(next) ? next : ""); }} /><small>{min}–{max}</small></label>;
}
