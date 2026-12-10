import { Icon } from "@blueprintjs/core";
import { ProjectFolderIcon } from "./ProjectFolderIcon";
import type { Ref } from "react";
import { useI18n } from "../../../i18n/context";
import { projectResourceFromWorkspaceFile, type ProjectWorkspaceFile } from "../model/filesProjectModel";
import {
  isDatasetProjectFile,
  projectDatasetActionItems,
  type ProjectContextMenuState,
  type ProjectRenameTarget
} from "../catalog/filesExplorerCatalog";

type ProjectDatasetActionItem = typeof projectDatasetActionItems[number];

type ProjectFileContextMenuProps = {
  canArchiveOrDeleteFile: (file: ProjectWorkspaceFile) => boolean;
  canMoveFile: (file: ProjectWorkspaceFile) => boolean;
  canRenameFile: (file: ProjectWorkspaceFile) => boolean;
  menu: Exclude<ProjectContextMenuState, null>;
  menuRef: Ref<HTMLDivElement>;
  onCopyLink: (file: ProjectWorkspaceFile) => void | Promise<void>;
  onCopyRid: (file: ProjectWorkspaceFile) => void | Promise<void>;
  onDatasetAction: (file: ProjectWorkspaceFile, item: ProjectDatasetActionItem) => void;
  onMoveToTrash: (file: ProjectWorkspaceFile) => void;
  onMove: (file: ProjectWorkspaceFile) => void;
  onOpen: (file: ProjectWorkspaceFile) => void;
  onRename: (target: ProjectRenameTarget) => void;
  onRemoveReference: (file: ProjectWorkspaceFile) => void;
  onSaveToFiles: (file: ProjectWorkspaceFile) => void;
  onTogglePinned: (file: ProjectWorkspaceFile) => void;
  projectFilesForAction: (file: ProjectWorkspaceFile) => ProjectWorkspaceFile[];
};

export function ProjectFileContextMenu({
  canArchiveOrDeleteFile,
  canMoveFile,
  canRenameFile,
  menu,
  menuRef,
  onCopyLink,
  onCopyRid,
  onDatasetAction,
  onMoveToTrash,
  onMove,
  onOpen,
  onRename,
  onRemoveReference,
  onSaveToFiles,
  onTogglePinned,
  projectFilesForAction
}: ProjectFileContextMenuProps) {
  const i18n = useI18n();
  const file = menu.file;
  const datasetFile = isDatasetProjectFile(file);
  const actionFiles = projectFilesForAction(file);
  const isBulkAction = actionFiles.length > 1;
  const canMutateFile = actionFiles.every(canArchiveOrDeleteFile);
  const referenceResource = projectResourceFromWorkspaceFile(file)?.placement === "reference";
  const moveToTrashLabel = isBulkAction
    ? i18n.t("files.moveSelectedItemsToTrash", { count: actionFiles.length })
    : i18n.t("files.context.moveToTrash");

  if (referenceResource) {
    return (
      <div
        className="project-file-context-menu"
        ref={menuRef}
        role="menu"
        style={{ left: menu.x, top: menu.y }}
      >
        <button onClick={() => onOpen(file)} role="menuitem" type="button">
          <Icon icon="document-open" />
          <span>{i18n.t("files.openFileItem")}</span>
          <Icon className="project-file-context-menu__hint" icon="arrow-top-right" />
        </button>
        <div className="project-file-context-menu__separator" role="separator" />
        <button onClick={() => void onCopyLink(file)} role="menuitem" type="button">
          <Icon icon="link" />
          <span>{i18n.t("files.copyLink")}</span>
        </button>
        <button onClick={() => void onCopyRid(file)} role="menuitem" type="button">
          <Icon icon="id-number" />
          <span>{i18n.t("files.copyRid")}</span>
        </button>
        {canMutateFile ? (
          <>
            <div className="project-file-context-menu__separator" role="separator" />
            <button className="danger" onClick={() => onRemoveReference(file)} role="menuitem" type="button">
              <Icon icon="remove" />
              <span>{i18n.t("files.references.remove")}</span>
            </button>
          </>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className="project-file-context-menu"
      ref={menuRef}
      role="menu"
      style={{ left: menu.x, top: menu.y }}
    >
      <button onClick={() => onOpen(file)} role="menuitem" type="button">
        <Icon icon="document-open" />
        <span>{i18n.t("files.openFileItem")}</span>
        <Icon className="project-file-context-menu__hint" icon="arrow-top-right" />
      </button>
      {datasetFile ? (
        <div className="project-file-context-menu__submenu-parent" role="none">
          <button aria-haspopup="menu" role="menuitem" type="button">
            <Icon icon="applications" />
            <span>{i18n.t("files.context.actions")}</span>
            <Icon className="project-file-context-menu__hint" icon="chevron-right" />
          </button>
          <div className="project-file-context-menu__submenu" role="menu">
            {projectDatasetActionItems.map((item) => {
              const label = i18n.t(item.labelKey);
              return (
                <button
                  key={item.labelKey}
                  onClick={() => onDatasetAction(file, item)}
                  role="menuitem"
                  type="button"
                >
                  <Icon icon={item.icon as never} />
                  <span>{label}</span>
                  <Icon className="project-file-context-menu__hint" icon="arrow-top-right" />
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      <div className="project-file-context-menu__separator" role="separator" />
      <button disabled={isBulkAction || !canRenameFile(file)} onClick={() => onRename({ kind: "file", file })} role="menuitem" type="button">
        <Icon icon="edit" />
        <span>{i18n.t("files.renameItem")}</span>
      </button>
      {projectResourceFromWorkspaceFile(file) && !isBulkAction ? (
        <button onClick={() => onTogglePinned(file)} role="menuitem" type="button">
          <Icon icon="pin" />
          <span>{i18n.t(file.pinned ? "files.unpinResource" : "files.pinResource")}</span>
        </button>
      ) : null}
      <button disabled={!canMoveFile(file)} onClick={() => onMove(file)} role="menuitem" type="button">
        <Icon icon="move" />
        <span>{i18n.t("files.context.move")}</span>
      </button>
      {projectResourceFromWorkspaceFile(file)?.placement === "autosaved" && canMutateFile ? (
        <button onClick={() => onSaveToFiles(file)} role="menuitem" type="button">
          <ProjectFolderIcon open size={16} />
          <span>{i18n.t("files.context.saveToFiles")}</span>
        </button>
      ) : null}
      <button onClick={() => void onCopyLink(file)} role="menuitem" type="button">
        <Icon icon="link" />
        <span>{i18n.t("files.copyLink")}</span>
      </button>
      <button onClick={() => void onCopyRid(file)} role="menuitem" type="button">
        <Icon icon="id-number" />
        <span>{i18n.t("files.copyRid")}</span>
      </button>
      {canMutateFile ? (
        <>
          <div className="project-file-context-menu__separator" role="separator" />
          <button className="danger" onClick={() => onMoveToTrash(file)} role="menuitem" type="button">
            <Icon icon="trash" />
            <span>{moveToTrashLabel}</span>
          </button>
        </>
      ) : null}
    </div>
  );
}
