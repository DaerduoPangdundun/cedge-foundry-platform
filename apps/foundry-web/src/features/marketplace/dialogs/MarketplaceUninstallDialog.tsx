import {
  Button,
  Callout,
  Icon,
  InputGroup,
  Spinner,
  TextArea
} from "@blueprintjs/core";
import type { FormEvent } from "react";
import type {
  MarketplaceInstallation,
  MarketplaceUninstallPreviewResponse
} from "../../../shared/types";
import { useI18n } from "../../../i18n/context";

interface MarketplaceUninstallDialogProps {
  authorizationBlocked?: boolean;
  busy: boolean;
  confirmation: string;
  installation: MarketplaceInstallation;
  preview: MarketplaceUninstallPreviewResponse | null;
  previewLoading: boolean;
  reason: string;
  onClose(): void;
  onConfirmationChange(confirmation: string): void;
  onReasonChange(reason: string): void;
  onSubmit(): void;
}

export function MarketplaceUninstallDialog({
  authorizationBlocked = false,
  busy,
  confirmation,
  installation,
  preview,
  previewLoading,
  reason,
  onClose,
  onConfirmationChange,
  onReasonChange,
  onSubmit
}: MarketplaceUninstallDialogProps) {
  const i18n = useI18n();
  const confirmed = confirmation.trim().toLowerCase() === "delete installation";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!authorizationBlocked && reason.trim() && confirmed && preview) onSubmit();
  }
  return (
    <div className="marketplace-dialog-backdrop" role="presentation">
      <form
        aria-modal="true"
        className="marketplace-dialog"
        onSubmit={submit}
        role="dialog"
      >
        <div className="marketplace-dialog__heading">
          <div>
            <h2>{i18n.t("marketplace.uninstallTitle")}</h2>
            <p>{installation.productName} · v{installation.version}</p>
          </div>
          <Button icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="marketplace-dialog__body marketplace-dialog__body--single">
          <Callout icon="warning-sign" intent="warning">
            {i18n.t("marketplace.uninstallReviewWarning")}
          </Callout>
          {authorizationBlocked ? (
            <Callout icon="lock" intent="danger">
              {i18n.t("marketplace.uninstallOntologyEditRequired")}
            </Callout>
          ) : null}
          {preview?.dependencyBlockers?.length ? (
            <Callout intent="danger">
              {i18n.t("marketplace.uninstallDependencyBlocked", {
                products: preview.dependencyBlockers
                  .map((blocker) => `${blocker.downstreamProductName} v${blocker.downstreamVersion}`)
                  .join(", ")
              })}
              <ul>
                {preview.dependencyBlockers.map((blocker) => (
                  <li key={`${blocker.downstreamInstallationId}:${blocker.source}`}>
                    {blocker.reason}
                  </li>
                ))}
              </ul>
            </Callout>
          ) : null}
          <section className="marketplace-uninstall-preview">
            <h3>{i18n.t("marketplace.uninstallResources")}</h3>
            {previewLoading ? (
              <div className="marketplace-uninstall-preview__loading">
                <Spinner size={18} />
                <span>{i18n.t("marketplace.uninstallPreviewLoading")}</span>
              </div>
            ) : preview ? (
              <ul>
                {preview.resources.map((resource) => (
                  <li key={`${resource.kind}:${resource.resourceId}`}>
                    <Icon icon={resource.kind === "runtime_plugin" ? "application" : "cube"} />
                    <span>
                      <strong>{resource.resourceName}</strong>
                      <small>{resource.kind} · {resource.resourceId}</small>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Callout intent="danger">
                {i18n.t("marketplace.uninstallPreviewFailed")}
              </Callout>
            )}
          </section>
          <label>
            <span>{i18n.t("marketplace.uninstallReason")}</span>
            <TextArea
              fill
              onChange={(event) => onReasonChange(event.currentTarget.value)}
              rows={3}
              value={reason}
            />
          </label>
          <label>
            <span>{i18n.t("marketplace.uninstallConfirmation")}</span>
            <InputGroup
              autoComplete="off"
              onChange={(event) => onConfirmationChange(event.currentTarget.value)}
              placeholder="delete installation"
              value={confirmation}
            />
            <small>{i18n.t("marketplace.uninstallConfirmationHelp")}</small>
          </label>
        </div>
        <div className="marketplace-dialog__footer">
          <Button onClick={onClose} text={i18n.t("common.cancel")} type="button" />
          <Button
            disabled={
              busy
              || authorizationBlocked
              || previewLoading
              || !preview
              || Boolean(preview?.dependencyBlockers?.length)
              || !reason.trim()
              || !confirmed
            }
            intent="danger"
            loading={busy}
            text={i18n.t("marketplace.createUninstallDraft")}
            type="submit"
          />
        </div>
      </form>
    </div>
  );
}
