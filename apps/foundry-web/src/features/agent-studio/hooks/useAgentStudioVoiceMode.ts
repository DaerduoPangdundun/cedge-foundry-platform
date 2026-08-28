import type { AipChatContentPart, AipSpeechSynthesisRequest } from "#shared/aip-control";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentRunResponse,
  PlatformAgentTestRunResponse
} from "#shared/agents";
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import {
  runtimeAgentBindingFromDraft,
  type RuntimeAgentResourceBinding
} from "../model/resourceBinding";
import {
  getAgentVoiceMedia,
  getAgentVoiceModeReadiness
} from "../services/agentStudioPersistence";
import { useAgentVoiceCapture } from "./useAgentVoiceCapture";

export type AgentVoiceModeState = "idle" | "checking" | "ready";

interface AgentVoiceRunOptions {
  contentParts?: AipChatContentPart[];
  interactionMode?: "text" | "voice";
  speech?: AipSpeechSynthesisRequest;
  transcriptInput?: string;
}

export function useAgentStudioVoiceMode({
  activeAgent,
  activeAgentModel,
  agentSpeechModel,
  persistedEditorSnapshot,
  projectRequiredMessage,
  cancelAgentRun,
  currentRuntimeAgentBinding,
  isAutosaveBaseline,
  runAgentTest,
  saveActiveAgent,
  setAgentNotice
}: {
  activeAgent: PlatformAgentDraftRecord | null;
  activeAgentModel: string;
  agentSpeechModel: string;
  persistedEditorSnapshot: string;
  projectRequiredMessage: string;
  cancelAgentRun: () => void;
  currentRuntimeAgentBinding: (agent?: PlatformAgentDraftRecord | null) => RuntimeAgentResourceBinding | null;
  isAutosaveBaseline: (snapshot: string) => boolean;
  runAgentTest: (
    options?: AgentVoiceRunOptions
  ) => Promise<PlatformAgentRunResponse | PlatformAgentTestRunResponse | null>;
  saveActiveAgent: () => Promise<PlatformAgentDraftRecord | null>;
  setAgentNotice: (notice: string | null) => void;
}) {
  const i18n = useI18n();
  const [voiceModeState, setVoiceModeState] = useState<AgentVoiceModeState>("idle");
  const voiceModeRequestRef = useRef(0);
  const captureStopRef = useRef<() => void>(() => undefined);
  const playbackPrepareRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const playbackStopRef = useRef<() => void>(() => undefined);
  const playbackActiveRef = useRef(false);
  const playbackGuardUntilRef = useRef(0);

  useEffect(() => {
    voiceModeRequestRef.current += 1;
    setVoiceModeState("idle");
  }, [activeAgent?.agentId, activeAgentModel, agentSpeechModel]);

  const enterVoiceMode = useCallback(async () => {
    const requestId = voiceModeRequestRef.current + 1;
    voiceModeRequestRef.current = requestId;
    setAgentNotice(null);
    setVoiceModeState("checking");

    try {
      const playbackReady = playbackPrepareRef.current();
      const draftPromise = activeAgent && isAutosaveBaseline(persistedEditorSnapshot)
        ? Promise.resolve(activeAgent)
        : saveActiveAgent();
      const [savedDraft] = await Promise.all([draftPromise, playbackReady]);
      if (!savedDraft || voiceModeRequestRef.current !== requestId) {
        if (voiceModeRequestRef.current === requestId) setVoiceModeState("idle");
        return;
      }
      const binding = runtimeAgentBindingFromDraft(savedDraft);
      if (!binding) throw new Error(projectRequiredMessage);
      const readiness = await getAgentVoiceModeReadiness({ agentId: savedDraft.agentId, binding });
      if (voiceModeRequestRef.current !== requestId) return;
      if (readiness.ready) {
        setAgentNotice(null);
        setVoiceModeState("ready");
        return;
      }
      setVoiceModeState("idle");
      const messages = [readiness.checks.omni, readiness.checks.tts]
        .filter((check) => !check.ready)
        .map((check) => check.message)
        .filter((message): message is string => Boolean(message));
      setAgentNotice(messages.join(" ") || i18n.t("agentStudio.voiceModeUnavailable"));
    } catch (error) {
      if (voiceModeRequestRef.current !== requestId) return;
      setVoiceModeState("idle");
      setAgentNotice(error instanceof Error ? error.message : i18n.t("agentStudio.voiceModeUnavailable"));
    }
  }, [activeAgent, i18n, isAutosaveBaseline, persistedEditorSnapshot, projectRequiredMessage, saveActiveAgent, setAgentNotice]);

  const stopVoicePlayback = useCallback(() => {
    playbackStopRef.current();
    playbackActiveRef.current = false;
    playbackGuardUntilRef.current = 0;
  }, []);

  const voiceCapture = useAgentVoiceCapture({
    onError: (error) => {
      setAgentNotice(error.message);
      setVoiceModeState("idle");
    },
    onSpeechStart: () => {
      if (playbackActiveRef.current || Date.now() < playbackGuardUntilRef.current) return;
      cancelAgentRun();
    },
    onUtterance: async (utterance) => {
      if (playbackActiveRef.current || Date.now() < playbackGuardUntilRef.current) return;
      const response = await runAgentTest({
        interactionMode: "voice",
        transcriptInput: i18n.t("agentStudio.voiceMessageLabel"),
        contentParts: [{
          type: "input_audio",
          input_audio: { data: utterance.data, format: utterance.format }
        }],
        speech: agentSpeechModel ? { modelId: agentSpeechModel } : undefined
      });
      const artifact = response?.mediaOutputs?.find((output) => output.kind === "audio");
      const agent = activeAgent;
      const binding = currentRuntimeAgentBinding(agent);
      if (!artifact || !agent || !binding) return;
      const blob = await getAgentVoiceMedia({
        agentId: agent.agentId,
        binding,
        blobRef: artifact.blobRef,
        contentType: artifact.contentType
      });
      stopVoicePlayback();
      playbackGuardUntilRef.current = Number.POSITIVE_INFINITY;
      playbackActiveRef.current = true;
      try {
        await voiceCapture.play(blob, () => {
          playbackActiveRef.current = false;
          playbackGuardUntilRef.current = Date.now() + 1_200;
        });
      } catch (error) {
        playbackActiveRef.current = false;
        playbackGuardUntilRef.current = 0;
        throw error;
      }
    }
  });

  captureStopRef.current = voiceCapture.stop;
  playbackPrepareRef.current = voiceCapture.preparePlayback;
  playbackStopRef.current = voiceCapture.stopPlayback;

  useEffect(() => {
    if (voiceModeState === "ready") {
      void voiceCapture.start();
    } else {
      voiceCapture.stop();
    }
  }, [voiceModeState, voiceCapture.start, voiceCapture.stop]);

  const exitVoiceMode = useCallback(() => {
    voiceModeRequestRef.current += 1;
    captureStopRef.current();
    playbackStopRef.current();
    cancelAgentRun();
    playbackActiveRef.current = false;
    playbackGuardUntilRef.current = 0;
    setVoiceModeState("idle");
  }, [cancelAgentRun]);

  return {
    enterVoiceMode,
    exitVoiceMode,
    voiceCapturePhase: voiceCapture.phase,
    voiceModeState
  };
}
