/**
 * Shared types for @sonic/client and @sonic/server
 */

export interface InitResponse {
    success: boolean;
    error?: string;
    sessionId?: string;
    restored?: boolean;
    config?: string;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
}

export interface SocketManagerHandlers {
    onConnect?: () => void;
    onDisconnect?: () => void;
    onTextOutput?: (text: string) => void;
    onAudioOutput?: (base64Audio: string) => void;
    onContentStart?: (data: { type: string; role: string; additionalModelFields?: string }) => void;
    onContentEnd?: (data: { type: string; stopReason?: string }) => void;
    onError?: (message: string) => void;
    onStreamComplete?: () => void;
    onSessionClosed?: () => void;
    onSessionEnded?: (data: { reason: string; message: string; canRestore: boolean }) => void;
}

export interface AudioManagerHandlers {
    onAudioData?: (base64Audio: string) => void;
    onRecordingStart?: () => void;
    onRecordingStop?: () => void;
    onError?: (message: string) => void;
    // Note: Barge-in (voice detection for interruption) is handled server-side
    // by Nova Sonic, which has echo-aware detection. No client-side VAD needed.
}
