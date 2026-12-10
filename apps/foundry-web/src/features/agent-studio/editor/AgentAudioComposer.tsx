import { Button, Icon, TextArea } from "@blueprintjs/core";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { AipChatContentPart } from "#shared/aip-control";
import { useI18n } from "../../../i18n/context";
import { appendAgentAudioAnalysis, archiveAgentAudioAttachment } from "../services/agentAudioArchive";

const MAX_AUDIO_FILE_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export interface AgentComposerRunOptions {
  contentParts?: AipChatContentPart[];
  input?: string;
  transcriptInput?: string;
}

interface AudioAttachment {
  archivedResourceId?: string;
  data: string;
  fileName: string;
  format: string;
  mimeType: string;
  sizeBytes: number;
  transport: "audio" | "video";
}

function audioFormat(file: File): string {
  const extension = file.name.split(".").pop()?.trim().toLowerCase();
  if (extension && /^[a-z0-9.+_-]+$/.test(extension)) return extension === "mpeg" ? "mp3" : extension;
  const subtype = file.type.split("/")[1]?.split(";")[0]?.trim().toLowerCase();
  return subtype === "mpeg" ? "mp3" : subtype || "wav";
}

async function readFileAsBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)));
  }
  return btoa(chunks.join(""));
}

function VoiceModeIcon() {
  return (
    <svg aria-hidden="true" className="agent-studio-editor__voice-mode-icon" focusable="false" viewBox="0 0 24 24">
      <path d="M6 9v6" />
      <path d="M10 5v14" />
      <path d="M14 7v10" />
      <path d="M18 10v4" />
    </svg>
  );
}

function VoiceInputIcon() {
  return (
    <svg aria-hidden="true" className="agent-studio-editor__voice-input-icon" focusable="false" viewBox="0 0 24 24">
      <rect height="11" rx="3" width="6" x="9" y="3" />
      <path d="M6.75 11.25a5.25 5.25 0 0 0 10.5 0" />
      <path d="M12 16.5V20" />
      <path d="M9.5 20h5" />
    </svg>
  );
}

export function AgentAudioComposer({
  placeholder,
  previewInput,
  agentId,
  conversationId,
  onUploadTemporaryFiles,
  onClearTemporaryFiles,
  temporaryFiles = [],
  projectId,
  testingAgent,
  voiceModeState,
  onEnterVoiceMode,
  onExitVoiceMode,
  onPreviewInputChange,
  onRunAgentTest
}: {
  placeholder: string;
  previewInput: string;
  agentId?: string;
  conversationId?: string;
  onUploadTemporaryFiles?: (files: File[]) => Promise<void> | void;
  onClearTemporaryFiles?: () => Promise<void> | void;
  temporaryFiles?: { fileName: string; status: string }[];
  projectId: string | null;
  testingAgent: boolean;
  voiceModeState: "idle" | "checking" | "ready";
  onEnterVoiceMode: () => void;
  onExitVoiceMode: () => void;
  onPreviewInputChange: (input: string) => void;
  onRunAgentTest: (options?: AgentComposerRunOptions) => Promise<unknown> | void;
}) {
  const i18n = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [attachment, setAttachment] = useState<AudioAttachment | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [readingAttachment, setReadingAttachment] = useState(false);
  const [images, setImages] = useState<{ id: string; name: string; url: string; size: number }[]>([]);
  const [dragging, setDragging] = useState(false);
  const [consumedTemporaryFileCount, setConsumedTemporaryFileCount] = useState(0);
  const busyRef = useRef(false);
  const scopeVersion = useRef(0);
  useEffect(() => { scopeVersion.current += 1; setImages([]); setAttachment(null); setAttachmentError(null); setConsumedTemporaryFileCount(0); }, [agentId, projectId, conversationId]);
  useEffect(() => {
    setConsumedTemporaryFileCount((count) => Math.min(count, temporaryFiles.length));
  }, [temporaryFiles.length]);
  const [pendingFileName, setPendingFileName] = useState("");
  const pendingTemporaryFiles = temporaryFiles.slice(consumedTemporaryFileCount);
  const canSubmit = Boolean(previewInput.trim() || attachment || images.length || pendingTemporaryFiles.length);

  async function addFiles(files: File[]): Promise<void> {
    if (testingAgent || busyRef.current || voiceModeState !== "idle") return;
    busyRef.current = true;
    const version = scopeVersion.current;
    setReadingAttachment(true);
    setAttachmentError(null);
    try {
      const added: typeof images = [];
      if (onUploadTemporaryFiles) {
        if (!projectId) throw new Error("Select a project before uploading files.");
        for (const file of files) {
          if (version !== scopeVersion.current) return;
          setPendingFileName(file.name);
          await onUploadTemporaryFiles([file]);
        }
      }
      for (const file of files) {
        const extension = file.name.split(".").pop()?.toLowerCase();
        const mime = ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" } as Record<string, string>)[extension ?? ""];
        if (mime || /^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
          if (images.length + added.length >= 4) throw new Error(i18n.t("agentStudio.imageAttachmentLimit"));
          if (file.size + [...images, ...added].reduce((sum, image) => sum + image.size, 0) > MAX_IMAGE_BYTES) throw new Error(i18n.t("agentStudio.imageAttachmentTooLarge"));
          const url = `data:${mime || file.type};base64,${await readFileAsBase64(file)}`;
          added.push({ id: crypto.randomUUID(), name: file.name, url, size: file.size });
        } else if (onUploadTemporaryFiles) {
          // Every file is stored in the project; parser support is checked separately.
        } else if (files.length === 1) {
          await selectAudioFile(file);
        } else throw new Error(i18n.t("agentStudio.mediaAttachmentUnsupported"));
      }
      if (version === scopeVersion.current) setImages(current => [...current, ...added]);
    } catch (error) {
      if (version === scopeVersion.current) setAttachmentError(error instanceof Error ? error.message : i18n.t("agentStudio.audioAttachmentReadFailed"));
    } finally { busyRef.current = false; setReadingAttachment(false); setPendingFileName(""); }
  }

  async function selectAudioFile(file: File): Promise<void> {
    const version = scopeVersion.current;
    setAttachmentError(null);
    const isAudio = file.type.startsWith("audio/") || /\.(wav|mp3|m4a|aac|flac|ogg|opus|webm)$/i.test(file.name);
    const isMp4Video = file.type === "video/mp4" || /\.mp4$/i.test(file.name);
    if (!isAudio && !isMp4Video) {
      setAttachmentError(i18n.t("agentStudio.mediaAttachmentUnsupported"));
      return;
    }
    if (file.size > MAX_AUDIO_FILE_BYTES) {
      setAttachmentError(i18n.t("agentStudio.audioAttachmentTooLarge"));
      return;
    }
    setReadingAttachment(true);
    try {
      const data = await readFileAsBase64(file);
      if (version !== scopeVersion.current) return;
      setAttachment({
        data,
        fileName: file.name,
        format: audioFormat(file),
        mimeType: file.type || `audio/${audioFormat(file)}`,
        sizeBytes: file.size,
        transport: isMp4Video ? "video" : "audio"
      });
    } catch {
      if (version === scopeVersion.current) setAttachmentError(i18n.t("agentStudio.audioAttachmentReadFailed"));
    } finally {
      setReadingAttachment(false);
    }
  }

  async function submit(event?: FormEvent): Promise<void> {
    event?.preventDefault();
    if (!canSubmit || testingAgent || readingAttachment) return;
    if (!attachment && images.length) {
      const previousConsumedCount = consumedTemporaryFileCount;
      const consumesTemporaryFiles = pendingTemporaryFiles.length > 0;
      if (consumesTemporaryFiles) setConsumedTemporaryFileCount(temporaryFiles.length);
      const prompt = previewInput.trim() || i18n.t("agentStudio.imageAttachmentDefaultPrompt");
      const result = await onRunAgentTest({
        input: prompt,
        transcriptInput: prompt,
        contentParts: images.map(image => ({ type: "image_url", image_url: { url: image.url, detail: "high" } }))
      });
      if (result && (result as { status?: string }).status === "completed") setImages([]);
      if (consumesTemporaryFiles && !result) setConsumedTemporaryFileCount(previousConsumedCount);
      return;
    }
    if (!attachment) {
      const previousConsumedCount = consumedTemporaryFileCount;
      const consumesTemporaryFiles = pendingTemporaryFiles.length > 0;
      if (consumesTemporaryFiles) setConsumedTemporaryFileCount(temporaryFiles.length);
      const result = await onRunAgentTest();
      if (consumesTemporaryFiles && !result) setConsumedTemporaryFileCount(previousConsumedCount);
      return;
    }
    const prompt = previewInput.trim() || i18n.t("agentStudio.audioAttachmentDefaultPrompt");
    try {
      let archivedResourceId = attachment.archivedResourceId;
      if (!archivedResourceId) {
        if (!projectId) throw new Error("project_required");
        archivedResourceId = await archiveAgentAudioAttachment({
          agentId,
          contentBase64: attachment.data,
          fileName: attachment.fileName,
          mimeType: attachment.mimeType,
          projectId,
          sizeBytes: attachment.sizeBytes
        });
        setAttachment((current) => current ? { ...current, archivedResourceId } : current);
      }
      const result = await onRunAgentTest({
        contentParts: [...images.map(image => ({ type: "image_url" as const, image_url: { url: image.url, detail: "high" as const } })), ...(attachment.transport === "video"
          ? [{
              type: "video_url" as const,
              video_url: { url: `data:${attachment.mimeType};base64,${attachment.data}` }
            }]
          : [{
              type: "input_audio" as const,
              input_audio: { data: attachment.data, format: attachment.format }
            }])],
        input: prompt,
        transcriptInput: `${prompt} · ${attachment.fileName}`
      });
      if (result) {
        await appendAgentAudioAnalysis({
          agentId,
          evidenceResourceId: archivedResourceId,
          fileName: attachment.fileName,
          projectId: projectId!,
          run: result
        });
        setAttachment(null);
        setImages([]);
      }
    } catch {
      setAttachmentError(i18n.t(projectId
        ? "agentStudio.audioAttachmentArchiveFailed"
        : "agentStudio.audioAttachmentProjectRequired"));
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void submit();
  }

  return (
    <form className={`agent-studio-editor__command${dragging ? " is-dragging" : ""}`} onSubmit={(event) => void submit(event)}
      onDragOver={event => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setDragging(true); } }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={event => { event.preventDefault(); setDragging(false); void addFiles(Array.from(event.dataTransfer.files)); }}
      onPaste={event => { const files = Array.from(event.clipboardData.files); if (files.length) { event.preventDefault(); void addFiles(files); } }}>
      <input
        aria-label={i18n.t("agentStudio.attachMedia")}
        className="agent-studio-editor__audio-file-input"
        onChange={event => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void addFiles(files); }}
        multiple
        ref={fileInputRef}
        type="file"
      />
      {pendingFileName ? <div role="status">{pendingFileName} · {i18n.t("agentStudio.knowledgeUploading")}</div> : null}
      {pendingTemporaryFiles.length ? <div className="agent-studio-editor__temporary-attachments">
        {pendingTemporaryFiles.map((file,index) => <span key={`${file.fileName}-${index}`}><Icon icon="document" /> {file.fileName}</span>)}
        <Button type="button" icon="cross" minimal small disabled={testingAgent || readingAttachment}
          aria-label={i18n.t("agentStudio.knowledgeClearTemporary")} onClick={() => { void Promise.resolve(onClearTemporaryFiles?.()).catch(error => setAttachmentError(String(error instanceof Error ? error.message : error))); }} />
      </div> : null}
      {images.length ? <div className="agent-studio-editor__image-attachments">
        {images.map(image => <div className="agent-studio-editor__image-attachment" key={image.id}>
          <img src={image.url} alt={image.name} title={image.name} />
          <Button icon="cross" small minimal type="button" disabled={testingAgent || readingAttachment}
            aria-label={`${i18n.t("agentStudio.removeImageAttachment")} ${image.name}`}
            onClick={() => setImages(current => current.filter(item => item.id !== image.id))} />
        </div>)}
      </div> : null}
      {attachment || attachmentError ? (
        <div className="agent-studio-editor__attachment-area">
          {attachment ? (
            <div className="agent-studio-editor__attachment-card">
              <span className="agent-studio-editor__attachment-icon"><Icon icon="document" /></span>
              <span className="agent-studio-editor__attachment-copy">
                <strong title={attachment.fileName}>{attachment.fileName}</strong>
                <small>{attachment.format.toUpperCase()} · {(attachment.sizeBytes / 1024 / 1024).toFixed(1)} MB</small>
                {attachment.archivedResourceId ? <small>{i18n.t("agentStudio.audioAttachmentArchived")}</small> : null}
              </span>
              <Button
                aria-label={i18n.t("agentStudio.removeAudioAttachment")}
                className="agent-studio-editor__attachment-remove"
                icon="cross"
                minimal
                small
                type="button"
                onClick={() => setAttachment(null)}
              />
            </div>
          ) : null}
          {attachmentError ? <span className="agent-studio-editor__attachment-error" role="alert">{attachmentError}</span> : null}
        </div>
      ) : null}
      <div className="agent-studio-editor__command-row">
        <Button
          aria-label={i18n.t("agentStudio.attachMedia")}
          className="agent-studio-editor__command-add"
          icon="plus"
          loading={readingAttachment}
          minimal
          small
          title={i18n.t("agentStudio.attachMedia")}
          disabled={testingAgent || readingAttachment || voiceModeState !== "idle"}
          type="button"
          onClick={() => fileInputRef.current?.click()}
        />
        <TextArea
          aria-label={i18n.t("agentStudio.question")}
          autoResize
          className="agent-studio-editor__command-input"
          fill
          onChange={(event) => onPreviewInputChange(event.currentTarget.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          readOnly={voiceModeState !== "idle"}
          rows={1}
          value={previewInput}
        />
        <Button
          aria-label={i18n.t("agentStudio.recordVoice")}
          className="agent-studio-editor__command-voice"
          icon={<VoiceInputIcon />}
          minimal
          onClick={voiceModeState === "idle" ? onEnterVoiceMode : undefined}
          small
          type="button"
        />
        {voiceModeState !== "idle" ? (
          <Button
            aria-label={i18n.t("agentStudio.exitVoiceMode")}
            className="agent-studio-editor__command-exit-voice"
            icon="cross"
            intent="primary"
            minimal
            small
            type="button"
            onClick={onExitVoiceMode}
          />
        ) : canSubmit ? (
          <Button
            aria-label={i18n.t("agentStudio.sendQuestion")}
            className="agent-studio-editor__command-send"
            icon="arrow-up"
            intent="primary"
            loading={testingAgent}
            disabled={readingAttachment}
            minimal
            small
            type="submit"
          />
        ) : (
          <Button
            aria-label={i18n.t("agentStudio.enterVoiceMode")}
            className="agent-studio-editor__command-voice-mode"
            icon={<VoiceModeIcon />}
            intent="primary"
            minimal
            small
            type="button"
            onClick={onEnterVoiceMode}
          />
        )}
      </div>
    </form>
  );
}
