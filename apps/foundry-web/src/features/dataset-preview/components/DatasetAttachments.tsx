import { Button, Callout, Spinner } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { apiFetch } from "../../../shared/api";
import type { PlatformProjectResourceFileRecord, PlatformProjectResourceRecord } from "../../../shared/types";
import { projectFileType } from "../../files/model/projectFilePresentation";
import { ProjectFileTypeIcon } from "../../files/project/ProjectFileTypeIcon";

export function isDatasetImage(file: PlatformProjectResourceFileRecord | null): boolean {
  return !!file && /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.fileName);
}

function isTextAttachment(file: PlatformProjectResourceFileRecord): boolean {
  return file.sizeBytes <= 1024 * 1024 && /\.(md|markdown|txt|json|jsonl|xml|yaml|yml)$/i.test(file.fileName);
}

export function DatasetAttachments({ resource, files, imageFile, fileBundle = false }: {
  resource: PlatformProjectResourceRecord;
  files: PlatformProjectResourceFileRecord[];
  imageFile: PlatformProjectResourceFileRecord | null;
  fileBundle?: boolean;
}) {
  const i18n = useI18n();
  const [image, setImage] = useState<{ fileId: string; url: string } | null>(null);
  const [error, setError] = useState(false);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [text, setText] = useState<{ fileId: string; content: string } | null>(null);
  const base = `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files/`;
  const selectedFile = files.find(file => file.fileId === selectedFileId && (isDatasetImage(file) || isTextAttachment(file)))
    ?? imageFile ?? (fileBundle ? files.find(isTextAttachment) : null) ?? null;
  useEffect(() => { setSelectedFileId(null); }, [base]);
  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    const controller = new AbortController();
    setImage(null);
    setText(null);
    setError(false);
    if (selectedFile) {
      void apiFetch(base + encodeURIComponent(selectedFile.fileId), { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          if (!isDatasetImage(selectedFile)) {
            const content = await response.text();
            if (content.length > 1024 * 1024) throw new Error("Attachment preview is too large");
            if (active) setText({ fileId: selectedFile.fileId, content });
            return;
          }
          const blob = await response.blob();
          if (!active) return;
          objectUrl = URL.createObjectURL(blob);
          setImage({ fileId: selectedFile.fileId, url: objectUrl });
        }).catch(() => { if (active) setError(true); });
    }
    return () => { active = false; controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [base, selectedFile?.fileId]);

  async function download(file: PlatformProjectResourceFileRecord) {
    try {
      const response = await apiFetch(base + encodeURIComponent(file.fileId));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url; link.download = file.fileName;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError(true); }
  }

  if (!files.length) return null;
  return <div className="dataset-preview-attachments">
    <div className="dataset-preview-attachment-links">
      {files.map(file => <span className="dataset-preview-attachment" key={file.fileId}>
        <ProjectFileTypeIcon type={projectFileType(file.fileName, file.mimeType)} className="project-resource-file-card__icon" />
        {isDatasetImage(file) || isTextAttachment(file) ? <Button minimal small
          active={selectedFile?.fileId === file.fileId}
          title={i18n.t("datasetPreview.tab.preview")}
          onClick={() => setSelectedFileId(file.fileId)}>{file.fileName}</Button> : <span>{file.fileName}</span>}
        <Button icon="download" minimal small aria-label={i18n.t("files.downloadResourceFile", { name: file.fileName })}
          onClick={() => void download(file)} />
      </span>)}
    </div>
    {error ? <Callout intent="warning">{i18n.t("datasetPreview.previewFailed")}</Callout> : null}
    {selectedFile && !error ? isDatasetImage(selectedFile)
      ? image?.fileId === selectedFile.fileId
        ? <img className="dataset-preview-image" src={image.url} alt={selectedFile.fileName} onError={() => setError(true)} /> : <Spinner size={24} />
      : text?.fileId === selectedFile.fileId
        ? <pre className="dataset-preview-text-attachment">{text.content}</pre> : <Spinner size={24} /> : null}
  </div>;
}
