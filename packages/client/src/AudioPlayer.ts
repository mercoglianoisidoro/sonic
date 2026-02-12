export interface AudioPlayerConfig {
  sampleRate?: number;
}

/**
 * AudioPlayer - Plays audio from PCM16 data with buffering
 *
 * Features:
 * - Real-time audio playback using AudioWorklet
 * - Expandable buffer for smooth playback
 * - Configurable sample rate (default 24kHz for AWS Sonic output)
 * - Audio analysis support via AnalyserNode
 * - Event listeners for audio playback monitoring
 */
export class AudioPlayer {
  private sampleRate: number;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private initialized: boolean = false;
  private onAudioPlayedListeners: Array<(samples: Float32Array) => void> = [];

  /**
   * Creates an AudioPlayer instance
   * @param sampleRate - Playback sample rate in Hz (default: 24000 for AWS Sonic)
   */
  constructor(sampleRate: number = 24000) {
    this.sampleRate = sampleRate;
  }

  /**
   * Add event listener for audio playback events
   * @param event - Event type (currently only "onAudioPlayed" is supported)
   * @param callback - Callback function that receives audio samples
   */
  addEventListener(event: string, callback: (samples: Float32Array) => void): void {
    if (event === "onAudioPlayed") {
      this.onAudioPlayedListeners.push(callback);
    } else {
      console.error(`Event type "${event}" is not supported`);
    }
  }

  /**
   * Initialize the audio player and start the AudioContext
   * Must be called before playAudio()
   */
  async start(): Promise<void> {
    this.audioContext = new AudioContext({ sampleRate: this.sampleRate });
    this.analyser = this.audioContext.createAnalyser();
    this.analyser.fftSize = 512;

    const workletCode = `
class ExpandableBuffer {
  constructor() {
    this.buffer = new Float32Array(24000);
    this.readIndex = 0;
    this.writeIndex = 0;
    this.underflowedSamples = 0;
    this.isInitialBuffering = true;
    this.initialBufferLength = 24000;
    this.lastWriteTime = 0;
    this.MAX_BUFFER_SIZE = 7200000; // 5 minutes at 24kHz (was 10s)
    this.WARNING_THRESHOLD = 5760000; // 4 minutes (80% full)
    this.lastWarningTime = 0;
    this.overflowCount = 0;
  }

  logTimeElapsedSinceLastWrite() {
    const now = Date.now();
    if (this.lastWriteTime !== 0) {
      const elapsed = now - this.lastWriteTime;
    }
    this.lastWriteTime = now;
  }

  write(samples) {
    this.logTimeElapsedSinceLastWrite();
    
    // Check buffer health before write
    const currentSize = this.writeIndex - this.readIndex;
    const bufferSeconds = (currentSize / 24000).toFixed(2);
    
    // Warning at 80% capacity (throttle to once per 5 seconds)
    if (currentSize > this.WARNING_THRESHOLD) {
      const now = Date.now();
      if (now - this.lastWarningTime > 5000) {
        console.warn(\`[AudioPlayer] Buffer approaching limit: \${bufferSeconds}s / 10s (\${Math.round(currentSize / this.MAX_BUFFER_SIZE * 100)}%)\`);
        this.lastWarningTime = now;
        this.port.postMessage({ 
          type: 'buffer-warning',
          bufferSize: currentSize,
          bufferSeconds: parseFloat(bufferSeconds),
          maxSize: this.MAX_BUFFER_SIZE,
          percentFull: Math.round(currentSize / this.MAX_BUFFER_SIZE * 100)
        });
      }
    }
    
    if (this.writeIndex + samples.length <= this.buffer.length) {
      // Enough space
    } else {
      if (samples.length <= this.readIndex) {
        const subarray = this.buffer.subarray(this.readIndex, this.writeIndex);
        console.log(\`[AudioPlayer] Shifting buffer: \${subarray.length} samples by \${this.readIndex}\`);
        this.buffer.set(subarray);
      } else {
        const newLength = Math.min(
          (samples.length + this.writeIndex - this.readIndex) * 2,
          this.MAX_BUFFER_SIZE
        );
        const newBuffer = new Float32Array(newLength);
        console.log(\`[AudioPlayer] Expanding buffer: \${this.buffer.length} → \${newLength} samples (\${(newLength / 24000).toFixed(2)}s)\`);
        newBuffer.set(this.buffer.subarray(this.readIndex, this.writeIndex));
        this.buffer = newBuffer;
      }
      this.writeIndex -= this.readIndex;
      this.readIndex = 0;
    }
    
    // Hard cap: drop oldest samples if buffer exceeds maximum
    const finalSize = this.writeIndex - this.readIndex + samples.length;
    if (finalSize > this.MAX_BUFFER_SIZE) {
      const excessSamples = finalSize - this.MAX_BUFFER_SIZE;
      this.readIndex += excessSamples;
      this.overflowCount++;
      
      const droppedSeconds = (excessSamples / 24000).toFixed(3);
      console.error(\`[AudioPlayer] BUFFER OVERFLOW #\${this.overflowCount}: Dropped \${excessSamples} samples (\${droppedSeconds}s) - Buffer at maximum capacity\`);
      
      this.port.postMessage({ 
        type: 'buffer-overflow',
        droppedSamples: excessSamples,
        droppedSeconds: parseFloat(droppedSeconds),
        overflowCount: this.overflowCount,
        bufferSize: this.MAX_BUFFER_SIZE,
        timestamp: Date.now()
      });
    }
    
    this.buffer.set(samples, this.writeIndex);
    this.writeIndex += samples.length;
    if (this.writeIndex - this.readIndex >= this.initialBufferLength) {
      this.isInitialBuffering = false;
    }
  }

  read(destination) {
    let copyLength = 0;
    if (!this.isInitialBuffering) {
      copyLength = Math.min(destination.length, this.writeIndex - this.readIndex);
    }
    destination.set(this.buffer.subarray(this.readIndex, this.readIndex + copyLength));
    this.readIndex += copyLength;
    if (copyLength > 0 && this.underflowedSamples > 0) {
      console.log(\`Detected audio buffer underflow of \${this.underflowedSamples} samples\`);
      this.underflowedSamples = 0;
    }
    if (copyLength < destination.length) {
      destination.fill(0, copyLength);
      this.underflowedSamples += destination.length - copyLength;
    }
    if (copyLength === 0) {
      this.isInitialBuffering = true;
    }
  }

  clearBuffer() {
    this.readIndex = 0;
    this.writeIndex = 0;
  }
}

class AudioPlayerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.playbackBuffer = new ExpandableBuffer();
    this.port.onmessage = (event) => {
      if (event.data.type === "audio") {
        this.playbackBuffer.write(event.data.audioData);
      } else if (event.data.type === "initial-buffer-length") {
        this.playbackBuffer.initialBufferLength = event.data.bufferLength;
        console.log(\`Changed initial audio buffer length to: \${event.data.bufferLength}\`);
      } else if (event.data.type === "barge-in") {
        this.playbackBuffer.clearBuffer();
      }
    };
  }

  process(inputs, outputs, parameters) {
    const output = outputs[0][0];
    this.playbackBuffer.read(output);
    return true;
  }
}

registerProcessor("audio-player-processor", AudioPlayerProcessor);
`;

    const blob = new Blob([workletCode], { type: 'application/javascript' });
    const workletUrl = URL.createObjectURL(blob);

    await this.audioContext.audioWorklet.addModule(workletUrl);
    URL.revokeObjectURL(workletUrl);

    this.workletNode = new AudioWorkletNode(this.audioContext, "audio-player-processor");

    // Listen for buffer events from worklet
    this.workletNode.port.onmessage = (event) => {
      if (event.data.type === 'buffer-warning') {
        console.warn(`[AudioPlayer] Buffer warning: ${event.data.bufferSeconds}s buffered (${event.data.percentFull}% full)`);
      } else if (event.data.type === 'buffer-overflow') {
        console.error(`[AudioPlayer] Buffer overflow #${event.data.overflowCount}: Dropped ${event.data.droppedSeconds}s of audio at ${new Date(event.data.timestamp).toISOString()}`);
      }
    };

    this.workletNode.connect(this.analyser);
    this.analyser.connect(this.audioContext.destination);

    this.initialized = true;
  }

  /**
   * Clear the audio buffer (interrupt current playback)
   * Used when user starts speaking to stop assistant audio
   */
  bargeIn(): void {
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: "barge-in" });
    }
  }

  /**
   * Stop the audio player and release all resources
   * Closes AudioContext and disconnects all audio nodes
   */
  stop(): void {
    if (this.audioContext) {
      this.audioContext.close();
    }
    if (this.analyser) {
      this.analyser.disconnect();
    }
    if (this.workletNode) {
      this.workletNode.disconnect();
    }
    this.initialized = false;
    this.audioContext = null;
    this.analyser = null;
    this.workletNode = null;
  }

  /**
   * Suspend audio context (immediate silence)
   */
  async suspend(): Promise<void> {
    if (this.audioContext && this.audioContext.state === 'running') {
      await this.audioContext.suspend();
    }
  }

  /**
   * Resume audio context
   */
  async resume(): Promise<void> {
    if (this.audioContext && this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }
  }

  /**
   * Play audio samples through the speaker
   * @param samples - Audio data as Float32Array (normalized -1.0 to 1.0)
   */
  playAudio(samples: Float32Array): void {
    if (!this.initialized) {
      console.error("AudioPlayer not initialized. Call start() first.");
      return;
    }
    this.workletNode!.port.postMessage({
      type: "audio",
      audioData: samples,
    });
  }

  /**
   * Get current audio frequency data for visualization
   * @returns Array of frequency values or null if not initialized
   */
  getSamples(): number[] | null {
    if (!this.initialized || !this.analyser) {
      return null;
    }
    const bufferLength = this.analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    this.analyser.getByteTimeDomainData(dataArray);
    return Array.from(dataArray).map(e => e / 128 - 1);
  }

  getVolume(): number {
    if (!this.initialized || !this.analyser) {
      return 0;
    }
    const bufferLength = this.analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    this.analyser.getByteTimeDomainData(dataArray);
    const normSamples = Array.from(dataArray).map(e => e / 128 - 1);
    let sum = 0;
    for (let i = 0; i < normSamples.length; i++) {
      sum += normSamples[i] * normSamples[i];
    }
    return Math.sqrt(sum / normSamples.length);
  }
}
