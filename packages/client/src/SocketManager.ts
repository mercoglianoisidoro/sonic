/**
 * SocketManager - Handles Socket.IO communication with server
 * 
 * Generic manager that works with any UI through callbacks.
 * Manages real-time bidirectional communication.
 */
import type { Socket } from 'socket.io-client';
import type { InitResponse, SocketManagerHandlers } from '@sonic/shared';

export class SocketManager {
    private socket: Socket;
    private handlers: SocketManagerHandlers;

    /**
     * Creates a SocketManager instance
     * @param socket - Socket.IO client instance
     * @param handlers - Event handlers for socket events
     */
    constructor(socket: Socket, handlers: SocketManagerHandlers) {
        this.socket = socket;
        this.handlers = handlers;
        this.setupEventListeners();
    }

    /**
     * Setup Socket.IO event listeners
     * @private
     */
    private setupEventListeners(): void {
        this.socket.on('connect', () => {
            this.handlers.onConnect?.();
        });

        this.socket.on('disconnect', () => {
            this.handlers.onDisconnect?.();
        });

        this.socket.on('contentStart', (data: any) => {
            this.handlers.onContentStart?.(data);
        });

        this.socket.on('contentEnd', (data: any) => {
            this.handlers.onContentEnd?.(data);
        });

        this.socket.on('textOutput', (data: any) => {
            this.handlers.onTextOutput?.(data.content);
        });

        this.socket.on('audioOutput', (data: any) => {
            this.handlers.onAudioOutput?.(data.content);
        });

        this.socket.on('error', (data: any) => {
            this.handlers.onError?.(data.message);
        });

        this.socket.on('streamComplete', () => {
            this.handlers.onStreamComplete?.();
        });

        this.socket.on('sessionClosed', () => {
            this.handlers.onSessionClosed?.();
        });

        this.socket.on('sessionEnded', (data: any) => {
            this.handlers.onSessionEnded?.(data);
        });
    }

    /**
     * Initialize connection with the server and create a new session
     * @param callback - Callback function that receives the initialization response
     * @param configName - Optional configuration name to use (e.g., 'development', 'production')
     * @param sessionId - Optional session ID for recovery (if reconnecting after error)
     * @param timeout - Timeout in milliseconds (default: 30000)
     */
    initializeConnection(callback: (response: InitResponse) => void, configName?: string, sessionId?: string, timeout: number = 30000): void {
        console.log('SocketManager.initializeConnection called with:', { configName, sessionId, timeout });
        
        const timeoutId = setTimeout(() => {
            callback({ success: false, error: 'Timeout' });
        }, timeout);

        if (sessionId) {
            // Recovery mode: send config, sessionId, and callback
            console.log('Emitting with config and sessionId for recovery:', { configName, sessionId });
            this.socket.emit('initializeConnection', configName || 'default', sessionId, (response: InitResponse) => {
                clearTimeout(timeoutId);
                callback(response);
            });
        } else if (configName) {
            // Normal mode with config
            console.log('Emitting with config:', configName);
            this.socket.emit('initializeConnection', configName, (response: InitResponse) => {
                clearTimeout(timeoutId);
                callback(response);
            });
        } else {
            // Normal mode without config
            console.log('Emitting without config');
            this.socket.emit('initializeConnection', (response: InitResponse) => {
                clearTimeout(timeoutId);
                callback(response);
            });
        }
    }

    /**
     * Send audio input to the server
     * @param base64Audio - Base64-encoded PCM16 audio data
     */
    sendAudioInput(base64Audio: string): void {
        this.socket.emit('audioInput', base64Audio);
    }

    /**
     * Stop audio streaming and close the session
     */
    stopAudio(): void {
        this.socket.emit('stopAudio');
    }

    /**
     * Check if socket is connected to the server
     * @returns True if connected, false otherwise
     */
    get connected(): boolean {
        return this.socket.connected;
    }
}
