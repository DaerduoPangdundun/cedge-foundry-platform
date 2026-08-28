import { Button, Callout, FileInput, Tag } from "@blueprintjs/core";
import { useState } from "react";
import "../../../styles/vendor/blueprint-file-input.scss";
import { useI18n } from "../../../i18n/context";
import type {
  MarketplaceProductImportPreviewResponse,
  MarketplaceProductTransferFile,
  MarketplaceStoreContentImportPreviewResponse,
  MarketplaceStore
} from "../../../shared/types";

export function MarketplaceProductTransferDialog({
  busy,
  onClose,
  onCreateDraft,
  onPreview,
  preview,
  store
}: {
  busy: boolean;
  onClose(): void;
  onCreateDraft(artifact: MarketplaceProductTransferFile): void;
  onPreview(artifact: MarketplaceProductTransferFile): void;
  preview: MarketplaceProductImportPreviewResponse | MarketplaceStoreContentImportPreviewResponse | null;
  store: MarketplaceStore;
}) {
  const i18n = useI18n();
  const [artifact, setArtifact] = useState<MarketplaceProductTransferFile | null>(null);
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);

  async function readFile(file: File | undefined) {
    setArtifact(null);
    setFileError(null);
    setFileName(file?.name ?? "");
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as MarketplaceProductTransferFile;
      if (
        parsed.schemaVersion !== "marketplace-product-transfer/v1"
        && parsed.schemaVersion !== "marketplace-store-content-transfer/v1"
      ) {
        throw new Error(i18n.t("marketplace.transferUnsupportedFile"));
      }
      setArtifact(parsed);
      onPreview(parsed);
    } catch (error) {
      setFileError(error instanceof Error
        ? error.message
        : i18n.t("marketplace.transferReadFailed"));
    }
  }

  return (
    <div className="marketplace-dialog-backdrop" role="presentation">
      <section
        aria-label={i18n.t("marketplace.importProduct")}
        aria-modal="true"
        className="marketplace-dialog marketplace-product-transfer"
        role="dialog"
      >
        <div className="marketplace-dialog__heading">
          <div>
            <h2>{i18n.t("marketplace.importProduct")}</h2>
            <p>{i18n.t("marketplace.importProductDescription", { store: store.name })}</p>
          </div>
          <Button disabled={busy} icon="cross" minimal onClick={onClose} />
        </div>
        <div className="marketplace-dialog__body marketplace-product-transfer__body">
          <Callout icon="shield" intent="primary">
            {i18n.t("marketplace.transferSignatureNotice")}
          </Callout>
          <FileInput
            buttonText={i18n.t("marketplace.chooseTransferFile")}
            fill
            hasSelection={Boolean(fileName)}
            inputProps={{ accept: ".json,.marketplace.json,application/json" }}
            onInputChange={(event) => void readFile(event.currentTarget.files?.[0])}
            text={fileName || i18n.t("marketplace.noTransferFileSelected")}
          />
          {fileError ? <Callout icon="error" intent="danger">{fileError}</Callout> : null}
          {preview && "products" in preview ? (
            <section className="marketplace-product-transfer__preview">
              <div>
                <span>{i18n.t("marketplace.transferProducts")}</span>
                <strong>{i18n.t("marketplace.productsCount", { count: preview.productCount })}</strong>
                <small>{preview.products.slice(0, 8).map((item) => `${item.product.name} v${item.product.version}`).join(" · ")}</small>
              </div>
              <div>
                <span>{i18n.t("marketplace.transferSourceStore")}</span>
                <strong>{preview.sourceStoreId}</strong>
                <small>{i18n.t("marketplace.transferSignatureVerified")}</small>
              </div>
              {preview.products.some((item) => item.recalled) ? (
                <Callout icon="warning-sign" intent="warning">
                  {i18n.t("marketplace.transferRecallRetained")}
                </Callout>
              ) : null}
            </section>
          ) : preview ? (
            <section className="marketplace-product-transfer__preview">
              <div>
                <span>{i18n.t("marketplace.transferProduct")}</span>
                <strong>{preview.product.name}</strong>
                <small>{preview.product.productId} · v{preview.product.version}</small>
              </div>
              <div>
                <span>{i18n.t("marketplace.transferSourceStore")}</span>
                <strong>{preview.source.sourceStoreId}</strong>
                <small>{preview.source.sourceOrganizationId ?? i18n.t("marketplace.transferSourceOrganizationUnknown")}</small>
              </div>
              <div>
                <span>{i18n.t("marketplace.transferStatus")}</span>
                <Tag intent={preview.recalled ? "danger" : "success"} minimal>
                  {preview.recalled
                    ? i18n.t("marketplace.versionRecalled")
                    : i18n.t("marketplace.transferSignatureVerified")}
                </Tag>
              </div>
              {preview.recalled ? (
                <Callout icon="warning-sign" intent="warning">
                  {i18n.t("marketplace.transferRecallRetained")}
                </Callout>
              ) : null}
            </section>
          ) : null}
        </div>
        <div className="marketplace-dialog__footer">
          <Button disabled={busy} onClick={onClose} text={i18n.t("common.cancel")} />
          <Button
            disabled={!artifact || !preview?.validation.ok}
            intent="primary"
            loading={busy}
            onClick={() => artifact && onCreateDraft(artifact)}
            text={preview && "products" in preview
              ? i18n.t("marketplace.createImportDrafts", { count: preview.productCount })
              : i18n.t("marketplace.createImportDraft")}
          />
        </div>
      </section>
    </div>
  );
}
