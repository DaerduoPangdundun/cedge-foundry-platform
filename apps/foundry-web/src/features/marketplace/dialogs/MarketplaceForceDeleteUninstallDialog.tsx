import {
  Button,
  Callout,
  Icon,
  InputGroup,
  Tag,
  TextArea
} from "@blueprintjs/core";
import type { FormEvent } from "react";
import type { MarketplaceInstallation } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";

interface MarketplaceForceDeleteUninstallDialogProps {
  busy: boolean;
  confirmation: string;
  installation: MarketplaceInstallation;
  reason: string;
  onClose(): void;
  onConfirmationChange(confirmation: string): void;
  onReasonChange(reason: string): void;
  onSubmit(): void;
}

export function MarketplaceForceDeleteUninstallDialog({
  busy,
  confirmation,
  installation,
  reason,
  onClose,
  onConfirmationChange,
  onReasonChange,
  onSubmit
}: MarketplaceForceDeleteUninstallDialogProps) {
  const i18n = useI18n();
  const confirmed = confirmation.trim().toLowerCase() === "force delete installation";
  const resources = installation.uninstall?.resources ?? [];
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reason.trim() && confirmed) onSubmit();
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
            <h2>{i18n.t("marketplace.forceDeleteUninstallTitle")}</h2>
            <p>{installation.productName} · v{installation.version}</p>
          </div>
          <Button icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="marketplace-dialog__body marketplace-dialog__body--single">
          <Callout icon="warning-sign" intent="danger">
            {i18n.t("marketplace.forceDeleteUninstallWarning")}
          </Callout>
          <section className="marketplace-uninstall-preview">
            <h3>{i18n.t("marketplace.forceDeleteRetainedResources")}</h3>
            <ul>
              {resources.map((resource) => (
                <li key={`${resource.kind}:${resource.resourceId}`}>
                  <Icon icon={resource.kind === "runtime_plugin" ? "application" : "cube"} />
                  <span>
                    <strong>{resource.resourceName}</strong>
                    <small>{resource.kind} · {resource.resourceId}</small>
                  </span>
                  <Tag minimal intent={resource.status === "failed" ? "danger" : "warning"}>
                    {resource.status}
                  </Tag>
                </li>
              ))}
            </ul>
          </section>
          <label>
            <span>{i18n.t("marketplace.forceDeleteReason")}</span>
            <TextArea
              fill
              onChange={(event) => onReasonChange(event.currentTarget.value)}
              rows={3}
              value={reason}
            />
          </label>
          <label>
            <span>{i18n.t("marketplace.forceDeleteConfirmation")}</span>
            <InputGroup
              autoComplete="off"
              onChange={(event) => onConfirmationChange(event.currentTarget.value)}
              placeholder="force delete installation"
              value={confirmation}
            />
            <small>{i18n.t("marketplace.forceDeleteConfirmationHelp")}</small>
          </label>
        </div>
        <div className="marketplace-dialog__footer">
          <Button onClick={onClose} text={i18n.t("common.cancel")} type="button" />
          <Button
            disabled={busy || !reason.trim() || !confirmed}
            intent="danger"
            loading={busy}
            text={i18n.t("marketplace.forceDeleteUninstall")}
            type="submit"
          />
        </div>
      </form>
    </div>
  );
}
