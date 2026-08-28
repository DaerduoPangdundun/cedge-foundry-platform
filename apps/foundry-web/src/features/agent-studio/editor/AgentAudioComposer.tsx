import { Button, Icon, TextArea } from "@blueprintjs/core";
import { useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";
import type { AipChatContentPart } from "#shared/aip-control";
import { useI18n } from "../../../i18n/context";
import { appendAgentAudioAnalysis, archiveAgentAudioAttachment } from "../services/agentAudioArchive";

const MAX_AUDIO_FILE_BYTES = 20 * 1024 * 1024;
const AUDIO_FILE_ACCEPT = ".wav,.mp3,.m4a,.aac,.flac,.ogg,.opus,.webm,.mp4,audio/*,video/mp4";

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
  const canSubmit = Boolean(previewInput.trim() || attachment);

  async function selectAudio(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setAttachmentError(null);
    const isAudio = file.type.startsWith("audio/") || /\.(wav|mp3|m4a|aac|flac|ogg|opus|webm)$/i.test(file.name);
    const isMp4Video = file.type === "video/mp4" || /\.mp4$/i.test(file.name);
    if (!isAudio && !isMp4Video) {
      setAttachmentError(i18n.t("agentStudio.audioAttachmentUnsupported"));
      return;
    }
    if (file.size > MAX_AUDIO_FILE_BYTES) {
      setAttachmentError(i18n.t("agentStudio.audioAttachmentTooLarge"));
      return;
    }
    setReadingAttachment(true);
    try {
      setAttachment({
        data: await readFileAsBase64(file),
        fileName: file.name,
        format: audioFormat(file),
        mimeType: file.type || `audio/${audioFormat(file)}`,
        sizeBytes: file.size,
        transport: isMp4Video ? "video" : "audio"
      });
    } catch {
      setAttachmentError(i18n.t("agentStudio.audioAttachmentReadFailed"));
    } finally {
      setReadingAttachment(false);
    }
  }

  async function submit(event?: FormEvent): Promise<void> {
    event?.preventDefault();
    if (!canSubmit || testingAgent || readingAttachment) return;
    if (!attachment) {
      await onRunAgentTest();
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
        contentParts: attachment.transport === "video"
          ? [{
              type: "video_url",
              video_url: { url: `data:${attachment.mimeType};base64,${attachment.data}` }
            }]
          : [{
              type: "input_audio",
              input_audio: { data: attachment.data, format: attachment.format }
            }],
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
    <form className="agent-studio-editor__command" onSubmit={(event) => void submit(event)}>
      <input
        accept={AUDIO_FILE_ACCEPT}
        aria-label={i18n.t("agentStudio.chooseAudioFile")}
        className="agent-studio-editor__audio-file-input"
        onChange={(event) => void selectAudio(event)}
        ref={fileInputRef}
        type="file"
      />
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
          aria-label={i18n.t("agentStudio.uploadRecording")}
          className="agent-studio-editor__command-add"
          icon="plus"
          loading={readingAttachment}
          minimal
          small
          title={i18n.t("agentStudio.uploadRecording")}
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
