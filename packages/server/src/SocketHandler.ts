/**
 * SocketHandler - Protocol translation between Socket.IO and SonicAgent
 * 
 * Generic handler that works with any UI/logging through callbacks.
 * Handles Socket.IO events and bridges them to SonicAgent.
 */
import { Socket } from 'socket.io';
import { SessionManager } from './SessionManager.js';
import { SonicConfig } from './SonicConfig.js';
import { SonicAgent } from './SonicAgent.js';
import { Buffer } from 'node:buffer';

export interface SocketHandlerCallbacks {
    onConnect?: (socketId: string) => void;
    onDisconnect?: (socketId: string) => void;
    onInitialize?: (socketId: string) => void;
    onAudioInput?: (socketId: string, dataLength: number) => void;
    onStop?: (socketId: string) => void;
    onError?: (error: Error, socketId: string) => void;
}

export class SocketHandler {
    private endedSessions = new Set<string>(); // Track ended sessions to prevent audio spam

    constructor(
        private sessionManager: SessionManager,
        private sonicConfig: SonicConfig,
        private callbacks?: SocketHandlerCallbacks
    ) { }

    /**
     * Setup event handlers for a new socket connection
     */
    setupSocket(socket: Socket): void {
        this.callbacks?.onConnect?.(socket.id);

        socket.on('initializeConnection', (configOrCallback, callbackOrSessionId?, callback?) => {
            console.log(`[${socket.id}] initializeConnection event received`, {
                configOrCallback: typeof configOrCallback,
                callbackOrSessionId: typeof callbackOrSessionId,
                callback: typeof callback
            });

            // Support multiple signatures:
            // 1. (callback) - old signature
            // 2. (config, callback) - with config
            // 3. (config, sessionId, callback) - with config and session ID for recovery
            if (typeof configOrCallback === 'function') {
                // Signature 1: (callback)
                this.handleInitializeConnection(socket, undefined, undefined, configOrCallback);
            } else if (typeof callbackOrSessionId === 'function') {
                // Signature 2: (config, callback)
                this.handleInitializeConnection(socket, configOrCallback, undefined, callbackOrSessionId);
            } else {
                // Signature 3: (config, sessionId, callback)
                this.handleInitializeConnection(socket, configOrCallback, callbackOrSessionId, callback);
            }
        });

        socket.on('audioInput', (audioData) => {
            this.handleAudioInput(socket, audioData);
        });

        socket.on('stopAudio', () => {
            this.handleStopAudio(socket);
        });

        socket.on('disconnect', () => {
            this.handleDisconnect(socket);
        });
    }

    private async handleInitializeConnection(socket: Socket, configName?: string, providedSessionId?: string, callback?: Function): Promise<void> {
        let existingHistory: Array<{ role: 'user' | 'assistant'; text: string }> = [];

        try {
            this.callbacks?.onInitialize?.(socket.id);

            // Use provided session ID for recovery, or socket.id for new sessions
            const sessionId = providedSessionId || socket.id;

            console.log(`[${socket.id}] Session ID: ${sessionId}${providedSessionId ? ' (recovery)' : ' (new)'}`);

            // Validation: Check if session already active
            const existingSession = this.sessionManager.getSession(sessionId);
            if (existingSession?.agent?.active) {
                console.warn(`[${sessionId}] Attempted to initialize while session already active`);
                if (callback) {
                    callback({
                        success: false,
                        error: 'Session already active. Stop current session before starting new one.'
                    });
                }
                return;
            }

            // Validation: Check config exists
            const selectedConfig = configName || 'default';
            const configPath = this.sonicConfig.configDir.replace(/\/[^/]+$/, `/${selectedConfig}`);

            try {
                const sonicConfig = new SonicConfig(configPath);
                // Config validation happens in constructor
            } catch (configError) {
                console.error(`[${sessionId}] Invalid configuration: ${selectedConfig}`, configError);
                if (callback) {
                    callback({
                        success: false,
                        error: `Configuration '${selectedConfig}' not found or invalid`
                    });
                }
                return;
            }

            // Clear ended session flag for restart
            this.endedSessions.delete(sessionId);

            // Check if there's existing history from previous session
            existingHistory = this.sessionManager.getHistory(sessionId);
            const hasHistory = existingHistory.length > 0;

            console.log(`[${sessionId}] Initializing with config: ${selectedConfig}${hasHistory ? ' (restoring conversation)' : ''}`);
            if (hasHistory) {
                console.log(`[History] Restoring ${existingHistory.length} messages for session ${sessionId}`);
                console.log(`[History] Last message: ${JSON.stringify(existingHistory[existingHistory.length - 1])}`);
            }

            const sonicConfig = new SonicConfig(configPath);

            const agent = new SonicAgent(sonicConfig, hasHistory ? existingHistory : undefined);

            this.setupAgentEventHandlers(socket, agent, sessionId);

            // If no existing session, create new one; otherwise update with new socket
            if (!existingSession) {
                this.sessionManager.createSession(sessionId, agent, socket);
            } else {
                // Update existing session with new agent and socket (recovery scenario)
                existingSession.agent = agent;
                existingSession.socket = socket;
                // Update socket-to-session mapping for new socket
                this.sessionManager.updateSocketMapping(sessionId, socket.id);
                console.log(`[${sessionId}] Updated session with new socket: ${socket.id}`);
            }

            await agent.start();

            console.log(`[${sessionId}] Session started successfully with config: ${selectedConfig}`);

            if (callback) callback({
                success: true,
                sessionId: sessionId,
                config: selectedConfig,
                restored: hasHistory,
                history: existingHistory
            });
        } catch (error) {
            const sessionId = providedSessionId || socket.id;
            const errorMessage = error instanceof Error ? error.message : String(error);

            // Enhanced logging for AWS errors
            console.error(`[${sessionId}] Failed to initialize with config: ${configName || 'default'}`, {
                error: errorMessage,
                errorType: (error as any).name || 'Unknown',
                stack: error instanceof Error ? error.stack : undefined,
                providedSessionId,
                hasHistory: !!existingHistory?.length
            });

            // Detect "unclosed prompts" error - force new session ID
            const isUnclosedPromptsError = errorMessage.includes('unclosed') ||
                errorMessage.includes('prompts were not closed') ||
                errorMessage.includes('has unclosed contents');

            if (isUnclosedPromptsError && providedSessionId) {
                console.warn(`[${sessionId}] Detected unclosed prompts error - clearing stale session state`);
                // Clear history for this session to force fresh start
                await this.sessionManager.removeHistoryFromStore(sessionId);
            }

            this.callbacks?.onError?.(error as Error, sessionId);
            if (callback) {
                callback({
                    success: false,
                    error: errorMessage,
                    sessionId: null,
                    requiresNewSession: isUnclosedPromptsError // Signal client to generate new session ID
                });
            }
        }
    }

    private setupAgentEventHandlers(socket: Socket, agent: SonicAgent, sessionId: string): void {
        let currentAssistantMessage = '';
        let currentUserMessage = '';
        let currentRole: 'USER' | 'ASSISTANT' | null = null;
        let currentStage: 'SPECULATIVE' | 'FINAL' | null = null;  // Track generation stage

        agent.on({
            onTextDelta: (text) => {
                console.log(`[${sessionId}] Text delta:`, text.substring(0, 50));
                this.sessionManager.updateActivity(sessionId);
                socket.emit('textOutput', { content: text });

                // Accumulate text based on current role
                if (currentRole === 'USER') {
                    currentUserMessage += text;
                } else if (currentRole === 'ASSISTANT') {
                    currentAssistantMessage += text;
                }
            },
            onAudioDelta: (audio) => {
                console.log(`[${sessionId}] Audio delta: ${audio.length} bytes`);
                this.sessionManager.updateActivity(sessionId);
                socket.emit('audioOutput', { content: audio.toString('base64') });
            },
            onContentStart: (data) => {
                console.log(`[${sessionId}] Content start:`, data.role, 'Type:', data.type);
                socket.emit('contentStart', data);

                // Track current role and reset message buffer
                currentRole = data.role as 'USER' | 'ASSISTANT';

                // Track generation stage for ASSISTANT messages
                if (data.role === 'ASSISTANT' && data.additionalModelFields) {
                    try {
                        const fields = JSON.parse(data.additionalModelFields);
                        currentStage = fields.generationStage || 'FINAL';
                    } catch {
                        currentStage = 'FINAL';  // Default to FINAL if parsing fails
                    }
                } else {
                    currentStage = null;  // USER messages don't have stages
                }

                if (data.role === 'USER') {
                    currentUserMessage = '';
                } else if (data.role === 'ASSISTANT') {
                    currentAssistantMessage = '';
                }
            },
            onContentEnd: (data) => {
                console.log(`[${sessionId}] Content end:`, data.role);
                socket.emit('contentEnd', data);

                // Save completed messages to history
                // USER: Always save
                // ASSISTANT: Only save FINAL stage (skip SPECULATIVE)
                if (currentRole === 'USER' && currentUserMessage) {
                    this.sessionManager.addToHistory(sessionId, 'user', currentUserMessage);
                    currentUserMessage = '';
                } else if (currentRole === 'ASSISTANT' && currentAssistantMessage) {
                    // Only save FINAL messages, skip SPECULATIVE
                    if (currentStage === 'FINAL' || currentStage === null) {
                        this.sessionManager.addToHistory(sessionId, 'assistant', currentAssistantMessage);
                    }
                    currentAssistantMessage = '';
                }
            },
            onError: async (error) => {
                // Save any partial messages to history before handling error
                if (currentUserMessage) {
                    this.sessionManager.addToHistory(sessionId, 'user', currentUserMessage);
                    currentUserMessage = '';
                }
                if (currentAssistantMessage) {
                    this.sessionManager.addToHistory(sessionId, 'assistant', currentAssistantMessage);
                    currentAssistantMessage = '';
                }

                this.callbacks?.onError?.(error, sessionId);

                // Extract error metadata if available
                const errorType = (error as any).errorType || 'UnknownError';
                const isRetryable = (error as any).isRetryable !== undefined ? (error as any).isRetryable : true;
                const timestamp = (error as any).timestamp || new Date().toISOString();
                const isProactiveRestart = errorType === 'StreamRestartRequired';

                if (isProactiveRestart) {
                    console.log(`[${sessionId}] Proactive stream restart - duration: ${(error as any).duration}s`);
                    // Skip emitting generic 'error' event for proactive restarts
                    // This prevents client from showing "Click START to try again"
                } else {
                    console.error(`[${sessionId}] Agent error:`, {
                        type: errorType,
                        message: error.message,
                        retryable: isRetryable,
                        timestamp
                    });

                    socket.emit('error', {
                        message: error.message,
                        errorType,
                        isRetryable
                    });
                }

                // CRITICAL: Save history BEFORE cleanup for recovery
                this.sessionManager.saveHistoryToPersistentStore(sessionId);

                // Get history for response
                const history = this.sessionManager.getHistory(sessionId);

                // Detect "unclosed prompts" error - requires fresh session ID
                const isUnclosedPromptsError = error.message.includes('unclosed') ||
                    error.message.includes('prompts were not closed') ||
                    error.message.includes('has unclosed contents');

                if (isUnclosedPromptsError) {
                    console.warn(`[${sessionId}] Detected unclosed prompts error during stream - client will need new session ID`);
                }

                // FIXED: Remove session completely (not just stop agent)
                // This ensures clean state for recovery and prevents race conditions
                await this.sessionManager.removeSession(sessionId);

                // Notify client AFTER cleanup is complete
                // This prevents race conditions where client reconnects before history is saved/session cleared
                socket.emit('sessionEnded', {
                    reason: isProactiveRestart ? 'restart' : 'error',
                    errorType,
                    message: isProactiveRestart ? 'Stream restarting for optimal performance' : error.message,
                    canRestore: history.length > 0 && isRetryable,
                    isRetryable,
                    historyLength: history.length,
                    sessionId: sessionId,
                    requiresNewSession: isUnclosedPromptsError,  // Signal client to clear stale session ID
                    isProactiveRestart  // Signal this is planned restart, not error
                });
            },
            onSessionEnd: () => {
                socket.emit('streamComplete');
            },
            onInterruption: (data) => {
                console.log(`[${sessionId}] Interruption detected, sending stop signal to client`);
                // Send as contentEnd with interrupt reason to match client expectation
                socket.emit('contentEnd', {
                    type: 'audio',
                    role: 'ASSISTANT',
                    stopReason: 'interrupt',
                    ...data
                });
            }
        });
    }

    private async handleAudioInput(socket: Socket, audioData: string | Buffer): Promise<void> {
        // Get session ID from socket ID (handles recovery with new socket.id)
        const sessionId = this.sessionManager.getSessionIdBySocketId(socket.id);

        if (!sessionId) {
            console.warn(`[${socket.id}] No session found for socket`);
            return;
        }

        // Silently ignore audio from ended sessions
        if (this.endedSessions.has(sessionId)) {
            return;
        }

        try {
            const agent = this.sessionManager.getAgent(sessionId);
            if (!agent) {
                console.warn(`[${sessionId}] No active agent - session ended`);
                this.endedSessions.add(sessionId);
                socket.emit('sessionEnded', { reason: 'agent_stopped', message: 'Session ended' });
                return;
            }

            const audioBuffer = typeof audioData === 'string'
                ? Buffer.from(audioData, 'base64')
                : Buffer.from(audioData);

            this.callbacks?.onAudioInput?.(sessionId, audioBuffer.length);
            this.sessionManager.updateActivity(sessionId);

            await agent.streamAudio(audioBuffer);
        } catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);

            // If agent not started, session has ended - notify client once
            if (errorMsg.includes('Agent not started')) {
                if (!this.endedSessions.has(sessionId)) {
                    console.log(`[${sessionId}] Session ended - notifying client`);
                    this.endedSessions.add(sessionId);
                    socket.emit('sessionEnded', { reason: 'timeout', message: 'Session timed out' });
                    this.sessionManager.removeSession(sessionId);
                }
                return;
            }

            console.error(`[${sessionId}] Error in handleAudioInput:`, error);
            this.callbacks?.onError?.(error as Error, sessionId);
            socket.emit('error', { message: 'Error processing audio' });
        }
    }

    private async handleStopAudio(socket: Socket): Promise<void> {
        try {
            // Get session ID from socket ID (handles recovery with new socket.id)
            const sessionId = this.sessionManager.getSessionIdBySocketId(socket.id);

            if (!sessionId) {
                console.warn(`[${socket.id}] No session found for socket on stop`);
                return;
            }

            this.callbacks?.onStop?.(sessionId);
            const session = this.sessionManager.getSession(sessionId);
            if (session) {
                await this.sessionManager.removeSession(sessionId);
            }

            // Emit sessionEnded with user_stop reason (not an error)
            socket.emit('sessionEnded', {
                reason: 'user_stop',
                message: 'User stopped the conversation'
            });

            socket.emit('sessionClosed');
        } catch (error) {
            const sessionId = this.sessionManager.getSessionIdBySocketId(socket.id);
            this.callbacks?.onError?.(error as Error, sessionId || socket.id);
        }
    }

    private async handleDisconnect(socket: Socket): Promise<void> {
        // Get session ID from socket ID (handles recovery with new socket.id)
        const sessionId = this.sessionManager.getSessionIdBySocketId(socket.id);

        if (sessionId) {
            this.callbacks?.onDisconnect?.(sessionId);
            const session = this.sessionManager.getSession(sessionId);
            if (session) {
                await this.sessionManager.removeSession(sessionId);
            }
        } else {
            console.warn(`[${socket.id}] No session found for socket on disconnect`);
        }
    }
}
