const PROCESSOR_NAME = "agent-voice-capture";
const DEFAULT_FRAME_DURATION_MS = 20;

class AgentVoiceCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const requestedDuration = Number(options?.processorOptions?.frameDurationMs);
    const frameDurationMs = Number.isFinite(requestedDuration) && requestedDuration > 0
      ? requestedDuration
      : DEFAULT_FRAME_DURATION_MS;
    this.frameSize = Math.max(128, Math.round(sampleRate * frameDurationMs / 1000));
    this.frame = new Float32Array(this.frameSize);
    this.frameOffset = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel?.length) return true;

    let inputOffset = 0;
    while (inputOffset < channel.length) {
      const copyLength = Math.min(channel.length - inputOffset, this.frameSize - this.frameOffset);
      this.frame.set(channel.subarray(inputOffset, inputOffset + copyLength), this.frameOffset);
      inputOffset += copyLength;
      this.frameOffset += copyLength;

      if (this.frameOffset === this.frameSize) {
        const completedFrame = this.frame;
        this.port.postMessage({
          type: "audio-frame",
          sampleRate,
          samples: completedFrame
        }, [completedFrame.buffer]);
        this.frame = new Float32Array(this.frameSize);
        this.frameOffset = 0;
      }
    }
    return true;
  }
}

registerProcessor(PROCESSOR_NAME, AgentVoiceCaptureProcessor);
