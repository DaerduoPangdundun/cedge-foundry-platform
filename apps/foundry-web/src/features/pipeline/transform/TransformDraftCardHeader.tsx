import { Button } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";

export function TransformDraftCardHeader({
  i18n,
  title,
  onClose
}: {
  i18n: I18nApi;
  title: string;
  onClose: () => void;
}) {
  return (
    <header>
      <strong>{title}</strong>
      <span className="pipeline-transform-draft-grip" aria-hidden />
      <div>
        <Button icon="cross" minimal small onClick={onClose}>{i18n.t("common.cancel")}</Button>
      </div>
    </header>
  );
}
