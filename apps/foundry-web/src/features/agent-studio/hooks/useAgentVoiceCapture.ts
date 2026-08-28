import { useCallback, useEffect, useRef, useState } from "react";
import voiceCaptureWorkletUrl from "../voice/agentVoiceCapture.worklet.js?worker&url";
import { AgentVoiceUtteranceSegmenter } from "../voice/agentVoiceVad";

export type AgentVoiceCapturePhase = "idle" | "listening" | "speaking" | "processing" | "playing";

export interface AgentVoiceUtterance {
  data: string;
  durationMs: number;
  format: "wav";
}

interface VoiceCaptureCallbacks {
  onError: (error: Error) => void;
  onSpeechStart?: () => void;
  onUtterance: (utterance: AgentVoiceUtterance) => Promise<void> | void;
}

interface WorkletAudioFrameMessage {
  type: "audio-frame";
  sampleRate: number;
  samples: Float32Array;
}

export type AgentVoicePlaybackErrorCode =
  | "context_closed"
  | "context_not_running"
  | "context_resume_failed"
  | "decode_failed"
  | "media_read_failed"
  | "playback_cancelled"
  | "playback_start_failed"
  | "playback_stopped";

export class AgentVoicePlaybackError extends Error {
  readonly code: AgentVoicePlaybackErrorCode;
  readonly originalError?: unknown;

  constructor(code: AgentVoicePlaybackErrorCode, message: string, originalError?: unknown) {
    super(message);
    this.name = "AgentVoicePlaybackError";
    this.code = code;
    this.originalError = originalError;
  }
}

export interface AgentVoicePlaybackAudioContext {
  readonly destination: AudioDestinationNode;
  readonly state: AudioContextState;
  createBufferSource(): AudioBufferSourceNode;
  decodeAudioData(audioData: ArrayBuffer): Promise<AudioBuffer>;
  resume(): Promise<void>;
}

export interface PreparedAgentVoiceAudioContext {
  audioContext: AudioContext;
  ready: Promise<void>;
}

export interface AgentVoiceSessionAudioContexts {
  captureAudioContext: AudioContext;
  playbackAudioContext: AudioContext;
}

const WORKLET_PROCESSOR_NAME = "agent-voice-capture";
const WORKLET_FRAME_DURATION_MS = 20;

export class AgentVoicePlaybackController {
  private generation = 0;
  private source: AudioBufferSourceNode | null = null;
  private stopped = false;

  constructor(private readonly audioContext: AgentVoicePlaybackAudioContext) {}

  get active(): boolean {
    return this.source !== null;
  }

  async play(blob: Blob, onEnded: () => void): Promise<void> {
    this.assertUsable();
    this.stopPlayback();
    const generation = this.generation;

    let encoded: ArrayBuffer;
    try {
      encoded = await blob.arrayBuffer();
    } catch (error) {
      this.assertCurrent(generation, "读取音频时");
      throw new AgentVoicePlaybackError("media_read_failed", "无法读取 TTS 回复音频。", error);
    }
    this.assertCurrent(generation, "读取音频后");

    let decoded: AudioBuffer;
    try {
      decoded = await this.audioContext.decodeAudioData(encoded);
    } catch (error) {
      this.assertCurrent(generation, "解码音频时");
      throw new AgentVoicePlaybackError("decode_failed", "浏览器无法解码 TTS 回复音频。", error);
    }
    this.assertCurrent(generation, "解码音频后");

    try {
      await ensureAgentVoiceAudioContextRunning(this.audioContext);
    } catch (error) {
      this.assertCurrent(generation, "恢复音频输出时");
      throw error;
    }
    this.assertCurrent(generation, "恢复音频输出后");

    const playback = this.audioContext.createBufferSource();
    playback.buffer = decoded;
    playback.connect(this.audioContext.destination);
    playback.onended = () => {
      if (this.source !== playback) return;
      playback.onended = null;
      disconnectAudioSource(playback);
      this.source = null;
      onEnded();
    };
    this.source = playback;
    try {
      playback.start();
    } catch (error) {
      this.releaseSource(playback);
      throw new AgentVoicePlaybackError("playback_start_failed", "浏览器无法启动 TTS 回复音频播放。", error);
    }
    if (this.audioContext.state !== "running") {
      this.releaseSource(playback, true);
      throw new AgentVoicePlaybackError(
        "context_not_running",
        `浏览器音频输出处于 ${String(this.audioContext.state)} 状态，TTS 回复未播放。`
      );
    }
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.stopPlayback();
  }

  stopPlayback(): void {
    this.generation += 1;
    const playback = this.source;
    if (!playback) return;
    this.releaseSource(playback, true);
  }

  private assertUsable(): void {
    if (!this.stopped) return;
    throw new AgentVoicePlaybackError("playback_stopped", "语音会话已结束，无法播放 TTS 回复。");
  }

  private assertCurrent(generation: number, stage: string): void {
    this.assertUsable();
    if (generation === this.generation) return;
    throw new AgentVoicePlaybackError("playback_cancelled", `TTS 回复播放已取消（${stage}）。`);
  }

  private releaseSource(playback: AudioBufferSourceNode, stop = false): void {
    if (this.source === playback) this.source = null;
    playback.onended = null;
    if (stop) {
      try {
        playback.stop();
      } catch {
        // The source may not have started or may already have ended.
      }
    }
    disconnectAudioSource(playback);
  }
}

export function stopAgentVoicePlayback(
  playback: Pick<AgentVoicePlaybackController, "active" | "stopPlayback">,
  resetCapture: () => void
): boolean {
  const wasPlaying = playback.active;
  playback.stopPlayback();
  if (!wasPlaying) return false;
  resetCapture();
  return true;
}

export async function ensureAgentVoiceAudioContextRunning(
  audioContext: AgentVoicePlaybackAudioContext
): Promise<void> {
  if (audioContext.state === "closed") {
    throw new AgentVoicePlaybackError("context_closed", "浏览器音频会话已关闭，无法播放 TTS 回复。");
  }
  if (audioContext.state !== "running") {
    try {
      await audioContext.resume();
    } catch (error) {
      throw new AgentVoicePlaybackError(
        "context_resume_failed",
        "浏览器阻止了音频输出，请点击页面后重新进入语音模式。",
        error
      );
    }
  }
  if (audioContext.state !== "running") {
    throw new AgentVoicePlaybackError(
      "context_not_running",
      `浏览器音频输出仍处于 ${String(audioContext.state)} 状态，请点击页面后重试。`
    );
  }
}

export function prepareAgentVoiceAudioContext(
  existingAudioContext: AudioContext | null = null,
  createAudioContext: () => AudioContext = () => new AudioContext({ latencyHint: "interactive" })
): PreparedAgentVoiceAudioContext {
  const audioContext = existingAudioContext?.state === "closed"
    ? createAudioContext()
    : existingAudioContext ?? createAudioContext();
  // Calling resume before returning is intentional: callers invoke this function directly
  // from the voice-mode button handler while Chrome still grants transient user activation.
  const ready = ensureAgentVoiceAudioContextRunning(audioContext);
  // The session awaits the original promise later. Attach a handler now so a rejected
  // autoplay unlock cannot become an unhandled rejection while readiness checks run.
  void ready.catch(() => undefined);
  return { audioContext, ready };
}

export function createAgentVoiceSessionAudioContexts(
  preparedPlayback: PreparedAgentVoiceAudioContext | null,
  createAudioContext: () => AudioContext = () => new AudioContext({ latencyHint: "interactive" })
): AgentVoiceSessionAudioContexts {
  const captureAudioContext = createAudioContext();
  return {
    captureAudioContext,
    playbackAudioContext: preparedPlayback?.audioContext ?? captureAudioContext
  };
}

function disconnectAudioSource(source: AudioBufferSourceNode): void {
  try {
    source.disconnect();
  } catch {
    // A source can already be disconnected by the browser after it ends.
  }
}

export function useAgentVoiceCapture(callbacks: VoiceCaptureCallbacks) {
  const callbacksRef = useRef(callbacks);
  const preparedAudioContextRef = useRef<PreparedAgentVoiceAudioContext | null>(null);
  const sessionRef = useRef<VoiceCaptureSession | null>(null);
  const startGenerationRef = useRef(0);
  const [phase, setPhase] = useState<AgentVoiceCapturePhase>("idle");

  callbacksRef.current = callbacks;

  const stop = useCallback(() => {
    startGenerationRef.current += 1;
    sessionRef.current?.stop();
    sessionRef.current = null;
    setPhase("idle");
  }, []);

  const stopPlayback = useCallback(() => {
    sessionRef.current?.stopPlayback();
  }, []);

  const play = useCallback(async (blob: Blob, onEnded: () => void) => {
    const session = sessionRef.current;
    if (!session) throw new Error("语音会话尚未就绪，无法播放 TTS 回复。");
    await session.play(blob, onEnded);
  }, []);

  const preparePlayback = useCallback((): Promise<void> => {
    const prepared = prepareAgentVoiceAudioContext(preparedAudioContextRef.current?.audioContext ?? null);
    preparedAudioContextRef.current = prepared;
    return prepared.ready;
  }, []);

  const start = useCallback(async () => {
    const preparedAudioContext = preparedAudioContextRef.current;
    preparedAudioContextRef.current = null;
    stop();
    const generation = startGenerationRef.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      callbacksRef.current.onError(new Error("当前浏览器不支持麦克风录音，请使用 HTTPS 或 localhost。"));
      return;
    }
    if (typeof AudioWorkletNode === "undefined") {
      callbacksRef.current.onError(new Error("当前浏览器不支持 AudioWorklet，无法启动低延迟语音模式。"));
      return;
    }
    try {
      const session = await VoiceCaptureSession.create({
        onError: (error) => callbacksRef.current.onError(error),
        onPhase: setPhase,
        onSpeechStart: () => callbacksRef.current.onSpeechStart?.(),
        onUtterance: (utterance) => callbacksRef.current.onUtterance(utterance)
      }, preparedAudioContext);
      if (generation !== startGenerationRef.current) {
        session.stop();
        return;
      }
      sessionRef.current = session;
      session.start();
    } catch (error) {
      callbacksRef.current.onError(error instanceof Error ? error : new Error("无法启动麦克风。"));
      setPhase("idle");
    }
  }, [stop]);

  useEffect(() => () => {
    stop();
    const prepared = preparedAudioContextRef.current;
    preparedAudioContextRef.current = null;
    if (prepared && prepared.audioContext.state !== "closed") {
      void prepared.audioContext.close().catch(() => undefined);
    }
  }, [stop]);

  return { phase, play, preparePlayback, start, stop, stopPlayback };
}

class VoiceCaptureSession {
  private readonly audioContext: AudioContext;
  private readonly callbacks: VoiceCaptureCallbacks & { onPhase: (phase: AgentVoiceCapturePhase) => void };
  private readonly captureNode: AudioWorkletNode;
  private readonly playback: AgentVoicePlaybackController;
  private readonly segmenter = new AgentVoiceUtteranceSegmenter();
  private readonly silentGain: GainNode;
  private readonly source: MediaStreamAudioSourceNode;
  private readonly stream: MediaStream;
  private processingCount = 0;
  private speaking = false;
  private stopped = false;

  static async create(
    callbacks: VoiceCaptureCallbacks & { onPhase: (phase: AgentVoiceCapturePhase) => void },
    preparedAudioContext: PreparedAgentVoiceAudioContext | null = null
  ) {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });
    // Capture deliberately uses its own context. Reusing the output context that
    // was unlocked by the voice-mode click caused Chrome to stop delivering
    // AudioWorklet input frames on some devices.
    const {
      captureAudioContext: audioContext,
      playbackAudioContext
    } = createAgentVoiceSessionAudioContexts(preparedAudioContext);
    try {
      if (preparedAudioContext) await preparedAudioContext.ready;
      await ensureAgentVoiceAudioContextRunning(audioContext);
      await audioContext.audioWorklet.addModule(voiceCaptureWorkletUrl);
      return new VoiceCaptureSession(stream, audioContext, playbackAudioContext, callbacks);
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      await audioContext.close().catch(() => undefined);
      if (playbackAudioContext !== audioContext) {
        await playbackAudioContext.close().catch(() => undefined);
      }
      throw error;
    }
  }

  private constructor(
    stream: MediaStream,
    audioContext: AudioContext,
    private readonly playbackAudioContext: AudioContext,
    callbacks: VoiceCaptureCallbacks & { onPhase: (phase: AgentVoiceCapturePhase) => void }
  ) {
    this.stream = stream;
    this.audioContext = audioContext;
    this.callbacks = callbacks;
    this.playback = new AgentVoicePlaybackController(playbackAudioContext);
    this.source = audioContext.createMediaStreamSource(stream);
    this.captureNode = new AudioWorkletNode(audioContext, WORKLET_PROCESSOR_NAME, {
      channelCount: 1,
      channelCountMode: "explicit",
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { frameDurationMs: WORKLET_FRAME_DURATION_MS }
    });
    this.silentGain = audioContext.createGain();
    this.silentGain.gain.value = 0;
    this.captureNode.port.onmessage = (event: MessageEvent<unknown>) => this.handleWorkletMessage(event.data);
    this.captureNode.port.onmessageerror = () => this.fail(new Error("麦克风音频帧传输失败。"));
    this.captureNode.addEventListener("processorerror", () => this.fail(new Error("麦克风音频处理器异常退出。")));
  }

  start(): void {
    this.source.connect(this.captureNode);
    // Web Audio nodes must remain connected to an output to be processed.
    // The zero-gain node prevents microphone loopback.
    this.captureNode.connect(this.silentGain);
    this.silentGain.connect(this.audioContext.destination);
    this.updatePhase();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.playback.stop();
    this.captureNode.port.onmessage = null;
    this.captureNode.disconnect();
    this.source.disconnect();
    this.silentGain.disconnect();
    this.segmenter.reset();
    this.stream.getTracks().forEach((track) => track.stop());
    void this.audioContext.close();
    if (this.playbackAudioContext !== this.audioContext) {
      void this.playbackAudioContext.close();
    }
  }

  async play(blob: Blob, onEnded: () => void): Promise<void> {
    this.segmenter.reset();
    this.speaking = false;
    await this.playback.play(blob, () => {
      onEnded();
      this.updatePhase();
    });
    this.updatePhase();
  }

  stopPlayback(): void {
    // An idle playback stop must not erase an utterance that the microphone VAD
    // is currently collecting. This used to reset on every speech-start event,
    // so the utterance could never reach its silence/commit boundary.
    stopAgentVoicePlayback(this.playback, () => {
      this.segmenter.reset();
      this.speaking = false;
      this.updatePhase();
    });
  }

  private handleWorkletMessage(value: unknown): void {
    if (this.stopped || this.playback.active || !isWorkletAudioFrame(value)) return;
    try {
      const result = this.segmenter.process(value.samples, value.sampleRate);
      if (result.speechStarted) {
        this.speaking = true;
        this.callbacks.onSpeechStart?.();
      }
      if (result.utterance) {
        this.speaking = false;
        this.deliverUtterance(result.utterance.chunks, result.utterance.sampleRate, result.utterance.durationMs);
      } else {
        this.speaking = result.speaking;
      }
      this.updatePhase();
    } catch (error) {
      this.fail(error instanceof Error ? error : new Error("语音活动检测失败。"));
    }
  }

  private deliverUtterance(chunks: Float32Array[], sampleRate: number, durationMs: number): void {
    this.processingCount += 1;
    this.updatePhase();
    const wav = encodeMonoWav(chunks, sampleRate);
    void Promise.resolve(this.callbacks.onUtterance({
      data: arrayBufferToBase64(wav),
      durationMs,
      format: "wav"
    })).catch((error) => {
      this.callbacks.onError(error instanceof Error ? error : new Error("语音发送失败。"));
    }).finally(() => {
      this.processingCount = Math.max(0, this.processingCount - 1);
      this.updatePhase();
    });
  }

  private updatePhase(): void {
    if (this.stopped) return;
    this.callbacks.onPhase(
      this.playback.active
        ? "playing"
        : this.speaking
          ? "speaking"
          : this.processingCount > 0
            ? "processing"
            : "listening"
    );
  }

  private fail(error: Error): void {
    if (this.stopped) return;
    this.callbacks.onError(error);
    this.stop();
  }
}

function isWorkletAudioFrame(value: unknown): value is WorkletAudioFrameMessage {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<WorkletAudioFrameMessage>;
  return candidate.type === "audio-frame"
    && candidate.samples instanceof Float32Array
    && typeof candidate.sampleRate === "number"
    && Number.isFinite(candidate.sampleRate)
    && candidate.sampleRate > 0;
}

export function encodeMonoWav(chunks: Float32Array[], sampleRate: number): ArrayBuffer {
  const sampleCount = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const buffer = new ArrayBuffer(44 + sampleCount * 2);
  const view = new DataView(buffer);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + sampleCount * 2, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, sampleCount * 2, true);
  let offset = 44;
  for (const chunk of chunks) {
    for (const raw of chunk) {
      const sample = Math.max(-1, Math.min(1, raw));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return buffer;
}

function writeAscii(view: DataView, offset: number, value: string): void {
  for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const blockSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += blockSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + blockSize, bytes.length)));
  }
  return btoa(binary);
}
