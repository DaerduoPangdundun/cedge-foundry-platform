import { Button, Callout, FormGroup, HTMLSelect, InputGroup, TextArea } from "@blueprintjs/core";
import { useEffect, useId, useRef, useState } from "react";
import { CAD_DRAWING_UNIT_SYMBOLS, normalizeCadProjectUnitPolicyUpdate, type CadProjectUnitPolicyUpdate } from "#shared/projects";
import { useI18n } from "../../../i18n/context";
import { apiPatch } from "../../../shared/api";
import type { FileExplorerRecord, PlatformProjectRecord, PlatformProjectResponse } from "../../../shared/types";
import { projectRecordToFileRecord } from "../model/filesProjectModel";
import "../../../styles/vendor/blueprint-deferred-forms.scss";

const draftFor = (project: PlatformProjectRecord): CadProjectUnitPolicyUpdate => ({
  defaultUnitsCode: project.cadUnitPolicy?.defaultUnitsCode ?? null,
  drawingOverrides: project.cadUnitPolicy?.drawingOverrides.map(row => ({ ...row })) ?? [],
  reason: project.cadUnitPolicy?.reason ?? ""
});
const unitOptions = CAD_DRAWING_UNIT_SYMBOLS.slice(1).map((label, index) => ({ label, value: index + 1 }));
const drawingDraftFor = (project: PlatformProjectRecord, sourceSha256: string) => {
  const existing = project.cadUnitPolicy?.drawingOverrides.find(row => row.sourceSha256.toLowerCase() === sourceSha256);
  return { unitsCode: existing?.unitsCode ?? null, reason: existing?.reason ?? "" };
};

export function ProjectCadUnitsPanel({ project, canManage, sourceDrawing, onProjectChanged, onProjectContextChange }: {
  project: PlatformProjectRecord; canManage: boolean;
  sourceDrawing?: { sourceSha256: string; fileName: string };
  onProjectChanged: (project: PlatformProjectRecord) => void;
  onProjectContextChange: (project: FileExplorerRecord) => void;
}) {
  const i18n = useI18n(), id = useId();
  const sourceSha256 = sourceDrawing?.sourceSha256.trim().toLowerCase() ?? "";
  const drawingMode = sourceDrawing !== undefined, sourceValid = /^[a-f0-9]{64}$/.test(sourceSha256);
  const scope = `${project.projectId}:${drawingMode ? sourceSha256 : "project"}`;
  const currentScope = useRef(scope), previousScope = useRef(scope), sourceDirty = useRef(false);
  const sourceBase = useRef(project);
  currentScope.current = scope;
  const [draft, setDraft] = useState(() => draftFor(project));
  const [drawingDraft, setDrawingDraft] = useState(() => drawingDraftFor(project, sourceSha256));
  const [saving, setSaving] = useState(false), [error, setError] = useState<string | null>(null);
  const editable = canManage && project.status !== "archived" && !saving;
  useEffect(() => {
    const changed = previousScope.current !== scope;
    previousScope.current = scope;
    if (!drawingMode) { setDraft(draftFor(project)); setError(null); }
    // Keep a dirty single-drawing form and its CAS base together on refresh.
    // A rejected/stale update must not silently discard the user's evidence.
    if (changed || !sourceDirty.current) {
      sourceBase.current = project; sourceDirty.current = false;
      setDrawingDraft(drawingDraftFor(project, sourceSha256));
      setError(null);
    }
  }, [project.projectId, project.updatedAt, drawingMode, sourceSha256, scope]);
  const updateOverride = (index: number, change: Partial<CadProjectUnitPolicyUpdate["drawingOverrides"][number]>) =>
    setDraft(current => ({ ...current, drawingOverrides: current.drawingOverrides.map((row, i) => i === index ? { ...row, ...change } : row) }));
  async function save(withdraw = false) {
    if (!editable || (drawingMode && !sourceValid)) return;
    const requestScope = scope, base = drawingMode ? sourceBase.current : project;
    let cadUnitPolicy: CadProjectUnitPolicyUpdate | null = null;
    try {
      if (drawingMode) {
        const policy = draftFor(base);
        policy.drawingOverrides = policy.drawingOverrides.filter(row => row.sourceSha256.toLowerCase() !== sourceSha256);
        if (!withdraw) policy.drawingOverrides.push({ sourceSha256, unitsCode: drawingDraft.unitsCode!, reason: drawingDraft.reason });
        // A new single-drawing policy uses this declaration's evidence as its
        // confirmation reason. Existing project-wide evidence stays unchanged.
        if (!policy.reason) policy.reason = drawingDraft.reason;
        cadUnitPolicy = normalizeCadProjectUnitPolicyUpdate(policy);
      } else if (!withdraw) cadUnitPolicy = normalizeCadProjectUnitPolicyUpdate(draft);
    } catch { setError(i18n.t("files.cadUnitsInvalidForm")); return; }
    setSaving(true); setError(null);
    try {
      const response = await apiPatch<PlatformProjectResponse>(`/api/projects/${encodeURIComponent(base.projectId)}`,
        { expectedUpdatedAt: base.updatedAt, cadUnitPolicy });
      if (!response.project) throw Error(i18n.t("files.cadUnitsSaveFailed"));
      if (currentScope.current !== requestScope) return;
      onProjectChanged(response.project);
      onProjectContextChange(projectRecordToFileRecord(response.project));
      setDraft(draftFor(response.project));
      sourceBase.current = response.project; sourceDirty.current = false;
      setDrawingDraft(drawingDraftFor(response.project, sourceSha256));
    } catch { if (currentScope.current === requestScope) setError(i18n.t("files.cadUnitsSaveFailed")); }
    finally { setSaving(false); }
  }
  const drawingHasOverride = sourceBase.current.cadUnitPolicy?.drawingOverrides.some(row => row.sourceSha256.toLowerCase() === sourceSha256) ?? false;
  return <section className="project-cad-units-section">
    <h2>{i18n.t(drawingMode ? "files.cadUnitsDrawingTitle" : "files.cadUnitsTitle")}</h2>
    <p>{i18n.t(drawingMode ? "files.cadUnitsDrawingDescription" : "files.cadUnitsDescription")}</p>
    {project.cadUnitPolicy && (!drawingMode || drawingHasOverride) ? <p className="project-cad-units-confirmed">
      {i18n.t("files.cadUnitsConfirmedBy")} {project.cadUnitPolicy.confirmedBy}
      {" · "}{i18n.dateTime(project.cadUnitPolicy.confirmedAt)}
    </p> : null}
    {!canManage || project.status === "archived" ? <p>{i18n.t("files.cadUnitsReadOnly")}</p> : null}
    {sourceDrawing ? <>
      <FormGroup label={i18n.t("files.cadUnitsDrawing")}>
        <p>{sourceDrawing.fileName}</p>
      </FormGroup>
      <FormGroup label={i18n.t("files.cadUnitsSourceSha")} labelFor={`${id}-source-sha`}>
        <InputGroup id={`${id}-source-sha`} readOnly fill value={sourceSha256} />
      </FormGroup>
      <FormGroup label={i18n.t("files.cadUnitsOverrideUnit")} labelFor={`${id}-source-unit`}>
        <HTMLSelect id={`${id}-source-unit`} disabled={!editable || !sourceValid} fill value={drawingDraft.unitsCode ?? ""}
          options={[{ label: i18n.t("files.cadUnitsDrawingUnconfirmed"), value: "" }, ...unitOptions]}
          onChange={event => { sourceDirty.current = true; setDrawingDraft(current => ({ ...current,
            unitsCode: event.target.value ? Number(event.target.value) : null })); }} />
      </FormGroup>
      <FormGroup label={i18n.t("files.cadUnitsReason")} labelFor={`${id}-source-reason`}>
        <TextArea id={`${id}-source-reason`} disabled={!editable || !sourceValid} fill value={drawingDraft.reason} maxLength={2000}
          onChange={event => { sourceDirty.current = true; setDrawingDraft(current => ({ ...current, reason: event.target.value })); }} />
      </FormGroup>
    </> : <>
    <FormGroup label={i18n.t("files.cadUnitsDefault")} labelFor={`${id}-default`}>
      <HTMLSelect id={`${id}-default`} disabled={!editable} fill value={draft.defaultUnitsCode ?? ""}
        options={[{ label: i18n.t("files.cadUnitsNoDefault"), value: "" }, ...unitOptions]}
        onChange={event => setDraft(current => ({ ...current, defaultUnitsCode: event.target.value ? Number(event.target.value) : null }))} />
    </FormGroup>
    <h3>{i18n.t("files.cadUnitsOverrides")}</h3>
    <p>{i18n.t("files.cadUnitsOverrideDescription")}</p>
    {draft.drawingOverrides.map((row, index) => <fieldset key={index} disabled={!editable}>
      <FormGroup label={i18n.t("files.cadUnitsSourceSha")} labelFor={`${id}-sha-${index}`}>
        <InputGroup id={`${id}-sha-${index}`} disabled={!editable} value={row.sourceSha256} maxLength={64}
          onChange={event => updateOverride(index, { sourceSha256: event.target.value })} />
      </FormGroup>
      <FormGroup label={i18n.t("files.cadUnitsOverrideUnit")} labelFor={`${id}-unit-${index}`}>
        <HTMLSelect id={`${id}-unit-${index}`} disabled={!editable} fill value={row.unitsCode} options={unitOptions}
          onChange={event => updateOverride(index, { unitsCode: Number(event.target.value) })} />
      </FormGroup>
      <FormGroup label={i18n.t("files.cadUnitsReason")} labelFor={`${id}-reason-${index}`}>
        <TextArea id={`${id}-reason-${index}`} disabled={!editable} fill value={row.reason} maxLength={2000}
          onChange={event => updateOverride(index, { reason: event.target.value })} />
      </FormGroup>
      <Button disabled={!editable} minimal icon="cross" onClick={() => setDraft(current => ({ ...current,
        drawingOverrides: current.drawingOverrides.filter((_, i) => i !== index) }))}>{i18n.t("files.cadUnitsRemoveOverride")}</Button>
    </fieldset>)}
    {canManage ? <Button disabled={!editable || draft.drawingOverrides.length >= 200} icon="add" minimal
      onClick={() => setDraft(current => ({ ...current, drawingOverrides: [...current.drawingOverrides,
        { sourceSha256: "", unitsCode: current.defaultUnitsCode ?? 4, reason: "" }] }))}>{i18n.t("files.cadUnitsAddOverride")}</Button> : null}
    <FormGroup label={i18n.t("files.cadUnitsReason")} labelFor={`${id}-reason`}>
      <TextArea id={`${id}-reason`} disabled={!editable} fill value={draft.reason} maxLength={2000}
        onChange={event => setDraft(current => ({ ...current, reason: event.target.value }))} />
    </FormGroup>
    </>}
    {drawingMode && !sourceValid ? <Callout intent="danger">{i18n.t("files.cadUnitsInvalidForm")}</Callout> : null}
    {error ? <Callout intent="danger">{error}</Callout> : null}
    {canManage ? <div className="project-management-actions">
      <Button intent="primary" disabled={!editable || (drawingMode && (!sourceValid || drawingDraft.unitsCode === null || !drawingDraft.reason.trim()))}
        loading={saving} onClick={() => void save()}>{i18n.t("files.cadUnitsConfirm")}</Button>
      <Button disabled={!editable || (drawingMode ? !sourceValid || !drawingHasOverride : !project.cadUnitPolicy)}
        onClick={() => void save(true)}>{i18n.t(drawingMode ? "files.cadUnitsClearDrawing" : "files.cadUnitsWithdraw")}</Button>
    </div> : null}
  </section>;
}
