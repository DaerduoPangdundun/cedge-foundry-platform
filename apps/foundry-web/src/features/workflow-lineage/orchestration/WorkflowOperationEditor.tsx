import { useEffect, useState } from "react";
import type { WorkflowNativeOperationCatalog, WorkflowDraftDefinition } from "#shared/workflow-orchestration";
import type { I18nApi } from "../../../i18n";
import { workflowEditorLabel } from "./WorkflowEditorLabels";
import { workflowAvailableOutputSteps, workflowObject, workflowRef, workflowText } from "./WorkflowEditorModel";
import { workflowOperationBindingMatches, workflowOperationFilePatch, workflowOperationModePatch, type WorkflowPdfMode } from "./WorkflowOperationModel";
import { loadWorkflowNativeCatalog, loadWorkflowNativeSources } from "./workflowNativeClient";
import { WorkflowValueEditor } from "./WorkflowValueEditor";

export function WorkflowOperationEditor({ draft, index, i18n, disabled, onPatch }: {
  draft: WorkflowDraftDefinition; index: number; i18n: I18nApi; disabled: boolean; onPatch: (patch: Record<string, unknown>) => void;
}) {
  const t = (key: string) => workflowEditorLabel(i18n, key);
  const node = workflowObject(draft.nodes[index]), target = workflowObject(node.target), inputs = workflowObject(node.inputs);
  const resourceId = workflowText(target.resourceId), pins = workflowObject(node.requestPins);
  const [sources, setSources] = useState<Array<{ resourceId: string; name: string }>>([]);
  const [sourceState, setSourceState] = useState<"loading" | "ready" | "failed">("loading");
  const [catalog, setCatalog] = useState<WorkflowNativeOperationCatalog>({ items: [] });
  const [state, setState] = useState<"loading" | "ready" | "failed">("ready");
  const [branch, setBranch] = useState(workflowText(pins.branchName) || "main");
  const [requestedBranch, setRequestedBranch] = useState(branch), [reload, setReload] = useState(0);
  const [sourceReload, setSourceReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setSources([]); setSourceState("loading");
    loadWorkflowNativeSources(draft.projectId, controller.signal).then(items => {
      if (controller.signal.aborted) return;
      setSources(items.filter(item => item.projectId === draft.projectId && item.resourceType === "upload-files" && item.status === "active")); setSourceState("ready");
    }).catch(() => { if (!controller.signal.aborted) setSourceState("failed"); });
    return () => controller.abort();
  }, [draft.projectId, sourceReload]);
  useEffect(() => {
    const controller = new AbortController(); setCatalog({ items: [] });
    if (!resourceId) { setState("ready"); return () => controller.abort(); }
    setState("loading");
    loadWorkflowNativeCatalog(draft.projectId, resourceId, requestedBranch, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setCatalog({ items: result.items.filter(item => item.target.resourceId === resourceId && item.target.resourceType === "upload-files") }); setState("ready");
    }).catch(() => { if (!controller.signal.aborted) setState("failed"); });
    return () => controller.abort();
  }, [draft.projectId, resourceId, requestedBranch, reload]);
  const item = catalog.items.find(item => item.operation.apiName === workflowObject(node.operation).apiName) ?? catalog.items[0];
  const fileId = workflowText(workflowObject(inputs.fileId).value);
  const bound = Boolean(item && workflowOperationBindingMatches(item, node));
  const action = workflowObject(inputs.action).value;
  const mode: WorkflowPdfMode = action === "region" || action === "index" ? action : "page";
  const steps = workflowAvailableOutputSteps(draft, workflowText(node.id));
  const setInput = (name: string, value: unknown) => onPatch({ inputs: { ...inputs, [name]: value } });
  return <section className="workflow-editor-native-operation" aria-label={t("operation")}>
    <label data-workflow-field="target">{t("operationSource")}<select disabled={disabled || sourceState === "loading"} value={resourceId} onChange={event => {
      const { fileId: _file, sourceSha256: _sha, ...kept } = inputs;
      onPatch({ target: { kind: "project_resource", resourceId: event.target.value, resourceType: "upload-files" }, operation: {}, requestPins: {}, inputs: kept });
    }}><option value="">{t("operationChooseSource")}</option>
      {resourceId && !sources.some(source => source.resourceId === resourceId) ? <option value={resourceId}>{t("unavailable")} · {resourceId}</option> : null}
      {sources.map(source => <option value={source.resourceId} key={source.resourceId}>{source.name}</option>)}
    </select></label>
    {sourceState === "failed" ? <p role="alert">{t("operationUnavailable")} <button type="button" onClick={() => setSourceReload(value => value + 1)}>{t("operationReload")}</button></p> : null}
    {resourceId ? <>
      <label>{t("operationBranch")}<input maxLength={128} value={branch} disabled={disabled} onChange={event => setBranch(event.target.value)} /></label>
      <button type="button" disabled={disabled || state === "loading" || !branch.trim()} onClick={() => { setRequestedBranch(branch.trim()); setReload(value => value + 1); }}>{t("operationReload")}</button>
      {state === "loading" ? <p role="status">{t("operationLoading")}</p> : state === "failed" ? <p role="alert">{t("operationUnavailable")}</p> : !item?.files.length ? <p>{t("operationEmpty")}</p> : <>
        <label data-workflow-field="operation">{t("operationFile")}<select value={bound && item.files.some(file => file.fileId === fileId) ? fileId : ""} disabled={disabled} onChange={event => { const patch = workflowOperationFilePatch(item, event.target.value, node); if (patch) onPatch(patch); }}>
          <option value="">{t("operationChooseFile")}</option>{item.files.map(file => <option key={file.fileId} value={file.fileId}>{file.name}</option>)}
        </select></label>
        {!bound && workflowObject(node.operation).apiName ? <p role="alert">{t("operationChanged")}</p> : null}
      </>}
    </> : null}
    <label>{t("operationMode")}<select value={mode} disabled={disabled} onChange={event => onPatch(workflowOperationModePatch(event.target.value as WorkflowPdfMode, inputs))}>
      {(["page", "region", "index"] as const).map(mode => <option value={mode} key={mode}>{t(`operationMode.${mode}`)}</option>)}
    </select></label>
    <div data-workflow-field="inputs"><WorkflowValueEditor value={workflowRef(inputs.pageNumber ?? { source: "literal", value: 1 })} onChange={value => setInput("pageNumber", value)} steps={steps} i18n={i18n} label={t("operationPage")} numericRequired />
      {mode === "region" ? <WorkflowValueEditor value={workflowRef(inputs.region ?? { source: "input", path: ["region"] })} onChange={value => setInput("region", value)} steps={steps} i18n={i18n} label={t("operationRegion")} /> : null}
    </div>
    <small>{t(mode === "index" ? "operationIndexOutput" : "operationImageOutput")}</small>
    <p>{t("operationPinnedHint")}</p>
  </section>;
}
