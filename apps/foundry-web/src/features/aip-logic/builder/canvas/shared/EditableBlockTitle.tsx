import { useEffect, useRef, useState, type KeyboardEvent } from "react";

export function EditableBlockTitle({
  disabled = false,
  fallback,
  value,
  onChange
}: {
  disabled?: boolean;
  fallback: string;
  value: string;
  onChange: (label: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [editing, value]);

  useEffect(() => {
    if (!editing) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing]);

  function commit() {
    const next = draft.trim() || fallback;
    if (next !== value) onChange(next);
    setDraft(next);
    setEditing(false);
  }

  function cancel() {
    setDraft(value);
    setEditing(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        className="logic-builder-block-title-input"
        value={draft}
        onBlur={commit}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={handleKeyDown}
      />
    );
  }

  return (
    <button
      className="logic-builder-block-title-display"
      disabled={disabled}
      type="button"
      onClick={() => {
        if (disabled) return;
        setDraft(value);
        setEditing(true);
      }}
    >
      {value || fallback}
    </button>
  );
}
