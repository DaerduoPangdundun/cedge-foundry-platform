import { Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { WorkshopPublishApprovalRecord } from "#shared/workshop";

type WorkshopDraftOperationStatus = "idle" | "loading" | "saving" | "saved" | "publishing" | "published" | "error";

export function WorkshopDraftStatusTags({
  approval,
  approvalRequired,
  status,
}: {
  approval: WorkshopPublishApprovalRecord | null;
  approvalRequired: boolean;
  status: WorkshopDraftOperationStatus;
}) {
  const i18n = useI18n();
  const draftStateLabel = status === "saved"
    ? i18n.t("workshop.status.saved")
    : i18n.t("workshop.status.draft");
  const approvalStatusLabel = approval
    ? {
        approved: i18n.t("workshop.approval.approved"),
        pending: i18n.t("workshop.approval.pending"),
        rejected: i18n.t("workshop.approval.rejected"),
      }[approval.status]
    : null;
  const approvalStatusIcon = approval?.status === "approved"
    ? "tick-circle"
    : approval?.status === "rejected"
      ? "cross-circle"
      : "time";
  const approvalStatusIntent = approval?.status === "approved"
    ? "success"
    : approval?.status === "rejected"
      ? "danger"
      : "warning";

  return <>
    <Tag minimal icon={status === "saved" ? "cloud-upload" : "edit"}>{draftStateLabel}</Tag>
    {approvalStatusLabel ? (
      <Tag intent={approvalStatusIntent} minimal icon={approvalStatusIcon}>{approvalStatusLabel}</Tag>
    ) : approvalRequired ? (
      <Tag intent="warning" minimal icon="lock">{i18n.t("workshop.approval.required")}</Tag>
    ) : null}
  </>;
}
