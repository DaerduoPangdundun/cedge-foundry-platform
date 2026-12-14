import { FileInput } from "@blueprintjs/core";
import type { Ref } from "react";
import "../styles/vendor/blueprint-file-input.scss";

/** A single-file picker opened by an existing toolbar button via inputRef.current.click(). */
export function HiddenFilePicker({ inputRef, accept, label, disabled, onFile }: {
  inputRef: Ref<HTMLInputElement>;
  accept: string;
  label?: string;
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  return (
    <FileInput
      style={{ display: "none" }}
      disabled={disabled}
      inputProps={{ ref: inputRef, hidden: true, accept, "aria-label": label }}
      onInputChange={({ currentTarget }) => {
        const file = currentTarget.files?.[0];
        // Clear before dispatch so even a failed import can retry the same file.
        currentTarget.value = "";
        if (file && !disabled) onFile(file);
      }}
    />
  );
}
