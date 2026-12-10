import { Button, Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type {
  FoundryCodeBranch,
  FoundryCodeBuildRecord,
  FoundryCodeCheck,
  FoundryCodePreview,
  Selection
} from "../../../../shared/types";
import { checkIntent } from "../../domain/codeUtils";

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
  const [selectedCheckId, setSelectedCheckId] = useState<string | null>(checks[0]?.checkId ?? null);
  const selectedCheck = checks.find((check) => check.checkId === selectedCheckId) ?? checks[0];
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
            <select value={currentBranch?.name ?? ""} onChange={(event) => onBranchChange(event.currentTarget.value)}>
              {branches.map((branch) => <option key={branch.name} value={branch.name}>{branch.name}</option>)}
            </select>
          </label>
          <Button icon="tick-circle" loading={building} onClick={onRunChecks}>{i18n.t("code.checks.runChecks")}</Button>
        </div>
      </div>
      <section className="code-task-runner-page" aria-label={i18n.t("code.status.taskRunner")}>
        <div className="code-task-runner-page-heading">
          <div>
            <h3>{i18n.t("code.status.taskRunner")}</h3>
            <p>{i18n.t("code.checksRunner.branchContext", { branch: currentBranch?.name ?? "-" })}</p>
          </div>
          <div className="code-task-runner-page-actions">
            <Button disabled={building} icon="build" loading={building} onClick={onBuild}>{i18n.t("code.build")}</Button>
            <Button disabled={building} icon="tick-circle" loading={building} onClick={onRunChecks}>{i18n.t("code.test")}</Button>
            <Button disabled={building} icon="play" loading={building} onClick={onPreview}>{i18n.t("code.preview")}</Button>
          </div>
        </div>
        <div className="code-task-runner-history" role="table" aria-label={i18n.t("code.builds")}>
          <div role="row">
            <strong role="columnheader">{i18n.t("code.checksRunner.executionBuild", { build: "" }).replace(": ", "")}</strong>
            <strong role="columnheader">{i18n.t("code.branch")}</strong>
            <strong role="columnheader">{i18n.t("code.checksRunner.status")}</strong>
            <strong role="columnheader">{i18n.t("code.more.history")}</strong>
          </div>
          {builds.slice(0, 10).map((build) => (
            <Button
              alignText="left"
              className="code-task-runner-history-row"
              fill
              key={build.buildId}
              minimal
              onClick={() => onSelect({ type: "foundryCodeBuild", id: build.buildId, payload: build })}
              role="row"
            >
              <code role="cell">{build.buildId.slice(0, 12)}</code>
              <span role="cell">{build.branch}</span>
              <Tag minimal intent={build.status === "succeeded" ? "success" : build.status === "failed" ? "danger" : "primary"} role="cell">
                {i18n.status(build.status)}
              </Tag>
              <time dateTime={build.requestedAt} role="cell">{i18n.dateTime(build.requestedAt)}</time>
            </Button>
          ))}
          {!builds.length ? <p>{i18n.t("code.noBuilds")}</p> : null}
        </div>
        {preview ? (
          <small>{i18n.t("code.checksRunner.executionBuild", { build: preview.buildId.slice(0, 12) })} · {i18n.t("code.checksRunner.executionDuration", { duration: preview.durationMs })}</small>
        ) : null}
      </section>
      <div className="code-check-grid">
        {checks.map((check) => (
          <button
            className="code-check-card"
            key={check.checkId}
            onClick={() => {
              setSelectedCheckId(check.checkId);
              onSelect({ type: "foundryCodeCheck", id: check.checkId, payload: check });
            }}
            type="button"
          >
            <span>
              <Icon icon={check.status === "passing" ? "tick-circle" : check.status === "warning" ? "warning-sign" : "error"} />
              <strong>{check.name}</strong>
            </span>
            <Tag minimal intent={checkIntent(check.status)}>{check.status}</Tag>
            <p>{check.description}</p>
            {check.diagnostics.slice(0, 2).map((diagnostic, index) => (
              <small key={`${diagnostic.path}-${diagnostic.line}-${index}`}>
                {diagnostic.path ? `${diagnostic.path}${diagnostic.line ? `:${diagnostic.line}` : ""}: ` : ""}{diagnostic.message}
              </small>
            ))}
          </button>
        ))}
      </div>
      {selectedCheck ? (
        <section className="code-check-detail" aria-live="polite">
          <div>
            <span>
              <Icon icon={selectedCheck.status === "passing" ? "tick-circle" : selectedCheck.status === "warning" ? "warning-sign" : "error"} />
              <h3>{selectedCheck.name}</h3>
            </span>
            <Tag minimal intent={checkIntent(selectedCheck.status)}>{selectedCheck.status}</Tag>
          </div>
          <p>{selectedCheck.description}</p>
          {selectedCheck.diagnostics.length ? (
            <ul>
              {selectedCheck.diagnostics.map((diagnostic, index) => (
                <li key={`${diagnostic.path}-${diagnostic.line}-${index}`}>
                  <Tag minimal intent={diagnostic.severity === "error" ? "danger" : diagnostic.severity === "warning" ? "warning" : "none"}>
                    {diagnostic.severity}
                  </Tag>
                  <code>{diagnostic.path ? `${diagnostic.path}${diagnostic.line ? `:${diagnostic.line}` : ""}` : i18n.t("code.checksRunner.details")}</code>
                  <span>{diagnostic.message}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
