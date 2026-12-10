import { Button, HTMLSelect, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useState } from "react";
import type { ModelStudioTrainingJobRecord, ModelStudioWorkspaceResponse } from "#shared";
import { useI18n } from "../../i18n/context";
import type { TrainingConfiguration } from "./TrainingConfigurationDialog";
import type { Selection } from "../../shared/types";

export function TrainingHome({ workspace, jobs, selectedId, onSelect, onConfigure, onRefresh, onModels, onRuntime, configuration, onStart }: {
  configuration?: TrainingConfiguration; onStart: () => void;
  workspace: ModelStudioWorkspaceResponse | null; jobs: ModelStudioTrainingJobRecord[]; selectedId: string | null;
  onSelect: (selection: Selection) => void; onConfigure: () => void; onRefresh: () => void; onModels: () => void; onRuntime: () => void;
}) {
  const i18n = useI18n(); const { t } = i18n;
  const [query, setQuery] = useState(""); const [status, setStatus] = useState("");
  const [detailTab, setDetailTab] = useState<"inputs" | "metrics" | "diagnostics">("inputs");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const visible = jobs.filter(job => (!status || job.status === status) && `${job.name} ${job.inputDataset.name}`.toLowerCase().includes(query.toLowerCase()));
  const selected = jobs.find(job => job.jobId === selectedId);
  const output = selected?.outputModelId ? workspace?.models.find(model => model.modelId === selected.outputModelId) : undefined;
  return <div className="training-home">
    <section className="training-output"><Icon icon="cube" size={24} /><div><strong>{configuration?.name ?? t("modelStudio.training.output")}</strong><span>{workspace?.models.length ? workspace.models.map(model => model.name).join(" · ") : t("modelStudio.training.noOutput")}</span></div><Tag minimal>{configuration ? t("modelStudio.training.draft") : workspace?.models.length ?? 0}</Tag><Button minimal disabled={!workspace?.models.length} rightIcon="arrow-right" onClick={onModels}>{t("modelStudio.tab.models")}</Button></section>
    <div className="training-workspace">
      <section className="training-runs"><header><h2>{t("modelStudio.training.runs")} <Tag minimal>{jobs.length}</Tag></h2><div>{jobs.length > 0 && <Button minimal icon="search" aria-label={t("modelStudio.training.search")} onClick={() => setFiltersOpen(!filtersOpen)} />}<Button intent={!configuration ? "primary" : "none"} icon="edit" onClick={onConfigure}>{t("modelStudio.training.configure")}</Button><Button minimal icon="refresh" aria-label={t("modelStudio.training.refresh")} onClick={onRefresh} /><Button intent="primary" icon="play" disabled={!configuration || !workspace?.runtime.trainingExecutionSupported} title={!configuration ? t("modelStudio.training.configureFirst") : !workspace?.runtime.trainingExecutionSupported ? t("modelStudio.training.runtimeBlocked") : undefined} onClick={onStart}>{t("modelStudio.training.start")}</Button></div></header>
        {filtersOpen && <div className="training-filters"><InputGroup leftIcon="search" aria-label={t("modelStudio.training.search")} placeholder={t("modelStudio.training.search")} value={query} onChange={event => setQuery(event.target.value)} /><HTMLSelect aria-label={t("modelStudio.table.status")} value={status} onChange={event => setStatus(event.target.value)}><option value="">{t("modelStudio.training.allRuns")}</option>{["queued", "running", "succeeded", "failed", "canceled"].map(value => <option key={value} value={value}>{i18n.status(value)}</option>)}</HTMLSelect></div>}
        <div className="training-table-wrap"><table className="training-table"><thead><tr><th>{t("modelStudio.table.name")}</th><th>{t("modelStudio.table.status")}</th><th>{t("modelStudio.training.trainer")}</th><th>{t("modelStudio.table.updated")}</th></tr></thead><tbody>{visible.map(job => <tr key={job.jobId} className={job.jobId === selectedId ? "selected" : ""}><td><button type="button" aria-pressed={job.jobId === selectedId} onClick={() => onSelect({ type: "modelTrainingJob", id: job.jobId, payload: job })}>{job.name}</button><small>{job.inputDataset.name}</small></td><td><Tag minimal intent={job.status === "failed" ? "danger" : job.status === "succeeded" ? "success" : "none"}>{i18n.status(job.status)}</Tag></td><td>{job.taskType} / {job.framework}</td><td>{i18n.dateTime(job.updatedAt)}</td></tr>)}</tbody></table></div>
        {!visible.length && <div className="training-empty"><Icon icon="learning" size={30} /><h3>{jobs.length ? t("modelStudio.empty.trainingJobsTitle") : t("modelStudio.training.emptyTitle")}</h3><p>{t("modelStudio.training.emptyDetail")}</p>{!jobs.length && <ol className="training-onboarding"><li><span>1</span>{t("modelStudio.training.trainer")}</li><li><span>2</span>{t("modelStudio.training.inputs")}</li><li><span>3</span>{t("modelStudio.training.review")}</li></ol>}</div>}
      </section>
      <aside className="training-inspector" aria-label={t("modelStudio.training.selectRun")}>
        {!selected ? <div className="training-inspector__setup">
          <header><Icon icon="cog" /><strong>{t("modelStudio.training.configure")}</strong></header>
          <p>{t("modelStudio.training.emptyDetail")}</p>
          <h3>{t("modelStudio.training.draft")}</h3>
          {configuration ? <><dl className="training-facts"><dt>{t("modelStudio.training.name")}</dt><dd>{configuration.name}</dd><dt>{t("modelStudio.training.trainer")}</dt><dd>{configuration.taskType} · {configuration.framework}</dd><dt>{t("modelStudio.training.trainingData")}</dt><dd>{configuration.inputDataset.name}</dd><dt>{t("modelStudio.training.evaluationData")}</dt><dd>{configuration.evaluationDataset?.name}</dd><dt>{t("modelStudio.training.target")}</dt><dd>{configuration.targetColumn}</dd><dt>{t("modelStudio.training.features")}</dt><dd>{configuration.featureColumns?.join(", ")}</dd></dl><p>{t("modelStudio.training.draftHint")}</p><Button icon="edit" onClick={onConfigure}>{t("modelStudio.training.configure")}</Button></> : <p>{t("modelStudio.training.configureFirst")}</p>}
          <h3>{t("modelStudio.training.resources")}</h3>
          <div className="training-readiness"><Icon icon={workspace?.runtime.trainingExecutionSupported ? "tick-circle" : "warning-sign"} intent={workspace?.runtime.trainingExecutionSupported ? "success" : "warning"} /><span>{workspace?.runtime.trainingExecutionSupported ? t("modelStudio.runtime.trainingReady") : t("modelStudio.training.runtimeBlocked")}</span></div>
          <Button minimal rightIcon="arrow-right" onClick={onRuntime}>{t("modelStudio.tab.runtime")}</Button>
          <h3>{t("modelStudio.training.parameters")}</h3><p>{t("modelStudio.training.parameterHint")}</p>
        </div> : <>
          <header><Icon icon="learning" /><strong>{selected.name}</strong></header><p>{i18n.dateTime(selected.createdAt)}</p>
          {output && <Button fill icon="cube" onClick={() => { onSelect({ type: "model", id: output.modelId, payload: output }); onModels(); }}>{t("modelStudio.training.viewModel")}</Button>}
          <nav className="training-inspector-tabs" aria-label={t("modelStudio.training.selectRun")}>{(["inputs", "metrics", "diagnostics"] as const).map(tab => <button type="button" key={tab} aria-current={detailTab === tab ? "page" : undefined} onClick={() => setDetailTab(tab)}>{t(`modelStudio.training.${tab}`)}</button>)}</nav>
          {detailTab === "inputs" && <><h3>{t("modelStudio.training.inputs")}</h3><dl className="training-facts"><dt>{t("modelStudio.training.trainingData")}</dt><dd>{selected.inputDataset.name}</dd><dt>{t("modelStudio.training.evaluationData")}</dt><dd>{selected.evaluationDataset?.name ?? "—"}</dd><dt>{t("modelStudio.training.target")}</dt><dd>{selected.targetColumn}</dd><dt>{t("modelStudio.training.features")}</dt><dd>{selected.featureColumns.join(", ")}</dd></dl>
          </>}
          {detailTab === "metrics" && <><h3>{t("modelStudio.training.metrics")}</h3>{selected.metrics.length ? <dl className="training-facts">{selected.metrics.map(metric => <div key={metric.id}><dt>{metric.label}</dt><dd>{i18n.number(metric.value)} {metric.unit}</dd></div>)}</dl> : <p>{t("modelStudio.training.noMetrics")}</p>}
          </>}
          {detailTab === "diagnostics" && <><h3>{t("modelStudio.training.diagnostics")}</h3><ul>{selected.diagnostics.map((message, index) => <li key={index}>{message}</li>)}</ul></>}
        </>}
      </aside>
    </div>
  </div>;
}
