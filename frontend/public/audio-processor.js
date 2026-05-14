/* global sampleRate */
/**
 * AudioWorklet processor that captures raw PCM samples from the mic,
 * downsamples from the AudioContext sample rate (usually 48kHz) to 16kHz,
 * and posts Int16 chunks to the main thread for transmission.
 */
class PCM16Processor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
    this._inputSampleRate = sampleRate; // global provided by AudioWorkletGlobalScope
    this._targetSampleRate = 16000;
    this._ratio = this._inputSampleRate / this._targetSampleRate;
    this._chunkSamples = this._targetSampleRate / 10; // 100ms chunks
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const channelData = input[0]; // mono

    // Simple linear downsampling
    for (let i = 0; i < channelData.length; i++) {
      const srcIdx = Math.floor(i * this._ratio);
      if (srcIdx < channelData.length) {
        // Clamp float [-1, 1] → int16
        const sample = Math.max(-1, Math.min(1, channelData[srcIdx]));
        this._buffer.push(Math.round(sample * 32767));
      }
    }

    // Emit chunk when we have enough samples
    while (this._buffer.length >= this._chunkSamples) {
      const chunk = this._buffer.splice(0, this._chunkSamples);
      const int16 = new Int16Array(chunk);
      this.port.postMessage({ pcm16: int16.buffer }, [int16.buffer]);
    }

    return true;
  }
}

registerProcessor('pcm16-processor', PCM16Processor);
