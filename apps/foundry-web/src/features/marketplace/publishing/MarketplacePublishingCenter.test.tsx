// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type {
  FoundryConfigDraftRecord,
  MarketplaceProduct,
  MarketplaceProductVersion,
  MarketplaceReleaseReadinessResponse,
  MarketplaceStore,
} from "../../../shared/types";
import { MarketplacePublishingCenter } from "./MarketplacePublishingCenter";

describe("MarketplacePublishingCenter", () => {
  it("separates governance drafts, release gates, and listed versions", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const onOpenDraft = vi.fn();
    act(() => root.render(
      <I18nProvider value={createI18n("zh-CN")}>
        <MarketplacePublishingCenter
          busy={false}
          canCheckRelease
          canFinalize
          drafts={[draft()]}
          onBuildProduct={() => undefined}
          onClose={() => undefined}
          onCreateStore={() => undefined}
          onOpenDraft={onOpenDraft}
          onRecheck={() => undefined}
          products={[product()]}
          readiness={readiness()}
          stores={[store()]}
          versions={[version()]}
        />
      </I18nProvider>,
    ));

    expect(container.textContent).toContain("发布中心");
    expect(container.textContent).toContain("治理队列");
    expect(container.textContent).toContain("持久化");
    expect(container.textContent).toContain("审核并发布");
    expect(container.textContent).toContain("1/2");
    const reviewButton = [...container.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("审核并发布"));
    act(() => reviewButton?.click());
    expect(onOpenDraft).toHaveBeenCalledWith(expect.objectContaining({ draftId: "marketplace-product-draft" }));
    act(() => root.unmount());
  });
});

function draft(): FoundryConfigDraftRecord {
  return {
    draftId: "marketplace-product-draft",
    kind: "workspace",
    title: "Marketplace product: Port readiness",
    status: "in_review",
    createdAt: "2026-08-23T00:00:00.000Z",
    updatedAt: "2026-08-23T00:00:00.000Z",
    createdBy: "builder",
    payload: { marketplaceProduct: { productId: "port-readiness" } },
    notes: [],
  };
}

function readiness(): MarketplaceReleaseReadinessResponse {
  return {
    ready: false,
    checkedAt: "2026-08-23T00:00:00.000Z",
    checks: [
      { id: "persistence", status: "ready", message: "healthy" },
      { id: "connected_hubs", status: "blocked", message: "not configured" },
    ],
    summary: { stores: 1, products: 1, versions: 1 },
  };
}

function store(): MarketplaceStore {
  return {
    storeId: "local-store",
    projectId: "project-one",
    name: "Local store",
    description: "Governed products",
    kind: "local",
    owner: "builder",
    tags: [],
    updatedAt: "2026-08-23T00:00:00.000Z",
    productCount: 1,
  };
}

function product(): MarketplaceProduct {
  return {
    productId: "port-readiness",
    storeId: "local-store",
    name: "Port readiness",
    summary: "Readiness",
    description: "Readiness",
    category: "Maritime",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "application",
    tags: [],
    updatedAt: "2026-08-23T00:00:00.000Z",
    builder: "Builder",
    content: { ontologyObjects: [], actionTypes: [], toolboxes: [], scenarios: [], codeTemplates: [], dataSources: [] },
    inputs: [],
    changelog: [],
  };
}

function version(): MarketplaceProductVersion {
  return {
    productId: "port-readiness",
    version: "1.0.0",
    releaseChannel: "stable",
    status: "available",
    publishedAt: "2026-08-23T00:00:00.000Z",
    product: product(),
  };
}
