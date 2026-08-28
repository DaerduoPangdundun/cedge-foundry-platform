import { Button } from "@blueprintjs/core";
import { type MouseEvent as ReactMouseEvent } from "react";
import { useI18n } from "../../../i18n/context";
import type { ProjectWorkspaceFile } from "../model/filesProjectModel";

type ProjectFileRowActionsProps = {
  file: ProjectWorkspaceFile;
  onOpenActions: (event: ReactMouseEvent<HTMLElement>, file: ProjectWorkspaceFile) => void;
};

export function ProjectFileRowActions({
  file,
  onOpenActions
}: ProjectFileRowActionsProps) {
  const i18n = useI18n();

  return (
    <div
      className="repository-row-actions project-file-row-actions"
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <Button
        aria-label={i18n.t("files.actions")}
        className="project-file-row-actions__button"
        icon="more"
        minimal
        small
        title={i18n.t("files.actions")}
        onClick={(event) => onOpenActions(event, file)}
      />
    </div>
  );
}
