import { Button, Icon, Spinner, Tag } from "@blueprintjs/core";
import type { I18nApi, MessageKey } from "../../../../i18n";
import type {
  FoundryCodeBuildRecord,
  FoundryCodeCheck,
  FoundryCodePreview
} from "../../../../shared/types";
import { statusIntent } from "../../../../shared/utils";
import type { ChecksRunnerStatus, ChecksRunnerTab } from "../../domain/codeTypes";

type CodeChecksRunnerDockProps = {
  branchLabel: string;
  build: FoundryCodeBuildRecord | null;
  checks: FoundryCodeCheck[];
  preview: FoundryCodePreview | null;
  status: ChecksRunnerStatus;
  summary: string;
  tab: ChecksRunnerTab;
  i18n: I18nApi;
  onOpenDatasetPreview: () => void;
  onTabChange: (tab: ChecksRunnerTab) => void;
  onViewDetails: () => void;
};

export function CodeChecksRunnerDock({
  branchLabel,
  build,
  checks,
  preview,
  status,
  summary,
  tab,
  i18n,
  onOpenDatasetPreview,
  onTabChange,
  onViewDetails
}: CodeChecksRunnerDockProps) {
  return (
    <section aria-live="polite" className={`code-task-runner-dock code-checks-runner-dock ${status}`}>
      <header>
        <span>
          {status === "starting" ? <Spinner size={14} /> : <Icon icon={status === "failed" ? "error" : "tick-circle"} />}
          <strong>
            {status === "starting"
              ? i18n.t("code.checksRunner.starting")
              : status === "failed"
                ? i18n.t("code.checksRunner.failed")
                : i18n.t("code.checksRunner.buildFinished")}
          </strong>
        </span>
        <Button minimal small icon="document-open" onClick={onViewDetails}>
          {i18n.t("code.checksRunner.viewDetails")}
        </Button>
      </header>
      <div className="code-checks-runner-body">
        <aside className="code-checks-runner-sidebar" aria-label={i18n.t("code.checksRunner.title")}>
          <button className="active" type="button">
            <Icon icon={status === "failed" ? "error" : "tick-circle"} />
            <span>
              <strong>{i18n.t("code.checksRunner.title")}</strong>
              <small>{summary}</small>
            </span>
          </button>
          {(build?.diagnostics ?? []).slice(0, 4).map((diagnostic, index) => (
            <button key={`${diagnostic.path}-${diagnostic.line ?? index}`} type="button">
              <Icon icon={diagnostic.severity === "error" ? "error" : "warning-sign"} />
              <span>
                <strong>{diagnostic.path}</strong>
                <small>{diagnostic.message}</small>
              </span>
            </button>
          ))}
        </aside>
        <div className="code-checks-runner-main">
          <nav aria-label={i18n.t("code.checksRunner.tabsAria")}>
            {([
              ["preview", "code.checksRunner.preview"],
              ["details", "code.checksRunner.details"],
              ["output", "code.checksRunner.output"],
              ["foundryObject", "code.checksRunner.foundryObject"]
            ] as Array<[ChecksRunnerTab, MessageKey]>).map(([tabId, labelKey]) => (
              <button className={tab === tabId ? "active" : ""} key={tabId} onClick={() => onTabChange(tabId)} type="button">
                {i18n.t(labelKey)}
              </button>
            ))}
          </nav>
          {tab === "preview" ? (
            <div className="code-checks-runner-preview">
              {preview ? (
                <>
                  <div className="code-checks-runner-summary">
                    <span>{i18n.t("code.checksRunner.dataset", { dataset: preview.dataset })}</span>
                    <span>{i18n.t("code.checksRunner.rowCount", { count: preview.rows.length })}</span>
                    <Button
                      icon="panel-table"
                      onClick={onOpenDatasetPreview}
                      outlined
                      small
                    >
                      {i18n.t("code.checksRunner.openDatasetPreview")}
                    </Button>
                  </div>
                  <div className="code-checks-runner-table code-checks-runner-preview-table" role="table" aria-label={i18n.t("code.checksRunner.preview")}>
                    <div role="row" style={{ gridTemplateColumns: `repeat(${Math.max(1, preview.columns.length)}, minmax(110px, 1fr))` }}>
                      {preview.columns.map((column) => <strong key={column} role="columnheader">{column}</strong>)}
                    </div>
                    {preview.rows.map((row, rowIndex) => (
                      <div key={rowIndex} role="row" style={{ gridTemplateColumns: `repeat(${Math.max(1, preview.columns.length)}, minmax(110px, 1fr))` }}>
                        {preview.columns.map((column) => <span key={column} role="cell">{String(row[column] ?? "")}</span>)}
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <small>{i18n.t("code.checksRunner.noPreview")}</small>
              )}
            </div>
          ) : null}
          {tab === "details" ? (
            <div className="code-checks-runner-details">
              <div className="code-checks-runner-summary">
                <span>{i18n.t("code.checksRunner.branchContext", { branch: branchLabel })}</span>
                <span>{i18n.t("code.checksRunner.filesChecked", { count: build?.summary.filesChecked ?? 0 })}</span>
                <span>{i18n.t("code.checksRunner.transformsChecked", { count: build?.summary.transforms ?? 0 })}</span>
                <span>{summary}</span>
              </div>
              <div className="code-checks-runner-table" role="table" aria-label={i18n.t("code.checksRunner.title")}>
                <div role="row">
                  <strong role="columnheader">{i18n.t("code.checksRunner.name")}</strong>
                  <strong role="columnheader">{i18n.t("code.checksRunner.category")}</strong>
                  <strong role="columnheader">{i18n.t("code.checksRunner.status")}</strong>
                  <strong role="columnheader">{i18n.t("code.checksRunner.target")}</strong>
                </div>
                {(status === "starting" ? [] : checks).map((check) => (
                  <div key={check.checkId} role="row">
                    <span role="cell">{check.name}</span>
                    <span role="cell">{check.category}</span>
                    <Tag minimal intent={statusIntent(check.status)}>{i18n.status(check.status)}</Tag>
                    <span role="cell">{check.target}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          {tab === "output" ? (
            <pre>{(build?.logs?.length ? build.logs : [summary]).join("\n")}</pre>
          ) : null}
          {tab === "foundryObject" ? (
            <div className="code-checks-runner-table" role="table" aria-label={i18n.t("code.checksRunner.foundryObject")}>
              <div role="row">
                <strong role="columnheader">{i18n.t("code.checksRunner.name")}</strong>
                <strong role="columnheader">{i18n.t("code.checksRunner.path")}</strong>
                <strong role="columnheader">{i18n.t("code.checksRunner.outputs")}</strong>
              </div>
              {(build?.lineage.transforms ?? []).map((transform) => (
                <div key={transform.transformId} role="row">
                  <span role="cell">{transform.name}</span>
                  <span role="cell">{transform.path}</span>
                  <span role="cell">{transform.outputs.join(", ") || "-"}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
