/**
 * AudioManager - Unified audio capture and playback
 * Combines AudioCapture and AudioPlayer with event handlers
 */
import { AudioCapture } from './AudioCapture.js';
import { AudioPlayer } from './AudioPlayer.js';
import type { AudioManagerHandlers } from '@sonic/shared';

export class AudioManager {
    private capture: AudioCapture;
    private player: AudioPlayer;
    private handlers: AudioManagerHandlers;
    public isRecording: boolean = false;

    /**
     * Creates an AudioManager instance
     * @param handlers - Event handlers for audio events
     */
    constructor(handlers: AudioManagerHandlers = {}) {
        this.capture = new AudioCapture(16000);
        this.player = new AudioPlayer(24000);
        this.handlers = handlers;
    }

    /**
     * Initialize audio capture and playback
     * Requests microphone access and starts audio systems
     * @throws Error if microphone access is denied
     */
    async initAudio(): Promise<void> {
        try {
            await this.capture.start((pcmData) => {
                if (this.isRecording && this.handlers.onAudioData) {
                    const base64 = this.capture.toBase64(pcmData);
                    this.handlers.onAudioData(base64);
                }
            });

            // Note: Barge-in (voice detection for interruption) is handled server-side
            // by Nova Sonic, which has echo-aware detection that won't falsely trigger
            // on speaker audio captured by the microphone.

            await this.player.start();
            this.handlers.onRecordingStart?.();
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.handlers.onError?.(message);
            throw error;
        }
    }

    /**
     * Play audio received from the server
     * @param base64Audio - Base64-encoded PCM16 audio data
     */
    async playAudio(base64Audio: string): Promise<void> {
        try {
            const binaryString = atob(base64Audio);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
                bytes[i] = binaryString.charCodeAt(i);
            }

            const int16Array = new Int16Array(bytes.buffer);
            const float32Array = new Float32Array(int16Array.length);
            for (let i = 0; i < int16Array.length; i++) {
                float32Array[i] = int16Array[i] / 32768.0;
            }

            this.player.playAudio(float32Array);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.handlers.onError?.(message);
        }
    }

    /**
     * Interrupt audio playback (barge-in)
     * Clears local audio buffers immediately to stop the agent's voice
     * Uses suspend/resume to force hard stop of audio hardware
     */
    async bargeIn(): Promise<void> {
        // Force hardware stop
        await this.player.suspend();
        // Clear software buffer
        this.player.bargeIn();
        // Resume hardware for future playback
        // Increased delay to 300ms to ensure OS buffer flush and clear silence
        setTimeout(() => {
            this.player.resume();
        }, 300);
    }

    /**
     * Pause audio playback (suspends hardware context)
     */
    async pausePlayback(): Promise<void> {
        await this.player.suspend();
        // Also clear buffer so we don't resume mid-sentence later
        this.player.bargeIn();
    }

    /**
     * Resume audio playback
     */
    async resumePlayback(): Promise<void> {
        await this.player.resume();
    }

    /**
     * Stop audio capture and playback, release all resources
     */
    stop(): void {
        this.isRecording = false;
        this.capture.stop();
        this.player.stop();
        this.handlers.onRecordingStop?.();
    }

    /**
     * Convert ArrayBuffer audio data to base64 string
     * @param audioData - Audio data as ArrayBuffer
     * @returns Base64-encoded audio data
     */
    convertToBase64(audioData: ArrayBuffer): string {
        const bytes = new Uint8Array(audioData);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
    }

    /**
     * Set audio message handler (legacy API for backward compatibility)
     * @param handler - Handler function that receives MessageEvent with audio data
     * @deprecated Use constructor handlers instead
     */
    setAudioMessageHandler(handler: (event: MessageEvent) => void): void {
        // Legacy compatibility - convert to new handler format
        this.handlers.onAudioData = (base64Audio) => {
            const binaryString = atob(base64Audio);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
                bytes[i] = binaryString.charCodeAt(i);
            }
            handler({ data: { audio: bytes.buffer } } as MessageEvent);
        };
    }
}
