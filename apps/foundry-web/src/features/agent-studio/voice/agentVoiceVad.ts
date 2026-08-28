export interface AgentVoiceVadConfig {
  /** Audio retained before speech is confirmed so the first syllable is not clipped. */
  preRollMs: number;
  /** Consecutive voiced audio required before opening an utterance. */
  speechStartMs: number;
  /** Consecutive non-voiced audio required before closing an utterance. */
  speechEndMs: number;
  /** Silence retained after the last voiced frame for natural boundaries. */
  trailingSilenceMs: number;
  /** Minimum voiced duration; shorter transients are discarded. */
  minVoicedMs: number;
  /** Hard safety boundary for a single request payload. */
  maxUtteranceMs: number;
  initialNoiseFloor: number;
  minimumNoiseFloor: number;
  maximumNoiseFloor: number;
  activationRatio: number;
  continuationRatio: number;
  activationOffset: number;
  continuationOffset: number;
}

export const DEFAULT_AGENT_VOICE_VAD_CONFIG: AgentVoiceVadConfig = {
  preRollMs: 240,
  speechStartMs: 100,
  speechEndMs: 550,
  trailingSilenceMs: 180,
  minVoicedMs: 180,
  maxUtteranceMs: 30_000,
  initialNoiseFloor: 0.0025,
  minimumNoiseFloor: 0.001,
  maximumNoiseFloor: 0.02,
  activationRatio: 1.8,
  continuationRatio: 1.35,
  activationOffset: 0.0015,
  continuationOffset: 0.0007
};

export interface AgentVoiceVadMetrics {
  noiseFloor: number;
  peak: number;
  rms: number;
  threshold: number;
  voiced: boolean;
}

export interface AgentVoiceUtteranceFrames {
  chunks: Float32Array[];
  durationMs: number;
  sampleRate: number;
}

export interface AgentVoiceSegmenterResult {
  metrics: AgentVoiceVadMetrics;
  speaking: boolean;
  speechStarted: boolean;
  utterance?: AgentVoiceUtteranceFrames;
}

interface VadFrameDecision extends AgentVoiceVadMetrics {
  ended: boolean;
  speaking: boolean;
  started: boolean;
  trailingSilenceMs: number;
}

interface BufferedFrame {
  durationMs: number;
  samples: Float32Array;
  voiced: boolean;
}

/**
 * Adaptive, hysteretic VAD. It deliberately owns no browser APIs so a neural
 * detector can replace it later without changing capture or agent execution.
 */
export class AdaptiveAgentVoiceDetector {
  private attackMs = 0;
  private noiseFloor: number;
  private releaseMs = 0;
  private speaking = false;

  constructor(private readonly config: AgentVoiceVadConfig = DEFAULT_AGENT_VOICE_VAD_CONFIG) {
    this.noiseFloor = config.initialNoiseFloor;
  }

  process(samples: Float32Array, sampleRate: number): VadFrameDecision {
    const durationMs = frameDurationMs(samples, sampleRate);
    const rms = rootMeanSquare(samples);
    const peak = peakAmplitude(samples);
    const activationThreshold = Math.max(
      this.config.minimumNoiseFloor * this.config.activationRatio,
      this.noiseFloor * this.config.activationRatio + this.config.activationOffset
    );
    const continuationThreshold = Math.max(
      this.config.minimumNoiseFloor * this.config.continuationRatio,
      this.noiseFloor * this.config.continuationRatio + this.config.continuationOffset
    );
    const threshold = this.speaking ? continuationThreshold : activationThreshold;
    // Requiring a peak above threshold rejects low-energy fan/room noise while
    // preserving voiced phonemes. Hysteresis prevents chattering at boundaries.
    const voiced = rms >= threshold && peak >= threshold * 1.1;
    let started = false;
    let ended = false;

    if (!this.speaking) {
      if (voiced) {
        this.attackMs += durationMs;
      } else {
        this.attackMs = Math.max(0, this.attackMs - durationMs * 2);
        this.updateNoiseFloor(rms);
      }
      if (this.attackMs >= this.config.speechStartMs) {
        this.speaking = true;
        this.releaseMs = 0;
        started = true;
      }
    } else if (voiced) {
      this.releaseMs = 0;
    } else {
      this.releaseMs += durationMs;
      if (this.releaseMs >= this.config.speechEndMs) {
        this.speaking = false;
        this.attackMs = 0;
        ended = true;
      }
    }

    return {
      ended,
      noiseFloor: this.noiseFloor,
      peak,
      rms,
      speaking: this.speaking,
      started,
      threshold,
      trailingSilenceMs: this.releaseMs,
      voiced
    };
  }

  reset(): void {
    this.attackMs = 0;
    this.releaseMs = 0;
    this.speaking = false;
  }

  private updateNoiseFloor(rms: number): void {
    const bounded = Math.min(this.config.maximumNoiseFloor, Math.max(this.config.minimumNoiseFloor, rms));
    const alpha = bounded > this.noiseFloor ? 0.015 : 0.06;
    this.noiseFloor = this.noiseFloor * (1 - alpha) + bounded * alpha;
  }
}

/** Converts VAD frame decisions into bounded, padded utterances. */
export class AgentVoiceUtteranceSegmenter {
  private activeFrames: BufferedFrame[] = [];
  private activeDurationMs = 0;
  private preRollDurationMs = 0;
  private preRollFrames: BufferedFrame[] = [];
  private readonly detector: AdaptiveAgentVoiceDetector;

  constructor(private readonly config: AgentVoiceVadConfig = DEFAULT_AGENT_VOICE_VAD_CONFIG) {
    this.detector = new AdaptiveAgentVoiceDetector(config);
  }

  process(samples: Float32Array, sampleRate: number): AgentVoiceSegmenterResult {
    if (!Number.isFinite(sampleRate) || sampleRate <= 0 || samples.length === 0) {
      throw new Error("Voice VAD requires a non-empty audio frame and a valid sample rate.");
    }
    const durationMs = frameDurationMs(samples, sampleRate);
    const decision = this.detector.process(samples, sampleRate);
    const frame: BufferedFrame = { durationMs, samples, voiced: decision.voiced };

    if (!this.activeFrames.length) {
      this.pushPreRoll(frame);
      if (decision.started) {
        this.activeFrames = this.preRollFrames;
        this.activeDurationMs = this.preRollDurationMs;
        this.preRollFrames = [];
        this.preRollDurationMs = 0;
      }
    } else {
      this.activeFrames.push(frame);
      this.activeDurationMs += durationMs;
    }

    const forcedBoundary = this.activeFrames.length > 0 && this.activeDurationMs >= this.config.maxUtteranceMs;
    const shouldCommit = this.activeFrames.length > 0 && (decision.ended || forcedBoundary);
    const utterance = shouldCommit
      ? this.commit(sampleRate, forcedBoundary ? 0 : decision.trailingSilenceMs)
      : undefined;

    if (forcedBoundary) this.detector.reset();
    return {
      metrics: {
        noiseFloor: decision.noiseFloor,
        peak: decision.peak,
        rms: decision.rms,
        threshold: decision.threshold,
        voiced: decision.voiced
      },
      speaking: shouldCommit ? false : decision.speaking,
      speechStarted: decision.started,
      ...(utterance ? { utterance } : {})
    };
  }

  reset(): void {
    this.activeFrames = [];
    this.activeDurationMs = 0;
    this.preRollFrames = [];
    this.preRollDurationMs = 0;
    this.detector.reset();
  }

  private pushPreRoll(frame: BufferedFrame): void {
    this.preRollFrames.push(frame);
    this.preRollDurationMs += frame.durationMs;
    while (this.preRollDurationMs > this.config.preRollMs && this.preRollFrames.length > 1) {
      const removed = this.preRollFrames.shift();
      if (removed) this.preRollDurationMs -= removed.durationMs;
    }
  }

  private commit(sampleRate: number, detectedTrailingSilenceMs: number): AgentVoiceUtteranceFrames | undefined {
    const frames = this.activeFrames;
    const removableSilenceMs = Math.max(0, detectedTrailingSilenceMs - this.config.trailingSilenceMs);
    let removedMs = 0;
    while (frames.length > 1 && removedMs < removableSilenceMs && !frames[frames.length - 1]?.voiced) {
      const removed = frames.pop();
      if (removed) removedMs += removed.durationMs;
    }
    const voicedMs = frames.reduce((total, frame) => total + (frame.voiced ? frame.durationMs : 0), 0);
    const durationMs = frames.reduce((total, frame) => total + frame.durationMs, 0);
    this.activeFrames = [];
    this.activeDurationMs = 0;
    this.preRollFrames = [];
    this.preRollDurationMs = 0;
    if (voicedMs < this.config.minVoicedMs) return undefined;
    return { chunks: frames.map((frame) => frame.samples), durationMs, sampleRate };
  }
}

export function rootMeanSquare(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / Math.max(1, samples.length));
}

export function peakAmplitude(samples: Float32Array): number {
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  return peak;
}

function frameDurationMs(samples: Float32Array, sampleRate: number): number {
  return samples.length / sampleRate * 1000;
}
