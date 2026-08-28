import { Button, Icon, Spinner } from "@blueprintjs/core";
import type { ChangeEvent, DragEvent, FormEvent, RefObject } from "react";
import type { I18nApi } from "../../../i18n";
import { formatFileSize } from "../local/pipelineLocalUploads";
import type { PendingPipelineUploadFile } from "../core/pipelineTypes";

export function PipelineUploadDialog({
  appendTargetName,
  destination,
  dragActive,
  i18n,
  inputRef,
  pendingFiles,
  reading,
  uploading,
  onClose,
  onDragEnter,
  onDragLeave,
  onDragOver,
  onDrop,
  onFileInputChange,
  onRemoveFile,
  onSubmit
}: {
  appendTargetName?: string | null;
  destination: string;
  dragActive: boolean;
  i18n: I18nApi;
  inputRef: RefObject<HTMLInputElement>;
  pendingFiles: PendingPipelineUploadFile[];
  reading: boolean;
  uploading: boolean;
  onClose: () => void;
  onDragEnter: (event: DragEvent<HTMLElement>) => void;
  onDragLeave: (event: DragEvent<HTMLElement>) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
  onFileInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onRemoveFile: (index: number) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const busy = reading || uploading;
  const uploadMode = pendingFiles.some((file) => file.preview.kind === "unstructured") ? "unstructured" : "tabular";
  return (
    <div
      className="pipeline-upload-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <form
        aria-busy={busy}
        aria-label={i18n.t("pipeline.upload.title")}
        aria-modal="true"
        className={`pipeline-upload-modal${pendingFiles.length ? " has-files" : ""}${uploading ? " is-uploading" : ""}`}
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={onSubmit}
        role="dialog"
      >
        <header className="pipeline-upload-modal__header">
          <div>
            <Icon icon="upload" />
            <strong>{i18n.t(uploading ? "pipeline.upload.uploadingTitle" : "pipeline.upload.title")}</strong>
          </div>
          <Button aria-label={i18n.t("common.close")} disabled={uploading} icon="cross" minimal onClick={onClose} type="button" />
        </header>

        <div className="pipeline-upload-modal__body">
          <input
            accept=".csv,.tsv,.json,.png,.jpg,.jpeg,.webp,.tif,.tiff,application/json,text/json,text/csv,text/tab-separated-values,image/png,image/jpeg,image/webp,image/tiff"
            aria-label={i18n.t("pipeline.upload.chooseFiles")}
            className="pipeline-upload-dropzone__input"
            disabled={busy}
            multiple
            onChange={onFileInputChange}
            ref={inputRef}
            tabIndex={-1}
            type="file"
          />
          <button
            className={dragActive ? "pipeline-upload-dropzone is-dragging" : "pipeline-upload-dropzone"}
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            onDragEnter={onDragEnter}
            onDragLeave={onDragLeave}
            onDragOver={onDragOver}
            onDrop={onDrop}
            type="button"
          >
            {busy ? <Spinner size={30} /> : <Icon icon="cloud-upload" size={42} />}
            <span>{i18n.t(reading ? "pipeline.upload.readingFiles" : "pipeline.upload.dropFilesPrompt")}</span>
          </button>

          {uploading && pendingFiles.length ? (
            <div className="pipeline-upload-progress-panel">
              <div className="pipeline-upload-progress-files">
                {pendingFiles.map((file, index) => (
                  <div className="pipeline-upload-progress-row" key={`${file.fileName}-${index}`}>
                    <Spinner size={16} />
                    <strong>{file.fileName}</strong>
                    <span>{formatFileSize(file.sizeBytes)}</span>
                  </div>
                ))}
              </div>
              <div className="pipeline-upload-progress-bar" aria-hidden>
                <span />
              </div>
              <em>{i18n.t("pipeline.upload.uploadingProgress", { current: i18n.number(1), total: i18n.number(pendingFiles.length) })}</em>
            </div>
          ) : pendingFiles.length ? (
            <>
              <div className="pipeline-upload-file-list">
                {pendingFiles.map((file, index) => (
                  <div className="pipeline-upload-file-row" key={`${file.fileName}-${index}`}>
                    <Icon icon="document" />
                    <strong>{file.fileName}</strong>
                    <span>{formatFileSize(file.sizeBytes)}</span>
                    <Button
                      aria-label={i18n.t("pipeline.upload.removeFile", { name: file.fileName })}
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
              {pendingFiles.filter((file) => file.preview.recordPath).map((file, index) => (
                <div className="pipeline-upload-record-path" key={`${file.fileName}-record-path-${index}`}>
                  <Icon icon="data-lineage" />
                  <span>{i18n.t("pipeline.upload.detectedRecordPath", {
                    path: file.preview.recordPath ?? "$",
                    rows: i18n.number(file.preview.rowCount)
                  })}</span>
                </div>
              ))}
              <div className="pipeline-upload-destination">
                <Icon icon="folder-open" />
                <span>{i18n.t(appendTargetName ? "pipeline.upload.appendDestination" : "pipeline.upload.destination")}</span>
                <strong>{appendTargetName ?? destination}</strong>
              </div>
              <fieldset className="pipeline-upload-mode">
                <label className={uploadMode === "tabular" ? "" : "muted"}>
                  <input checked={uploadMode === "tabular"} name="pipeline-upload-mode" readOnly type="radio" />
                  <span>
                    <strong>{i18n.t("pipeline.upload.structuredTitle")}</strong>
                    <small>{i18n.t("pipeline.upload.structuredDescription")}</small>
                  </span>
                </label>
                <label className="muted">
                  <input disabled name="pipeline-upload-mode" type="radio" />
                  <span>
                    <strong>{i18n.t("pipeline.upload.mediaTitle")}</strong>
                    <small>{i18n.t("pipeline.upload.mediaDescription")}</small>
                  </span>
                </label>
                <label className={uploadMode === "unstructured" ? "" : "muted"}>
                  <input checked={uploadMode === "unstructured"} name="pipeline-upload-mode" readOnly type="radio" />
                  <span>
                    <strong>{i18n.t("pipeline.upload.unstructuredTitle")}</strong>
                    <small>{i18n.t("pipeline.upload.unstructuredDescription")}</small>
                  </span>
                </label>
              </fieldset>
            </>
          ) : null}
        </div>

        <footer className="pipeline-upload-modal__footer">
          <span>{pendingFiles.length ? i18n.t("pipeline.upload.ready", { count: i18n.number(pendingFiles.length) }) : ""}</span>
          <Button disabled={!pendingFiles.length || busy} intent="primary" loading={uploading} type="submit">
            {i18n.t(uploading ? "pipeline.upload.uploading" : "pipeline.upload.uploadButton")}
          </Button>
        </footer>
      </form>
    </div>
  );
}
