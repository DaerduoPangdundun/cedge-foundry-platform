import { Callout, HTMLTable, Icon, Tag } from "@blueprintjs/core";
import type { LogicFunctionDefinition, LogicFunctionRunRecord } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import { EmptyState, MiniStat } from "../../../components/common";
import { functionPerformanceSnapshot } from "./functionPerformanceModel";

export function FunctionPerformanceTab({
  definition,
  runs
}: {
  definition: LogicFunctionDefinition;
  runs: LogicFunctionRunRecord[];
}) {
  const i18n = useI18n();
  const snapshot = functionPerformanceSnapshot(definition, runs);
  return (
    <div className="detail-body ontology-function-performance">
      <div className="definition-grid">
        <MiniStat label={i18n.t("ontology.functionPerformanceFixedOverhead")} value={`${i18n.number(snapshot.fixedOverheadComputeSeconds)} cs`} />
        <MiniStat label={i18n.t("ontology.functionPerformanceMeasuredExecution")} value={`${i18n.number(snapshot.measuredExecutionSeconds)} s`} />
        <MiniStat label={i18n.t("ontology.functionPerformanceExternalCalls")} value={i18n.number(snapshot.externalCalls)} />
        <MiniStat label={i18n.t("ontology.functionPerformanceMemory")} value={definition.runtimeConfiguration?.memoryMb ? `${i18n.number(definition.runtimeConfiguration.memoryMb)} MiB` : "-"} />
      </div>

      <section className="object-resource-card">
        <header>
          <h4>{i18n.t("ontology.functionPerformanceWaterfall")}</h4>
          {snapshot.run ? <Tag minimal>{snapshot.run.runId}</Tag> : null}
        </header>
        {snapshot.operations.length ? (
          <div className="ontology-function-performance__waterfall">
            {snapshot.operations.map((operation) => (
              <div className="ontology-function-performance__row" key={operation.id}>
                <span><strong>{operation.label}</strong><small>{i18n.number(operation.durationMs)} ms</small></span>
                <div>
                  <i
                    className={operation.status === "error" ? "is-error" : ""}
                    style={{ left: `${operation.offsetPercent}%`, width: `${operation.widthPercent}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title={i18n.t("ontology.functionPerformanceWaterfall")} description={i18n.t("ontology.functionPerformanceNoRuns")} />
        )}
      </section>

      <section className="object-resource-card">
        <header><h4>{i18n.t("ontology.functionPerformanceGuidance")}</h4></header>
        <div className="ontology-function-performance__guidance">
          {snapshot.guidance.map((item) => (
            <Callout
              icon={item.severity === "success" ? "tick-circle" : item.severity === "warning" ? "warning-sign" : "info-sign"}
              intent={item.severity === "success" ? "success" : item.severity === "warning" ? "warning" : "primary"}
              key={item.id}
              title={item.title}
            >
              {item.detail}
            </Callout>
          ))}
        </div>
      </section>

      <section className="object-resource-card">
        <header><h4>{i18n.t("ontology.functionPerformanceInputEfficiency")}</h4></header>
        <HTMLTable compact striped className="data-table detail-table">
          <thead><tr><th>{i18n.t("ontology.functionInputLabel")}</th><th>{i18n.t("ontology.functionTypeLabel")}</th><th>{i18n.t("ontology.functionPerformanceEfficiency")}</th></tr></thead>
          <tbody>
            {definition.inputs.map((input) => (
              <tr key={input.id}>
                <td>{input.id}</td>
                <td><code>{input.type}{input.elementType ? `<${input.elementType}>` : ""}</code></td>
                <td>
                  <Tag
                    icon={input.type === "object_set" ? "tick" : input.type === "object" ? "warning-sign" : "info-sign"}
                    intent={input.type === "object_set" ? "success" : input.type === "object" ? "warning" : "none"}
                    minimal
                  >
                    {input.type === "object_set" ? i18n.t("ontology.functionPerformanceBest") : input.type === "object" ? i18n.t("ontology.functionPerformanceLeast") : i18n.t("ontology.functionPerformanceGood")}
                  </Tag>
                </td>
              </tr>
            ))}
          </tbody>
        </HTMLTable>
        <p className="ontology-function-performance__cost-note"><Icon icon="info-sign" /> {i18n.t("ontology.functionPerformanceCostNote")}</p>
      </section>
    </div>
  );
}
