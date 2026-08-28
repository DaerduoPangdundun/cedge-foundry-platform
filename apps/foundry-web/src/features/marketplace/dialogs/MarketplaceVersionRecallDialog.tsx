import { Button, Callout, TextArea } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { MarketplaceProductVersion } from "../../../shared/types";

export function MarketplaceVersionRecallDialog({
  busy,
  onClose,
  onReasonChange,
  onSubmit,
  reason,
  version
}: {
  busy: boolean;
  onClose(): void;
  onReasonChange(reason: string): void;
  onSubmit(): void;
  reason: string;
  version: MarketplaceProductVersion;
}) {
  const i18n = useI18n();
  return (
    <div className="marketplace-dialog-backdrop" role="presentation">
      <form
        className="marketplace-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
        role="dialog"
        aria-modal="true"
        aria-label={i18n.t("marketplace.recallVersion")}
      >
        <div className="marketplace-dialog__heading">
          <div>
            <h2>{i18n.t("marketplace.recallVersion")}</h2>
            <p>{version.product.name} · v{version.version}</p>
          </div>
          <Button icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="marketplace-dialog__body">
          <Callout intent="danger">
            {i18n.t("marketplace.recallVersionDescription")}
          </Callout>
          <label>
            <span>{i18n.t("marketplace.recallReason")}</span>
            <TextArea
              autoFocus
              fill
              onChange={(event) => onReasonChange(event.currentTarget.value)}
              rows={4}
              value={reason}
            />
          </label>
        </div>
        <div className="marketplace-dialog__footer">
          <Button disabled={busy} onClick={onClose} text={i18n.t("common.cancel")} type="button" />
          <Button
            disabled={!reason.trim()}
            intent="danger"
            loading={busy}
            text={i18n.t("marketplace.createRecallDraft")}
            type="submit"
          />
        </div>
      </form>
    </div>
  );
}
