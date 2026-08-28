import { Icon } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";

export function DatasetInfoRow({ copyable = false, label, value, monospace }: { copyable?: boolean; label: string; value: string; monospace?: boolean }) {
  return (
    <div className="dataset-preview-info-row">
      <dt>{label}</dt>
      <dd className={copyable ? "has-copy-action" : monospace ? "is-monospace" : undefined}>
        <span className={monospace ? "is-monospace" : undefined}>{value}</span>
        {copyable ? <CopyDatasetValueButton label={label} value={value} /> : null}
      </dd>
    </div>
  );
}

export function CopyDatasetValueButton({ label, value }: { label: string; value: string }) {
  const i18n = useI18n();
  const [copied, setCopied] = useState(false);

  async function copyValue() {
    if (!value) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        copyTextFallback(value);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      copyTextFallback(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  }

  return (
    <button aria-label={i18n.t("datasetPreview.copyValue", { label })} className={copied ? "dataset-preview-copy-button is-copied" : "dataset-preview-copy-button"} onClick={copyValue} type="button">
      <span>{i18n.t(copied ? "datasetPreview.copied" : "datasetPreview.copy")}</span>
      <Icon icon={copied ? "tick" : "clipboard"} size={12} />
    </button>
  );
}

export function copyTextFallback(value: string) {
  const textArea = document.createElement("textarea");
  textArea.value = value;
  textArea.setAttribute("readonly", "");
  textArea.style.position = "fixed";
  textArea.style.left = "-9999px";
  document.body.appendChild(textArea);
  textArea.select();
  document.execCommand("copy");
  textArea.remove();
}

export function datasetMetadataList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => typeof item === "string" ? item.trim() : "")
      .filter(Boolean);
  }
  if (typeof value === "string") {
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

export function datasetCustomMetadataEntries(metadata: Record<string, unknown> | undefined): Array<{ key: string; value: string }> {
  const customMetadata = metadata?.customMetadata;
  if (customMetadata && typeof customMetadata === "object" && !Array.isArray(customMetadata)) {
    return Object.entries(customMetadata)
      .filter((entry): entry is [string, string | number | boolean] =>
        ["string", "number", "boolean"].includes(typeof entry[1])
      )
      .map(([key, value]) => ({ key, value: String(value) }));
  }
  return [];
}

export function formatBytes(value: number): string {
  if (!value) return "0 B";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRelativeTime(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
