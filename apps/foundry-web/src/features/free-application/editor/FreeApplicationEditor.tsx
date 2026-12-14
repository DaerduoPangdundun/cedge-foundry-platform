import { Button, Dialog, DialogBody, DialogFooter, FormGroup, InputGroup } from "@blueprintjs/core";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import { Suspense, useEffect, useRef, useState } from "react";
import type { PlatformFreeApplicationPublishRequest, PlatformFreeApplicationPublishResponse, PlatformFreeApplicationSourceResponse } from "#shared/applications";
import { apiGet, apiPost, apiPut } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import type { FoundryCodeTreeItem, ThemeMode } from "../../../shared/types";
import type { OpenFileBuffer } from "../../code-repositories/domain/codeTypes";
import type { CodeResourceWorkspaceAdapter } from "../../code-repositories/workspace/CodeResourceWorkspaceAdapter";
import { LazyCodeRepositoryWorkspaceView } from "../../code-repositories/workspace/LazyCodeRepositoryWorkspaceView";
import { CodeWorkspaceLoadingFallback } from "../../code-repositories/workspace/CodeWorkspaceLoadingFallback";
import { FreeApplicationPublicationPanel } from "../publication/FreeApplicationPublicationPanel";
import { useFreeApplicationSourceSync } from "./useFreeApplicationSourceSync";
import { freeApplicationEditorLibraries } from "./freeApplicationEditorLibraries";
import { freeApplicationEditorFile, freeApplicationEditorTree, freeApplicationFolderMarker, freeApplicationPathAvailable, freeApplicationSourceSaveRequest, isFreeApplicationFolderMarker, validFreeApplicationEditorPath, validFreeApplicationFolderPath, freeApplicationMovedPath, moveFreeApplicationSource, type FreeApplicationSourceFile } from "./freeApplicationEditorModel";
import "./FreeApplicationEditor.css";

/** Only the project source/publication adapter; the repository workspace owns the IDE. */
export function FreeApplicationEditor({ projectId: boundProjectId, resourceId: boundResourceId, theme = "light" }: {
  projectId?: string; resourceId?: string; theme?: ThemeMode;
} = {}) {
  const i18n = useI18n();
  const query = new URLSearchParams(window.location.search);
  const projectId = boundProjectId ?? query.get("projectId") ?? "";
  const resourceId = boundResourceId ?? query.get("freeApplicationResourceId") ?? query.get("resourceId") ?? "";
  const path = "/api/free-apps/" + encodeURIComponent(resourceId) + "/source?" + new URLSearchParams({ projectId });
  const currentPath = useRef(path);
  currentPath.current = path;
  const [source, setSource] = useState<PlatformFreeApplicationSourceResponse | null>(null);
  const [files, setFiles] = useState<FreeApplicationSourceFile[]>([]);
  const [selected, setSelected] = useState("App.tsx"), [openTabs, setOpenTabs] = useState(["App.tsx"]);
  const [fileSearch, setFileSearch] = useState(""), [newFilePath, setNewFilePath] = useState("");
  const [showCreateFile, setShowCreateFile] = useState(false), [settingsOpen, setSettingsOpen] = useState(false);
  const [fileDialog, setFileDialog] = useState<{ kind: "rename" | "delete"; original: string; path: string; directory?: boolean } | null>(null);
  const [draft, setDraft] = useState<PlatformFreeApplicationPublishRequest>({ slug: "", title: "", description: "", entryPoint: "App.tsx", maturity: "controlled_trial" });
  const [bridgeText, setBridgeText] = useState('{"tools":[],"resourceIds":[]}');
  const [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");

  function applySource(value: PlatformFreeApplicationSourceResponse) {
    if (value.projectId !== projectId || value.resourceId !== resourceId) throw new Error(i18n.t("freeApplication.missingBinding"));
    setSource(value);
    setFiles(value.files.map(({ path, content }) => ({ path, content })));
    const editableFiles = value.files.filter(file => !isFreeApplicationFolderMarker(file));
    const first = editableFiles[0]?.path ?? "";
    setSelected(old => editableFiles.some(file => file.path === old) ? old : first);
    setOpenTabs(old => {
      const retained = old.filter(path => editableFiles.some(file => file.path === path));
      return retained.length ? retained : first ? [first] : [];
    });
    const settings = value.draft ?? value.publication ?? { slug: "app-" + resourceId.replace(/[^a-z0-9]/gu, "").slice(-12),
      title: value.resourceName, description: "", entryPoint: "App.tsx", maturity: "controlled_trial" as const };
    setDraft({ slug: settings.slug, title: settings.title, description: settings.description,
      entryPoint: settings.entryPoint ?? "App.tsx", maturity: settings.maturity ?? "controlled_trial" });
    const bridge = settings.bridge ?? { tools: [], resourceIds: [] };
    // Configurations are resolved from the pinned published Agent, never edited as arbitrary tool config.
    const { toolConfigurations: _configs, ...editableBridge } = bridge;
    setBridgeText(JSON.stringify(editableBridge, null, 2));
    setDirty(false);
  }
  const sourceSync = useFreeApplicationSourceSync({ path, source, dirty, busy, applySource });

  useEffect(() => {
    let active = true;
    setBusy(true); setSource(null); setFiles([]); setError(""); setNotice(""); setDirty(false);
    setSelected("App.tsx"); setOpenTabs(["App.tsx"]); setFileDialog(null); setShowCreateFile(false); setFileSearch("");
    if (!projectId || !resourceId) { setError(i18n.t("freeApplication.missingBinding")); setBusy(false); return; }
    void apiGet<PlatformFreeApplicationSourceResponse>(path, { retry: false, dedupe: false })
      .then(value => { if (active) applySource(value); })
      .catch(err => { if (active) setError(err instanceof Error ? err.message : i18n.t("freeApplication.failed")); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [path]);

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = ""; }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function settings(): PlatformFreeApplicationPublishRequest {
    const bridge = JSON.parse(bridgeText) as PlatformFreeApplicationPublishRequest["bridge"];
    if (!bridge || !Array.isArray(bridge.tools) || !Array.isArray(bridge.resourceIds)) throw new Error(i18n.t("freeApplication.invalidCapabilities"));
    return { ...draft, bridge };
  }

  async function save() {
    if (!source) throw new Error(i18n.t("freeApplication.failed"));
    const value = await apiPut<PlatformFreeApplicationSourceResponse>(path,
      freeApplicationSourceSaveRequest(source.resourceUpdatedAt, files, settings()));
    if (currentPath.current === path) { applySource(value); sourceSync.announceSave(); }
    return value;
  }

  async function perform(action: () => Promise<void>) {
    if (busy || !source) return;
    const operationPath = path;
    setBusy(true); setError(""); setNotice("");
    try { await action(); }
    catch (err) { if (currentPath.current === operationPath) setError(err instanceof Error ? err.message : i18n.t("freeApplication.failed")); }
    finally { if (currentPath.current === operationPath) setBusy(false); }
  }

  function saveSource() {
    void perform(async () => { await save(); if (currentPath.current === path) setNotice(i18n.t("freeApplication.saved")); });
  }
  function publishSource() {
    void perform(async () => {
      const publishSettings = settings();
      const fresh = dirty ? await save() : source!;
      if (currentPath.current !== path) return;
      const published = await apiPost<PlatformFreeApplicationPublishResponse>(
        "/api/free-apps/" + encodeURIComponent(resourceId) + "/publish?" + new URLSearchParams({ projectId }),
        { ...publishSettings, expectedUpdatedAt: fresh.resourceUpdatedAt });
      if (currentPath.current !== path) return;
      const value = await apiGet<PlatformFreeApplicationSourceResponse>(path, { retry: false, dedupe: false });
      if (currentPath.current !== path) return;
      applySource(value);
      sourceSync.announceSave();
      setNotice(i18n.t("freeApplication.publishedVersion", { version: published.publication.version }));
    });
  }

  function openFile(path: string) {
    if (!files.some(file => file.path === path)) return;
    setSelected(path); setOpenTabs(old => old.includes(path) ? old : [...old, path]);
  }
  function closeTab(path: string) {
    const next = openTabs.filter(item => item !== path);
    setOpenTabs(next);
    if (selected === path) setSelected(next[next.length - 1] ?? "");
  }
  function replaceFiles(next: FreeApplicationSourceFile[]) {
    if (busy || !source) return;
    setFiles(next); setDirty(true);
  }
  function createFile() {
    const path = newFilePath.trim();
    if (busy || !source || !validFreeApplicationEditorPath(path) || !freeApplicationPathAvailable(files, path)) return;
    replaceFiles([...files, { path, content: "\n" }]); setSelected(path);
    setOpenTabs(old => old.includes(path) ? old : [...old, path]); setShowCreateFile(false); setNewFilePath("");
  }
  function createFolder() {
    if (busy || !source) return;
    const path = newFilePath.trim().replace(/\/+$/u, "");
    if (!validFreeApplicationFolderPath(path) || !freeApplicationPathAvailable(files, path)) {
      setError(path ? `${i18n.t("code.explorer.createFolderFailed")} ${path}` : i18n.t("code.explorer.folderPathRequired"));
      return;
    }
    replaceFiles([...files, freeApplicationFolderMarker(path)]);
    setShowCreateFile(false); setNewFilePath(""); setError("");
    setNotice(i18n.t("code.explorer.createdFolder", { path }));
  }
  function confirmFileAction() {
    if (!fileDialog || busy || !source) return;
    const original = fileDialog.original, renamed = fileDialog.path.trim();
    if (fileDialog.kind === "delete") {
      const removes = (path: string) => path === original || Boolean(fileDialog.directory && path.startsWith(`${original}/`));
      replaceFiles(files.filter(file => !removes(file.path)));
      const retainedTabs = openTabs.filter(path => !removes(path));
      setOpenTabs(retainedTabs); if (removes(selected)) setSelected(retainedTabs[retainedTabs.length - 1] ?? "");
    } else {
      const next = moveFreeApplicationSource(files, original, renamed, Boolean(fileDialog.directory));
      if (!next) return;
      const move = (path: string) => freeApplicationMovedPath(path, original, renamed, Boolean(fileDialog.directory));
      replaceFiles(next); setOpenTabs(old => old.map(move)); setSelected(move(selected));
      setDraft(old => ({ ...old, entryPoint: move(old.entryPoint ?? "App.tsx") }));
    }
    setFileDialog(null);
  }
  async function uploadFile(file: File) {
    if (busy || !source) return;
    if (!validFreeApplicationEditorPath(file.name)) { setError(i18n.t("code.explorer.newFilePath") + ": " + file.name); return; }
    await perform(async () => {
      const content = await file.text();
      if (currentPath.current !== path) return;
      setFiles(old => [...old.filter(item => item.path !== file.name), { path: file.name, content }]); setDirty(true);
      setSelected(file.name); setOpenTabs(old => old.includes(file.name) ? old : [...old, file.name]);
    });
  }

  const modifiedAt = source?.resourceUpdatedAt ?? "", activeSource = files.find(file => file.path === selected);
  const activeFile = activeSource ? freeApplicationEditorFile(activeSource, resourceId, modifiedAt) : null;
  const fileBuffers: Record<string, OpenFileBuffer> = Object.fromEntries(files.map(file => [file.path, {
    file: freeApplicationEditorFile(file, resourceId, modifiedAt), content: file.content,
    originalContent: source?.files.find(item => item.path === file.path)?.content ?? ""
  }]));
  const dirtyFileCount = files.filter(file => file.content !== source?.files.find(item => item.path === file.path)?.content).length
    + (source?.files.filter(file => !files.some(item => item.path === file.path)).length ?? 0);
  const tree: FoundryCodeTreeItem = { name: source?.resourceName ?? i18n.t("code.freeApplication.title"), path: "",
    kind: "directory", modifiedAt, children: freeApplicationEditorTree(files, modifiedAt) };
  const searchResults = files.filter(file => !isFreeApplicationFolderMarker(file) && file.path.toLowerCase().includes(fileSearch.toLowerCase()))
    .map(file => ({ name: file.path.split("/").pop()!, path: file.path, kind: "file" as const, modifiedAt, size: new TextEncoder().encode(file.content).length }));
  const versionLabel = source?.publication
    ? i18n.t("code.freeApplication.publishedVersion", { version: source.publication.version })
    : i18n.t("code.freeApplication.draft");
  const fileDialogValid = fileDialog?.kind === "delete" || Boolean(fileDialog && moveFreeApplicationSource(files, fileDialog.original, fileDialog.path.trim(), Boolean(fileDialog.directory)));

  const adapter: CodeResourceWorkspaceAdapter = {
    theme,
    chrome: { title: source?.resourceName ?? i18n.t("code.freeApplication.title"), resourceLabel: i18n.t("code.freeApplication.title"),
      versionLabel, dirty, busy, ready: Boolean(source), settingsOpen, saveLabel: i18n.t("freeApplication.save"),
      publishLabel: i18n.t("freeApplication.publish"), previewLabel: i18n.t("freeApplication.openPublished"),
      previewPath: source?.publication ? "/foundry/?" + new URLSearchParams({ section: "workshop", projectId, freeApp: source.publication.slug }) : undefined,
      onSave: saveSource, onPublish: publishSource, onSettingsChange: setSettingsOpen },
    commands: [
      { id: "files", icon: "document", label: i18n.t("code.explorer.files"), run: () => setSettingsOpen(false) },
      { id: "settings", icon: "cog", label: i18n.t("code.tab.settings"), run: () => setSettingsOpen(true) },
      { id: "save", icon: "floppy-disk", label: i18n.t("freeApplication.save"), run: saveSource },
      { id: "publish", icon: "build", label: i18n.t("freeApplication.publish"), run: publishSource }
    ],
    message: error ? { text: error, error: true } : sourceSync.outdated ? { text: i18n.t("freeApplication.sourceUpdatedElsewhere"), error: true }
      : notice ? { text: notice } : !source && busy ? { text: i18n.t("status.loading") } : undefined,
    status: { dirtyFileCount, versionLabel, onOpenExplorer: () => setSettingsOpen(false), onOpenSettings: () => setSettingsOpen(true) },
    dialogs: <Dialog isOpen={Boolean(fileDialog)} title={i18n.t(fileDialog?.kind === "delete"
      ? fileDialog.directory ? "code.fileDialog.deleteFolderTitle" : "code.fileDialog.deleteTitle"
      : fileDialog?.directory ? "code.fileDialog.renameFolderTitle" : "code.fileDialog.renameTitle")}
      onClose={() => setFileDialog(null)} canEscapeKeyClose={!busy} canOutsideClickClose={!busy}>
      <DialogBody>{fileDialog?.kind === "delete" ? <p>{fileDialog.original}</p> : <FormGroup label={i18n.t("code.fileDialog.path")}>
        <InputGroup autoFocus value={fileDialog?.path ?? ""} disabled={busy}
        onChange={event => { const value = event.currentTarget.value; setFileDialog(old => old ? { ...old, path: value } : null); }} /></FormGroup>}
        <p>{i18n.t(fileDialog?.kind === "delete" ? fileDialog.directory ? "code.fileDialog.deleteFolderHelp" : "code.fileDialog.deleteSourceHelp" : "code.fileDialog.moveHelp")}</p></DialogBody>
      <DialogFooter actions={<><Button onClick={() => setFileDialog(null)}>{i18n.t("freeApplication.close")}</Button>
        <Button intent={fileDialog?.kind === "delete" ? "danger" : "primary"} disabled={busy || !fileDialogValid} onClick={confirmFileAction}>
          {i18n.t(fileDialog?.kind === "delete" ? "code.fileDialog.delete" : "code.fileDialog.rename")}</Button></>} />
    </Dialog>,
    ide: {
      activeView: "files",
      activityRailProps: { activeView: "files", i18n, availableViews: ["files"], allowBranches: false, allowExternalSystems: false,
        onModeChange: () => setSettingsOpen(true), onViewChange: () => setSettingsOpen(false), onSettings: () => setSettingsOpen(old => !old) },
      explorerProps: { activePath: selected, creatingFile: busy || !source, fileSearchQuery: fileSearch, fileSearchResults: searchResults,
        fileSearchTruncated: false, loadingTreePaths: new Set(), newFilePath, searchingFiles: false, showCreateFile, tree,
        allowFolders: true, acceptedFileTypes: ".tsx,.ts,.jsx,.js,.css,.json", newFilePlaceholder: "components/Panel.tsx",
        onCreateFile: createFile, onCreateFolder: createFolder, onDeleteFile: path => { if (!busy && source) setFileDialog({ kind: "delete", original: path, path }); },
        onLoadDirectory: async () => undefined, onNewFilePathChange: setNewFilePath, onOpenFile: openFile,
        onRenameFile: path => { if (!busy && source) setFileDialog({ kind: "rename", original: path, path }); },
        onRenameDirectory: path => { if (!busy && source) setFileDialog({ kind: "rename", original: path, path, directory: true }); },
        onDeleteDirectory: path => { if (!busy && source) setFileDialog({ kind: "delete", original: path, path, directory: true }); },
        onSearchQueryChange: setFileSearch, onToggleCreateFile: () => setShowCreateFile(old => !old), onUploadFile: file => void uploadFile(file) },
      editorWorkspaceProps: {
        modelRoot: `file:///free-applications/${resourceId}`, sourceLibraries: freeApplicationEditorLibraries,
        activeFile, activeFileChanged: false, deleting: false, discarding: false, editorContent: activeSource?.content ?? "",
        editorDirty: Boolean(activeSource && activeSource.content !== source?.files.find(file => file.path === selected)?.content),
        fileBuffers, openTabs, projectContext: null, repoId: resourceId, renaming: false, saving: busy, theme,
        readOnly: busy || !source, capabilities: { debugger: false }, onCloseTab: closeTab,
        onDeleteFile: () => setFileDialog({ kind: "delete", original: selected, path: selected }),
        onDiscardFile: () => { const original = source?.files.find(file => file.path === selected); if (original && !busy) replaceFiles(files.map(file => file.path === selected ? { path: original.path, content: original.content } : file)); },
        onEditorChange: content => { if (!busy && activeSource) replaceFiles(files.map(file => file.path === selected ? { path: file.path, content } : file)); },
        onOpenTab: openFile, onRenameFile: () => setFileDialog({ kind: "rename", original: selected, path: selected }),
        onRunTest: () => undefined, onSaveFile: saveSource
      },
      settingsPanel: settingsOpen ? <FreeApplicationPublicationPanel draft={draft} bridgeText={bridgeText}
        publication={source?.publication ?? null} busy={busy || !source} repoId={resourceId} theme={theme}
        onDraftChange={value => { setDraft(value); setDirty(true); }} onBridgeChange={value => { setBridgeText(value); setDirty(true); }}
        onClose={() => setSettingsOpen(false)} /> : undefined
    }
  };
  return <Suspense fallback={<CodeWorkspaceLoadingFallback />}>
    <LazyCodeRepositoryWorkspaceView adapter={adapter} />
  </Suspense>;
}
