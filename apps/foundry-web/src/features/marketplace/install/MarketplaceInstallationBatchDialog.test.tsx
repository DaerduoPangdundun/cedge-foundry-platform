// @vitest-environment happy-dom

import { act, type InputHTMLAttributes, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type {
  MarketplaceInstallationPreflightResponse,
  MarketplaceProduct,
  PlatformProjectRecord
} from "../../../shared/types";
import { MarketplaceInstallDialog } from "../MarketplaceInstallDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ text, type }: { text?: string; type?: "button" | "submit" }) =>
    <button type={type}>{text}</button>,
  Callout: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Icon: () => <span aria-hidden="true" />,
  InputGroup: ({ leftIcon: _leftIcon, ...props }: InputHTMLAttributes<HTMLInputElement> & {
    leftIcon?: string;
  }) => <input {...props} />,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

it("keeps linked products in review until the final batch step", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const renderStep = (position: number) => {
    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <MarketplaceInstallDialog
            busy={false}
            inputValues={{}}
            installationMode="production"
            installationPosition={position}
            installationTotal={2}
            onClose={() => undefined}
            onInputValuesChange={() => undefined}
            onInstallationModeChange={() => undefined}
            onSubmit={() => undefined}
            onTargetProjectChange={() => undefined}
            preflight={preflight()}
            product={product(position)}
            projects={[project()]}
            stores={[]}
            targetProjectId="project-target"
          />
        </I18nProvider>
      );
    });
  };

  renderStep(1);
  act(() => {
    container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  expect(container.textContent).toContain("Product 1 of 2");
  expect(container.textContent).toContain("Review outputs");
  expect(container.textContent).toContain("Save mapping and continue");

  renderStep(2);
  act(() => {
    container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  expect(container.textContent).toContain("Product 2 of 2");
  expect(container.textContent).toContain("1 resources will be created");
  expect(container.textContent).toContain("Install linked products");

  act(() => root.unmount());
});

function preflight(): MarketplaceInstallationPreflightResponse {
  return {
    ok: true,
    status: "ready",
    productId: "product",
    projectId: "project-target",
    transition: { operation: "install", toVersion: "1.0.0" },
    issues: [],
    dataSourceOptions: [],
    ontologyObjectOptions: [],
    dataSourceResolutions: []
  };
}

function product(position: number): MarketplaceProduct {
  return {
    productId: `product-${position}`,
    storeId: "local",
    name: `Product ${position}`,
    version: "1.0.0",
    installationMode: "production",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [`template-${position}`],
      dataSources: []
    },
    inputs: []
  } as unknown as MarketplaceProduct;
}

function project(): PlatformProjectRecord {
  return {
    projectId: "project-target",
    name: "Target",
    role: "owner"
  } as PlatformProjectRecord;
}
