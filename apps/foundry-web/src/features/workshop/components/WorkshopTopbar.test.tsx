// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProductContextActionsProvider } from "../../../components/layout/ProductContextActions";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { WorkshopDraftStatusTags } from "./WorkshopDraftStatusTags";
import { WorkshopTopbar } from "./WorkshopTopbar";

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({
      children,
      icon: _icon,
      intent: _intent,
      loading: _loading,
      minimal: _minimal,
      outlined: _outlined,
      rightIcon: _rightIcon,
      small: _small,
      text,
      ...props
    }: Record<string, unknown>) =>
      React.createElement("button", props, (children ?? text) as React.ReactNode),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", null, icon),
    Menu: ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children),
    MenuItem: ({ label, text, ...props }: { label?: string; text?: React.ReactNode } & Record<string, unknown>) =>
      React.createElement("button", props, text, label ? React.createElement("span", null, label) : null),
    Popover: ({ children, content }: { children?: React.ReactNode; content?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children, content),
    Tag: ({
      children,
      icon: _icon,
      intent: _intent,
      minimal: _minimal,
      ...props
    }: { children?: React.ReactNode; icon?: string; intent?: string; minimal?: boolean }) =>
      React.createElement("span", props, children)
  };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("WorkshopTopbar", () => {
  it("wires save, approval, publish, and enabled share actions through the product context bar", () => {
    const onSaveDraft = vi.fn();
    const onRequestPublishApproval = vi.fn();
    const onPublishDraft = vi.fn();
    const onShare = vi.fn();
    const container = renderTopbar({
      shareEnabled: true,
      onPublishDraft,
      onRequestPublishApproval,
      onSaveDraft,
      onShare
    });

    clickButton(container, "Save draft");
    clickButton(container, "Request approval");
    clickButton(container, "Publish");
    clickButton(container, "Share");

    expect(onSaveDraft).toHaveBeenCalledTimes(1);
    expect(onRequestPublishApproval).toHaveBeenCalledTimes(1);
    expect(onPublishDraft).toHaveBeenCalledTimes(1);
    expect(onShare).toHaveBeenCalledTimes(1);
  });

  it("keeps share disabled before the app is publishable", () => {
    const onShare = vi.fn();
    const container = renderTopbar({ shareEnabled: false, onShare });
    const shareButton = buttonByText(container, "Share");

    expect(shareButton.disabled).toBe(true);
    act(() => shareButton.click());

    expect(onShare).not.toHaveBeenCalled();
  });

  it("allows a newly created local draft to be saved before it has a server id", () => {
    const onSaveDraft = vi.fn();
    const container = renderTopbar({
      activeDraftId: "",
      onSaveDraft,
      saveStatus: "local"
    });
    const saveButton = buttonByText(container, "Save draft");

    expect(saveButton.disabled).toBe(false);
    act(() => saveButton.click());
    expect(onSaveDraft).toHaveBeenCalledTimes(1);
  });

  it("keeps publish disabled until required approval is approved", () => {
    const onPublishDraft = vi.fn();
    const pendingContainer = renderTopbar({
      onPublishDraft,
      publishApprovalRequired: true
    });
    const pendingPublishButton = buttonByText(pendingContainer, "Publish");

    expect(pendingPublishButton.disabled).toBe(true);
    expect(pendingPublishButton.title).toBe("Approval required");
    act(() => pendingPublishButton.click());
    expect(onPublishDraft).not.toHaveBeenCalled();
    expect(pendingContainer.textContent).not.toContain("Approval required");
    expect(pendingContainer.textContent).not.toContain("main");

    const approvedContainer = renderTopbar({
      onPublishDraft,
      publishApprovalRequired: true,
      publishApprovalStatus: "approved"
    });
    const approvedPublishButton = buttonByText(approvedContainer, "Publish");

    expect(approvedPublishButton.disabled).toBe(false);
    act(() => approvedPublishButton.click());
    expect(onPublishDraft).toHaveBeenCalledTimes(1);
  });

  it("surfaces approval state beside the saved draft status", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mountedRoots.push({ container, root });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <WorkshopDraftStatusTags
            approval={{ approvalId: "approval-1", moduleId: "module-1", requestedAt: "2026-08-14T00:00:00.000Z", status: "pending", title: "Document search app" }}
            approvalRequired
            status="saved"
          />
        </I18nProvider>,
      );
    });

    expect(container.textContent).toContain("Saved");
    expect(container.textContent).toContain("Approval pending");
    expect(container.textContent).not.toContain("Approval required");
  });

  it("removes project, file, help, and notional-data chrome while keeping preview exit", () => {
    const onTogglePreview = vi.fn();
    const container = renderTopbar({ previewMode: true, onTogglePreview });

    expect(container.querySelector(".test-product-context-crumb input")?.getAttribute("value")).toBe("Document search app");
    expect(container.querySelector(".test-product-context-crumb")?.textContent).not.toContain("Demo / Project");
    expect(container.querySelector(".test-product-context-menu")?.textContent).toBe("");
    expect(container.textContent).not.toContain("File");
    expect(container.textContent).not.toContain("Help");
    expect(container.textContent).not.toContain("NOTIONAL DATA");
    expect(container.querySelector("[data-icon='undo']")).toBeNull();
    expect(container.querySelector("[data-icon='redo']")).toBeNull();
    expect(container.querySelector("[data-icon='more']")).toBeNull();
    clickButton(container, "Edit");

    expect(onTogglePreview).toHaveBeenCalledTimes(1);
  });

  it("keeps only the editable application name in the Workshop crumb", () => {
    const onAppTitleChange = vi.fn();
    const container = renderTopbar({ onAppTitleChange });
    const titleInput = container.querySelector<HTMLInputElement>(".test-product-context-crumb input");

    expect(titleInput?.value).toBe("Document search app");
    expect(container.querySelector(".test-product-context-crumb button")).toBeNull();
    expect(container.querySelector(".test-product-context-crumb .bp6-icon")).toBeNull();
    expect(container.querySelector(".test-product-context-crumb .bp6-tag")).toBeNull();

    act(() => {
      if (!titleInput) throw new Error("Expected application title input");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        titleInput,
        "Renamed application",
      );
      titleInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onAppTitleChange).toHaveBeenCalledWith("Renamed application");
  });
});

function renderTopbar(overrides: Partial<Parameters<typeof WorkshopTopbar>[0]> = {}): HTMLDivElement {
  const container = document.createElement("div");
  const root = createRoot(container);
  document.body.append(container);
  mountedRoots.push({ container, root });

  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <ProductContextActionsHost>
          <WorkshopTopbar
            activeDraftId="draft-one"
            appTitle="Document search app"
            previewMode={false}
            publishApprovalRequired={false}
            publishApprovalStatus={null}
            saveStatus="published"
            shareEnabled
            savingOrPublishing={false}
            onAppTitleChange={() => undefined}
            onPublishDraft={() => undefined}
            onRequestPublishApproval={() => undefined}
            onSaveDraft={() => undefined}
            onShare={() => undefined}
            onTogglePreview={() => undefined}
            {...overrides}
          />
        </ProductContextActionsHost>
      </I18nProvider>
    );
  });

  return container;
}

function ProductContextActionsHost({ children }: { children: ReactNode }) {
  const [actions, setActions] = useState<ReactNode | null>(null);
  const [crumb, setCrumb] = useState<ReactNode | null>(null);
  const [menu, setMenu] = useState<ReactNode | null>(null);

  return (
    <ProductContextActionsProvider setActions={setActions} setCrumb={setCrumb} setMenu={setMenu}>
      <div className="test-product-context-crumb">{crumb}</div>
      <div className="test-product-context-menu">{menu}</div>
      <div className="test-product-context-actions">{actions}</div>
      {children}
    </ProductContextActionsProvider>
  );
}

function clickButton(container: HTMLElement, text: string) {
  act(() => buttonByText(container, text).click());
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const match = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes(text));
  if (!match) throw new Error(`Could not find button matching ${text}`);
  return match as HTMLButtonElement;
}
