import { Button } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { FoundryCodeRepo } from "../../../shared/types";
import type { RepositoryActionMode } from "../catalog/filesExplorerCatalog";

type ProjectRepositoryRowActionsProps = {
  repo: FoundryCodeRepo | null;
  onOpenAction: (mode: RepositoryActionMode, repo: FoundryCodeRepo) => void;
};

export function ProjectRepositoryRowActions({
  repo,
  onOpenAction
}: ProjectRepositoryRowActionsProps) {
  const i18n = useI18n();
  if (!repo) return null;

  return (
    <div className="repository-row-actions" onClick={(event) => event.stopPropagation()}>
      <Button
        aria-label={i18n.t("files.renameRepository")}
        icon="edit"
        minimal
        small
        title={i18n.t("files.renameRepository")}
        onClick={() => onOpenAction("rename", repo)}
      />
      <Button
        aria-label={i18n.t("files.moveRepositoryToTrash")}
        icon="trash"
        intent="danger"
        minimal
        small
        title={i18n.t("files.moveRepositoryToTrash")}
        onClick={() => onOpenAction("archive", repo)}
      />
    </div>
  );
}
