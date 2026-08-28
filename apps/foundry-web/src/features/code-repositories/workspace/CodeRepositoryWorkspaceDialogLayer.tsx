import { codeNewRepositoryTemplates } from "../home/domain/codeRepositoryTemplateModel";
import type { CodeRepositoriesController } from "../controllers/core/useCodeRepositoriesController";
import "../shared/dialogs/CodeDialogs.css";
import { CodeRepositoryWorkspaceOverlays } from "./CodeRepositoryWorkspaceOverlays";

export function CodeRepositoryWorkspaceDialogLayer({
  controller
}: {
  controller: CodeRepositoriesController["workspace"]["dialogs"];
}) {
  const {
    closeFileOperationDialogs,
    creatingFile,
    deleteDialogPath,
    deletingFile,
    handleCreateFileFromTemplate,
    handleDeleteActiveFile,
    handleRenameActiveFile,
    i18n,
    loading,
    newRepositoryTemplateOpen,
    newRepositoryWizardTemplate,
    notice,
    renameDialogPath,
    renameDialogValue,
    renamingFile,
    setNewRepositoryTemplateOpen,
    setNewRepositoryWizardTemplate,
    setRenameDialogValue,
    tree
  } = controller;

  return (
    <CodeRepositoryWorkspaceOverlays
      notice={notice}
      loadingRepository={loading && !tree}
      newRepositoryTemplateDialogProps={newRepositoryTemplateOpen ? {
        creating: creatingFile,
        i18n,
        templates: codeNewRepositoryTemplates,
        onClose: () => setNewRepositoryTemplateOpen(false),
        onSelect: (template) => {
          setNewRepositoryTemplateOpen(false);
          setNewRepositoryWizardTemplate(template);
        }
      } : null}
      newRepositoryTransformWizardProps={newRepositoryWizardTemplate ? {
        creating: creatingFile,
        i18n,
        template: newRepositoryWizardTemplate,
        onBack: () => {
          setNewRepositoryWizardTemplate(null);
          setNewRepositoryTemplateOpen(true);
        },
        onClose: () => setNewRepositoryWizardTemplate(null),
        onCreate: (path, outputDataset) => void handleCreateFileFromTemplate(newRepositoryWizardTemplate, path, outputDataset)
      } : null}
      fileOperationDialogsProps={{
        deletingFile,
        deleteDialogPath,
        renameDialogPath,
        renameDialogValue,
        renamingFile,
        onClose: closeFileOperationDialogs,
        onDelete: () => void handleDeleteActiveFile(),
        onRename: () => void handleRenameActiveFile(),
        onRenameValueChange: setRenameDialogValue
      }}
    />
  );
}
