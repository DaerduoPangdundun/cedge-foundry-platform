import {encodeStateVectorFromUpdate} from "yjs";
import {notepadContentToYjsUpdate} from "#notepad-runtime/transformer";
import {NOTEPAD_EDITOR_SCHEMA_VERSION, NOTEPAD_COLLABORATION_PROTOCOL_VERSION, type NotepadDocumentContentEnvelope} from "#shared/notepad";

/** Read-only revision evidence for a stored document snapshot; consumers receive no editor or collaboration ownership. */
export function notepadDocumentSnapshotRevision(content: NotepadDocumentContentEnvelope, capturedAt: string) {
  return {editorSchemaVersion: NOTEPAD_EDITOR_SCHEMA_VERSION, collaborationProtocolVersion: NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
    yjsStateVector: Buffer.from(encodeStateVectorFromUpdate(notepadContentToYjsUpdate(content))).toString("base64"), capturedAt};
}
