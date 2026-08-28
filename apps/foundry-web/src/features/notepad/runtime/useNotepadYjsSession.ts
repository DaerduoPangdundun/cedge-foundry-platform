import { useEffect, useRef, useState } from "react";
import type {
  NotepadCollaborationSessionDescriptor,
  NotepadDocumentNode,
  NotepadPageRegion,
  NotepadPageRegionOptions,
  NotepadPageRegionVariant,
  NotepadPageSetup
} from "#shared/notepad";
import type { NotepadCollaborationBinding } from "#notepad-runtime/editor";
import type { NotepadDocument } from "../model/notepadProjectResources";
import { createNotepadCollaborationSession } from "./notepadCollaborationClient";
import {
  NotepadYjsSession,
  type NotepadYjsSessionSnapshot
} from "./notepadYjsSession";

export interface NotepadCollaborationUser {
  id: string;
  name: string;
  color: string;
}

export type UseNotepadYjsSessionResult =
  | { mode: "local"; binding: undefined; descriptor: undefined; snapshot: undefined; setDocumentRoot: undefined; setPageSetup: undefined; setPageRegionOptions: undefined; setPageLayout: undefined; setSectionPageSetup: undefined; setSectionPageRegionOptions: undefined; setSectionRegion: undefined; clearSectionOverrides: undefined; error: undefined }
  | { mode: "loading"; binding: undefined; descriptor: undefined; snapshot: undefined; setDocumentRoot: undefined; setPageSetup: undefined; setPageRegionOptions: undefined; setPageLayout: undefined; setSectionPageSetup: undefined; setSectionPageRegionOptions: undefined; setSectionRegion: undefined; clearSectionOverrides: undefined; error: undefined }
  | { mode: "error"; binding: undefined; descriptor: undefined; snapshot: undefined; setDocumentRoot: undefined; setPageSetup: undefined; setPageRegionOptions: undefined; setPageLayout: undefined; setSectionPageSetup: undefined; setSectionPageRegionOptions: undefined; setSectionRegion: undefined; clearSectionOverrides: undefined; error: string }
  | {
      mode: "collaborative";
      binding: NotepadCollaborationBinding;
      descriptor: NotepadCollaborationSessionDescriptor;
      snapshot: NotepadYjsSessionSnapshot;
      setDocumentRoot(root: NotepadDocumentNode): void;
      setPageSetup(pageSetup: NotepadPageSetup): void;
      setPageRegionOptions(options: NotepadPageRegionOptions): void;
      setPageLayout(sectionId: string, pageSetup: NotepadPageSetup, options: NotepadPageRegionOptions): void;
      setSectionPageSetup(sectionId: string, pageSetup: NotepadPageSetup | null): void;
      setSectionPageRegionOptions(sectionId: string, options: NotepadPageRegionOptions | null): void;
      setSectionRegion(sectionId: string, region: NotepadPageRegion, content: NotepadDocumentNode | null, variant?: NotepadPageRegionVariant): void;
      clearSectionOverrides(sectionId: string): void;
      error: undefined;
    };

export function useNotepadYjsSession(
  document: NotepadDocument,
  user: NotepadCollaborationUser
): UseNotepadYjsSessionResult {
  const [result, setResult] = useState<UseNotepadYjsSessionResult>(() => localOrLoading(document));
  const [sessionGeneration, setSessionGeneration] = useState(0);
  const authenticationRecoveryRef = useRef({ documentId: document.id, attempts: 0 });
  if (authenticationRecoveryRef.current.documentId !== document.id) {
    authenticationRecoveryRef.current = { documentId: document.id, attempts: 0 };
  }

  useEffect(() => {
    if (!document.resourceId) {
      setResult(localResult);
      return;
    }
    const controller = new AbortController();
    let session: NotepadYjsSession | undefined;
    let unsubscribe: (() => void) | undefined;
    let renewalTimer: ReturnType<typeof setTimeout> | undefined;
    let authenticationRecoveryTimer: ReturnType<typeof setTimeout> | undefined;
    setResult({ mode: "loading", binding: undefined, descriptor: undefined, snapshot: undefined, setDocumentRoot: undefined, setPageSetup: undefined, setPageRegionOptions: undefined, setPageLayout: undefined, setSectionPageSetup: undefined, setSectionPageRegionOptions: undefined, setSectionRegion: undefined, clearSectionOverrides: undefined, error: undefined });
    createNotepadCollaborationSession(document.projectId, document.resourceId, controller.signal)
      .then((descriptor) => {
        if (controller.signal.aborted) return;
        session = new NotepadYjsSession(descriptor);
        session.setUser(user);
        const binding: NotepadCollaborationBinding = {
          document: session.document,
          provider: session.provider,
          user
        };
        let initialSyncComplete = false;
        unsubscribe = session.subscribe((snapshot) => {
          if (controller.signal.aborted || !session) return;
          if (snapshot.status === "error") {
            const delay = notepadAuthenticationRecoveryDelay(authenticationRecoveryRef.current.attempts);
            if (delay !== null && !authenticationRecoveryTimer) {
              authenticationRecoveryRef.current.attempts += 1;
              authenticationRecoveryTimer = setTimeout(() => {
                if (!controller.signal.aborted) setSessionGeneration((generation) => generation + 1);
              }, delay);
            } else if (delay === null) {
              setResult(authenticationErrorResult);
            }
            return;
          }
          if (!initialSyncComplete) {
            if (!snapshot.synced && snapshot.status !== "synced") return;
            initialSyncComplete = true;
            authenticationRecoveryRef.current.attempts = 0;
          }
          setResult({
            mode: "collaborative",
            binding,
            descriptor,
            snapshot,
            setDocumentRoot: (root) => session?.setDocumentRoot(root),
            setPageSetup: (pageSetup) => session?.setPageSetup(pageSetup),
            setPageRegionOptions: (options) => session?.setPageRegionOptions(options),
            setPageLayout: (sectionId, pageSetup, options) => session?.setPageLayout(sectionId, pageSetup, options),
            setSectionPageSetup: (sectionId, pageSetup) => session?.setSectionPageSetup(sectionId, pageSetup),
            setSectionPageRegionOptions: (sectionId, options) => session?.setSectionPageRegionOptions(sectionId, options),
            setSectionRegion: (sectionId, region, content, variant) => session?.setSectionRegion(sectionId, region, content, variant),
            clearSectionOverrides: (sectionId) => session?.clearSectionOverrides(sectionId),
            error: undefined
          });
        });
        const renew = () => {
          if (controller.signal.aborted) return;
          if (session?.snapshot().unsyncedChanges) {
            renewalTimer = setTimeout(renew, 1_000);
            return;
          }
          setSessionGeneration((generation) => generation + 1);
        };
        renewalTimer = setTimeout(renew, notepadSessionRenewalDelay(descriptor.expiresAt));
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult({
          mode: "error",
          binding: undefined,
          descriptor: undefined,
          snapshot: undefined,
          setDocumentRoot: undefined,
          setPageSetup: undefined,
          setPageRegionOptions: undefined,
          setPageLayout: undefined,
          setSectionPageSetup: undefined,
          setSectionPageRegionOptions: undefined,
          setSectionRegion: undefined,
          clearSectionOverrides: undefined,
          error: error instanceof Error ? error.message : "Notepad collaboration session failed"
        });
      });
    return () => {
      controller.abort();
      if (renewalTimer) clearTimeout(renewalTimer);
      if (authenticationRecoveryTimer) clearTimeout(authenticationRecoveryTimer);
      unsubscribe?.();
      session?.destroy();
    };
  }, [document.id, document.projectId, document.resourceId, sessionGeneration, user.color, user.id, user.name]);

  return result;
}

export function notepadSessionRenewalDelay(expiresAt: string, now = Date.now()): number {
  const expiry = Date.parse(expiresAt);
  if (!Number.isFinite(expiry)) return 5_000;
  return Math.max(5_000, expiry - now - 60_000);
}

export function notepadAuthenticationRecoveryDelay(attempts: number): number | null {
  if (!Number.isInteger(attempts) || attempts < 0 || attempts >= 2) return null;
  return 500 * (attempts + 1);
}

const localResult: UseNotepadYjsSessionResult = {
  mode: "local",
  binding: undefined,
  descriptor: undefined,
  snapshot: undefined,
  setDocumentRoot: undefined,
  setPageSetup: undefined,
  setPageRegionOptions: undefined,
  setPageLayout: undefined,
  setSectionPageSetup: undefined,
  setSectionPageRegionOptions: undefined,
  setSectionRegion: undefined,
  clearSectionOverrides: undefined,
  error: undefined
};

const authenticationErrorResult: UseNotepadYjsSessionResult = {
  mode: "error",
  binding: undefined,
  descriptor: undefined,
  snapshot: undefined,
  setDocumentRoot: undefined,
  setPageSetup: undefined,
  setPageRegionOptions: undefined,
  setPageLayout: undefined,
  setSectionPageSetup: undefined,
  setSectionPageRegionOptions: undefined,
  setSectionRegion: undefined,
  clearSectionOverrides: undefined,
  error: "Notepad collaboration authentication failed after session renewal"
};

function localOrLoading(document: NotepadDocument): UseNotepadYjsSessionResult {
  return document.resourceId
    ? { mode: "loading", binding: undefined, descriptor: undefined, snapshot: undefined, setDocumentRoot: undefined, setPageSetup: undefined, setPageRegionOptions: undefined, setPageLayout: undefined, setSectionPageSetup: undefined, setSectionPageRegionOptions: undefined, setSectionRegion: undefined, clearSectionOverrides: undefined, error: undefined }
    : localResult;
}
