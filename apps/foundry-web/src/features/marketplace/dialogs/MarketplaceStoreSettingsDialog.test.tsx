// @vitest-environment happy-dom

import {
  act,
  type ChangeEventHandler,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { MarketplaceProduct, MarketplaceStore } from "../../../shared/types";
import { MarketplaceStoreSettingsDialog } from "./MarketplaceStoreSettingsDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ disabled, onClick, text, type }: {
    disabled?: boolean;
    onClick?: () => void;
    text?: string;
    type?: "button" | "submit";
  }) => <button disabled={disabled} onClick={onClick} type={type}>{text}</button>,
  Callout: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Checkbox: ({ checked, label, onChange }: {
    checked?: boolean;
    label?: ReactNode;
    onChange?: ChangeEventHandler<HTMLInputElement>;
  }) => <label>{label}<input checked={checked} onChange={onChange} type="checkbox" /></label>,
  InputGroup: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  TextArea: ({ fill: _fill, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & {
    fill?: boolean;
  }) => <textarea {...props} />,
}));

it("submits a one-way upstream local-store link", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const onSubmit = vi.fn();
  const downstream = store("downstream", "Downstream");
  const upstream = store("upstream", "Shared upstream");
  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MarketplaceStoreSettingsDialog
          busy={false}
          canEditStore={false}
          canLinkStores
          onClose={() => undefined}
          onSubmit={onSubmit}
          products={[]}
          store={downstream}
          stores={[downstream, upstream, { ...store("remote", "Remote"), kind: "remote" }]}
        />
      </I18nProvider>,
    );
  });

  const upstreamToggle = [...container.querySelectorAll("label")]
    .find((label) => label.textContent?.includes("Shared upstream"))
    ?.querySelector("input");
  expect(upstreamToggle).toBeTruthy();
  act(() => upstreamToggle?.click());
  act(() => container.querySelector("form")?.dispatchEvent(
    new Event("submit", { bubbles: true, cancelable: true }),
  ));

  expect(onSubmit).toHaveBeenCalledWith({
    linkedStoreIds: ["upstream"],
  });
  expect(container.textContent).not.toContain("Remote");
  act(() => root.unmount());
});

it("submits governed featured products for the local store", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const onSubmit = vi.fn();
  const local = store("local", "Local store");
  const featured = product("featured", "Featured product", "local");
  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MarketplaceStoreSettingsDialog
          busy={false}
          canEditStore
          canLinkStores={false}
          onClose={() => undefined}
          onSubmit={onSubmit}
          products={[featured, product("other", "Other product", "other")]}
          store={local}
          stores={[local]}
        />
      </I18nProvider>,
    );
  });

  const featuredToggle = [...container.querySelectorAll("label")]
    .find((label) => label.textContent?.includes("Featured product"))
    ?.querySelector("input");
  expect(featuredToggle).toBeTruthy();
  expect(container.textContent).not.toContain("Other product");
  act(() => featuredToggle?.click());
  act(() => container.querySelector("form")?.dispatchEvent(
    new Event("submit", { bubbles: true, cancelable: true }),
  ));

  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
    featuredProductIds: ["featured"],
  }));
  act(() => root.unmount());
});

function store(storeId: string, name: string): MarketplaceStore {
  return {
    storeId,
    projectId: `${storeId}-project`,
    name,
    description: name,
    kind: "local",
    owner: "owner",
    productCount: 0,
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
  };
}

function product(productId: string, name: string, storeId: string): MarketplaceProduct {
  return {
    productId,
    storeId,
    name,
    summary: name,
    description: name,
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "applications",
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "Builder",
    content: {
      ontologyObjects: [], actionTypes: [], toolboxes: [], scenarios: [], codeTemplates: [], dataSources: [],
    },
    inputs: [],
    changelog: [],
  };
}
