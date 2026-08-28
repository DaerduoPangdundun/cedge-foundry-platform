import { lazy, Suspense, useMemo, useState } from "react";
import { useI18n } from "../../i18n/context";
import type { FileExplorerRecord, PlatformAuthSessionResponse, SectionId, Selection } from "../../shared/types";
import type {
  NotepadAiInlineSuggestionPort,
  NotepadEditorContextSnapshot
} from "./editor/notepadEditorContracts";
import type { NotepadDocumentCommandPort } from "./editor/notepadDocumentCommandPort";
import { createNotepadAiApplicationBridge } from "./integration/notepadAiApplicationBridge";
import { NotepadHome } from "./NotepadHome";
import { useNotepadDocuments } from "./model/useNotepadDocuments";
import "./Notepad.css";
import "./styles/NotepadAi.css";
import "../../styles/vendor/blueprint-deferred-forms.scss";

const LazyNotepadAiCompanion = lazy(() =>
  import("./ai/NotepadAiCompanion").then((module) => ({ default: module.NotepadAiCompanion }))
);
const LazyNotepadEditor = lazy(() =>
  import("./editor/NotepadEditor").then((module) => ({ default: module.NotepadEditor }))
);

export function Notepad({
  projectContext,
  authSession,
  selection
}: {
  projectContext: FileExplorerRecord | null;
  authSession: PlatformAuthSessionResponse | null;
  selection: Selection;
  onNavigate: (section: SectionId) => void;
}) {
  const i18n = useI18n();
  const [editorContext, setEditorContext] = useState<NotepadEditorContextSnapshot | null>(null);
  const [documentCommandPort, setDocumentCommandPort] = useState<NotepadDocumentCommandPort | null>(null);
  const [aiInlineSuggestionPort, setAiInlineSuggestionPort] = useState<NotepadAiInlineSuggestionPort | null>(null);
  const aiApplicationPort = useMemo(
    () => documentCommandPort ? createNotepadAiApplicationBridge(documentCommandPort) : null,
    [documentCommandPort]
  );
  const notepad = useNotepadDocuments({
    i18n,
    projectContext,
    selection
  });
  if (!notepad.activeId || !notepad.activeDocument) {
    return (
      <NotepadHome
        documents={notepad.documents}
        loading={notepad.loading}
        notice={notepad.notice}
        projectContext={projectContext}
        projectName={notepad.projectName}
        onCreateDocument={notepad.createDocument}
        onOpenDocument={notepad.setActiveId}
      />
    );
  }

  return (
    <Suspense fallback={<div aria-busy="true" className="notepad-loading" role="status" />}>
      <LazyNotepadEditor
      activeDocument={notepad.activeDocument}
      bottomAccessory={(
        <Suspense fallback={<span aria-busy="true" className="notepad-ai-loading" role="status" />}>
          <LazyNotepadAiCompanion
            applicationPort={aiApplicationPort}
            context={editorContext}
            document={notepad.activeDocument}
            inlineSuggestionPort={aiInlineSuggestionPort}
            referenceDocuments={notepad.documents}
          />
        </Suspense>
      )}
      collaborationUser={notepadCollaborationUser(authSession)}
      notice={notepad.notice}
      onBack={() => notepad.setActiveId(null)}
      onAiInlineSuggestionPortChange={setAiInlineSuggestionPort}
      onCommandPortChange={setDocumentCommandPort}
      onContextChange={setEditorContext}
      onUpdateDocument={notepad.updateActive}
      />
    </Suspense>
  );
}

function notepadCollaborationUser(authSession: PlatformAuthSessionResponse | null) {
  const id = authSession?.user?.userId ?? authSession?.principal?.id ?? "local-user";
  const name = authSession?.user?.displayName
    ?? authSession?.user?.username
    ?? authSession?.principal?.displayName
    ?? id;
  return { id, name, color: collaborationColor(id) };
}

function collaborationColor(value: string): string {
  let hash = 0;
  for (const character of value) hash = ((hash << 5) - hash + character.charCodeAt(0)) | 0;
  return ["#0f6cbd", "#6f42c1", "#137333", "#b25e09", "#c23934", "#007c91"][Math.abs(hash) % 6];
}
