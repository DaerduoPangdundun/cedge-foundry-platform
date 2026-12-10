// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { HTMLSelect } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type {
  ActionAttachmentReference,
  ActionMediaUploadReference,
  ActionParameterOption
} from "#shared/actions";
import type { ActionParameter, ActionType } from "../../../shared/types";
import type { WorkshopResourceBinding } from "../model";
import {
  loadWorkshopActionParameterOptions,
  uploadWorkshopActionAttachment,
  uploadWorkshopActionMedia
} from "../clients/workshopClient";
import { useI18n } from "../../../i18n/context";

const ACTION_ATTACHMENT_MAX_BYTES = 200 * 1024 * 1024;

export function WorkshopActionParameterControl({
  action,
  autoFocus,
  disabled,
  multiline,
  parameter,
  resourceBinding,
  values,
  value,
  onChange,
  stopPropagation
}: {
  action: ActionType;
  autoFocus?: boolean;
  disabled?: boolean;
  multiline?: boolean;
  parameter: ActionParameter;
  resourceBinding: WorkshopResourceBinding | null;
  values: Record<string, string>;
  value: string;
  onChange: (value: string) => void;
  stopPropagation?: boolean;
}) {
  const i18n = useI18n();
  const [options, setOptions] = useState<ActionParameterOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [attachmentError, setAttachmentError] = useState("");
  const dynamicDropdown = Boolean(parameter.dropdown);
  const dependencyKey = JSON.stringify(values);

  useEffect(() => {
    if (!dynamicDropdown || !resourceBinding) {
      setOptions([]);
      setFailed(dynamicDropdown && !resourceBinding);
      return;
    }
    let active = true;
    setLoading(true);
    setFailed(false);
    void loadWorkshopActionParameterOptions({
      actionTypeId: action.id,
      binding: resourceBinding,
      parameterId: parameter.id,
      request: { parameters: values, limit: 100 }
    }).then((response) => {
      if (!active) return;
      setOptions(response.options);
      setFailed(false);
    }).catch(() => {
      if (!active) return;
      setOptions([]);
      setFailed(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [action.id, dependencyKey, dynamicDropdown, parameter.id, resourceBinding]);

  useEffect(() => {
    if (!dynamicDropdown || loading || value || !parameter.required || options.length !== 1) return;
    onChange(String(options[0]!.value));
  }, [dynamicDropdown, loading, onChange, options, parameter.required, value]);

  const selectOptions = dynamicDropdown
    ? options.map((option) => ({ value: String(option.value), label: option.label }))
    : (parameter.enumValues ?? []).map((option) => ({ value: option, label: option }));
  const select = dynamicDropdown
    || parameter.inputMode === "multiple_choice"
    || Boolean(parameter.enumValues?.length);
  const common = {
    autoFocus,
    disabled: disabled || parameter.inputMode === "read_only",
    value,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange(event.currentTarget.value),
    onClick: stopPropagation
      ? (event: React.MouseEvent<HTMLInputElement | HTMLTextAreaElement>) => event.stopPropagation()
      : undefined
  };
  if (parameter.type === "attachment") {
    const attachments = attachmentReferences(value);
    return (
      <div className="workshop-action-attachment-control">
        <input
          aria-label={parameter.label ?? parameter.id}
          disabled={disabled || attachmentUploading || parameter.inputMode === "read_only" || !resourceBinding}
          multiple={parameter.allowMultiple === true}
          type="file"
          onClick={stopPropagation ? (event) => event.stopPropagation() : undefined}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            if (!resourceBinding || !files.length) return;
            if (files.some((file) => file.size > ACTION_ATTACHMENT_MAX_BYTES)) {
              setAttachmentError(i18n.t("workshop.actionParameter.attachmentTooLarge"));
              return;
            }
            setAttachmentUploading(true);
            setAttachmentError("");
            void Promise.all(files.map((file) => uploadWorkshopActionAttachment({
              actionTypeId: action.id,
              binding: resourceBinding,
              file,
              parameterId: parameter.id
            }))).then((responses) => {
              const next = parameter.allowMultiple
                ? [...attachments, ...responses.map((response) => response.attachment)]
                : [responses[0]!.attachment];
              onChange(JSON.stringify(parameter.allowMultiple ? next : next[0]));
            }).catch((error) => {
              setAttachmentError(error instanceof Error ? error.message : String(error));
            }).finally(() => setAttachmentUploading(false));
          }}
        />
        {attachmentUploading ? <small>{i18n.t("workshop.actionParameter.uploadingAttachment")}</small> : null}
        {attachments.map((attachment) => (
          <span key={attachment.attachmentId}>
            {attachment.fileName} ({formatBytes(attachment.sizeBytes)})
            <button
              disabled={disabled}
              type="button"
              onClick={() => {
                const next = attachments.filter((item) => item.attachmentId !== attachment.attachmentId);
                onChange(next.length
                  ? JSON.stringify(parameter.allowMultiple ? next : next[0])
                  : "");
              }}
            >
              {i18n.t("workshop.actionParameter.remove")}
            </button>
          </span>
        ))}
        {attachmentError ? <small role="alert">{attachmentError}</small> : null}
        {!resourceBinding ? <small>{i18n.t("workshop.actionParameter.governedUploadOnly")}</small> : null}
      </div>
    );
  }
  if (parameter.type === "media_reference") {
    const media = mediaUploadReference(value);
    return (
      <div className="workshop-action-attachment-control">
        <input
          accept="audio/*,image/*,video/*,application/pdf"
          aria-label={parameter.label ?? parameter.id}
          disabled={disabled || attachmentUploading || parameter.inputMode === "read_only" || !resourceBinding}
          type="file"
          onClick={stopPropagation ? (event) => event.stopPropagation() : undefined}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!resourceBinding || !file) return;
            if (file.size > ACTION_ATTACHMENT_MAX_BYTES) {
              setAttachmentError(i18n.t("workshop.actionParameter.mediaTooLarge"));
              return;
            }
            setAttachmentUploading(true);
            setAttachmentError("");
            void uploadWorkshopActionMedia({
              actionTypeId: action.id,
              binding: resourceBinding,
              file,
              parameterId: parameter.id
            }).then((response) => {
              onChange(JSON.stringify(response.media));
            }).catch((error) => {
              setAttachmentError(error instanceof Error ? error.message : String(error));
            }).finally(() => setAttachmentUploading(false));
          }}
        />
        {attachmentUploading ? <small>{i18n.t("workshop.actionParameter.stagingMedia")}</small> : null}
        {media ? (
          <span>
            {media.fileName} ({formatBytes(media.sizeBytes)})
            <button disabled={disabled} type="button" onClick={() => onChange("")}>{i18n.t("workshop.actionParameter.remove")}</button>
          </span>
        ) : null}
        <small>{i18n.t("workshop.actionParameter.mediaCommitHelp", {
          destination: parameter.mediaSourceRid ?? i18n.t("workshop.actionParameter.governedMediaSet")
        })}</small>
        {attachmentError ? <small role="alert">{attachmentError}</small> : null}
      </div>
    );
  }
  if (select) {
    return (
      <HTMLSelect
        autoFocus={autoFocus}
        disabled={disabled || parameter.inputMode === "read_only" || loading || failed}
        fill
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onClick={stopPropagation ? (event) => event.stopPropagation() : undefined}
      >
        <option value="">{loading
          ? i18n.t("workshop.actionParameter.loadingOptions")
          : failed ? i18n.t("workshop.actionParameter.optionsUnavailable") : ""}</option>
        {selectOptions.map((option) => (
          <option key={`${option.value}:${option.label}`} value={option.value}>{option.label}</option>
        ))}
      </HTMLSelect>
    );
  }
  return multiline ? <textarea {...common} /> : <input {...common} />;
}

function attachmentReferences(value: string): ActionAttachmentReference[] {
  if (!value.trim()) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    const values = Array.isArray(parsed) ? parsed : [parsed];
    return values.filter((item): item is ActionAttachmentReference => (
      Boolean(item)
      && typeof item === "object"
      && (item as ActionAttachmentReference).kind === "action_attachment"
      && typeof (item as ActionAttachmentReference).attachmentId === "string"
    ));
  } catch {
    return [];
  }
}

function mediaUploadReference(value: string): ActionMediaUploadReference | undefined {
  if (!value.trim()) return undefined;
  try {
    const parsed = JSON.parse(value) as ActionMediaUploadReference;
    return parsed?.kind === "action_media_upload" && typeof parsed.uploadId === "string"
      ? parsed
      : undefined;
  } catch {
    return undefined;
  }
}

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}
