import { Checkmark, Close, Edit } from "@carbon/icons-react";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";

export function DatasetResourceTitle({
  name,
  canRename,
  onRename
}: {
  name: string;
  canRename: boolean;
  onRename: (name: string) => Promise<void>;
}) {
  const i18n = useI18n();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const savingRef = useRef(false);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  function cancel() {
    if (savingRef.current) return;
    setError(null);
    setEditing(false);
  }

  async function save() {
    const trimmed = draft.trim();
    if (!canRename || savingRef.current || !trimmed) return;
    if (trimmed === name) {
      cancel();
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await onRename(trimmed);
      setEditing(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : i18n.t("files.projectResourceActionFailed"));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (!canRename) {
    return <strong className="dataset-preview-title-name" title={name}>{name}</strong>;
  }

  if (editing) {
    return <div className="dataset-preview-title-editor">
      <form className="dataset-preview-title-form" onSubmit={event => { event.preventDefault(); void save(); }}>
        <input
          aria-label={i18n.t("files.renameItem")}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "dataset-title-rename-error" : undefined}
          className="dataset-preview-title-input"
          disabled={saving}
          onChange={event => setDraft(event.currentTarget.value)}
          onKeyDown={event => {
            if (event.key === "Escape") { event.preventDefault(); cancel(); }
          }}
          ref={inputRef}
          required
          value={draft}
        />
        <button aria-label={i18n.t("common.save")} className="dataset-preview-title-action" disabled={saving || !draft.trim()} type="submit">
          <Checkmark size={16} aria-hidden />
        </button>
        <button aria-label={i18n.t("common.cancel")} className="dataset-preview-title-action" disabled={saving} onClick={cancel} type="button">
          <Close size={16} aria-hidden />
        </button>
      </form>
      {error ? <div className="dataset-preview-title-error" id="dataset-title-rename-error" role="alert">{error}</div> : null}
    </div>;
  }

  return <button
    aria-label={`${i18n.t("files.renameItem")}: ${name}`}
    className="dataset-preview-title-name dataset-preview-title-rename"
    onClick={() => { setDraft(name); setError(null); setEditing(true); }}
    title={`${name} · ${i18n.t("files.renameItem")}`}
    type="button"
  >
    <span>{name}</span>
    <Edit className="dataset-preview-title-edit-icon" size={14} aria-hidden />
  </button>;
}
