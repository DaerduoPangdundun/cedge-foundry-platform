import { useState } from "react";
import type { CodeNewRepositoryTemplate } from "../../domain/codeTypes";
import {
  codeNewRepositoryScaffoldFiles,
  codeNewRepositoryTemplateContent
} from "../../home/domain/codeRepositoryTemplateModel";
import { starterContentForPath } from "../../domain/codeUtils";
import {
  createCodeFile,
  loadCodeFileTree
} from "../../clients/codeFileClient";
import type { UseCodeFileCreateActionsOptions } from "./codeFileActionTypes";

export function useCodeFileCreateActions({
  clearFileSearchResults,
  i18n,
  newFilePath,
  openFile,
  projectContext,
  refreshChecksAndChanges,
  repoId,
  setFileSearchQuery,
  setLoadingTreePaths,
  setNewFilePath,
  setNewRepositoryTemplateOpen,
  setNewRepositoryWizardTemplate,
  setNotice,
  setShowCreateFile,
  setTree
}: UseCodeFileCreateActionsOptions) {
  const [creatingFile, setCreatingFile] = useState(false);

  async function handleCreateFile() {
    if (!repoId) return;
    const path = newFilePath.trim().replace(/\\/g, "/");
    if (!path) {
      setNotice("File path is required.");
      return;
    }
    setCreatingFile(true);
    setNotice(null);
    try {
      const result = await createCodeFile(repoId, { projectContext }, {
        path,
        content: starterContentForPath(path),
        createOnly: true
      });
      const [treeResult] = await Promise.all([
        loadCodeFileTree(repoId, { projectContext }),
        refreshChecksAndChanges(repoId)
      ]);
      setTree(treeResult.root);
      setLoadingTreePaths(new Set());
      setShowCreateFile(false);
      setNewFilePath("");
      setFileSearchQuery("");
      clearFileSearchResults();
      await openFile(result.file.path);
      setNotice(`Created ${result.file.path}.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to create file.");
    } finally {
      setCreatingFile(false);
    }
  }

  async function handleCreateFolder() {
    if (!repoId) return;
    const folderPath = newFilePath.trim().replace(/\\/g, "/").replace(/\/+$/, "");
    if (!folderPath) {
      setNotice(i18n.t("code.explorer.folderPathRequired"));
      return;
    }
    setCreatingFile(true);
    setNotice(null);
    try {
      const placeholderPath = `${folderPath}/.gitkeep`;
      await createCodeFile(repoId, { projectContext }, {
        path: placeholderPath,
        content: "",
        createOnly: true
      });
      const [treeResult] = await Promise.all([
        loadCodeFileTree(repoId, { projectContext }),
        refreshChecksAndChanges(repoId)
      ]);
      setTree(treeResult.root);
      setLoadingTreePaths(new Set());
      setShowCreateFile(false);
      setNewFilePath("");
      setFileSearchQuery("");
      clearFileSearchResults();
      setNotice(i18n.t("code.explorer.createdFolder", { path: folderPath }));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : i18n.t("code.explorer.createFolderFailed"));
    } finally {
      setCreatingFile(false);
    }
  }

  async function handleUploadFile(file: File) {
    if (!repoId) return;
    const path = file.name.trim().replace(/\\/g, "/").split("/").pop() ?? "";
    if (!path || path === "." || path === "..") {
      setNotice("Uploaded file must have a valid repository file name.");
      return;
    }
    if (file.size > 900 * 1024) {
      setNotice("Uploaded code files must be 900 KiB or smaller.");
      return;
    }
    setCreatingFile(true);
    setNotice(null);
    try {
      const content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (content.includes("\u0000")) throw new Error("Uploaded code files must be UTF-8 text, not binary data.");
      const result = await createCodeFile(repoId, { projectContext }, {
        path,
        content,
        createOnly: true
      });
      const [treeResult] = await Promise.all([
        loadCodeFileTree(repoId, { projectContext }),
        refreshChecksAndChanges(repoId)
      ]);
      setTree(treeResult.root);
      setLoadingTreePaths(new Set());
      setFileSearchQuery("");
      clearFileSearchResults();
      await openFile(result.file.path);
      setNotice(`Uploaded ${result.file.path} into the working tree.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to upload code file.");
    } finally {
      setCreatingFile(false);
    }
  }

  async function handleCreateFileFromTemplate(template: CodeNewRepositoryTemplate, path = template.filePath, outputDataset?: string) {
    if (!repoId) return;
    const filePath = path.trim().replace(/\\/g, "/");
    if (!filePath) {
      setNotice("File path is required.");
      return;
    }
    setCreatingFile(true);
    setNotice(null);
    try {
      const result = await createCodeFile(repoId, { projectContext }, {
        path: filePath,
        content: codeNewRepositoryTemplateContent(template.id, outputDataset),
        createOnly: true
      });
      for (const scaffold of codeNewRepositoryScaffoldFiles(filePath)) {
        try {
          await createCodeFile(repoId, { projectContext }, {
            path: scaffold.path,
            content: scaffold.content,
            createOnly: true
          });
        } catch (err) {
          const status = typeof err === "object" && err && "status" in err ? Number((err as { status?: unknown }).status) : 0;
          if (status !== 409) throw err;
        }
      }
      const [treeResult] = await Promise.all([
        loadCodeFileTree(repoId, { projectContext }),
        refreshChecksAndChanges(repoId)
      ]);
      setTree(treeResult.root);
      setLoadingTreePaths(new Set());
      setShowCreateFile(false);
      setNewFilePath("");
      setFileSearchQuery("");
      clearFileSearchResults();
      setNewRepositoryTemplateOpen(false);
      setNewRepositoryWizardTemplate(null);
      await openFile(result.file.path);
      setNotice(i18n.t("code.newRepo.createdTemplateFile", { path: result.file.path }));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : i18n.t("code.newRepo.createTemplateFailed"));
    } finally {
      setCreatingFile(false);
    }
  }

  return {
    creatingFile,
    handleCreateFile,
    handleCreateFileFromTemplate,
    handleCreateFolder,
    handleUploadFile
  };
}
