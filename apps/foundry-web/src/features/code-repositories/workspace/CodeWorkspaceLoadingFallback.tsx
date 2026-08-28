import { Spinner } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

export function CodeWorkspaceLoadingFallback({ compact = false }: { compact?: boolean }) {
  const i18n = useI18n();
  return (
    <div className={`code-loading${compact ? " code-loading--compact" : ""}`} role="status">
      <Spinner size={compact ? 18 : 22} />
      <span>{i18n.t("common.loading")}</span>
    </div>
  );
}
