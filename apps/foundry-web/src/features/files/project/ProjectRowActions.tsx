import { Button, Icon, Menu, MenuItem, Popover } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { FileExplorerRecord } from "../../../shared/types";
import { workspaceProjectFilesPath } from "../../../shared/workspace-route-state";

type ProjectRowActionsProps = {
  canManage: boolean;
  mode?: "active" | "trash";
  project: FileExplorerRecord;
  restoring?: boolean;
  onMoveToTrash: (project: FileExplorerRecord) => void;
  onOpen: (project: FileExplorerRecord) => void;
  onRename: (project: FileExplorerRecord) => void;
  onRestore: (project: FileExplorerRecord) => void;
};

export function ProjectRowActions({
  canManage,
  mode = "active",
  project,
  restoring = false,
  onMoveToTrash,
  onOpen,
  onRename,
  onRestore
}: ProjectRowActionsProps) {
  const i18n = useI18n();
  const projectLink = projectFileLink(project.id);
  const isTrashMode = mode === "trash";

  return (
    <div className="repository-row-actions project-row-actions" onClick={(event) => event.stopPropagation()}>
      <Popover
        placement="bottom-end"
        content={
          <Menu>
            {isTrashMode ? (
              <MenuItem
                disabled={!canManage || restoring}
                icon="undo"
                text={i18n.t("files.restoreProject")}
                onClick={() => onRestore(project)}
              />
            ) : (
              <>
                <MenuItem
                  icon="document-open"
                  labelElement={<Icon icon="arrow-top-right" />}
                  text={i18n.t("files.openFileItem")}
                  onClick={() => onOpen(project)}
                />
                <MenuItem
                  disabled={!canManage}
                  icon="edit"
                  text={i18n.t("files.renameProject")}
                  onClick={() => onRename(project)}
                />
              </>
            )}
            <MenuItem
              icon="link"
              text={i18n.t("files.copyLink")}
              onClick={() => void copyText(projectLink)}
            />
            <MenuItem
              icon="id-number"
              text={i18n.t("files.copyRid")}
              onClick={() => void copyText(project.id)}
            />
            {isTrashMode ? null : (
              <>
                <MenuItem
                  disabled={!canManage}
                  icon="trash"
                  intent="danger"
                  text={i18n.t("files.context.moveToTrash")}
                  onClick={() => onMoveToTrash(project)}
                />
              </>
            )}
          </Menu>
        }
      >
        <Button
          aria-label={i18n.t("files.actions")}
          minimal
          rightIcon="caret-down"
          small
          title={i18n.t("files.actions")}
        >
          {i18n.t("files.actions")}
        </Button>
      </Popover>
    </div>
  );
}

export function projectFileLink(projectId: string) {
  if (typeof window === "undefined") {
    return workspaceProjectFilesPath("/foundry/?section=files", projectId);
  }
  const url = new URL(window.location.href);
  return `${url.origin}${workspaceProjectFilesPath(url.href, projectId)}`;
}

async function copyText(value: string) {
  if (typeof navigator === "undefined" || !navigator.clipboard) return;
  await navigator.clipboard.writeText(value);
}
