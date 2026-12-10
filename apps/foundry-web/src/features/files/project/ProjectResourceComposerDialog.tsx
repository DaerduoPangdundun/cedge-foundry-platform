import { Button, Icon, InputGroup, Spinner } from "@blueprintjs/core";
import { ProjectFolderIcon } from "./ProjectFolderIcon";
import type { ChangeEvent, DragEvent, FormEvent, Ref } from "react";
import { useI18n } from "../../../i18n/context";
import type { PendingUploadFile } from "../catalog/filesExplorerCatalog";
import type { NewResourceItem } from "../model/filesProjectModel";

type ProjectResourceComposerDialogProps = {
  busy: boolean;
  fileNames: string[];
  files: PendingUploadFile[];
  formatFileSize: (value: number) => string;
  item: NewResourceItem;
  name: string;
  onClose: () => void;
  onDragEnter: (event: DragEvent<HTMLElement>) => void;
  onDragLeave: (event: DragEvent<HTMLElement>) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
  onNameChange: (name: string) => void;
  onRemoveFile: (index: number) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onUploadInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onUploadInputOpen: () => void;
  onUrlChange: (url: string) => void;
  uploadDestinationLabel: string;
  uploadDragActive: boolean;
  uploadInputRef: Ref<HTMLInputElement>;
  url: string;
};

export function ProjectResourceComposerDialog({
  busy,
  fileNames,
  files,
  formatFileSize,
  item,
  name,
  onClose,
  onDragEnter,
  onDragLeave,
  onDragOver,
  onDrop,
  onNameChange,
  onRemoveFile,
  onSubmit,
  onUploadInputChange,
  onUploadInputOpen,
  onUrlChange,
  uploadDestinationLabel,
  uploadDragActive,
  uploadInputRef,
  url
}: ProjectResourceComposerDialogProps) {
  const i18n = useI18n();
  const isUpload = item.id === "upload-files";

  return (
    <div className="project-modal-backdrop project-resource-backdrop" role="presentation">
      <form
        aria-busy={busy}
        aria-label={i18n.t(item.titleKey)}
        aria-modal="true"
        className={
          isUpload
            ? [
              "project-modal project-resource-modal project-upload-modal",
              fileNames.length ? "has-upload-files" : ""
            ].filter(Boolean).join(" ")
            : "project-modal project-resource-modal"
        }
        onSubmit={onSubmit}
        role="dialog"
      >
        <div className="project-modal__header">
          <div>
            <Icon icon={item.icon as never} />
            <strong>{i18n.t(item.titleKey)}</strong>
          </div>
          <Button aria-label={i18n.t("files.newResource.closeComposer")} disabled={busy} icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className={isUpload ? "project-modal__body project-upload-modal__body" : "project-modal__body project-resource-modal__body"}>
          {isUpload ? (
            <>
              <input
                aria-label={i18n.t("files.newResource.chooseFiles")}
                className="project-upload-dropzone__input"
                disabled={busy}
                multiple
                onChange={onUploadInputChange}
                ref={uploadInputRef}
                tabIndex={-1}
                type="file"
              />
              <button
                aria-label={i18n.t("files.newResource.dropFilesPrompt")}
                className={uploadDragActive ? "project-upload-dropzone is-dragging" : "project-upload-dropzone"}
                disabled={busy}
                onClick={onUploadInputOpen}
                onDragEnter={onDragEnter}
                onDragLeave={onDragLeave}
                onDragOver={onDragOver}
                onDrop={onDrop}
                type="button"
              >
                {busy ? <Spinner size={30} /> : <Icon icon={"upload" as never} size={42} />}
                <span>
                  {busy ? i18n.t("files.newResource.uploadingFiles") : (
                    <>
                      {i18n.t("files.newResource.dropFilesHere")} <span className="project-upload-dropzone__link">{i18n.t("files.newResource.chooseFromComputer")}</span>
                    </>
                  )}
                </span>
              </button>
              {fileNames.length ? (
                <>
                  <div className="project-upload-file-list">
                    {fileNames.map((fileName, index) => (
                      <div className="project-upload-file-row" key={`${fileName}-${index}`}>
                        <Icon icon="document" />
                        <strong>{fileName}</strong>
                        <span>{files[index] ? formatFileSize(files[index].sizeBytes) : i18n.t("common.loading")}</span>
                        <Button
                          aria-label={i18n.t("files.newResource.removeSelectedFile", { name: fileName })}
                          disabled={busy}
                          icon="cross"
                          minimal
                          onClick={() => onRemoveFile(index)}
                          small
                          type="button"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="project-upload-destination">
                    <ProjectFolderIcon open size={16} />
                    <span>{i18n.t("files.newResource.uploadDestination")}</span>
                    <strong>{uploadDestinationLabel}</strong>
                  </div>
                </>
              ) : null}
            </>
          ) : (
            <>
              <p className="project-resource-modal__description">{i18n.t(item.descriptionKey)}</p>
              <label className="project-form-field">
                <span>{i18n.t("files.newResource.name")}</span>
                <InputGroup
                  autoFocus
                  disabled={busy}
                  placeholder={i18n.t("files.newResource.namePlaceholder")}
                  value={name}
                  onChange={(event) => onNameChange(event.currentTarget.value)}
                />
              </label>
              {item.id === "web-link" ? (
                <label className="project-form-field">
                  <span>{i18n.t("files.newResource.url")}</span>
                  <InputGroup
                    disabled={busy}
                    leftIcon="link"
                    placeholder="https://"
                    value={url}
                    onChange={(event) => onUrlChange(event.currentTarget.value)}
                  />
                </label>
              ) : null}
            </>
          )}
        </div>
        {isUpload ? (
          <div className="project-modal__footer project-upload-modal__footer">
            <span>{fileNames.length ? i18n.t("files.newResource.readyToUpload", { count: fileNames.length }) : ""}</span>
            <Button disabled={busy || !files.length} intent="primary" loading={busy} type="submit">
              {i18n.t("files.newResource.uploadButton")}
            </Button>
          </div>
        ) : (
          <div className="project-modal__footer">
            <Button disabled={busy} onClick={onClose} type="button">{i18n.t("common.cancel")}</Button>
            <Button
              disabled={busy || (item.id === "web-link" ? !name.trim() || !url.trim() : !name.trim())}
              icon="tick"
              intent="success"
              loading={busy}
              type="submit"
            >
              {i18n.t(busy ? "files.newResource.creating" : "files.newResource.create")}
            </Button>
          </div>
        )}
      </form>
    </div>
  );
}
