import {
  Button,
  Classes,
  Dialog as BlueprintDialog,
  H2,
  type DialogProps
} from "@blueprintjs/core";
import { useI18n } from "../i18n/context";

/**
 * Blueprint hard-codes the header close button's accessible name as "Close".
 * Keep its dialog layout while making that control follow the active locale.
 */
export function LocalizedDialog({
  isCloseButtonShown = true,
  onClose,
  title,
  titleTagName,
  ...props
}: DialogProps) {
  const i18n = useI18n();
  const TitleTag = titleTagName ?? H2;

  if (title == null || !isCloseButtonShown) {
    return (
      <BlueprintDialog
        {...props}
        isCloseButtonShown={isCloseButtonShown}
        onClose={onClose}
        title={title}
        titleTagName={titleTagName}
      />
    );
  }

  return (
    <BlueprintDialog
      {...props}
      isCloseButtonShown={false}
      onClose={onClose}
      title={title}
      titleTagName={({ children, ...headingProps }) => (
        <>
          <TitleTag {...headingProps}>{children}</TitleTag>
          <Button
            aria-label={i18n.t("common.close")}
            className={Classes.DIALOG_CLOSE_BUTTON}
            icon="cross"
            minimal
            onClick={onClose}
          />
        </>
      )}
    />
  );
}
