import { Button, Dialog, HTMLSelect, HTMLTable, Icon, InputGroup, Spinner } from "@blueprintjs/core";
import { ProjectFolderIcon } from "./ProjectFolderIcon";
import { useI18n } from "../../../i18n/context";
import type { useProjectFileReferences } from "./useProjectFileReferences";

type ProjectFileReferenceDialogProps = {
  controller: ReturnType<typeof useProjectFileReferences>;
};

export function ProjectFileReferenceDialog({ controller }: ProjectFileReferenceDialogProps) {
  const i18n = useI18n();
  return (
    <Dialog
      className="project-reference-dialog"
      isOpen={controller.open}
      onClose={controller.closeDialog}
      title={i18n.t("files.references.addTitle")}
    >
      <div className="project-reference-dialog__body">
        <p>{i18n.t("files.references.addDescription")}</p>
        <label>
          <span>{i18n.t("files.references.sourceProject")}</span>
          <HTMLSelect
            disabled={controller.creating}
            fill
            value={controller.sourceProjectId}
            onChange={(event) => controller.setSourceProjectId(event.currentTarget.value)}
          >
            {controller.sourceProjects.map((project) => (
              <option key={project.projectId} value={project.projectId}>{project.name}</option>
            ))}
          </HTMLSelect>
        </label>
        <InputGroup
          disabled={!controller.sourceProjectId || controller.creating}
          leftIcon="search"
          placeholder={i18n.t("files.references.searchPlaceholder")}
          value={controller.query}
          onChange={(event) => controller.setQuery(event.currentTarget.value)}
        />
        <div className="project-reference-dialog__results">
          {controller.loading ? (
            <div className="project-reference-dialog__state">
              <Spinner size={24} />
              <span>{i18n.t("common.loading")}</span>
            </div>
          ) : controller.error ? (
            <div className="project-reference-dialog__state project-reference-dialog__state--error">
              <Icon icon="error" />
              <span>{controller.error}</span>
            </div>
          ) : !controller.sourceProjects.length ? (
            <div className="project-reference-dialog__state">
              <ProjectFolderIcon size={16} />
              <span>{i18n.t("files.references.noSourceProjects")}</span>
            </div>
          ) : !controller.availableResources.length ? (
            <div className="project-reference-dialog__state">
              <Icon icon="search" />
              <span>{i18n.t("files.references.noResults")}</span>
            </div>
          ) : (
            <HTMLTable interactive striped>
              <thead>
                <tr>
                  <th>{i18n.t("files.name")}</th>
                  <th>{i18n.t("files.resourceType")}</th>
                </tr>
              </thead>
              <tbody>
                {controller.availableResources.map((resource) => (
                  <tr
                    aria-selected={controller.selectedResourceId === resource.resourceId}
                    className={controller.selectedResourceId === resource.resourceId ? "selected" : undefined}
                    key={resource.resourceId}
                    onClick={() => controller.setSelectedResourceId(resource.resourceId)}
                  >
                    <td><Icon icon={resource.icon as never} /> {resource.name}</td>
                    <td>{resource.resourceType}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          )}
        </div>
      </div>
      <div className="project-reference-dialog__footer">
        <Button disabled={controller.creating} onClick={controller.closeDialog}>
          {i18n.t("common.cancel")}
        </Button>
        <Button
          disabled={!controller.selectedResourceId}
          intent="primary"
          loading={controller.creating}
          onClick={() => void controller.createReference()}
        >
          {i18n.t("files.references.add")}
        </Button>
      </div>
    </Dialog>
  );
}
