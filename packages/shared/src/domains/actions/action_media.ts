/** Action attachment and media upload references; credentials remain owned by their native services. */
export interface ActionAttachmentReference {
  kind: "action_attachment";
  attachmentId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
}

export interface ActionAttachmentUploadResponse {
  ok: true;
  kind: "action_attachment_upload";
  attachment: ActionAttachmentReference;
  expiresAt: string;
}

export interface ActionMediaUploadReference {
  kind: "action_media_upload";
  uploadId: string;
  mediaSourceRid: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
}

export interface ActionMediaReference {
  kind: "media_reference";
  mediaId: string;
  uploadId: string;
  mediaSourceRid: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
}

export interface ActionMediaUploadResponse {
  ok: true;
  kind: "action_media_upload";
  media: ActionMediaUploadReference;
  expiresAt: string;
}
