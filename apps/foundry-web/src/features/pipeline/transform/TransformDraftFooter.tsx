import { Button } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";

export function TransformDraftFooter({
  disabled = false,
  i18n,
  onApply
}: {
  disabled?: boolean;
  i18n: I18nApi;
  onApply: () => void;
}) {
  return (
    <div className="pipeline-transform-draft-footer">
      <Button disabled={disabled} intent="warning" onClick={onApply} small>{i18n.t("pipeline.transform.apply")}</Button>
      <Button disabled small>{i18n.t("common.cancel")}</Button>
    </div>
  );
}
