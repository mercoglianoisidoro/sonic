/**
 * Callback function that receives captured audio data as PCM16
 */
export type AudioDataCallback = (pcmData: Int16Array) => void;

export interface AudioCaptureConfig {
  sampleRate?: number;
}

/**
 * AudioCapture - Captures audio from microphone and converts to PCM16
 *
 * Features:
 * - Microphone access via getUserMedia API
 * - Real-time PCM16 conversion using AudioWorklet
 * - Configurable sample rate (default 16kHz for AWS Sonic)
 * - Firefox compatibility with automatic resampling
 * - Echo cancellation, noise suppression, auto gain control
 *
 * Note: Barge-in (interruption) is handled server-side by Nova Sonic,
 * which has sophisticated echo-aware detection. This avoids false triggers
 * from speaker audio being captured by the microphone.
 */
export class AudioCapture {
  private targetSampleRate: number;
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private onDataCallback: AudioDataCallback | null = null;
  private isCapturing: boolean = false;
  private samplingRatio: number = 1;
  private isFirefox: boolean;

  /**
   * Creates an AudioCapture instance
   * @param sampleRate - Target sample rate in Hz (default: 16000 for AWS Sonic)
   */
  constructor(sampleRate: number = 16000) {
    this.targetSampleRate = sampleRate;
    this.isFirefox = navigator.userAgent.toLowerCase().includes('firefox');
  }

  /**
   * Start capturing audio from the microphone
   * @param onData - Callback function that receives PCM16 audio data
   * @throws Error if microphone access is denied or not available
   */
  async start(onData: AudioDataCallback): Promise<void> {
    this.onDataCallback = onData;

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });

    if (this.isFirefox) {
      this.audioContext = new AudioContext();
    } else {
      this.audioContext = new AudioContext({ sampleRate: this.targetSampleRate });
    }

    this.samplingRatio = this.audioContext.sampleRate / this.targetSampleRate;
    console.log(`AudioContext sampleRate: ${this.audioContext.sampleRate}, samplingRatio: ${this.samplingRatio}`);

    // AudioWorklet processor - converts audio to PCM16 format
    // No client-side VAD - barge-in is handled server-side by Nova Sonic
    const workletCode = `
class AudioCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samplingRatio = 1;

    this.port.onmessage = (e) => {
      if (e.data.type === 'init') {
        this.samplingRatio = e.data.samplingRatio;
      }
    };
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const inputData = input[0];
    const numSamples = Math.round(inputData.length / this.samplingRatio);
    const pcmData = new Int16Array(numSamples);

    for (let i = 0; i < numSamples; i++) {
      const sample = inputData[Math.floor(i * this.samplingRatio)];
      pcmData[i] = Math.max(-1, Math.min(1, sample)) * 0x7FFF;
    }

    this.port.postMessage(pcmData, [pcmData.buffer]);
    return true;
  }
}

registerProcessor('audio-capture-processor', AudioCaptureProcessor);
`;

    const blob = new Blob([workletCode], { type: 'application/javascript' });
    const workletUrl = URL.createObjectURL(blob);

    await this.audioContext.audioWorklet.addModule(workletUrl);
    URL.revokeObjectURL(workletUrl);

    this.sourceNode = this.audioContext.createMediaStreamSource(this.stream);
    this.workletNode = new AudioWorkletNode(this.audioContext, 'audio-capture-processor');

    this.workletNode.port.postMessage({
      type: 'init',
      samplingRatio: this.samplingRatio
    });

    this.workletNode.port.onmessage = (e) => {
      if (this.isCapturing && this.onDataCallback) {
        this.onDataCallback(e.data);
      }
    };

    this.sourceNode.connect(this.workletNode);
    this.workletNode.connect(this.audioContext.destination);
    this.isCapturing = true;
  }

  /**
   * Stop capturing audio and release all resources
   * Closes microphone stream, disconnects audio nodes, and cleans up AudioContext
   */
  stop(): void {
    this.isCapturing = false;

    if (this.workletNode) {
      this.workletNode.disconnect();
      this.workletNode = null;
    }

    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }

    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }

    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }
  }

  /**
   * Convert PCM16 audio data to base64 string
   * @param pcmData - PCM16 audio data as Int16Array
   * @returns Base64-encoded audio data
   */
  toBase64(pcmData: Int16Array): string {
    const bytes = new Uint8Array(pcmData.buffer);
    const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join('');
    return btoa(binary);
  }
}
