// @vitest-environment happy-dom

import { act, type ChangeEventHandler, type InputHTMLAttributes, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type {
  MarketplaceStoreContentImportPreviewResponse,
  MarketplaceStoreContentTransferArtifact
} from "../../../shared/types";
import { MarketplaceProductTransferDialog } from "./MarketplaceProductTransferDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ disabled, onClick, text }: { disabled?: boolean; onClick?: () => void; text?: string }) => (
    <button disabled={disabled} onClick={onClick}>{text}</button>
  ),
  Callout: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  FileInput: ({ inputProps, onInputChange }: {
    inputProps?: InputHTMLAttributes<HTMLInputElement>;
    onInputChange?: ChangeEventHandler<HTMLInputElement>;
  }) => <input {...inputProps} data-testid="transfer-file" onChange={onInputChange} type="file" />,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

it("recognizes a signed store-content file and offers one governed draft per product", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const onPreview = vi.fn();
  const onCreateDraft = vi.fn();
  const artifact = storeContentArtifact();
  const preview = storeContentPreview();

  await act(async () => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MarketplaceProductTransferDialog
          busy={false}
          onClose={() => undefined}
          onCreateDraft={onCreateDraft}
          onPreview={onPreview}
          preview={preview}
          store={{
            storeId: "target-store",
            projectId: "target-project",
            name: "Target store",
            description: "Target",
            kind: "local",
            owner: "Platform",
            tags: [],
            productCount: 0,
            updatedAt: "2026-08-13T00:00:00.000Z"
          }}
        />
      </I18nProvider>
    );
  });

  const input = container.querySelector<HTMLInputElement>("[data-testid=transfer-file]")!;
  const file = new File([JSON.stringify(artifact)], "source-store-contents.marketplace.json", {
    type: "application/json"
  });
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));

  expect(onPreview).toHaveBeenCalledWith(artifact);
  expect(container.textContent).toContain("2 products");
  expect(container.textContent).toContain("First product v1.0.0");
  expect(container.textContent).toContain("Create 2 import drafts");
  const createButton = [...container.querySelectorAll("button")]
    .find((button) => button.textContent === "Create 2 import drafts")!;
  expect(createButton.disabled).toBe(false);
  act(() => createButton.click());
  expect(onCreateDraft).toHaveBeenCalledWith(artifact);

  act(() => root.unmount());
});

function storeContentArtifact(): MarketplaceStoreContentTransferArtifact {
  return {
    schemaVersion: "marketplace-store-content-transfer/v1",
    sourceStoreId: "source-store",
    exportedAt: "2026-08-13T00:00:00.000Z",
    products: [],
    signature: { algorithm: "hmac-sha256", keyId: "test-key", digest: "a".repeat(64) }
  };
}

function storeContentPreview(): MarketplaceStoreContentImportPreviewResponse {
  return {
    sourceStoreId: "source-store",
    targetStoreId: "target-store",
    productCount: 2,
    products: ["First product", "Second product"].map((name, index) => ({
      source: {
        sourceStoreId: "source-store",
        sourceProductId: `product-${index + 1}`,
        sourceVersion: "1.0.0",
        exportedAt: "2026-08-13T00:00:00.000Z"
      },
      product: {
        productId: `product-${index + 1}`,
        storeId: "target-store",
        name,
        summary: name,
        description: name,
        category: "Applications",
        version: "1.0.0",
        releaseChannel: "stable",
        icon: "application",
        tags: [],
        updatedAt: "2026-08-13T00:00:00.000Z",
        builder: "Platform",
        content: { ontologyObjects: [], actionTypes: [], toolboxes: [], scenarios: [], codeTemplates: [], dataSources: [] },
        inputs: [],
        changelog: []
      },
      recalled: false,
      targetStoreId: "target-store",
      validation: { ok: true, issues: [] }
    })),
    validation: { ok: true, issues: [] }
  };
}
