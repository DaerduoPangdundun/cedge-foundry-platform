import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  Ref
} from "react";
import { vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    active: _active,
    children,
    icon,
    loading: _loading,
    minimal: _minimal,
    rightIcon,
    small: _small,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean } & Record<string, unknown>) {
    return React.createElement(
      "button",
      { "data-icon": icon, "data-right-icon": rightIcon, ...props },
      children ?? String(icon ?? "")
    );
  }

  function Callout({
    children,
    title,
    ...props
  }: HTMLAttributes<HTMLDivElement> & { title?: string }) {
    return React.createElement("div", props, [
      title ? React.createElement("strong", { key: "title" }, title) : null,
      children
    ]);
  }

  function AnchorButton({
    children,
    icon,
    minimal: _minimal,
    small: _small,
    ...props
  }: HTMLAttributes<HTMLAnchorElement> & { icon?: string; minimal?: boolean; small?: boolean }) {
    return React.createElement("a", props, children ?? String(icon ?? ""));
  }

  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }

  function InputGroup({
    inputRef: _inputRef,
    leftIcon: _leftIcon,
    rightElement: _rightElement,
    small: _small,
    ...props
  }: InputHTMLAttributes<HTMLInputElement> & {
    inputRef?: Ref<HTMLInputElement>;
    leftIcon?: string;
    rightElement?: ReactNode;
    small?: boolean;
  }) {
    return React.createElement("input", props);
  }

  function Menu({ children, ...props }: HTMLAttributes<HTMLDivElement>) {
    return React.createElement("div", props, children);
  }

  function MenuItem({
    text,
    label,
    ...props
  }: HTMLAttributes<HTMLDivElement> & { label?: string; text?: string }) {
    return React.createElement("div", props, [text, label].filter(Boolean).join(" "));
  }

  function Popover({
    children,
    content,
    isOpen
  }: {
    children: ReactNode;
    content?: ReactNode;
    isOpen?: boolean;
  }) {
    return React.createElement(React.Fragment, null, children, isOpen ? content : null);
  }

  function Spinner(props: HTMLAttributes<HTMLDivElement>) {
    return React.createElement("div", props);
  }

  function Tag({
    children,
    minimal: _minimal,
    ...props
  }: HTMLAttributes<HTMLSpanElement> & { minimal?: boolean }) {
    return React.createElement("span", props, children);
  }

  return {
    AnchorButton,
    Button,
    Callout,
    Icon,
    InputGroup,
    Intent: { WARNING: "warning" },
    Menu,
    MenuItem,
    Popover,
    Spinner,
    Tag
  };
});

vi.mock("@carbon/icons-react", async () => {
  const React = await import("react");
  return {
    WatsonxAi: (props: HTMLAttributes<HTMLSpanElement>) => React.createElement("span", props)
  };
});
