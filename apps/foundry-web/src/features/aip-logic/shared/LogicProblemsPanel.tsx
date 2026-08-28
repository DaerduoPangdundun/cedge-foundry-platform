import { Icon, Intent } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { LogicRunProblem } from "../../../shared/types";
import { logicProblemDetail, logicProblemIcon } from "./logic-format";

export function LogicProblemsPanel({
  compact = false,
  problems
}: {
  compact?: boolean;
  problems: LogicRunProblem[];
}) {
  const i18n = useI18n();
  return (
    <div className={`logic-problems-panel${compact ? " is-compact" : ""}`}>
      {problems.length ? problems.map((problem) => (
        <article className={`logic-problem-row is-${problem.severity}`} key={problem.id}>
          <Icon icon={logicProblemIcon(problem.severity) as never} />
          <div>
            <strong>{problem.message}</strong>
            <small>{logicProblemDetail(problem)}</small>
          </div>
        </article>
      )) : (
        <div className="logic-problems-empty">
          <Icon icon="tick-circle" intent={Intent.SUCCESS} />
          <div>
            <strong>{i18n.t("logic.noProblems")}</strong>
            <small>{i18n.t("logic.noProblemsDescription")}</small>
          </div>
        </div>
      )}
    </div>
  );
}
