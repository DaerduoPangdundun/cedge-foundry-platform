import {
  useCallback,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type RefObject
} from "react";
import type { I18nApi } from "../../../i18n";
import { PipelineDelimitedInputError } from "#shared/pipeline";
import {
  appendPipelineUploadResourceFiles,
  createPipelineUploadResource
} from "../clients/pipelineProjectResourceClient";
import {
  fileToPendingPipelineUpload,
  localUploadRecordAfterAppend,
  localUploadRecordFromResource,
  pipelineUploadDuplicateFileNames,
  pipelineUploadResourceName
} from "../local/pipelineLocalUploads";
import type {
  PendingPipelineUploadFile,
  PipelineLocalUploadRecord
} from "../core/pipelineTypes";

export interface PipelineUploadCreated {
  activeFileIndex?: number;
  pendingFileCount: number;
  record: PipelineLocalUploadRecord;
}

export interface UsePipelineUploadControllerInput {
  activeProjectId: string | null | undefined;
  activeResourceId: string | null | undefined;
  existingUploadRecord?: PipelineLocalUploadRecord | null;
  i18n: I18nApi;
  onNotice: (notice: string | null) => void;
  onUploadCreated: (result: PipelineUploadCreated) => void;
  pipelineNameLabel: string;
}

export interface OpenPipelineUploadDialogOptions {
  resetPendingFiles?: boolean;
}

export interface PipelineUploadController {
  closePipelineUploadDialog: () => void;
  handlePipelineUploadDragEnter: (event: DragEvent<HTMLElement>) => void;
  handlePipelineUploadDragLeave: (event: DragEvent<HTMLElement>) => void;
  handlePipelineUploadDragOver: (event: DragEvent<HTMLElement>) => void;
  handlePipelineUploadDrop: (event: DragEvent<HTMLElement>) => void;
  handlePipelineUploadInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  handlePipelineUploadSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  openPipelineUploadDialog: (options?: OpenPipelineUploadDialogOptions) => void;
  pendingPipelineUploadFiles: PendingPipelineUploadFile[];
  pipelineUploadDragActive: boolean;
  pipelineUploadInputRef: RefObject<HTMLInputElement>;
  pipelineUploadOpen: boolean;
  pipelineUploadReading: boolean;
  pipelineUploading: boolean;
  removePipelineUploadFile: (index: number) => void;
  resetPipelineUploadDialog: () => void;
}

export function pipelineUploadCanAcceptFiles(uploading: boolean, reading: boolean): boolean {
  return !uploading && !reading;
}

export function pendingPipelineUploadFilesWithoutIndex(
  pendingFiles: PendingPipelineUploadFile[],
  removeIndex: number
): PendingPipelineUploadFile[] {
  return pendingFiles.filter((_, itemIndex) => itemIndex !== removeIndex);
}

export function usePipelineUploadController({
  activeProjectId,
  activeResourceId,
  existingUploadRecord = null,
  i18n,
  onNotice,
  onUploadCreated,
  pipelineNameLabel
}: UsePipelineUploadControllerInput): PipelineUploadController {
  const [pipelineUploadOpen, setPipelineUploadOpen] = useState(false);
  const [pipelineUploadDragActive, setPipelineUploadDragActive] = useState(false);
  const [pendingPipelineUploadFiles, setPendingPipelineUploadFiles] = useState<PendingPipelineUploadFile[]>([]);
  const [pipelineUploadReading, setPipelineUploadReading] = useState(false);
  const [pipelineUploading, setPipelineUploading] = useState(false);
  const pipelineUploadInputRef = useRef<HTMLInputElement>(null);

  const clearUploadInput = useCallback(() => {
    if (pipelineUploadInputRef.current) pipelineUploadInputRef.current.value = "";
  }, []);

  const resetPipelineUploadDialog = useCallback(() => {
    setPipelineUploadOpen(false);
    setPipelineUploadDragActive(false);
    setPendingPipelineUploadFiles([]);
    setPipelineUploadReading(false);
    setPipelineUploading(false);
    clearUploadInput();
  }, [clearUploadInput]);

  const closePipelineUploadDialog = useCallback(() => {
    if (pipelineUploading) return;
    resetPipelineUploadDialog();
  }, [pipelineUploading, resetPipelineUploadDialog]);

  const openPipelineUploadDialog = useCallback((options: OpenPipelineUploadDialogOptions = {}) => {
    setPipelineUploadOpen(true);
    setPipelineUploadDragActive(false);
    if (options.resetPendingFiles) setPendingPipelineUploadFiles([]);
    onNotice(null);
  }, [onNotice]);

  const handlePipelineUploadFilesSelected = useCallback(async (files: File[]) => {
    if (!files.length) return;
    setPipelineUploadReading(true);
    setPendingPipelineUploadFiles([]);
    onNotice(null);
    try {
      const pendingFiles = await Promise.all(files.map(fileToPendingPipelineUpload));
      setPendingPipelineUploadFiles(pendingFiles);
    } catch (err) {
      if (err instanceof PipelineDelimitedInputError) {
        const values = { file: err.fileName };
        switch (err.issue.kind) {
          case "missingHeader":
            onNotice(i18n.t("pipeline.upload.delimitedMissingHeader", values));
            break;
          case "unclosedQuote":
            onNotice(i18n.t("pipeline.upload.delimitedUnclosedQuote", { ...values, line: i18n.number(err.issue.line) }));
            break;
          case "extraFields":
            onNotice(i18n.t("pipeline.upload.delimitedExtraFields", {
              ...values,
              line: i18n.number(err.issue.line),
              expected: i18n.number(err.issue.expected),
              observed: i18n.number(err.issue.observed)
            }));
            break;
        }
      } else {
        onNotice(err instanceof Error ? err.message : i18n.t("pipeline.upload.readFailed"));
      }
      setPendingPipelineUploadFiles([]);
    } finally {
      setPipelineUploadReading(false);
      setPipelineUploadDragActive(false);
      clearUploadInput();
    }
  }, [clearUploadInput, i18n, onNotice]);

  const handlePipelineUploadInputChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const files = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
    void handlePipelineUploadFilesSelected(files);
  }, [handlePipelineUploadFilesSelected]);

  const removePipelineUploadFile = useCallback((index: number) => {
    setPendingPipelineUploadFiles((current) => pendingPipelineUploadFilesWithoutIndex(current, index));
  }, []);

  const handlePipelineUploadDragEnter = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (pipelineUploadCanAcceptFiles(pipelineUploading, pipelineUploadReading)) setPipelineUploadDragActive(true);
  }, [pipelineUploadReading, pipelineUploading]);

  const handlePipelineUploadDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    if (pipelineUploadCanAcceptFiles(pipelineUploading, pipelineUploadReading)) setPipelineUploadDragActive(true);
  }, [pipelineUploadReading, pipelineUploading]);

  const handlePipelineUploadDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setPipelineUploadDragActive(false);
  }, []);

  const handlePipelineUploadDrop = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!pipelineUploadCanAcceptFiles(pipelineUploading, pipelineUploadReading)) return;
    const files = event.dataTransfer.files ? Array.from(event.dataTransfer.files) : [];
    void handlePipelineUploadFilesSelected(files);
  }, [handlePipelineUploadFilesSelected, pipelineUploadReading, pipelineUploading]);

  const handlePipelineUploadSubmit = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const pendingFiles = pendingPipelineUploadFiles;
    if (!activeProjectId) {
      onNotice(i18n.t("pipeline.upload.noProject"));
      return;
    }
    if (!pendingFiles.length) return;
    if (existingUploadRecord) {
      const duplicates = pipelineUploadDuplicateFileNames(existingUploadRecord, pendingFiles);
      if (duplicates.length) {
        onNotice(i18n.t("pipeline.upload.duplicateFileNames", { names: duplicates.join(", ") }));
        return;
      }
    }
    setPipelineUploading(true);
    onNotice(null);
    try {
      const activeFileIndex = existingUploadRecord?.files.length ?? 0;
      const record = existingUploadRecord
        ? localUploadRecordAfterAppend(
            existingUploadRecord,
            pendingFiles,
            (await appendPipelineUploadResourceFiles({
              projectId: activeProjectId,
              resourceId: existingUploadRecord.resourceId,
              pendingFiles
            })).generatedAt
          )
        : localUploadRecordFromResource((await createPipelineUploadResource({
            projectId: activeProjectId,
            name: pipelineUploadResourceName(pendingFiles, pipelineNameLabel),
            pendingFiles,
            pipelineName: pipelineNameLabel,
            pipelineResourceId: activeResourceId
          })).resource, pendingFiles);
      onUploadCreated({
        activeFileIndex,
        pendingFileCount: pendingFiles.length,
        record
      });
      resetPipelineUploadDialog();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : i18n.t("pipeline.upload.uploadFailed"));
    } finally {
      setPipelineUploading(false);
    }
  }, [
    activeProjectId,
    activeResourceId,
    existingUploadRecord,
    i18n,
    onNotice,
    onUploadCreated,
    pendingPipelineUploadFiles,
    pipelineNameLabel,
    resetPipelineUploadDialog
  ]);

  return {
    closePipelineUploadDialog,
    handlePipelineUploadDragEnter,
    handlePipelineUploadDragLeave,
    handlePipelineUploadDragOver,
    handlePipelineUploadDrop,
    handlePipelineUploadInputChange,
    handlePipelineUploadSubmit,
    openPipelineUploadDialog,
    pendingPipelineUploadFiles,
    pipelineUploadDragActive,
    pipelineUploadInputRef,
    pipelineUploadOpen,
    pipelineUploadReading,
    pipelineUploading,
    removePipelineUploadFile,
    resetPipelineUploadDialog
  };
}
