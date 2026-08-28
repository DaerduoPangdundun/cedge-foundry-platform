import { Icon } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { copyTextToClipboard } from "../model/sqlStudioResultData";

export function CopyField({
  value,
  displayValue = value,
  className = "sql-studio-copy-field",
  iconSize
}: {
  value: string;
  displayValue?: string;
  className?: string;
  iconSize?: number;
}) {
  const i18n = useI18n();
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (copyStatus === "idle") return undefined;
    const timer = window.setTimeout(() => setCopyStatus("idle"), 1400);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  async function copyValue() {
    try {
      await copyTextToClipboard(value);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  const copyLabel = copyStatus === "copied"
    ? i18n.t("sqlStudio.copiedToClipboard")
    : copyStatus === "failed"
      ? i18n.t("sqlStudio.copyFailed")
      : i18n.t("common.copy");
  const copyIcon = copyStatus === "copied" ? "tick" : copyStatus === "failed" ? "error" : "clipboard";

  return (
    <button
      aria-label={copyLabel}
      className={className}
      title={copyLabel}
      type="button"
      onClick={() => void copyValue()}
    >
      <span>{displayValue ?? (copyStatus === "failed" ? copyLabel : undefined)}</span>
      <Icon icon={copyIcon} size={iconSize} />
    </button>
  );
}
