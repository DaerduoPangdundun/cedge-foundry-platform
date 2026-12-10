import { Button, Icon } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";

type CodeFileOperationDialogsProps = {
  deletingFile: boolean;
  deleteDialogPath: string;
  renameDialogPath: string;
  renameDialogValue: string;
  renamingFile: boolean;
  onClose: () => void;
  onDelete: () => void;
  onRename: () => void;
  onRenameValueChange: (value: string) => void;
};

export function CodeFileOperationDialogs({
  deletingFile,
  deleteDialogPath,
  renameDialogPath,
  renameDialogValue,
  renamingFile,
  onClose,
  onDelete,
  onRename,
  onRenameValueChange
}: CodeFileOperationDialogsProps) {
  const i18n = useI18n();
  return (
    <>
      {renameDialogPath ? (
        <div
          className="code-file-dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !renamingFile) onClose();
          }}
        >
          <section aria-modal="true" className="code-file-dialog" role="dialog">
            <header>
              <span><Icon icon="edit" /> {i18n.t(renameDialogPath.endsWith("/") ? "code.fileDialog.renameFolderTitle" : "code.fileDialog.renameTitle")}</span>
              <Button aria-label={i18n.t("code.fileDialog.closeRename")} minimal small icon="cross" disabled={renamingFile} onClick={onClose} />
            </header>
            <label>
              <span>{i18n.t("code.fileDialog.path")}</span>
              <input
                autoFocus
                type="text"
                value={renameDialogValue}
                onChange={(event) => onRenameValueChange(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") onRename();
                  if (event.key === "Escape" && !renamingFile) onClose();
                }}
              />
            </label>
            <p>{i18n.t("code.fileDialog.moveHelp")}</p>
            <footer>
              <Button disabled={renamingFile} onClick={onClose}>{i18n.t("common.cancel")}</Button>
              <Button
                disabled={!renameDialogValue.trim() || renameDialogValue.trim().replace(/\\/g, "/") === renameDialogPath.replace(/\/$/, "")}
                intent="primary"
                loading={renamingFile}
                onClick={onRename}
              >
                {i18n.t("code.fileDialog.rename")}
              </Button>
            </footer>
          </section>
        </div>
      ) : null}

      {deleteDialogPath ? (
        <div
          className="code-file-dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deletingFile) onClose();
          }}
        >
          <section aria-modal="true" className="code-file-dialog danger" role="dialog">
            <header>
              <span><Icon icon="trash" /> {i18n.t(deleteDialogPath.endsWith("/") ? "code.fileDialog.deleteFolderTitle" : "code.fileDialog.deleteTitle")}</span>
              <Button aria-label={i18n.t("code.fileDialog.closeDelete")} minimal small icon="cross" disabled={deletingFile} onClick={onClose} />
            </header>
            <p><strong>{deleteDialogPath}</strong></p>
            <p>{i18n.t(deleteDialogPath.endsWith("/") ? "code.fileDialog.deleteFolderHelp" : "code.fileDialog.deleteHelp")}</p>
            <footer>
              <Button disabled={deletingFile} onClick={onClose}>{i18n.t("common.cancel")}</Button>
              <Button intent="danger" loading={deletingFile} onClick={onDelete}>
                {i18n.t("code.fileDialog.delete")}
              </Button>
            </footer>
          </section>
        </div>
      ) : null}
    </>
  );
}
