import { useI18n } from "../../../../i18n/context";
import type { LogicEvalRunRecord, LogicEvalSuiteDefinition, LogicFunctionRunRecord } from "../../../../shared/types";
import { LogicEvalSuitePanel } from "../../eval/LogicEvalPanel";

export function LogicEvalToolPanel({
  evalRuns,
  evalSuites,
  loading,
  runs,
  selectedRunId,
  runningEvalSuiteId,
  onRunEvalSuite,
  onSelectEvalRun,
  onSelectRunById
}: {
  evalRuns: LogicEvalRunRecord[];
  evalSuites: LogicEvalSuiteDefinition[];
  loading: boolean;
  runs: LogicFunctionRunRecord[];
  selectedRunId: string | null;
  runningEvalSuiteId: string | null;
  onRunEvalSuite: (suite: LogicEvalSuiteDefinition) => Promise<LogicEvalRunRecord | null>;
  onSelectEvalRun: (evalRun: LogicEvalRunRecord) => void;
  onSelectRunById: (runId: string) => Promise<LogicFunctionRunRecord | null>;
}) {
  const i18n = useI18n();
  return (
    <>
      <header className="logic-builder-panel-heading">
        <div>
          <h2>{i18n.t("logic.railEvals")}</h2>
          <p>{i18n.t("logic.evalSuites")}</p>
        </div>
      </header>
      <LogicEvalSuitePanel
        evalRuns={evalRuns}
        evalSuites={evalSuites}
        loading={loading}
        runs={runs}
        selectedRunId={selectedRunId}
        runningEvalSuiteId={runningEvalSuiteId}
        onRunEvalSuite={onRunEvalSuite}
        onSelectEvalRun={onSelectEvalRun}
        onSelectRunById={onSelectRunById}
      />
    </>
  );
}
