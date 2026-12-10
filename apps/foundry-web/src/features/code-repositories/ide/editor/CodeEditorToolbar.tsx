import { Button, Icon, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../../i18n";
import type { FoundryCodeFile } from "../../../../shared/types";

export type CodeEditorSourceAction = {
  label: string;
  sourceName: string;
  onClick: () => void;
};

export type CodeEditorToolbarProps = {
  activeFile: FoundryCodeFile | null;
  activeFileChanged: boolean;
  busy: boolean;
  deleting: boolean;
  discarding: boolean;
  editorDirty: boolean;
  i18n: I18nApi;
  renaming: boolean;
  saving: boolean;
  sourceAction?: CodeEditorSourceAction | null;
  allowDebug?: boolean;
  onDeleteFile: () => void;
  onDiscardFile: () => void;
  onRenameFile: () => void;
  onRunDebug: () => void;
  onSaveFile: () => void;
};

export function CodeEditorToolbar({
  activeFile,
  activeFileChanged,
  busy,
  deleting,
  discarding,
  editorDirty,
  i18n,
  renaming,
  saving,
  sourceAction,
  allowDebug = true,
  onDeleteFile,
  onDiscardFile,
  onRenameFile,
  onRunDebug,
  onSaveFile
}: CodeEditorToolbarProps) {
  return (
    <div className="code-editor-toolbar">
      <div className="code-editor-current-file">
        <Icon icon={activeFile ? "document" : "code"} />
        <span>{activeFile?.path ?? i18n.t("code.noFileSelected")}</span>
        {activeFile ? (
          <Tag minimal intent={editorDirty ? "warning" : activeFileChanged ? "primary" : "success"}>
            {editorDirty
              ? i18n.t("code.editorToolbar.statusUnsaved")
              : activeFileChanged
                ? i18n.t("code.editorToolbar.statusChanged")
                : i18n.t("code.editorToolbar.statusSynced")}
          </Tag>
        ) : null}
      </div>
      <div className="code-editor-toolbar-actions">
        {allowDebug ? <Button
          disabled={!activeFile || busy || !/\.(?:tsx?|jsx?)$/i.test(activeFile.path) || /(^|\/)(__tests__|tests?)(\/|$)|\.(test|spec)\./i.test(activeFile.path)}
          icon="wrench"
          minimal
          small
          onClick={onRunDebug}
        >
          {i18n.t("code.editor.runAndDebug")}
        </Button> : null}
        {sourceAction ? (
          <Button
            className="code-editor-source-action"
            disabled={!activeFile || busy}
            small
            onClick={sourceAction.onClick}
            title={sourceAction.sourceName}
          >
            {sourceAction.label}
          </Button>
        ) : null}
        <Button disabled={!activeFile || editorDirty || busy} loading={renaming} minimal small icon="edit" onClick={onRenameFile}>
          {i18n.t("code.editorToolbar.rename")}
        </Button>
        <Button disabled={!activeFile || editorDirty || busy} loading={deleting} minimal small icon="trash" intent="danger" onClick={onDeleteFile}>
          {i18n.t("code.editorToolbar.delete")}
        </Button>
        <Button disabled={!activeFile || (!editorDirty && !activeFileChanged) || busy} loading={discarding} minimal small icon="undo" onClick={onDiscardFile}>
          {i18n.t("code.editorToolbar.discard")}
        </Button>
        <Button disabled={!activeFile || !editorDirty || busy} loading={saving} minimal small icon="floppy-disk" onClick={onSaveFile}>
          {i18n.t("code.editorToolbar.save")}
        </Button>
      </div>
    </div>
  );
}
