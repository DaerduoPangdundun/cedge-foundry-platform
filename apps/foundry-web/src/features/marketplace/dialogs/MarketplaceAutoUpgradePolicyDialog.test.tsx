// @vitest-environment happy-dom

import {
  act,
  type ChangeEventHandler,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes
} from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { MarketplaceAutoUpgradePolicyDialog } from "./MarketplaceAutoUpgradePolicyDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ disabled, onClick, text, type }: {
    disabled?: boolean;
    onClick?: () => void;
    text?: string;
    type?: "button" | "submit";
  }) => <button disabled={disabled} onClick={onClick} type={type}>{text}</button>,
  Callout: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  HTMLSelect: (props: SelectHTMLAttributes<HTMLSelectElement>) => <select {...props} />,
  InputGroup: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Switch: ({ checked, label, onChange }: {
    checked?: boolean;
    label?: ReactNode;
    onChange?: ChangeEventHandler<HTMLInputElement>;
  }) => <label>{label}<input checked={checked} onChange={onChange} type="checkbox" /></label>
}));

it("submits the official always-open maintenance window without schedule fields", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const onSubmit = vi.fn();

  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MarketplaceAutoUpgradePolicyDialog
          busy={false}
          channels={["stable", "pre-stable", "release"]}
          onClose={() => undefined}
          onSubmit={onSubmit}
        />
      </I18nProvider>
    );
  });

  const mode = container.querySelectorAll<HTMLSelectElement>("select")[1];
  act(() => {
    if (!mode) return;
    mode.value = "always_open";
    mode.dispatchEvent(new Event("change", { bubbles: true }));
  });

  expect(container.textContent).toContain("Always open");
  expect(container.textContent).not.toContain("Maintenance day");
  act(() => {
    container.querySelector("form")?.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    );
  });
  expect(onSubmit).toHaveBeenCalledWith({
    enabled: false,
    releaseChannel: "release",
    maintenanceWindow: { mode: "always_open" }
  });

  act(() => root.unmount());
});
