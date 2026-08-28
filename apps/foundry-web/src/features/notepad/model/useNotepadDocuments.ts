import { useEffect, useMemo, useState } from "react";
import type { I18nApi } from "../../../i18n";
import type { FileExplorerRecord, Selection } from "../../../shared/types";
import {
  createNotepadDocumentResource,
  loadNotepadDocuments,
  seededNotepadDocument,
  updateNotepadDocumentTitle,
  type NotepadDocument
} from "./notepadProjectResources";
import {
  selectedNotepadResourceId,
  uniqueNotepadDocumentId,
  type NotepadDocumentPatch
} from "./notepadModel";
import { notepadStorageKey, readNotepadDocuments, writeNotepadDocuments } from "./notepadStorage";
import {
  notepadDocumentRouteTargetFromHref,
  replaceNotepadDocumentRouteTarget
} from "./notepadRoute";

interface UseNotepadDocumentsArgs {
  i18n: I18nApi;
  projectContext: FileExplorerRecord | null;
  selection: Selection;
}

export function useNotepadDocuments({
  i18n,
  projectContext,
  selection
}: UseNotepadDocumentsArgs) {
  const projectScoped = projectContext !== null;
  const projectId = projectContext?.id ?? "personal";
  const projectName = projectContext?.name ?? i18n.t("notepad.personalWorkspace");
  const storageKey = notepadStorageKey(projectId);
  const selectedResourceId = selectedNotepadResourceId(selection, projectId);
  const [documents, setDocuments] = useState<NotepadDocument[]>(() =>
    projectScoped ? [] : readNotepadDocuments(storageKey, projectId, projectName)
  );
  const [activeId, setActiveIdState] = useState<string | null>(() =>
    selectedResourceId ?? notepadDocumentRouteTargetFromHref()
  );
  const [loading, setLoading] = useState(projectScoped);
  const [notice, setNotice] = useState<string | null>(null);
  const activeDocument = useMemo(
    () => documents.find((document) => document.id === activeId) ?? null,
    [activeId, documents]
  );

  useEffect(() => {
    if (!projectScoped) {
      setDocuments(readNotepadDocuments(storageKey, projectId, projectName));
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setNotice(null);
    loadNotepadDocuments({ id: projectId, name: projectName }, controller.signal)
      .then((loaded) => {
        if (controller.signal.aborted) return;
        setDocuments(loaded);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setDocuments([]);
        setNotice(err instanceof Error ? err.message : i18n.t("notepad.loadFailed"));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [i18n, projectId, projectName, projectScoped, storageKey]);

  useEffect(() => {
    if (projectScoped) return;
    writeNotepadDocuments(storageKey, documents);
  }, [documents, projectScoped, storageKey]);

  useEffect(() => {
    if (!selectedResourceId) return;
    setActiveIdState(selectedResourceId);
    replaceNotepadDocumentRouteTarget(selectedResourceId);
  }, [selectedResourceId]);

  useEffect(() => {
    if (loading || !activeId || documents.some((document) => document.id === activeId)) return;
    setActiveIdState(null);
    replaceNotepadDocumentRouteTarget(null);
  }, [activeId, documents, loading]);

  function setActiveId(documentId: string | null): void {
    setActiveIdState(documentId);
    replaceNotepadDocumentRouteTarget(documentId);
  }

  async function createDocument(rawTitle: string): Promise<boolean> {
    const title = rawTitle.trim() || i18n.t("notepad.untitledDocument");
    if (projectScoped) {
      setLoading(true);
      setNotice(null);
      try {
        const next = await createNotepadDocumentResource({ id: projectId, name: projectName }, title);
        setDocuments((current) => [
          next,
          ...current.filter((document) => document.resourceId || document.id !== "company-support-policy")
        ]);
        setActiveId(next.id);
        return true;
      } catch (err) {
        setNotice(err instanceof Error ? err.message : i18n.t("notepad.createFailed"));
        return false;
      } finally {
        setLoading(false);
      }
    }

    const id = uniqueNotepadDocumentId(title, documents);
    const next = seededNotepadDocument(projectId, projectName);
    setDocuments((current) => [{
      ...next,
      id,
      title,
      status: "draft",
      aipAssist: false,
      updatedAt: i18n.t("notepad.now")
    }, ...current]);
    setActiveId(id);
    return true;
  }

  async function persistTitle(document: NotepadDocument) {
    if (!projectScoped || !document.resourceId) return;
    try {
      const saved = await updateNotepadDocumentTitle(document);
      setDocuments((current) => current.map((candidate) => candidate.id === saved.id ? saved : candidate));
      setNotice(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : i18n.t("notepad.saveFailed"));
    }
  }

  function updateActive(patch: NotepadDocumentPatch) {
    if (!activeDocument) return;
    const updated = { ...activeDocument, ...patch, updatedAt: i18n.t("notepad.now") };
    setDocuments((current) =>
      current.map((document) =>
        document.id === activeDocument.id
          ? updated
          : document
      )
    );
  }

  return {
    activeDocument,
    activeId,
    createDocument,
    documents,
    loading,
    notice,
    persistTitle,
    projectName,
    setActiveId,
    updateActive
  };
}
