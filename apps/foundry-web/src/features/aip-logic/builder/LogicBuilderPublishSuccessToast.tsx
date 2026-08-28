import { Button, Icon } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

export function LogicBuilderPublishSuccessToast({
  canGenerateEval,
  onClose,
  onGenerateEval
}: {
  canGenerateEval: boolean;
  onClose: () => void;
  onGenerateEval: () => void;
}) {
  const i18n = useI18n();
  return (
    <div className="logic-publish-success-toast" role="status">
      <Icon icon="tick" />
      <strong>{i18n.t("logic.publishSuccessToast")}</strong>
      <Button minimal onClick={onClose}>{i18n.t("logic.publishSuccessShowFunction")}</Button>
      <Button disabled={!canGenerateEval} icon="lab-test" minimal onClick={onGenerateEval}>
        {i18n.t("logic.publishSuccessGenerateEvalsShort")}
      </Button>
      <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onClose} />
    </div>
  );
}
