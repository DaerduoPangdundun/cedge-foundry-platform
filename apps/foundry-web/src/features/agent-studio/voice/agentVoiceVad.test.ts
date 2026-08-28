import { describe, expect, it } from "vitest";
import {
  AgentVoiceUtteranceSegmenter,
  DEFAULT_AGENT_VOICE_VAD_CONFIG,
  rootMeanSquare
} from "./agentVoiceVad";

const SAMPLE_RATE = 16_000;
const FRAME_MS = 20;
const FRAME_SAMPLES = SAMPLE_RATE * FRAME_MS / 1000;

describe("AgentVoiceUtteranceSegmenter", () => {
  it("keeps pre-roll, detects an utterance, and trims most trailing silence", () => {
    const segmenter = new AgentVoiceUtteranceSegmenter();
    const results = [
      ...feed(segmenter, frame(0.002), 15),
      ...feed(segmenter, frame(0.08), 30),
      ...feed(segmenter, frame(0.002), 40)
    ];
    const start = results.find((result) => result.speechStarted);
    const utterance = results.find((result) => result.utterance)?.utterance;

    expect(start).toBeDefined();
    expect(utterance).toBeDefined();
    expect(utterance?.sampleRate).toBe(SAMPLE_RATE);
    expect(utterance?.durationMs).toBeGreaterThan(700);
    expect(utterance?.durationMs).toBeLessThan(1_200);
    expect(utterance?.chunks.length).toBeGreaterThan(30);
  });

  it("rejects short impulsive noise", () => {
    const segmenter = new AgentVoiceUtteranceSegmenter();
    const results = [
      ...feed(segmenter, frame(0.002), 15),
      ...feed(segmenter, frame(0.2), 2),
      ...feed(segmenter, frame(0.002), 40)
    ];

    expect(results.some((result) => result.speechStarted)).toBe(false);
    expect(results.some((result) => result.utterance)).toBe(false);
  });

  it("captures quiet microphone speech after a short pause", () => {
    const segmenter = new AgentVoiceUtteranceSegmenter();
    const results = [
      ...feed(segmenter, frame(0.001), 15),
      ...feed(segmenter, sineFrame(0.012), 24),
      ...feed(segmenter, frame(0.001), 32)
    ];

    expect(results.some((result) => result.speechStarted)).toBe(true);
    expect(results.some((result) => result.utterance)).toBe(true);
  });

  it("keeps quiet steady background noise below the activation boundary", () => {
    const segmenter = new AgentVoiceUtteranceSegmenter();
    const results = feed(segmenter, frame(0.004), 80);

    expect(results.some((result) => result.speechStarted)).toBe(false);
    expect(results.some((result) => result.utterance)).toBe(false);
  });

  it("enforces the maximum utterance boundary", () => {
    const segmenter = new AgentVoiceUtteranceSegmenter({
      ...DEFAULT_AGENT_VOICE_VAD_CONFIG,
      maxUtteranceMs: 500
    });
    const results = feed(segmenter, frame(0.08), 40);
    const utterance = results.find((result) => result.utterance)?.utterance;

    expect(utterance).toBeDefined();
    expect(utterance?.durationMs).toBeGreaterThanOrEqual(500);
    expect(utterance?.durationMs).toBeLessThan(560);
  });

  it("computes a stable RMS level", () => {
    expect(rootMeanSquare(frame(0.25))).toBeCloseTo(0.25, 5);
  });
});

function feed(
  segmenter: AgentVoiceUtteranceSegmenter,
  samples: Float32Array,
  count: number
) {
  return Array.from({ length: count }, () => segmenter.process(new Float32Array(samples), SAMPLE_RATE));
}

function frame(amplitude: number): Float32Array {
  return new Float32Array(FRAME_SAMPLES).fill(amplitude);
}

function sineFrame(amplitude: number): Float32Array {
  return Float32Array.from(
    { length: FRAME_SAMPLES },
    (_, index) => Math.sin(index / 5) * amplitude
  );
}
