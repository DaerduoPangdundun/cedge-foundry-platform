import { Callout, Spinner } from "@blueprintjs/core";
import type { ComponentProps } from "react";
import { useI18n } from "../../../i18n/context";
import {
  NewRepositoryTemplateDialog,
  NewRepositoryTransformWizard
} from "../shared/dialogs/CodeRepositoryDialogs";
import { CodeFileOperationDialogs } from "../shared/dialogs/CodeFileOperationDialogs";

type CodeFileOperationDialogsProps = ComponentProps<typeof CodeFileOperationDialogs>;
type NewRepositoryTemplateDialogProps = ComponentProps<typeof NewRepositoryTemplateDialog>;
type NewRepositoryTransformWizardProps = ComponentProps<typeof NewRepositoryTransformWizard>;

export type CodeRepositoryWorkspaceOverlaysProps = {
  fileOperationDialogsProps: CodeFileOperationDialogsProps;
  loadingRepository: boolean;
  newRepositoryTemplateDialogProps: NewRepositoryTemplateDialogProps | null;
  newRepositoryTransformWizardProps: NewRepositoryTransformWizardProps | null;
  notice: string | null;
};

export function CodeRepositoryWorkspaceOverlays({
  fileOperationDialogsProps,
  loadingRepository,
  newRepositoryTemplateDialogProps,
  newRepositoryTransformWizardProps,
  notice
}: CodeRepositoryWorkspaceOverlaysProps) {
  const i18n = useI18n();
  return (
    <>
      {notice ? (
        <Callout className="code-notice" intent={notice.includes("returned") || notice.includes("Failed") ? "danger" : "primary"} icon="info-sign">
          {notice}
        </Callout>
      ) : null}

      {newRepositoryTemplateDialogProps ? <NewRepositoryTemplateDialog {...newRepositoryTemplateDialogProps} /> : null}
      {newRepositoryTransformWizardProps ? <NewRepositoryTransformWizard {...newRepositoryTransformWizardProps} /> : null}
      <CodeFileOperationDialogs {...fileOperationDialogsProps} />

      {loadingRepository ? (
        <div className="code-loading"><Spinner size={22} /><span>{i18n.t("code.loadingRepository")}</span></div>
      ) : null}

    </>
  );
}
