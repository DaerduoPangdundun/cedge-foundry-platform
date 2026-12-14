import { Button, HTMLSelect, Spinner } from "@blueprintjs/core";
import { lazy, Suspense } from "react";
import { useI18n } from "../../../../i18n/context";
import type {
  FoundryCodeBranch,
  FoundryCodeBuildRecord,
  FoundryCodeCheck,
  FoundryCodePreview,
  Selection
} from "../../../../shared/types";

const CodeCheckResults = lazy(() => import("./CodeCheckResults"));
const CodeTaskRunner = lazy(() => import("./CodeTaskRunner"));

export type CodeChecksPageProps = {
  building: boolean;
  branches: FoundryCodeBranch[];
  builds: FoundryCodeBuildRecord[];
  checks: FoundryCodeCheck[];
  currentBranch: FoundryCodeBranch | undefined;
  failedChecks: number;
  warningChecks: number;
  preview: FoundryCodePreview | null;
  onBuild: () => void;
  onPreview: () => void;
  onRunChecks: () => void;
  onBranchChange: (branchName: string) => void;
  onSelect: (selection: Selection) => void;
};

export function CodeChecksPage({
  building,
  branches,
  builds,
  checks,
  currentBranch,
  failedChecks,
  warningChecks,
  preview,
  onBuild,
  onPreview,
  onBranchChange,
  onRunChecks,
  onSelect
}: CodeChecksPageProps) {
  const i18n = useI18n();
  return (
    <div className="code-tab-page">
      <div className="code-tab-page-heading">
        <div>
          <h2>{i18n.t("code.tab.checks")}</h2>
          <p>{failedChecks ? i18n.t("code.checks.failedSummary", { count: failedChecks }) : i18n.t("code.checks.noFailingChecks")} / {i18n.t("code.checks.warningSummary", { count: warningChecks })}</p>
        </div>
        <div className="code-checks-page-actions">
          <label>
            <span>{i18n.t("code.branch")}</span>
            <HTMLSelect value={currentBranch?.name ?? ""} options={branches.map(branch => branch.name)}
              onChange={event => onBranchChange(event.currentTarget.value)} />
          </label>
          <Button icon="tick-circle" loading={building} onClick={onRunChecks}>{i18n.t("code.checks.runChecks")}</Button>
        </div>
      </div>
      <Suspense fallback={<Spinner size={18} />}>
        <CodeTaskRunner building={building} builds={builds} currentBranch={currentBranch} preview={preview}
          onBuild={onBuild} onPreview={onPreview} onRunChecks={onRunChecks} onSelect={onSelect} />
      </Suspense>
      {checks.length ? (
        <Suspense fallback={<Spinner size={18} />}>
          <CodeCheckResults checks={checks} onSelect={onSelect} />
        </Suspense>
      ) : null}
    </div>
  );
}
