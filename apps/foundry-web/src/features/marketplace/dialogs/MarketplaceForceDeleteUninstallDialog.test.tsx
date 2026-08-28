// @vitest-environment happy-dom

import {
  act,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes
} from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { MarketplaceInstallation } from "../../../shared/types";
import { MarketplaceForceDeleteUninstallDialog } from "./MarketplaceForceDeleteUninstallDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ disabled, onClick, text, type }: {
    disabled?: boolean;
    onClick?: () => void;
    text?: string;
    type?: "button" | "submit";
  }) => <button disabled={disabled} onClick={onClick} type={type}>{text}</button>,
  Callout: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Icon: () => <span aria-hidden="true" />,
  InputGroup: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  TextArea: (props: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} />
}));

it("requires the exact force-delete phrase and a reason", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const onSubmit = vi.fn();
  const render = (confirmation: string, reason: string) => act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MarketplaceForceDeleteUninstallDialog
          busy={false}
          confirmation={confirmation}
          installation={failedInstallation()}
          onClose={() => undefined}
          onConfirmationChange={() => undefined}
          onReasonChange={() => undefined}
          onSubmit={onSubmit}
          reason={reason}
        />
      </I18nProvider>
    );
  });

  render("delete installation", "Cleanup cannot complete.");
  expect(container.querySelector<HTMLButtonElement>("button[type=submit]")?.disabled).toBe(true);
  render("force delete installation", "Cleanup cannot complete.");
  expect(container.textContent).toContain("Resources that will be retained");
  expect(container.textContent).toContain("Owned object");
  const form = container.querySelector("form");
  act(() => form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(onSubmit).toHaveBeenCalledOnce();

  act(() => root.unmount());
});

function failedInstallation(): MarketplaceInstallation {
  return {
    installationId: "installation-one",
    productId: "starter",
    productName: "Starter",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    status: "installed",
    installedAt: "2026-07-30T00:00:00.000Z",
    installedBy: "owner",
    inputValues: {},
    generatedDraftIds: [],
    uninstall: {
      uninstallId: "uninstall-one",
      installationId: "installation-one",
      projectId: "project-one",
      status: "failed",
      authorizationDraftId: "draft-auth",
      cleanupDraftIds: ["draft-cleanup"],
      resources: [{
        kind: "ontology_object_type",
        resourceId: "owned-object",
        resourceName: "Owned object",
        status: "failed",
        reason: "Review rejected."
      }],
      requestedAt: "2026-07-30T01:00:00.000Z",
      requestedBy: "owner",
      updatedAt: "2026-07-30T02:00:00.000Z",
      failureReason: "Review rejected."
    }
  };
}
