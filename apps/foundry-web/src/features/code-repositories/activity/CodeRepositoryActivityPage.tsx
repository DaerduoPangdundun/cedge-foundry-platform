import { useEffect, useState } from "react";
import { Button, Callout, HTMLSelect, HTMLTable, Icon, Tag, TextArea } from "@blueprintjs/core";
import { EmptyState } from "../../../components/common";
import type { I18nApi } from "../../../i18n";
import type {
  FoundryCodeBuildRecord,
  CodeBuildExecutionResponse,
  FoundryCodeChangeSummary,
  FoundryCodeCommit,
  FoundryCodeDiff,
  FoundryCodeLineage,
  FoundryCodePreview,
  FoundryCodeProposal,
  Selection
} from "../../../shared/types";
import { CodeRepositorySettingsSection } from "../settings/CodeRepositorySettingsSection";
import { statusIntent } from "../../../shared/utils";
import { formatTime } from "../domain/codeUtils";
import { executeCodeBuild } from "../clients/delivery/codeBuildClient";
import "./CodeRepositoryActivityPage.css";

export type CodeRepositoryActivityPageProps = {
  activeBuild?: FoundryCodeBuildRecord;
  activeFilePath?: string;
  allChangeFilesSelected: boolean;
  changeFilePaths: string[];
  changes: FoundryCodeChangeSummary | null;
  commits: FoundryCodeCommit[];
  commitDisabled: boolean;
  commitMessage: string;
  committing: boolean;
  commitTargetPaths: string[];
  deletingRepository: boolean;
  diff: FoundryCodeDiff | null;
  diffPath: string | null;
  dirtyBufferPaths: string[];
  filteredBuilds: FoundryCodeBuildRecord[];
  i18n: I18nApi;
  lineage: FoundryCodeLineage | null;
  preview: FoundryCodePreview | null;
  proposal: FoundryCodeProposal | null;
  repoId: string;
  repoName: string;
  selectedChangeCount: number;
  selectedCommitPaths: string[];
  onCommit: () => void;
  onCommitMessageChange: (value: string) => void;
  onDeleteRepository: () => Promise<boolean>;
  onOpenFile: (path: string) => void;
  onSelect: (selection: Selection) => void;
  onSelectAllCommitPaths: (selected: boolean) => void;
  onSelectChangeFile: (file: FoundryCodeChangeSummary["files"][number]) => void;
  onShowAllDiff: () => void;
  onToggleCommitPath: (path: string, selected: boolean) => void;
};

export function CodeRepositoryActivityPage({
  activeBuild,
  activeFilePath,
  allChangeFilesSelected,
  changeFilePaths,
  changes,
  commits,
  commitDisabled,
  commitMessage,
  committing,
  commitTargetPaths,
  deletingRepository,
  diff,
  diffPath,
  dirtyBufferPaths,
  filteredBuilds,
  i18n,
  lineage,
  preview,
  proposal,
  repoId,
  repoName,
  selectedChangeCount,
  selectedCommitPaths,
  onCommit,
  onCommitMessageChange,
  onDeleteRepository,
  onOpenFile,
  onSelect,
  onSelectAllCommitPaths,
  onSelectChangeFile,
  onShowAllDiff,
  onToggleCommitPath
}: CodeRepositoryActivityPageProps) {
  const [executionInput, setExecutionInput] = useState("{}");
  const [entrypoint, setEntrypoint] = useState("");
  const [executing, setExecuting] = useState(false);
  const [execution, setExecution] = useState<CodeBuildExecutionResponse | null>(null);
  const [executionError, setExecutionError] = useState("");

  useEffect(() => {
    setEntrypoint(activeBuild?.artifact?.entrypoints[0] ?? "");
    setExecution(null);
    setExecutionError("");
  }, [activeBuild?.buildId]);

  const handleExecuteArtifact = async () => {
    if (!activeBuild?.artifact || !entrypoint) return;
    setExecuting(true);
    setExecutionError("");
    try {
      const input = JSON.parse(executionInput) as unknown;
      setExecution(await executeCodeBuild(activeBuild.buildId, { entrypoint, input, timeoutMs: 5_000 }));
    } catch (error) {
      setExecution(null);
      setExecutionError(error instanceof Error ? error.message : String(error));
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div className="code-tab-page code-repository-activity-grid">
      <section>
        <h2>{i18n.t("code.builds")}</h2>
        <div className="code-build-list">
          {filteredBuilds.slice(0, 8).map((build) => (
            <button
              className={activeBuild?.buildId === build.buildId ? "code-build-row active" : "code-build-row"}
              key={build.buildId}
              onClick={() => onSelect({ type: "foundryCodeBuild", id: build.buildId, payload: build })}
              type="button"
            >
              <span>
                <strong>{build.buildId.slice(0, 8)}</strong>
                <small>{formatTime(i18n.locale, build.requestedAt)}</small>
              </span>
              <Tag minimal intent={statusIntent(build.status)}>{i18n.status(build.status)}</Tag>
            </button>
          ))}
          {!filteredBuilds.length ? <EmptyState title={i18n.t("code.noBuilds")} description={i18n.t("code.noBuildsDescription")} /> : null}
        </div>
        {activeBuild?.artifact ? (
          <div className="code-build-artifact">
            <div className="code-change-summary">
              <Tag intent="success" minimal>{i18n.t("code.activity.immutableArtifact")}</Tag>
              <span>sha256:{activeBuild.artifact.sha256.slice(0, 12)}</span>
              <span>{i18n.t("code.activity.artifactBytes", { count: activeBuild.artifact.sizeBytes.toLocaleString(i18n.locale) })}</span>
              <span>{i18n.t("code.activity.compiledFiles", { count: activeBuild.artifact.compiledFiles })}</span>
              {activeBuild.artifact.npmDependencies ? (
                <span>
                  {i18n.t("code.activity.lockedNpmDependencies", { count: activeBuild.artifact.npmDependencies.packageCount })}
                  {" / "}
                  {activeBuild.artifact.npmDependencies.files} bundled files
                </span>
              ) : null}
            </div>
            <HTMLSelect
              aria-label={i18n.t("code.activity.artifactEntrypoint")}
              fill
              options={activeBuild.artifact.entrypoints}
              value={entrypoint}
              onChange={(event) => setEntrypoint(event.currentTarget.value)}
            />
            <TextArea
              aria-label={i18n.t("code.activity.artifactJsonInput")}
              fill
              value={executionInput}
              onChange={(event) => setExecutionInput(event.currentTarget.value)}
            />
            <Button
              disabled={!entrypoint}
              icon="play"
              intent="primary"
              loading={executing}
              onClick={() => void handleExecuteArtifact()}
            >
              {i18n.t("code.activity.executeVerifiedArtifact")}
            </Button>
            {execution ? (
              <Callout intent={execution.status === "succeeded" ? "success" : "danger"} title={i18n.t("code.activity.workerStatus", { status: execution.status })}>
                <small>{execution.runtime} · {execution.durationMs} ms · {execution.entrypoint}</small>
                <pre>{JSON.stringify(execution.output ?? execution.error, null, 2)}</pre>
              </Callout>
            ) : null}
            {executionError ? <Callout intent="danger">{executionError}</Callout> : null}
          </div>
        ) : activeBuild ? (
          <Callout intent={activeBuild.status === "failed" ? "danger" : "warning"}>
            {i18n.t("code.activity.noPublishedArtifact")}
          </Callout>
        ) : null}
      </section>

      <section>
        <h2>{i18n.t("code.lineage")}</h2>
        <div className="code-lineage-list">
          {(lineage?.transforms ?? []).map((transform) => (
            <button className="code-transform-row" key={transform.transformId} onClick={() => onOpenFile(transform.path)} type="button">
              <strong>{transform.name}</strong>
              <small>{transform.inputs.join(", ") || i18n.t("common.notAvailable")} {"->"} {transform.outputs.join(", ") || i18n.t("common.notAvailable")}</small>
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2>{i18n.t("code.preview")}</h2>
        {preview ? (
          <>
            <div className="code-preview-head">
              <Tag minimal>{preview.source}</Tag>
              <Tag minimal>{preview.entrypoint}</Tag>
              <Tag minimal>{preview.buildId.slice(0, 8)}</Tag>
              <Tag minimal>{preview.durationMs} ms</Tag>
            </div>
            <div className="preview-table-wrap code-preview-table">
              <HTMLTable compact striped className="preview-table">
                <thead>
                  <tr>{preview.columns.map((column) => <th key={column}>{column}</th>)}</tr>
                </thead>
                <tbody>
                  {preview.rows.map((row, index) => (
                    <tr key={index}>
                      {preview.columns.map((column) => <td key={column}>{String(row[column] ?? "")}</td>)}
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            </div>
          </>
        ) : (
          <EmptyState
            title={i18n.t("code.preview")}
            description={i18n.t("code.checksRunner.noPreview")}
          />
        )}
      </section>

      <section>
        <h2>{i18n.t("code.more.changes")}</h2>
        <div className="code-change-summary code-working-tree-summary">
          <Tag minimal intent={changes?.dirty ? "warning" : "success"}>{changes?.dirty ? i18n.t("code.more.workingTreeChanged") : i18n.t("code.sourceControl.clean")}</Tag>
          <span>{i18n.t("code.more.changedFiles", { count: changes?.summary.changedFiles ?? 0 })}</span>
          <span>{i18n.t("code.more.staged", { count: changes?.summary.stagedFiles ?? 0 })}</span>
          <span>{i18n.t("code.more.untracked", { count: changes?.summary.untrackedFiles ?? 0 })}</span>
          {changeFilePaths.length ? <Tag minimal>{i18n.t("code.more.selected", { count: selectedChangeCount })}</Tag> : null}
          {dirtyBufferPaths.length ? <Tag minimal intent="primary">{i18n.t(dirtyBufferPaths.length === 1 ? "code.more.unsavedTabs" : "code.more.unsavedTabsPlural", { count: dirtyBufferPaths.length })}</Tag> : null}
          {proposal ? <Tag minimal intent={proposal.status === "blocked" ? "danger" : "primary"}>{i18n.t("code.more.proposal", { id: proposal.proposalId.slice(0, 8) })}</Tag> : null}
        </div>
        <div className="code-commit-panel">
          <input
            aria-label={i18n.t("code.sourceControl.message")}
            placeholder={activeFilePath ? i18n.t("code.more.updateFileMessage", { path: activeFilePath }) : i18n.t("code.sourceControl.message")}
            type="text"
            value={commitMessage}
            onChange={(event) => onCommitMessageChange(event.currentTarget.value)}
          />
          <Button disabled={commitDisabled} icon="git-commit" loading={committing} onClick={onCommit}>
            {commitTargetPaths.length ? i18n.t("code.more.commitWithCount", { count: commitTargetPaths.length }) : i18n.t("code.commit")}
          </Button>
        </div>
        {changeFilePaths.length ? (
          <div className="code-change-selection-bar">
            <label>
              <input
                aria-label={i18n.t("code.more.selectAllForCommit")}
                checked={allChangeFilesSelected}
                type="checkbox"
                onChange={(event) => onSelectAllCommitPaths(event.currentTarget.checked)}
              />
              <span>{i18n.t("code.sourceControl.selectAll")}</span>
            </label>
            <span>{i18n.t("code.more.selectedForCommit", { selected: selectedChangeCount, total: changeFilePaths.length })}</span>
          </div>
        ) : null}
        <div className="code-change-files">
          {(changes?.files ?? []).map((file) => (
            <div className={diffPath === file.path ? "active" : ""} key={file.path}>
              <input
                aria-label={i18n.t("code.more.selectFileForCommit", { path: file.path })}
                checked={selectedCommitPaths.includes(file.path)}
                type="checkbox"
                onChange={(event) => onToggleCommitPath(file.path, event.currentTarget.checked)}
              />
              <button onClick={() => onSelectChangeFile(file)} type="button">
                <Icon icon="document" />
                <span>{file.path}</span>
                <Tag minimal>{file.status}</Tag>
              </button>
            </div>
          ))}
          {!changes?.files.length ? <small>{i18n.t("code.more.noUncommittedChanges")}</small> : null}
        </div>
        <div className="code-diff-toolbar">
          <span>{diffPath ? i18n.t("code.more.diffPath", { path: diffPath }) : i18n.t("code.more.diffAllChanges")}</span>
          {diff?.truncated ? <Tag minimal intent="warning">{i18n.t("code.more.truncated")}</Tag> : null}
          <Button minimal small icon="changes" onClick={onShowAllDiff}>{i18n.t("code.more.allChanges")}</Button>
        </div>
        <pre className="code-diff-viewer">{diff?.diff || i18n.t("code.more.noWorkingTreeDiff")}</pre>
      </section>

      <section>
        <h2>{i18n.t("code.more.history")}</h2>
        <div className="code-commit-list">
          {commits.map((commit) => (
            <button key={commit.hash} onClick={() => onSelect({ type: "foundryCodeCommit", id: commit.hash, payload: commit })} type="button">
              <span>
                <strong>{commit.shortHash}</strong>
                <small>{commit.message}</small>
              </span>
              <small>{formatTime(i18n.locale, commit.committedAt)}</small>
            </button>
          ))}
          {!commits.length ? <small>{i18n.t("code.more.noCommits")}</small> : null}
        </div>
      </section>

      <CodeRepositorySettingsSection
        deletingRepository={deletingRepository}
        i18n={i18n}
        repoId={repoId}
        repoName={repoName}
        onDeleteRepository={onDeleteRepository}
      />
    </div>
  );
}
