import { HocuspocusProvider, type WebSocketStatus } from "@hocuspocus/provider";
import {
  NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
  type NotepadDocumentNode,
  type NotepadPageRegion,
  type NotepadPageRegionOptions,
  type NotepadPageRegionVariant,
  type NotepadPageSetup,
  type NotepadCollaborationSessionDescriptor
} from "#shared/notepad";
import {
  NOTEPAD_YJS_METADATA_FIELD,
  NOTEPAD_YJS_SECTIONS_FIELD,
  clearNotepadSectionOverridesInYDoc,
  notepadDocumentRootAttributesFromYDoc,
  notepadPageRegionOptionsFromYDoc,
  notepadPageSetupFromYDoc,
  notepadSectionOverrideStatesFromYDoc,
  setNotepadPageSetupInYDoc,
  setNotepadDocumentRootInYDoc,
  setNotepadPageRegionOptionsInYDoc,
  setNotepadSectionPageSetupInYDoc,
  setNotepadSectionPageRegionOptionsInYDoc,
  setNotepadSectionPageLayoutInYDoc,
  setNotepadSectionRegionInYDoc,
  type NotepadYjsSectionOverrideState
} from "#notepad-runtime/transformer";
import * as Y from "yjs";

export type NotepadYjsSessionStatus = "connecting" | "connected" | "synced" | "disconnected" | "error";

export function notepadYjsSessionAllowsEditing(
  access: "read" | "write",
  status: NotepadYjsSessionStatus
): boolean {
  // The collaborative result is not exposed until the initial Yjs sync has
  // completed, so connecting/disconnected here only means a previously loaded
  // document is reconnecting. Keep the local Y.Doc editable and let the
  // provider flush its queued updates when the socket returns.
  return access === "write" && status !== "error";
}

export interface NotepadYjsSessionSnapshot {
  status: NotepadYjsSessionStatus;
  synced: boolean;
  unsyncedChanges: number;
  pageSetup: NotepadPageSetup | null;
  pageRegionOptions: NotepadPageRegionOptions | null;
  sectionOverrides: NotepadYjsSectionOverrideState[];
  documentAttributes: Record<string, unknown> | null;
}

export class NotepadYjsSession {
  readonly document: Y.Doc;
  readonly provider: HocuspocusProvider;
  private status: NotepadYjsSessionStatus = "connecting";
  private readonly listeners = new Set<(snapshot: NotepadYjsSessionSnapshot) => void>();
  private readonly metadataObserver = () => this.emit();
  private readonly sectionMetadataObserver = () => this.emit();

  constructor(descriptor: NotepadCollaborationSessionDescriptor) {
    if (descriptor.protocolVersion !== NOTEPAD_COLLABORATION_PROTOCOL_VERSION) {
      throw new Error(`Unsupported Notepad collaboration protocol ${descriptor.protocolVersion}`);
    }
    this.document = new Y.Doc();
    this.document.getMap(NOTEPAD_YJS_METADATA_FIELD).observe(this.metadataObserver);
    this.document.getMap(NOTEPAD_YJS_SECTIONS_FIELD).observeDeep(this.sectionMetadataObserver);
    this.provider = new HocuspocusProvider({
      url: notepadCollaborationWebsocketUrl(descriptor.websocketPath),
      name: descriptor.roomName,
      document: this.document,
      token: descriptor.accessToken,
      sessionAwareness: true,
      onStatus: ({ status }) => {
        this.status = providerStatus(status);
        this.emit();
      },
      onSynced: () => {
        this.status = "synced";
        this.emit();
      },
      onUnsyncedChanges: () => {
        this.emit();
      },
      onAuthenticationFailed: () => {
        this.status = "error";
        this.emit();
      },
      onDisconnect: () => {
        this.status = "disconnected";
        this.emit();
      }
    });
  }

  setUser(user: { id: string; name: string; color: string }): void {
    this.provider.awareness?.setLocalStateField("user", user);
  }

  setPageSetup(pageSetup: NotepadPageSetup): void {
    setNotepadPageSetupInYDoc(this.document, pageSetup);
  }

  setDocumentRoot(root: NotepadDocumentNode): void {
    setNotepadDocumentRootInYDoc(this.document, root);
  }

  setPageRegionOptions(options: NotepadPageRegionOptions): void {
    setNotepadPageRegionOptionsInYDoc(this.document, options);
  }

  setSectionPageSetup(sectionId: string, pageSetup: NotepadPageSetup | null): void {
    setNotepadSectionPageSetupInYDoc(this.document, sectionId, pageSetup);
  }

  setSectionPageRegionOptions(sectionId: string, options: NotepadPageRegionOptions | null): void {
    setNotepadSectionPageRegionOptionsInYDoc(this.document, sectionId, options);
  }

  setPageLayout(
    sectionId: string,
    pageSetup: NotepadPageSetup,
    options: NotepadPageRegionOptions
  ): void {
    setNotepadSectionPageLayoutInYDoc(this.document, sectionId, pageSetup, options);
  }

  setSectionRegion(
    sectionId: string,
    region: NotepadPageRegion,
    content: NotepadDocumentNode | null,
    variant: NotepadPageRegionVariant = "default"
  ): void {
    setNotepadSectionRegionInYDoc(this.document, sectionId, region, content, variant);
  }

  clearSectionOverrides(sectionId: string): void {
    clearNotepadSectionOverridesInYDoc(this.document, sectionId);
  }

  subscribe(listener: (snapshot: NotepadYjsSessionSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  snapshot(): NotepadYjsSessionSnapshot {
    return {
      status: this.status,
      synced: this.provider.isSynced,
      unsyncedChanges: this.provider.unsyncedChanges,
      pageSetup: notepadPageSetupFromYDoc(this.document),
      pageRegionOptions: notepadPageRegionOptionsFromYDoc(this.document),
      documentAttributes: notepadDocumentRootAttributesFromYDoc(this.document),
      sectionOverrides: notepadSectionOverrideStatesFromYDoc(this.document)
    };
  }

  destroy(): void {
    this.provider.destroy();
    this.document.getMap(NOTEPAD_YJS_METADATA_FIELD).unobserve(this.metadataObserver);
    this.document.getMap(NOTEPAD_YJS_SECTIONS_FIELD).unobserveDeep(this.sectionMetadataObserver);
    this.document.destroy();
    this.listeners.clear();
  }

  private emit(): void {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }
}

export function notepadCollaborationWebsocketUrl(
  path: string,
  pageUrl = window.location.href
): string {
  const websocketUrl = new URL(path, pageUrl);
  websocketUrl.protocol = websocketUrl.protocol === "https:" ? "wss:" : "ws:";
  return websocketUrl.toString();
}

function providerStatus(status: WebSocketStatus): NotepadYjsSessionStatus {
  if (status === "connected") return "connected";
  if (status === "disconnected") return "disconnected";
  return "connecting";
}
