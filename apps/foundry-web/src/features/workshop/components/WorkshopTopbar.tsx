import { Button } from "@blueprintjs/core";
import { useMemo, useRef } from "react";
import {
  useProductContextActions,
  useProductContextCrumb
} from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import type { WorkshopPublishApprovalRecord } from "#shared/workshop";
import type { WorkshopSaveStatus } from "../workshopTypes";

type WorkshopTopbarHandlers = {
  onAppTitleChange: (title: string) => void;
  onPublishDraft: () => void;
  onRequestPublishApproval: () => void;
  onSaveDraft: () => void;
  onShare: () => void;
  onTogglePreview: () => void;
};

export function WorkshopTopbar({
  activeDraftId,
  appTitle,
  previewMode,
  publishApprovalRequired,
  publishApprovalStatus,
  saveStatus,
  shareEnabled,
  savingOrPublishing,
  onAppTitleChange,
  onPublishDraft,
  onRequestPublishApproval,
  onSaveDraft,
  onShare,
  onTogglePreview
}: {
  activeDraftId: string;
  appTitle: string;
  previewMode: boolean;
  publishApprovalRequired: boolean;
  publishApprovalStatus: WorkshopPublishApprovalRecord["status"] | null;
  saveStatus: WorkshopSaveStatus;
  shareEnabled: boolean;
  savingOrPublishing: boolean;
  onAppTitleChange: (title: string) => void;
  onPublishDraft: () => void;
  onRequestPublishApproval: () => void;
  onSaveDraft: () => void;
  onShare: () => void;
  onTogglePreview: () => void;
}) {
  const i18n = useI18n();
  const handlersRef = useRef<WorkshopTopbarHandlers>({
    onAppTitleChange,
    onPublishDraft,
    onRequestPublishApproval,
    onSaveDraft,
    onShare,
    onTogglePreview
  });
  handlersRef.current = {
    onAppTitleChange,
    onPublishDraft,
    onRequestPublishApproval,
    onSaveDraft,
    onShare,
    onTogglePreview
  };

  const publishDisabled = savingOrPublishing ||
    !activeDraftId ||
    publishApprovalStatus === "pending" ||
    publishApprovalStatus === "rejected" ||
    (publishApprovalRequired && publishApprovalStatus !== "approved");
  const approvalActionTitle = savingOrPublishing
    ? i18n.t("workshop.savingDraft")
    : saveStatus === "requestingApproval"
      ? i18n.t("workshop.requestingApproval")
      : !activeDraftId
        ? i18n.t("workshop.saveBeforeApproval")
        : publishApprovalStatus === "pending"
          ? i18n.t("workshop.approval.pending")
          : publishApprovalStatus === "rejected"
            ? i18n.t("workshop.approval.rejected")
            : i18n.t("workshop.requestApproval");
  const publishActionTitle = savingOrPublishing
    ? saveStatus === "publishing" ? i18n.t("workshop.publishingDraft") : i18n.t("workshop.savingDraft")
    : !activeDraftId
      ? i18n.t("workshop.saveBeforePublish")
      : publishApprovalStatus === "pending"
        ? i18n.t("workshop.approval.pending")
        : publishApprovalStatus === "rejected"
          ? i18n.t("workshop.approval.rejected")
          : publishApprovalRequired && publishApprovalStatus !== "approved"
            ? i18n.t("workshop.approval.required")
            : i18n.t("workshop.publish");

  const crumb = useMemo(() => (
    <div className="workshop-context-title-line">
      <input
        aria-label={i18n.t("workshop.appTitle")}
        className="workshop-title-input"
        placeholder={i18n.t("workshop.untitledApp")}
        title={`${i18n.t("workshop.renameApp")}: ${appTitle}`}
        value={appTitle}
        onChange={(event) => handlersRef.current.onAppTitleChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </div>
  ), [appTitle, i18n]);

  const actions = useMemo(() => (
    <div className="workshop-context-actions">
      <Button
        className="workshop-save-draft-action"
        disabled={savingOrPublishing}
        icon="floppy-disk"
        loading={saveStatus === "saving"}
        outlined
        small
        title={i18n.t("workshop.saveDraft")}
        onClick={() => handlersRef.current.onSaveDraft()}
      >
        {i18n.t("workshop.saveDraft")}
      </Button>
      <Button
        className="workshop-request-approval-action"
        disabled={savingOrPublishing || !activeDraftId || publishApprovalStatus === "pending"}
        icon={saveStatus === "requestingApproval" ? "refresh" : "endorsed"}
        outlined
        small
        title={approvalActionTitle}
        onClick={() => handlersRef.current.onRequestPublishApproval()}
      >
        {i18n.t("workshop.requestApproval")}
      </Button>
      <Button
        className="workshop-publish-action"
        disabled={publishDisabled}
        icon="cloud-upload"
        intent="primary"
        loading={saveStatus === "publishing"}
        small
        title={publishActionTitle}
        onClick={() => handlersRef.current.onPublishDraft()}
      >
        {i18n.t("workshop.publish")}
      </Button>
      <Button className="workshop-view-toggle" small outlined rightIcon={previewMode ? "edit" : "play"} title={previewMode ? i18n.t("workshop.edit") : i18n.t("workshop.view")} onClick={() => handlersRef.current.onTogglePreview()}>
        {previewMode ? i18n.t("workshop.edit") : i18n.t("workshop.view")}
      </Button>
      <Button
        small
        minimal
        disabled={!shareEnabled}
        icon="share"
        onClick={() => handlersRef.current.onShare()}
        title={shareEnabled ? i18n.t("workshop.share") : i18n.t("workshop.share.publishFirst")}
      >
        {i18n.t("workshop.share")}
      </Button>
    </div>
  ), [
    activeDraftId,
    i18n,
    previewMode,
    publishApprovalRequired,
    publishApprovalStatus,
    publishDisabled,
    saveStatus,
    shareEnabled,
    savingOrPublishing
  ]);

  useProductContextCrumb(crumb);
  useProductContextActions(actions);

  return null;
}
