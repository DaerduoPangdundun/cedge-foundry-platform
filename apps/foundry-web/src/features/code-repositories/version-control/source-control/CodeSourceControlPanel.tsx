import { Button, Icon, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../../i18n";
import type { CodeSourceControlFileRow } from "../../domain/codeTypes";

type CodeSourceControlPanelProps = {
  activeFilePath?: string;
  allChangeFilesSelected: boolean;
  changeFileCount: number;
  commitDisabled: boolean;
  commitBlockedByProtection: boolean;
  commitMessage: string;
  committing: boolean;
  dirtyBufferCount: number;
  files: CodeSourceControlFileRow[];
  i18n: I18nApi;
  workingTreeDirty: boolean;
  onCommit: () => void;
  onCommitMessageChange: (value: string) => void;
  onOpenFile: (path: string) => void;
  onSelectAll: (selected: boolean) => void;
  onSelectFile: (path: string, selected: boolean) => void;
};

export function CodeSourceControlPanel({
  activeFilePath,
  allChangeFilesSelected,
  changeFileCount,
  commitDisabled,
  commitBlockedByProtection,
  commitMessage,
  committing,
  dirtyBufferCount,
  files,
  i18n,
  workingTreeDirty,
  onCommit,
  onCommitMessageChange,
  onOpenFile,
  onSelectAll,
  onSelectFile
}: CodeSourceControlPanelProps) {
  return (
    <aside className="code-side-panel code-source-control-panel">
      <header>
        <h2>{i18n.t("code.activity.sourceControl")}</h2>
        <Tag minimal intent={workingTreeDirty ? "warning" : "success"}>
          {workingTreeDirty ? i18n.t("code.sourceControl.uncommittedChanges") : i18n.t("code.sourceControl.clean")}
        </Tag>
      </header>
      <div className="code-source-control-form">
        {commitBlockedByProtection ? (
          <Tag icon="lock" intent="warning" minimal>
            {i18n.t("code.sourceControl.protectedBranchCommitBlocked")}
          </Tag>
        ) : null}
        <input
          aria-label={i18n.t("code.sourceControl.message")}
          aria-required={commitDisabled && workingTreeDirty && !commitBlockedByProtection && !commitMessage.trim()}
          placeholder={activeFilePath ? `Update ${activeFilePath}` : i18n.t("code.sourceControl.message")}
          type="text"
          value={commitMessage}
          onChange={(event) => onCommitMessageChange(event.currentTarget.value)}
        />
        <Button
          disabled={commitDisabled}
          icon="git-commit"
          loading={committing}
          small
          onClick={onCommit}
        >
          {i18n.t("code.sourceControl.commit")}
        </Button>
        <label>
          <input
            checked={allChangeFilesSelected}
            disabled={!changeFileCount}
            type="checkbox"
            onChange={(event) => onSelectAll(event.currentTarget.checked)}
          />
          <span>{i18n.t("code.sourceControl.selectAll")}</span>
        </label>
      </div>
      <div className="code-source-control-summary">
        <span>{files.length} {i18n.t("code.sourceControl.changedFiles")}</span>
        {dirtyBufferCount ? <Tag minimal intent="primary">{dirtyBufferCount} {i18n.t("code.sourceControl.unsaved")}</Tag> : null}
      </div>
      <div className="code-source-control-list">
        {files.map((file) => (
          <div className={file.selected ? "selected" : ""} key={file.path}>
            <input
              aria-label={`Select ${file.path}`}
              checked={file.selected}
              type="checkbox"
              onChange={(event) => onSelectFile(file.path, event.currentTarget.checked)}
            />
            <button type="button" onClick={() => onOpenFile(file.path)}>
              <Icon icon="document" />
              <span>{file.path}</span>
              <Tag minimal intent={file.saved ? "none" : "primary"}>{file.status}</Tag>
            </button>
          </div>
        ))}
        {!files.length ? <small>{i18n.t("code.sourceControl.noChanges")}</small> : null}
      </div>
    </aside>
  );
}
