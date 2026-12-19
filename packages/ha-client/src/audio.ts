/** Assist speech-to-text expects 16 kHz, 16-bit, mono, little-endian PCM. */
export const ASSIST_SAMPLE_RATE = 16_000;

/**
 * Converts float microphone audio at any rate to 16 kHz 16-bit PCM. Stateful so chunk boundaries do
 * not click: it carries the fractional read position between calls. Averages the source samples
 * that fall into each output sample, which is a cheap low-pass before decimation.
 */
export class PcmResampler {
  private readonly ratio: number;
  private position = 0;
  private carry: Float32Array = new Float32Array(0);

  constructor(inputRate: number, outputRate = ASSIST_SAMPLE_RATE) {
    this.ratio = inputRate / outputRate;
  }

  push(input: Float32Array): Uint8Array {
    const source = new Float32Array(this.carry.length + input.length);
    source.set(this.carry, 0);
    source.set(input, this.carry.length);
    const outputLength = Math.floor((source.length - this.position) / this.ratio);
    const out = new DataView(new ArrayBuffer(outputLength * 2));
    let position = this.position;
    for (let i = 0; i < outputLength; i++) {
      const start = Math.floor(position);
      const end = Math.min(source.length, Math.max(start + 1, Math.floor(position + this.ratio)));
      let sum = 0;
      for (let j = start; j < end; j++) sum += source[j]!;
      const sample = Math.max(-1, Math.min(1, sum / (end - start)));
      out.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      position += this.ratio;
    }
    const consumed = Math.floor(position);
    this.carry = source.slice(consumed);
    this.position = position - consumed;
    return new Uint8Array(out.buffer);
  }
}

/** Root-mean-square level of a chunk, 0..1, for a live input meter. */
export function rmsLevel(samples: Float32Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}
