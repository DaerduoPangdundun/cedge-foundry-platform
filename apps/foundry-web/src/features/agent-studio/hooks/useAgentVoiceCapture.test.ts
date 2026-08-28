import { describe, expect, it, vi } from "vitest";
import {
  AgentVoicePlaybackController,
  AgentVoicePlaybackError,
  createAgentVoiceSessionAudioContexts,
  encodeMonoWav,
  prepareAgentVoiceAudioContext,
  stopAgentVoicePlayback,
  type AgentVoicePlaybackAudioContext
} from "./useAgentVoiceCapture";
import { AgentVoiceUtteranceSegmenter } from "../voice/agentVoiceVad";

describe("AgentVoicePlaybackController", () => {
  it("does not reset an in-progress microphone utterance when playback is already idle", () => {
    const segmenter = new AgentVoiceUtteranceSegmenter();
    const stopPlayback = vi.fn();
    let utteranceCommitted = false;

    for (let index = 0; index < 15; index += 1) {
      segmenter.process(voiceFrame(0.001), 16_000);
    }
    for (let index = 0; index < 5; index += 1) {
      const result = segmenter.process(voiceFrame(0.08), 16_000);
      if (result.speechStarted) {
        stopAgentVoicePlayback(
          { active: false, stopPlayback },
          () => segmenter.reset()
        );
      }
    }
    for (let index = 0; index < 20; index += 1) {
      segmenter.process(voiceFrame(0.08), 16_000);
    }
    for (let index = 0; index < 32; index += 1) {
      const result = segmenter.process(voiceFrame(0.001), 16_000);
      utteranceCommitted ||= Boolean(result.utterance);
    }

    expect(stopPlayback).toHaveBeenCalledTimes(1);
    expect(utteranceCommitted).toBe(true);
  });

  it("keeps the user-unlocked playback context separate from microphone capture", () => {
    const playbackContext = audioContextFixture().context as AudioContext;
    const captureContext = { state: "running" } as AudioContext;
    const contexts = createAgentVoiceSessionAudioContexts({
      audioContext: playbackContext,
      ready: Promise.resolve()
    }, () => captureContext);

    expect(contexts.captureAudioContext).toBe(captureContext);
    expect(contexts.playbackAudioContext).toBe(playbackContext);
    expect(contexts.captureAudioContext).not.toBe(contexts.playbackAudioContext);
  });

  it("starts the AudioContext unlock synchronously for the voice-mode button gesture", async () => {
    const fixture = audioContextFixture({ initialState: "suspended" });
    const createAudioContext = vi.fn(() => fixture.context as AudioContext);

    const prepared = prepareAgentVoiceAudioContext(null, createAudioContext);

    expect(createAudioContext).toHaveBeenCalledTimes(1);
    expect(fixture.resume).toHaveBeenCalledTimes(1);
    await expect(prepared.ready).resolves.toBeUndefined();
    expect(prepared.audioContext.state).toBe("running");
  });

  it("resumes a suspended AudioContext before starting TTS playback", async () => {
    const order: string[] = [];
    const fixture = audioContextFixture({
      initialState: "suspended",
      onCreateSource: () => order.push("create-source"),
      onDecode: () => order.push("decode"),
      onResume: () => order.push("resume"),
      onStart: () => order.push("start")
    });
    const controller = new AgentVoicePlaybackController(fixture.context);
    const onEnded = vi.fn();

    await controller.play(validWavBlob(), onEnded);

    expect(fixture.resume).toHaveBeenCalledTimes(1);
    expect(fixture.source.start).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["decode", "resume", "create-source", "start"]);
    expect(controller.active).toBe(true);

    fixture.endPlayback();
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(fixture.source.disconnect).toHaveBeenCalledTimes(1);
    expect(controller.active).toBe(false);
  });

  it("rejects explicitly when resume resolves but the AudioContext stays suspended", async () => {
    const fixture = audioContextFixture({ initialState: "suspended", resumeState: "suspended" });
    const controller = new AgentVoicePlaybackController(fixture.context);

    await expect(controller.play(validWavBlob(), vi.fn())).rejects.toMatchObject({
      code: "context_not_running"
    } satisfies Partial<AgentVoicePlaybackError>);
    expect(fixture.resume).toHaveBeenCalledTimes(1);
    expect(fixture.createBufferSource).not.toHaveBeenCalled();
  });

  it("reports a browser autoplay refusal instead of silently scheduling audio", async () => {
    const refusal = new DOMException("playback requires a user gesture", "NotAllowedError");
    const fixture = audioContextFixture({ initialState: "suspended", resumeError: refusal });
    const controller = new AgentVoicePlaybackController(fixture.context);

    await expect(controller.play(validWavBlob(), vi.fn())).rejects.toMatchObject({
      code: "context_resume_failed",
      originalError: refusal
    } satisfies Partial<AgentVoicePlaybackError>);
    expect(fixture.source.start).not.toHaveBeenCalled();
  });

  it("rejects a playback generation cancelled while audio is decoding", async () => {
    let resolveDecode: ((buffer: AudioBuffer) => void) | undefined;
    const decodePromise = new Promise<AudioBuffer>((resolve) => {
      resolveDecode = resolve;
    });
    const fixture = audioContextFixture({ decodePromise });
    const controller = new AgentVoicePlaybackController(fixture.context);
    const blob = {
      arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(44))
    } as unknown as Blob;

    const pending = controller.play(blob, vi.fn());
    await Promise.resolve();
    expect(fixture.decodeAudioData).toHaveBeenCalledTimes(1);
    controller.stopPlayback();
    resolveDecode?.({ duration: 1 } as AudioBuffer);

    await expect(pending).rejects.toMatchObject({
      code: "playback_cancelled"
    } satisfies Partial<AgentVoicePlaybackError>);
    expect(fixture.source.start).not.toHaveBeenCalled();
  });

  it("rejects playback after the owning voice session has stopped", async () => {
    const fixture = audioContextFixture();
    const controller = new AgentVoicePlaybackController(fixture.context);
    controller.stop();

    await expect(controller.play(validWavBlob(), vi.fn())).rejects.toMatchObject({
      code: "playback_stopped"
    } satisfies Partial<AgentVoicePlaybackError>);
    expect(fixture.decodeAudioData).not.toHaveBeenCalled();
  });

  it("fails and releases the source if the AudioContext suspends as playback starts", async () => {
    const fixture = audioContextFixture({ suspendOnStart: true });
    const controller = new AgentVoicePlaybackController(fixture.context);

    await expect(controller.play(validWavBlob(), vi.fn())).rejects.toMatchObject({
      code: "context_not_running"
    } satisfies Partial<AgentVoicePlaybackError>);
    expect(fixture.source.start).toHaveBeenCalledTimes(1);
    expect(fixture.source.stop).toHaveBeenCalledTimes(1);
    expect(fixture.source.disconnect).toHaveBeenCalledTimes(1);
    expect(controller.active).toBe(false);
  });
});

function validWavBlob(): Blob {
  const samples = new Float32Array(320);
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = Math.sin(index / 8) * 0.25;
  }
  return new Blob([encodeMonoWav([samples], 16_000)], { type: "audio/wav" });
}

function voiceFrame(amplitude: number): Float32Array {
  return new Float32Array(320).fill(amplitude);
}

function audioContextFixture({
  decodePromise,
  initialState = "running",
  onCreateSource,
  onDecode,
  onResume,
  onStart,
  resumeError,
  resumeState = "running",
  suspendOnStart = false
}: {
  decodePromise?: Promise<AudioBuffer>;
  initialState?: AudioContextState;
  onCreateSource?: () => void;
  onDecode?: () => void;
  onResume?: () => void;
  onStart?: () => void;
  resumeError?: unknown;
  resumeState?: AudioContextState;
  suspendOnStart?: boolean;
} = {}) {
  let state = initialState;
  const source = {
    buffer: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    onended: null,
    start: vi.fn(() => {
      onStart?.();
      if (suspendOnStart) state = "suspended";
    }),
    stop: vi.fn()
  } as unknown as AudioBufferSourceNode;
  const resume = vi.fn(async () => {
    onResume?.();
    if (resumeError) throw resumeError;
    state = resumeState;
  });
  const decodeAudioData = vi.fn(async () => {
    onDecode?.();
    return decodePromise ?? ({ duration: 1 } as AudioBuffer);
  });
  const createBufferSource = vi.fn(() => {
    onCreateSource?.();
    return source;
  });
  const context: AgentVoicePlaybackAudioContext = {
    createBufferSource,
    decodeAudioData,
    destination: {} as AudioDestinationNode,
    get state() {
      return state;
    },
    resume
  };

  return {
    context,
    createBufferSource,
    decodeAudioData,
    endPlayback: () => source.onended?.call(source, new Event("ended")),
    resume,
    source
  };
}
