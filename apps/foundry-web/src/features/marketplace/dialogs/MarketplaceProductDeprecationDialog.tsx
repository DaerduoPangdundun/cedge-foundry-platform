import { Button, Callout, HTMLSelect, TextArea } from "@blueprintjs/core";
import { useState, type FormEvent } from "react";
import type {
  MarketplaceProduct,
  MarketplaceProductDeprecationRequest
} from "../../../shared/types";
import { useI18n } from "../../../i18n/context";

interface MarketplaceProductDeprecationDialogProps {
  busy: boolean;
  product: MarketplaceProduct;
  replacementProducts: MarketplaceProduct[];
  onClose(): void;
  onSubmit(request: MarketplaceProductDeprecationRequest): void;
}

export function MarketplaceProductDeprecationDialog({
  busy,
  product,
  replacementProducts,
  onClose,
  onSubmit
}: MarketplaceProductDeprecationDialogProps) {
  const i18n = useI18n();
  const [reason, setReason] = useState("");
  const [replacementProductId, setReplacementProductId] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason.trim()) return;
    onSubmit({
      reason: reason.trim(),
      ...(replacementProductId ? { replacementProductId } : {})
    });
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
            <h2>{i18n.t("marketplace.deprecateProductTitle")}</h2>
            <p>{product.name}</p>
          </div>
          <Button icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="marketplace-dialog__body marketplace-dialog__body--single">
          <Callout icon="warning-sign" intent="warning">
            {i18n.t("marketplace.deprecateProductWarning")}
          </Callout>
          <label>
            <span>{i18n.t("marketplace.deprecationReason")}</span>
            <TextArea
              fill
              onChange={(event) => setReason(event.currentTarget.value)}
              rows={4}
              value={reason}
            />
          </label>
          <label>
            <span>{i18n.t("marketplace.replacementProduct")}</span>
            <HTMLSelect
              fill
              onChange={(event) => setReplacementProductId(event.currentTarget.value)}
              value={replacementProductId}
            >
              <option value="">{i18n.t("marketplace.noReplacementProduct")}</option>
              {replacementProducts.map((replacement) => (
                <option key={replacement.productId} value={replacement.productId}>
                  {replacement.name} · v{replacement.version}
                </option>
              ))}
            </HTMLSelect>
          </label>
        </div>
        <div className="marketplace-dialog__footer">
          <Button onClick={onClose} text={i18n.t("common.cancel")} type="button" />
          <Button
            disabled={busy || !reason.trim()}
            intent="danger"
            loading={busy}
            text={i18n.t("marketplace.createDeprecationDraft")}
            type="submit"
          />
        </div>
      </form>
    </div>
  );
}
