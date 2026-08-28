import { Button, HTMLSelect, Icon, InputGroup } from "@blueprintjs/core";
import { type FormEvent } from "react";
import { useI18n } from "../../../i18n/context";
import type { FoundryCodeRepo, PlatformProjectResourceRecord } from "../../../shared/types";
import type {
  ProjectFileBulkAction,
  ProjectResourceActionMode,
  RepositoryActionMode
} from "../catalog/filesExplorerCatalog";

type RepositoryAction = { mode: RepositoryActionMode; repo: FoundryCodeRepo };
type ProjectResourceAction = { mode: ProjectResourceActionMode; resource: PlatformProjectResourceRecord };

export type ProjectMoveDestination = {
  id: string;
  label: string;
};

type ProjectResourceMoveDialogProps = {
  busy: boolean;
  currentParentId: string;
  destinations: ProjectMoveDestination[];
  name: string;
  onClose: () => void;
  onConfirm: () => void;
  onDestinationChange: (destinationId: string) => void;
  selectedDestinationId: string;
};

export function ProjectResourceMoveDialog({
  busy,
  currentParentId,
  destinations,
  name,
  onClose,
  onConfirm,
  onDestinationChange,
  selectedDestinationId
}: ProjectResourceMoveDialogProps) {
  const i18n = useI18n();

  return (
    <div
      className="project-modal-backdrop project-resource-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        aria-busy={busy}
        aria-label={i18n.t("files.moveResourceTitle", { name })}
        aria-modal="true"
        className="project-modal project-resource-modal"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="project-modal__header">
          <div>
            <Icon icon="move" />
            <strong>{i18n.t("files.moveResourceTitle", { name })}</strong>
          </div>
          <Button aria-label={i18n.t("common.close")} disabled={busy} icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="project-modal__body project-resource-modal__body">
          <p className="project-resource-modal__description">
            {i18n.t("files.moveResourceDescription")}
          </p>
          <label className="project-form-field">
            <span>{i18n.t("files.moveResourceDestination")}</span>
            <HTMLSelect
              aria-label={i18n.t("files.moveResourceDestination")}
              disabled={busy}
              fill
              onChange={(event) => onDestinationChange(event.currentTarget.value)}
              value={selectedDestinationId}
            >
              <option value="">{i18n.t("files.projectRoot")}</option>
              {destinations.map((destination) => (
                <option key={destination.id} value={destination.id}>{destination.label}</option>
              ))}
            </HTMLSelect>
          </label>
        </div>
        <div className="project-modal__footer">
          <Button disabled={busy} onClick={onClose} type="button">{i18n.t("common.cancel")}</Button>
          <Button
            disabled={busy || selectedDestinationId === currentParentId}
            intent="primary"
            loading={busy}
            onClick={onConfirm}
            type="button"
          >
            {i18n.t("files.moveResource")}
          </Button>
        </div>
      </div>
    </div>
  );
}

type ProjectMoveToTrashDialogProps = {
  busy: boolean;
  projectName: string;
  onClose: () => void;
  onConfirm: () => void;
};

export function ProjectMoveToTrashDialog({
  busy,
  projectName,
  onClose,
  onConfirm
}: ProjectMoveToTrashDialogProps) {
  const i18n = useI18n();

  return (
    <div
      className="project-modal-backdrop project-resource-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        aria-busy={busy}
        aria-label={i18n.t("files.moveProjectToTrash")}
        aria-modal="true"
        className="project-modal project-resource-modal repository-confirm-modal"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="project-modal__header">
          <div>
            <Icon icon="trash" />
            <strong>{i18n.t("files.moveProjectToTrash")}</strong>
          </div>
          <Button aria-label={i18n.t("common.close")} disabled={busy} icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="project-modal__body project-resource-modal__body">
          <p className="project-resource-modal__description">
            {i18n.t("files.moveProjectToTrashConfirm", { name: projectName })}
          </p>
        </div>
        <div className="project-modal__footer">
          <Button disabled={busy} onClick={onClose} type="button">{i18n.t("common.cancel")}</Button>
          <Button intent="danger" loading={busy} onClick={onConfirm} type="button">
            {i18n.t("files.moveProjectToTrash")}
          </Button>
        </div>
      </div>
    </div>
  );
}

type ProjectRepositoryActionDialogProps = {
  action: RepositoryAction;
  busy: boolean;
  name: string;
  onClose: () => void;
  onDelete: () => void;
  onMoveToTrash: () => void;
  onNameChange: (name: string) => void;
  onRename: (event: FormEvent<HTMLFormElement>) => void;
};

export function ProjectRepositoryActionDialog({
  action,
  busy,
  name,
  onClose,
  onDelete,
  onMoveToTrash,
  onNameChange,
  onRename
}: ProjectRepositoryActionDialogProps) {
  const i18n = useI18n();
  const isMoveToTrash = action.mode === "archive";

  return (
    <div
      className="project-modal-backdrop project-resource-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      {action.mode === "rename" ? (
        <form className="project-modal project-resource-modal" onMouseDown={(event) => event.stopPropagation()} onSubmit={onRename}>
          <div className="project-modal__header">
            <div>
              <Icon icon="edit" />
              <strong>{i18n.t("files.renameRepository")}</strong>
            </div>
            <Button aria-label={i18n.t("files.closeRepositoryDialog")} disabled={busy} icon="cross" minimal onClick={onClose} type="button" />
          </div>
          <div className="project-modal__body project-resource-modal__body">
            <label className="project-form-field">
              <span>{i18n.t("files.repositoryName")}</span>
              <InputGroup autoFocus disabled={busy} value={name} onChange={(event) => onNameChange(event.currentTarget.value)} />
            </label>
          </div>
          <div className="project-modal__footer">
            <Button disabled={busy} onClick={onClose} type="button">{i18n.t("common.cancel")}</Button>
            <Button disabled={!name.trim() || busy} intent="primary" loading={busy} type="submit">
              {i18n.t("files.renameRepository")}
            </Button>
          </div>
        </form>
      ) : (
        <div className="project-modal project-resource-modal repository-confirm-modal" onMouseDown={(event) => event.stopPropagation()}>
          <div className="project-modal__header">
            <div>
              <Icon icon="trash" />
              <strong>{i18n.t(isMoveToTrash ? "files.moveRepositoryToTrash" : "files.deleteRepository")}</strong>
            </div>
            <Button aria-label={i18n.t("files.closeRepositoryDialog")} disabled={busy} icon="cross" minimal onClick={onClose} type="button" />
          </div>
          <div className="project-modal__body project-resource-modal__body">
            <p className="project-resource-modal__description">
              {i18n.t(isMoveToTrash ? "files.moveRepositoryToTrashConfirm" : "files.deleteRepositoryConfirm", {
                name: action.repo.name
              })}
            </p>
          </div>
          <div className="project-modal__footer">
            <Button disabled={busy} onClick={onClose} type="button">{i18n.t("common.cancel")}</Button>
            <Button intent="danger" loading={busy} onClick={isMoveToTrash ? onMoveToTrash : onDelete} type="button">
              {i18n.t(isMoveToTrash ? "files.moveRepositoryToTrash" : "files.deleteRepository")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

type ProjectResourceActionDialogProps = {
  action: ProjectResourceAction;
  busy: boolean;
  name: string;
  onClose: () => void;
  onDelete: (resource: PlatformProjectResourceRecord) => void;
  onMoveToTrash: (resource: PlatformProjectResourceRecord) => void;
  onNameChange: (name: string) => void;
  onRename: (event: FormEvent<HTMLFormElement>) => void;
};

export function ProjectResourceActionDialog({
  action,
  busy,
  name,
  onClose,
  onDelete,
  onMoveToTrash,
  onNameChange,
  onRename
}: ProjectResourceActionDialogProps) {
  const i18n = useI18n();
  const isMoveToTrash = action.mode === "archive";

  return (
    <div
      className="project-modal-backdrop project-resource-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      {action.mode === "rename" ? (
        <form
          aria-busy={busy}
          aria-label={i18n.t("files.renameProjectResource")}
          aria-modal="true"
          className="project-modal project-resource-modal"
          onMouseDown={(event) => event.stopPropagation()}
          onSubmit={onRename}
          role="dialog"
        >
          <div className="project-modal__header">
            <div>
              <Icon icon="edit" />
              <strong>{i18n.t("files.renameProjectResource")}</strong>
            </div>
            <Button aria-label={i18n.t("files.closeProjectResourceDialog")} disabled={busy} icon="cross" minimal onClick={onClose} type="button" />
          </div>
          <div className="project-modal__body project-resource-modal__body">
            <label className="project-form-field">
              <span>{i18n.t("files.projectResourceName")}</span>
              <InputGroup autoFocus disabled={busy} value={name} onChange={(event) => onNameChange(event.currentTarget.value)} />
            </label>
          </div>
          <div className="project-modal__footer">
            <Button disabled={busy} onClick={onClose} type="button">{i18n.t("common.cancel")}</Button>
            <Button disabled={!name.trim() || busy} intent="primary" loading={busy} type="submit">
              {i18n.t("files.renameProjectResource")}
            </Button>
          </div>
        </form>
      ) : (
        <div
          aria-busy={busy}
          aria-label={i18n.t(isMoveToTrash ? "files.moveProjectResourceToTrash" : "files.deleteProjectResource")}
          aria-modal="true"
          className="project-modal project-resource-modal repository-confirm-modal"
          onMouseDown={(event) => event.stopPropagation()}
          role="dialog"
        >
          <div className="project-modal__header">
            <div>
              <Icon icon="trash" />
              <strong>{i18n.t(isMoveToTrash ? "files.moveProjectResourceToTrash" : "files.deleteProjectResource")}</strong>
            </div>
            <Button aria-label={i18n.t("files.closeProjectResourceDialog")} disabled={busy} icon="cross" minimal onClick={onClose} type="button" />
          </div>
          <div className="project-modal__body project-resource-modal__body">
            <p className="project-resource-modal__description">
              {i18n.t(isMoveToTrash ? "files.moveProjectResourceToTrashConfirm" : "files.deleteProjectResourceConfirm", {
                name: action.resource.name
              })}
            </p>
          </div>
          <div className="project-modal__footer">
            <Button disabled={busy} onClick={onClose} type="button">{i18n.t("common.cancel")}</Button>
            <Button
              intent="danger"
              loading={busy}
              onClick={() => isMoveToTrash ? onMoveToTrash(action.resource) : onDelete(action.resource)}
              type="button"
            >
              {i18n.t(isMoveToTrash ? "files.moveProjectResourceToTrash" : "files.deleteProjectResource")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

type ProjectFileBulkActionDialogProps = {
  action: ProjectFileBulkAction;
  busy: boolean;
  label: string;
  onClose: () => void;
  onConfirm: () => void;
};

export function ProjectFileBulkActionDialog({
  action,
  busy,
  label,
  onClose,
  onConfirm
}: ProjectFileBulkActionDialogProps) {
  const i18n = useI18n();
  const isMoveToTrash = action.mode === "archive";

  return (
    <div
      className="project-modal-backdrop project-resource-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        aria-busy={busy}
        aria-label={i18n.t(isMoveToTrash ? "files.moveProjectItemsToTrash" : "files.deleteProjectResource")}
        aria-modal="true"
        className="project-modal project-resource-modal repository-confirm-modal"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="project-modal__header">
          <div>
            <Icon icon="trash" />
            <strong>{i18n.t(isMoveToTrash ? "files.moveProjectItemsToTrash" : "files.deleteProjectResource")}</strong>
          </div>
          <Button aria-label={i18n.t("common.close")} disabled={busy} icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="project-modal__body project-resource-modal__body">
          <p className="project-resource-modal__description">
            {i18n.t(isMoveToTrash ? "files.moveProjectItemsToTrashConfirm" : "files.deleteProjectResourceConfirm", {
              name: label
            })}
          </p>
        </div>
        <div className="project-modal__footer">
          <Button disabled={busy} onClick={onClose} type="button">{i18n.t("common.cancel")}</Button>
          <Button intent="danger" loading={busy} onClick={onConfirm} type="button">
            {i18n.t(isMoveToTrash ? "files.moveProjectItemsToTrash" : "files.deleteProjectResource")}
          </Button>
        </div>
      </div>
    </div>
  );
}

type ProjectRenameTargetDialogProps = {
  busy: boolean;
  name: string;
  onClose: () => void;
  onNameChange: (name: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function ProjectRenameTargetDialog({
  busy,
  name,
  onClose,
  onNameChange,
  onSubmit
}: ProjectRenameTargetDialogProps) {
  const i18n = useI18n();

  return (
    <div
      className="project-modal-backdrop project-resource-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <form
        aria-busy={busy}
        aria-label={i18n.t("files.renameItemTitle")}
        aria-modal="true"
        className="project-modal project-resource-modal"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={onSubmit}
        role="dialog"
      >
        <div className="project-modal__header">
          <div>
            <Icon icon="edit" />
            <strong>{i18n.t("files.renameItemTitle")}</strong>
          </div>
          <Button aria-label={i18n.t("common.close")} disabled={busy} icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="project-modal__body project-resource-modal__body">
          <label className="project-form-field">
            <span>{i18n.t("files.itemName")}</span>
            <InputGroup autoFocus disabled={busy} value={name} onChange={(event) => onNameChange(event.currentTarget.value)} />
          </label>
        </div>
        <div className="project-modal__footer">
          <Button disabled={busy} onClick={onClose} type="button">{i18n.t("common.cancel")}</Button>
          <Button disabled={!name.trim() || busy} intent="primary" loading={busy} type="submit">
            {i18n.t("files.renameItem")}
          </Button>
        </div>
      </form>
    </div>
  );
}
