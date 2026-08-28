import { Button, InputGroup, TextArea } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { MarketplaceStoreAuthoringRequest } from "../../../shared/types";

export function MarketplaceStoreAuthoringDialog({
  busy,
  onClose,
  onSubmit
}: {
  busy: boolean;
  onClose(): void;
  onSubmit(request: MarketplaceStoreAuthoringRequest): void;
}) {
  const i18n = useI18n();
  const [request, setRequest] = useState<MarketplaceStoreAuthoringRequest>({
    storeId: "",
    name: "",
    description: "",
    tags: []
  });
  const valid = Boolean(
    request.storeId?.trim()
    && request.name?.trim()
    && request.description?.trim()
  );
  return (
    <div className="marketplace-dialog-backdrop" role="presentation">
      <form
        className="marketplace-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) onSubmit(request);
        }}
        role="dialog"
        aria-modal="true"
        aria-label={i18n.t("marketplace.createStore")}
      >
        <div className="marketplace-dialog__heading">
          <div>
            <h2>{i18n.t("marketplace.createStore")}</h2>
            <p>{i18n.t("marketplace.createStoreDescription")}</p>
          </div>
          <Button icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="marketplace-dialog__body marketplace-install-fields">
          <label>
            <span>{i18n.t("marketplace.storeId")}</span>
            <InputGroup
              autoFocus
              onChange={(event) => setRequest((current) => ({
                ...current,
                storeId: event.currentTarget.value.toLowerCase().replace(/[^a-z0-9-]/gu, "-")
              }))}
              value={request.storeId}
            />
          </label>
          <label>
            <span>{i18n.t("marketplace.storeName")}</span>
            <InputGroup
              onChange={(event) => setRequest((current) => ({
                ...current,
                name: event.currentTarget.value
              }))}
              value={request.name}
            />
          </label>
          <label>
            <span>{i18n.t("marketplace.storeDescription")}</span>
            <TextArea
              fill
              onChange={(event) => setRequest((current) => ({
                ...current,
                description: event.currentTarget.value
              }))}
              rows={3}
              value={request.description}
            />
          </label>
        </div>
        <div className="marketplace-dialog__footer">
          <Button disabled={busy} onClick={onClose} text={i18n.t("common.cancel")} type="button" />
          <Button
            disabled={!valid}
            intent="primary"
            loading={busy}
            text={i18n.t("marketplace.createReviewDraft")}
            type="submit"
          />
        </div>
      </form>
    </div>
  );
}
