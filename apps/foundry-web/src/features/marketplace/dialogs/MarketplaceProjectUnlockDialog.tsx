import { Button, Callout, InputGroup, TextArea } from "@blueprintjs/core";
import type { FormEvent } from "react";
import type { MarketplaceInstallation } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";

interface MarketplaceProjectUnlockDialogProps {
  busy: boolean;
  confirmation: string;
  installation: MarketplaceInstallation;
  reason: string;
  onClose(): void;
  onConfirmationChange(value: string): void;
  onReasonChange(value: string): void;
  onSubmit(): void;
}

export function MarketplaceProjectUnlockDialog({
  busy,
  confirmation,
  installation,
  reason,
  onClose,
  onConfirmationChange,
  onReasonChange,
  onSubmit,
}: MarketplaceProjectUnlockDialogProps) {
  const i18n = useI18n();
  const confirmed = confirmation.trim().toLowerCase() === "unlock project";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reason.trim() && confirmed) onSubmit();
  }
  return (
    <div className="marketplace-dialog-backdrop" role="presentation">
      <form aria-modal="true" className="marketplace-dialog" onSubmit={submit} role="dialog">
        <div className="marketplace-dialog__heading">
          <div>
            <h2>{i18n.t("marketplace.unlockProjectTitle")}</h2>
            <p>
              {installation.projectName} · {installation.productName} v{installation.version}
            </p>
          </div>
          <Button icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="marketplace-dialog__body marketplace-dialog__body--single">
          <Callout icon="unlock" intent="warning">
            {i18n.t("marketplace.unlockProjectWarning")}
          </Callout>
          <label>
            <span>{i18n.t("marketplace.unlockProjectReason")}</span>
            <TextArea fill onChange={(event) => onReasonChange(event.currentTarget.value)} rows={3} value={reason} />
          </label>
          <label>
            <span>{i18n.t("marketplace.unlockProjectConfirmation")}</span>
            <InputGroup
              autoComplete="off"
              onChange={(event) => onConfirmationChange(event.currentTarget.value)}
              placeholder="unlock project"
              value={confirmation}
            />
            <small>{i18n.t("marketplace.unlockProjectConfirmationHelp")}</small>
          </label>
        </div>
        <div className="marketplace-dialog__footer">
          <Button onClick={onClose} text={i18n.t("common.cancel")} type="button" />
          <Button
            disabled={busy || !reason.trim() || !confirmed}
            intent="warning"
            loading={busy}
            text={i18n.t("marketplace.unlockProject")}
            type="submit"
          />
        </div>
      </form>
    </div>
  );
}
