// @vitest-environment happy-dom

import { act, useState } from "react";
import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { SourceWizardGenericConnectionStep } from "./SourceWizardGenericConnectionStep";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  function Button({ children, onClick, text, type }: ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
    icon?: string;
    text?: ReactNode;
  }) {
    return React.createElement("button", { onClick, type: type ?? "button" }, children ?? text);
  }
  function ButtonGroup({ children }: { children?: ReactNode; fill?: boolean }) {
    return React.createElement("div", null, children);
  }
  function HTMLSelect(props: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) {
    const { fill: _fill, ...selectProps } = props;
    return React.createElement("select", selectProps);
  }
  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }
  function InputGroup(props: InputHTMLAttributes<HTMLInputElement>) {
    return React.createElement("input", props);
  }
  function Tag({ children }: { children?: ReactNode }) {
    return React.createElement("span", null, children);
  }
  return { Button, ButtonGroup, HTMLSelect, Icon, InputGroup, Tag };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("SourceWizardGenericConnectionStep", () => {
  it("renders select configuration fields as localized Blueprint selects", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(<Harness />));

    const select = container?.querySelector<HTMLSelectElement>("select");
    expect(select).toBeTruthy();
    expect(Array.from(select?.options ?? []).map((option) => [option.value, option.textContent])).toEqual([
      ["single", "Single page"],
      ["offset", "Offset pagination"],
      ["next_link", "Next-link pagination"]
    ]);
    expect(container?.querySelector<HTMLInputElement>("input")?.value).toBe("offset");

    act(() => {
      if (!select) return;
      select.value = "offset";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container?.querySelector("[data-current-pagination]")?.textContent).toBe("offset");
  });
});

function Harness() {
  const [connectionFieldValues, setConnectionFieldValues] = useState<Record<string, string>>({});
  const [connectionMode, setConnectionMode] = useState<"direct" | "agent">("direct");
  const [credentialMode, setCredentialMode] = useState("none");
  const [credentialValues, setCredentialValues] = useState<Record<string, string>>({});
  const [credentialMenuOpen, setCredentialMenuOpen] = useState(false);
  return (
    <>
      <SourceWizardGenericConnectionStep
        connectionFields={[
          {
            key: "paginationMode",
            label: "Pagination mode",
            value: "single",
            help: "How the connector advances beyond the first response page.",
            required: false,
            type: "select",
            options: ["single", "offset", "next_link"]
          },
          {
            key: "offsetParameter",
            label: "Offset parameter",
            value: "offset",
            help: "For offset pagination, the query parameter containing the zero-based offset.",
            required: false,
            type: "string"
          }
        ]}
        connectionFieldValues={connectionFieldValues}
        connectionMode={connectionMode}
        connectionModes={["direct", "agent"]}
        credentialFields={[]}
        credentialMenuOpen={credentialMenuOpen}
        credentialMode={credentialMode}
        credentialOptions={[{ id: "none", label: "Public API (no credential)" }]}
        credentialValues={credentialValues}
        i18n={createI18n("en-US")}
        selectedCredentialOption={{ id: "none", label: "Public API (no credential)" }}
        setConnectionFieldValues={setConnectionFieldValues}
        setConnectionMode={setConnectionMode}
        setCredentialMenuOpen={setCredentialMenuOpen}
        setCredentialMode={setCredentialMode}
        setCredentialValues={setCredentialValues}
      />
      <output data-current-pagination>{connectionFieldValues.paginationMode ?? "single"}</output>
    </>
  );
}
