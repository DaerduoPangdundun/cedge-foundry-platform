import { useEffect, useRef, useState } from "react";
import type { PlatformAgentDraftRecord } from "#shared/agents";

import type { AgentAutosaveState } from "../model/types";
import type { PersistedAgentEditorState } from "../model/agentStudioModel";
import type { RuntimeAgentResourceBinding } from "../model/resourceBinding";

type UseAgentDraftAutosaveOptions = {
  activeAgent: PlatformAgentDraftRecord | null;
  binding: RuntimeAgentResourceBinding | null;
  delayMs: number;
  persistedEditorSnapshot: string;
  persistedEditorState: PersistedAgentEditorState;
  studioMode: "home" | "wizard" | "editor";
  onAutosave: (
    agentId: string,
    state: PersistedAgentEditorState,
    sequence: number,
    binding: RuntimeAgentResourceBinding | null
  ) => void;
};

export function useAgentDraftAutosave({
  activeAgent,
  binding,
  delayMs,
  persistedEditorSnapshot,
  persistedEditorState,
  studioMode,
  onAutosave
}: UseAgentDraftAutosaveOptions) {
  const [autosaveState, setAutosaveState] = useState<AgentAutosaveState>("idle");
  const [autosaveError, setAutosaveError] = useState<string | null>(null);
  const baselineRef = useRef("");
  const persistedEditorStateRef = useRef<PersistedAgentEditorState | null>(null);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autosaveSequenceRef = useRef(0);
  const onAutosaveRef = useRef(onAutosave);

  persistedEditorStateRef.current = persistedEditorState;
  onAutosaveRef.current = onAutosave;

  function clearAutosaveTimer() {
    if (!autosaveTimerRef.current) return;
    clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = null;
  }

  function advanceAutosaveSequence(): number {
    autosaveSequenceRef.current += 1;
    return autosaveSequenceRef.current;
  }

  function isAutosaveSequenceCurrent(sequence: number): boolean {
    return sequence === autosaveSequenceRef.current;
  }

  function markAutosaveBaseline(snapshot: string, state: AgentAutosaveState = "idle", error: string | null = null) {
    baselineRef.current = snapshot;
    setAutosaveState(state);
    setAutosaveError(error);
  }

  function resetAutosave() {
    clearAutosaveTimer();
    advanceAutosaveSequence();
    baselineRef.current = "";
    setAutosaveState("idle");
    setAutosaveError(null);
  }

  function beginManualSave() {
    clearAutosaveTimer();
    advanceAutosaveSequence();
  }

  function isAutosaveBaseline(snapshot: string): boolean {
    return snapshot === baselineRef.current;
  }

  useEffect(() => {
    if (studioMode !== "editor" || !activeAgent) return;
    if (persistedEditorSnapshot === baselineRef.current) {
      setAutosaveState((current) => current === "pending" ? "idle" : current);
      return;
    }

    clearAutosaveTimer();
    setAutosaveState("pending");
    setAutosaveError(null);
    const sequence = advanceAutosaveSequence();
    autosaveTimerRef.current = setTimeout(() => {
      onAutosaveRef.current(activeAgent.agentId, persistedEditorState, sequence, binding);
    }, delayMs);
  }, [
    activeAgent?.agentId,
    binding?.projectId,
    binding?.resourceId,
    delayMs,
    persistedEditorSnapshot,
    studioMode
  ]);

  useEffect(() => clearAutosaveTimer, []);

  return {
    autosaveState,
    autosaveError,
    persistedEditorStateRef,
    beginManualSave,
    clearAutosaveTimer,
    isAutosaveBaseline,
    isAutosaveSequenceCurrent,
    markAutosaveBaseline,
    resetAutosave,
    setAutosaveError,
    setAutosaveState
  };
}
