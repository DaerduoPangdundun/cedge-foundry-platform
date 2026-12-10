import "../../styles/vendor/blueprint-deferred-forms.scss";
import { Button, Callout, Checkbox, Dialog, FormGroup, HTMLSelect, InputGroup, Spinner } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { ModelStudioDatasetReference, PlatformProjectResourceRecord } from "#shared";
import { useI18n } from "../../i18n/context";
import { loadTrainingDatasets, trainingDatasetReference } from "./clients/modelStudioDatasetClient";
import type { createModelStudioTrainingJob } from "./clients/modelStudioClient";

export type TrainingConfiguration = Omit<Parameters<typeof createModelStudioTrainingJob>[0], "projectBinding" | "projectContext">;

export function TrainingConfigurationDialog({ projectId, ready, saving, onClose, onSubmit, initial, reviewOnly = false, onSaveDraft }: {
  initial?: TrainingConfiguration; reviewOnly?: boolean; onSaveDraft?: (configuration: TrainingConfiguration) => void;
  projectId: string; ready: boolean; saving: boolean; onClose: () => void;
  onSubmit: (configuration: TrainingConfiguration) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const [step, setStep] = useState(reviewOnly && initial ? 2 : 0);
  const [task, setTask] = useState<"regression" | "classification">(initial?.taskType === "classification" ? "classification" : "regression");
  const [name, setName] = useState(initial?.name ?? "");
  const [resources, setResources] = useState<PlatformProjectResourceRecord[]>([]);
  const [inputId, setInputId] = useState(initial?.inputDataset.resourceId ?? "");
  const [evaluationId, setEvaluationId] = useState(initial?.evaluationDataset?.resourceId ?? "");
  const [input, setInput] = useState<ModelStudioDatasetReference | null>(null);
  const [evaluation, setEvaluation] = useState<ModelStudioDatasetReference | null>(null);
  const [target, setTarget] = useState("");
  const [features, setFeatures] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [error, setError] = useState(false);
  const [submitError, setSubmitError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(false);
    loadTrainingDatasets(projectId).then(items => { if (active) setResources(items); })
      .catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [projectId, retry]);
  useEffect(() => {
    let active = true;
    setInput(null); setEvaluation(null); setTarget(""); setFeatures([]);
    const training = resources.find(item => item.resourceId === inputId);
    const testing = resources.find(item => item.resourceId === evaluationId);
    if (!training || !testing) { setSchemaLoading(false); return; }
    setSchemaLoading(true); setError(false);
    Promise.all([trainingDatasetReference(training), trainingDatasetReference(testing)])
      .then(([a, b]) => { if (active) {
          setInput(a); setEvaluation(b);
          if (initial?.inputDataset.resourceId === inputId && initial.evaluationDataset?.resourceId === evaluationId) {
            const target = initial.targetColumn ?? "";
            setTarget(a.schema.some(field => field.id === target) && b.schema.some(field => field.id === target) ? target : "");
            setFeatures((initial.featureColumns ?? []).filter(id => id !== target && a.schema.some(field => field.id === id) && b.schema.some(field => field.id === id)));
          }
        } })
      .catch(() => { if (active) setError(true); }).finally(() => { if (active) setSchemaLoading(false); });
    return () => { active = false; };
  }, [inputId, evaluationId, resources, retry, initial]);
  const validInputs = Boolean(input && evaluation && inputId !== evaluationId && target && features.length &&
    [target, ...features].every(id => evaluation.schema.some(field => field.id === id)));
  const steps = [t("modelStudio.training.trainer"), t("modelStudio.training.inputs"), t("modelStudio.training.review")];
  return <Dialog isOpen title={t("modelStudio.training.configure")} onClose={saving ? undefined : onClose}
    canEscapeKeyClose={!saving} canOutsideClickClose={false} className="training-dialog">
    <div className="training-wizard">
      <nav aria-label={t("modelStudio.training.configure")}>
        {steps.map((label, index) => <div key={label} aria-current={step === index ? "step" : undefined} className={step === index ? "active" : ""}><span>{index + 1}</span>{label}</div>)}
      </nav>
      <div className="training-wizard__content">
        {step === 0 && <>
          <h2>{steps[0]}</h2>
          <FormGroup label={t("modelStudio.training.name")} labelFor="training-name"><InputGroup id="training-name" autoFocus value={name} onChange={event => setName(event.target.value)} /></FormGroup>
          {(["regression", "classification"] as const).map(value => <button type="button" key={value} className={`training-trainer ${task === value ? "selected" : ""}`} aria-pressed={task === value} onClick={() => setTask(value)}>
            <strong>{t(`modelStudio.training.${value}`)}</strong><span>{t(value === "regression" ? "modelStudio.training.regressionHint" : "modelStudio.training.classificationHint")}</span>
          </button>)}
          <div className="training-trainer training-trainer--disabled"><strong>{t("modelStudio.training.forecasting")}</strong><span>{t("modelStudio.training.unavailable")}</span></div>
        </>}
        {step === 1 && <>
          <h2>{steps[1]}</h2><p>{t("modelStudio.training.independent")}</p>
          {loading ? <Spinner size={22} /> : !resources.length ? <Callout>{t("modelStudio.training.datasetEmpty")}</Callout> : <>
            <FormGroup label={t("modelStudio.training.trainingData")} labelFor="training-dataset"><HTMLSelect id="training-dataset" fill value={inputId} onChange={event => setInputId(event.target.value)}><option value="">{t("modelStudio.training.select")}</option>{resources.map(item => <option key={item.resourceId} value={item.resourceId} disabled={item.resourceId === evaluationId}>{item.name}</option>)}</HTMLSelect></FormGroup>
            <FormGroup label={t("modelStudio.training.evaluationData")} labelFor="evaluation-dataset"><HTMLSelect id="evaluation-dataset" fill value={evaluationId} onChange={event => setEvaluationId(event.target.value)}><option value="">{t("modelStudio.training.select")}</option>{resources.map(item => <option key={item.resourceId} value={item.resourceId} disabled={item.resourceId === inputId}>{item.name}</option>)}</HTMLSelect></FormGroup>
            {schemaLoading && <p role="status">{t("modelStudio.training.schemaLoading")}</p>}
            {input && evaluation && <>
              <FormGroup label={t("modelStudio.training.target")} labelFor="training-target"><HTMLSelect id="training-target" fill value={target} onChange={event => { setTarget(event.target.value); setFeatures(input.schema.filter(field => field.id !== event.target.value && evaluation.schema.some(other => other.id === field.id)).map(field => field.id)); }}><option value="">—</option>{input.schema.filter(field => evaluation.schema.some(other => other.id === field.id)).map(field => <option key={field.id} value={field.id}>{field.label}</option>)}</HTMLSelect></FormGroup>
              <FormGroup label={t("modelStudio.training.features")}><div className="training-features">{input.schema.filter(field => field.id !== target && evaluation.schema.some(other => other.id === field.id)).map(field => <Checkbox key={field.id} label={field.label} checked={features.includes(field.id)} onChange={event => setFeatures(event.target.checked ? [...features, field.id] : features.filter(id => id !== field.id))} />)}</div></FormGroup>
            </>}
          </>}
        </>}
        {step === 2 && <>
          {(loading || schemaLoading) && <p role="status">{t("modelStudio.training.schemaLoading")}</p>}
          {!loading && !schemaLoading && !validInputs && <Callout intent="warning">{t("modelStudio.training.configureFirst")} <Button minimal onClick={() => setStep(1)}>{t("modelStudio.training.inputs")}</Button></Callout>}
          <h2>{name}</h2><dl className="training-facts">
            <dt>{t("modelStudio.training.trainer")}</dt><dd>{t(`modelStudio.training.${task}`)} · sklearn</dd>
            <dt>{t("modelStudio.training.trainingData")}</dt><dd>{input?.name}</dd>
            <dt>{t("modelStudio.training.evaluationData")}</dt><dd>{evaluation?.name}</dd>
            <dt>{t("modelStudio.training.target")}</dt><dd>{target}</dd>
            <dt>{t("modelStudio.training.features")}</dt><dd>{features.join(", ")}</dd>
          </dl>
          <h3>{t("modelStudio.training.parameters")}</h3><p>{t("modelStudio.training.parameterHint")}</p>
          <h3>{t("modelStudio.training.resources")}</h3><p>{t("modelStudio.training.resourceHint")}</p>
          <p>{t("modelStudio.training.notSaved")}</p>
          {!ready && <Callout intent="warning">{t("modelStudio.training.runtimeBlocked")}</Callout>}
        </>}
        {error && <Callout intent="danger">{t("modelStudio.training.loadError")} <Button minimal icon="refresh" aria-label={t("modelStudio.training.refresh")} onClick={() => setRetry(value => value + 1)} /></Callout>}
        {submitError && <Callout intent="danger">{t("modelStudio.error.createTrainingFailed")}</Callout>}
      </div>
    </div>
    <footer className="training-dialog__footer"><Button disabled={saving} onClick={onClose}>{t("modelStudio.training.cancel")}</Button><div>
      {step === 2 && onSaveDraft && <Button disabled={saving || !validInputs} onClick={() => { if (input && evaluation) { onSaveDraft({ name: name.trim(), taskType: task, framework: "sklearn", inputDataset: input, evaluationDataset: evaluation, targetColumn: target, featureColumns: features }); onClose(); } }}>{t("modelStudio.training.saveDraft")}</Button>}
      {step > 0 && <Button disabled={saving} onClick={() => setStep(step - 1)}>{t("modelStudio.training.back")}</Button>}
      {step < 2 ? <Button intent="primary" disabled={step === 0 ? !name.trim() : !validInputs || schemaLoading} onClick={() => setStep(step + 1)}>{t("modelStudio.training.next")}</Button> :
        <Button intent="primary" loading={saving} disabled={!ready || !validInputs} onClick={async () => { setSubmitError(false); if (input && evaluation) { const ok = await onSubmit({ name: name.trim(), taskType: task, framework: "sklearn", inputDataset: input, evaluationDataset: evaluation, targetColumn: target, featureColumns: features }); if (ok) onClose(); else setSubmitError(true); } }}>{t("modelStudio.training.start")}</Button>}
    </div></footer>
  </Dialog>;
}
