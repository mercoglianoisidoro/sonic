/**
 * SessionManager - Global session lifecycle management and resource cleanup
 * 
 * What is a Session?
 * A session represents an active voice conversation between a user and AWS Nova Sonic.
 * Each session consists of:
 * - A unique identifier (socket.id)
 * - A SonicAgent instance connected to AWS Bedrock
 * - A Socket.IO connection for real-time communication
 * - Activity tracking for timeout management
 * 
 * Session Lifecycle:
 * 1. Created when user clicks "Start Conversation" (initializeConnection event)
 * 2. Active during voice chat (audio streaming, text responses)
 * 3. Destroyed when user stops conversation, disconnects, or times out (5min)
 * 
 * Why Sessions Matter:
 * - AWS Bedrock charges per active connection
 * - Each SonicAgent consumes server memory and resources
 * - Orphaned sessions waste money and can exhaust connection limits
 * - Proper cleanup prevents resource leaks in production
 * 
 * Responsibility: Session storage and background maintenance
 * Lifecycle: Lives for entire server lifetime
 * Knowledge: Tracks ALL sessions globally with bidirectional socket tracking
 * 
 * Core Duties:
 * - Storage: Maintains Map<sessionId, Session> with agent and socket references
 * - Activity Tracking: Records when each session was last active
 * - Automatic Cleanup: Runs background timer to close inactive sessions (5min timeout)
 * - CRUD Operations: Create, Read, Update, Delete sessions
 * - Resource Management: Ensures proper cleanup when sessions end
 * - Consistency: Validates socket-session relationships
 * 
 * What it DOESN'T do:
 * - Handle network protocols (Socket.IO, HTTP, WebSockets)
 * - Process user requests or responses
 * - Create SonicAgents (just stores them)
 * - Process audio or text data
 */
import { SonicAgent } from './SonicAgent.js';
import { Socket } from 'socket.io';
import { ConversationHistoryStore, ConversationMessage } from './ConversationHistoryStore.js';

/**
 * Session interface - Represents an active voice conversation
 * 
 * A Session encapsulates everything needed for one user's voice chat:
 * - The AI agent (SonicAgent) that handles AWS Bedrock communication
 * - The network connection (Socket) for real-time audio/text streaming
 * - Timing information for activity tracking and cleanup
 * 
 * This bidirectional tracking ensures:
 * - No orphaned AWS connections (cost control)
 * - No memory leaks from abandoned sessions
 * - Consistent state between network and AI layers
 */
interface Session {
    /** SonicAgent instance handling AWS Nova Sonic conversation */
    agent: SonicAgent;
    /** Session identifier (matches socket.id for consistency) */
    socketId: string;
    /** Socket.IO socket reference for real-time communication */
    socket: Socket;
    /** Timestamp of last activity (audio/text) for timeout detection */
    lastActivity: number;
    /** Session creation timestamp for debugging and monitoring */
    createdAt: number;
    /** Conversation history for context restoration */
    conversationHistory: Array<{ role: 'user' | 'assistant'; text: string }>;
}

export class SessionManager {
    private sessions = new Map<string, Session>();
    private socketToSession = new Map<string, string>(); // socket.id -> sessionId mapping
    private cleanupInterval: NodeJS.Timeout;
    private historySyncInterval: NodeJS.Timeout;
    private historyStore: ConversationHistoryStore;

    constructor(private inactivityTimeout = 5 * 60 * 1000, private storagePath?: string) {
        this.historyStore = new ConversationHistoryStore(storagePath);
        this.cleanupInterval = this.startCleanupTimer();
        this.historySyncInterval = this.startHistorySyncTimer();
    }

    /**
     * Create new session with SonicAgent and socket reference
     * @param sessionId - Unique session identifier
     * @param agent - Configured SonicAgent instance
     * @param socket - Socket.IO socket instance
     */
    createSession(sessionId: string, agent: SonicAgent, socket: Socket): void {
        const now = Date.now();
        const session: Session = {
            agent,
            socketId: sessionId,
            socket,
            lastActivity: now,
            createdAt: now,
            conversationHistory: []
        };

        this.sessions.set(sessionId, session);
        this.socketToSession.set(socket.id, sessionId); // Map socket.id to sessionId
        console.log(`Session created: ${sessionId} (socket: ${socket.id})`);
    }

    /**
     * Get SonicAgent by session ID (convenience method)
     * 
     * Use this when you only need the AI agent for audio streaming or conversation.
     * Most common use case: SocketHandler processing audio input.
     * 
     * @param sessionId - Session identifier
     * @returns SonicAgent instance or undefined
     * @example
     * const agent = sessionManager.getAgent(socketId);
     * if (agent) {
     *   await agent.streamAudio(audioBuffer);
     * }
     */
    getAgent(sessionId: string): SonicAgent | undefined {
        const session = this.sessions.get(sessionId);
        return session?.agent;
    }

    /**
     * Get session ID from socket ID
     * 
     * Use this to find the session ID when you only have socket.id.
     * Needed after recovery when socket.id changes but sessionId stays the same.
     * 
     * @param socketId - Socket.IO socket ID
     * @returns Session ID or undefined
     * @example
     * const sessionId = sessionManager.getSessionIdBySocketId(socket.id);
     * if (sessionId) {
     *   const agent = sessionManager.getAgent(sessionId);
     * }
     */
    getSessionIdBySocketId(socketId: string): string | undefined {
        return this.socketToSession.get(socketId);
    }

    /**
     * Update socket mapping for a session
     * Used when socket changes but session persists (e.g., during recovery)
     * 
     * @param sessionId - Session identifier
     * @param newSocketId - New socket ID to map
     */
    updateSocketMapping(sessionId: string, newSocketId: string): void {
        const session = this.sessions.get(sessionId);
        if (session) {
            // Remove old mapping if it exists
            const oldSocketId = session.socket.id;
            if (oldSocketId !== newSocketId) {
                this.socketToSession.delete(oldSocketId);
            }
            // Add new mapping
            this.socketToSession.set(newSocketId, sessionId);
            console.log(`[${sessionId}] Socket mapping updated: ${oldSocketId} → ${newSocketId}`);
        }
    }

    /**
     * Get complete session object by ID
     * 
     * Use this when you need access to socket, timestamps, or validation.
     * Common use cases: consistency validation, disconnect handling, debugging.
     * 
     * @param sessionId - Session identifier
     * @returns Complete Session object with agent, socket, and metadata
     * @example
     * const session = sessionManager.getSession(socketId);
     * if (session && !session.socket.connected) {
     *   console.log('Orphaned session detected');
     * }
     */
    getSession(sessionId: string): Session | undefined {
        return this.sessions.get(sessionId);
    }

    /**
     * Update session activity timestamp
     * @param sessionId - Session identifier
     */
    updateActivity(sessionId: string): void {
        const session = this.sessions.get(sessionId);
        if (session) {
            session.lastActivity = Date.now();
        }
    }

    /**
     * Add message to conversation history
     * @param sessionId - Session identifier
     * @param role - Speaker role (user or assistant)
     * @param text - Message text
     */
    addToHistory(sessionId: string, role: 'user' | 'assistant', text: string): void {
        const session = this.sessions.get(sessionId);
        if (session && text.trim()) {
            session.conversationHistory.push({ role, text: text.trim() });
            session.lastActivity = Date.now(); // Update activity when messages added

            // Save to persistent store immediately to prevent data loss on crash
            this.historyStore.addMessage(sessionId, {
                role: role === 'user' ? 'USER' : 'ASSISTANT',
                content: text.trim(),
                timestamp: Date.now()
            });

            console.log(`[${sessionId}] Added to history (${role}): "${text.substring(0, 50)}..." - Total: ${session.conversationHistory.length} messages`);
        } else if (!session) {
            console.warn(`[${sessionId}] Cannot add to history - session not found`);
        }
    }

    /**
     * Get conversation history for a session
     * Checks both active session and persistent store
     * @param sessionId - Session identifier
     * @returns Conversation history array
     */
    getHistory(sessionId: string): Array<{ role: 'user' | 'assistant'; text: string }> {
        const session = this.sessions.get(sessionId);

        // If active session exists, return its history
        if (session) {
            return session.conversationHistory || [];
        }

        // Otherwise, try to load from persistent store
        const storedMessages = this.historyStore.load(sessionId);
        if (storedMessages) {
            return storedMessages.map(msg => ({
                role: msg.role === 'USER' ? 'user' : 'assistant',
                text: msg.content
            }));
        }

        return [];
    }

    /**
     * Format conversation history as text for system prompt
     * @param sessionId - Session identifier
     * @returns Formatted conversation history
     */
    getHistoryAsText(sessionId: string): string {
        const history = this.getHistory(sessionId);
        if (history.length === 0) return '';

        return '\n\nPrevious conversation:\n' +
            history.map(msg => `${msg.role === 'user' ? 'User' : 'Assistant'}: ${msg.text}`).join('\n');
    }

    /**
     * Save conversation history to persistent store
     * Used for recovery when session encounters errors
     * @param sessionId - Session identifier
     */
    saveHistoryToPersistentStore(sessionId: string): void {
        const session = this.sessions.get(sessionId);
        if (!session || session.conversationHistory.length === 0) {
            return;
        }

        const messages: ConversationMessage[] = session.conversationHistory.map(msg => ({
            role: msg.role === 'user' ? 'USER' : 'ASSISTANT',
            content: msg.text,
            timestamp: Date.now()
        }));

        this.historyStore.save(sessionId, messages);
        console.log(`[History] Saved ${messages.length} messages for session ${sessionId}`);
    }

    /**
     * Remove history from persistent store
     * Used when "unclosed prompts" error requires fresh session
     * @param sessionId - Session identifier
     */
    async removeHistoryFromStore(sessionId: string): Promise<void> {
        this.historyStore.delete(sessionId);
        console.log(`[History] Cleared history for session ${sessionId} (unclosed prompts error)`);
    }

    /**
     * Remove session and cleanup resources with validation
     * @param sessionId - Session identifier
     */
    async removeSession(sessionId: string): Promise<void> {
        const session = this.sessions.get(sessionId);
        if (!session) {
            console.warn(`Attempted to remove non-existent session: ${sessionId}`);
            return;
        }

        try {
            console.log(`[${sessionId}] Removing session - history length: ${session.conversationHistory.length}`);

            // Save conversation history before removing
            if (session.conversationHistory.length > 0) {
                const messages: ConversationMessage[] = session.conversationHistory.map(msg => ({
                    role: msg.role === 'user' ? 'USER' : 'ASSISTANT',
                    content: msg.text,
                    timestamp: Date.now()
                }));
                this.historyStore.save(sessionId, messages);
                console.log(`[${sessionId}] History saved to persistent store`);
            } else {
                console.warn(`[${sessionId}] No history to save (conversationHistory is empty)`);
            }

            // Stop agent if active
            if (session.agent && session.agent.active) {
                // FIXED: Always uses stop() instead of forceCleanup()
                // We MUST send sessionEnd to AWS even if client socket is disconnected
                // The AWS connection (server-to-server) is independent of client socket
                console.log(`Stopping agent for session: ${sessionId} (socket connected: ${session.socket.connected})`);
                try {
                    await session.agent.stop();
                    console.log(`Agent stopped successfully for: ${sessionId}`);
                } catch (err) {
                    console.error(`Error stopping agent for ${sessionId}:`, err);
                    session.agent.forceCleanup();
                }
            }

            // Clean up mappings
            this.socketToSession.delete(session.socket.id);
            this.sessions.delete(sessionId);
            console.log(`Session removed: ${sessionId}`);
        } catch (error) {
            console.error(`Error removing session ${sessionId}:`, error);
            // Force removal even if cleanup fails
            if (session.socket) {
                this.socketToSession.delete(session.socket.id);
            }
            this.sessions.delete(sessionId);
        }
    }

    /**
     * Get number of active sessions
     */
    get activeCount(): number {
        return this.sessions.size;
    }

    /**
     * Create and return recurring cleanup timer
     * Sets up automatic cleanup that runs every 60 seconds for the lifetime of SessionManager
     * @returns Timer handle for the recurring cleanup interval
     */
    private startCleanupTimer(): NodeJS.Timeout {
        return setInterval(() => {
            this.cleanupInactiveSessions();
        }, 60000);
    }

    /**
     * Create and return recurring history sync timer
     * Periodically saves conversation history to persistent store
     * Prevents data loss if session crashes before normal cleanup
     * @returns Timer handle for the recurring sync interval
     */
    private startHistorySyncTimer(): NodeJS.Timeout {
        return setInterval(() => {
            this.syncAllHistories();
        }, 5000); // Every 5 seconds
    }

    /**
     * Sync all active session histories to persistent store
     * Called periodically to prevent data loss
     */
    private syncAllHistories(): void {
        let syncedCount = 0;

        for (const [sessionId, session] of this.sessions.entries()) {
            if (session.conversationHistory.length > 0) {
                const messages: ConversationMessage[] = session.conversationHistory.map(msg => ({
                    role: msg.role === 'user' ? 'USER' : 'ASSISTANT',
                    content: msg.text,
                    timestamp: Date.now()
                }));

                this.historyStore.save(sessionId, messages);
                syncedCount++;
            }
        }

        if (syncedCount > 0) {
            console.log(`[History] Synced ${syncedCount} active sessions to persistent store`);
        }
    }

    /**
     * Cleanup sessions that exceed inactivity timeout or have disconnected sockets
     */
    private cleanupInactiveSessions(): void {
        const now = Date.now();
        const sessionsToRemove: string[] = [];

        this.sessions.forEach((session, sessionId) => {
            // Check for disconnected sockets
            if (!session.socket.connected) {
                console.log(`Cleaning up session with disconnected socket: ${sessionId}`);
                sessionsToRemove.push(sessionId);
                return;
            }

            // Check for inactive sessions
            if (now - session.lastActivity > this.inactivityTimeout && session.agent.active) {
                console.log(`Cleaning up inactive session: ${sessionId}`);
                sessionsToRemove.push(sessionId);
            }
        });

        // Remove sessions (async operations)
        sessionsToRemove.forEach(sessionId => {
            this.removeSession(sessionId).catch(error => {
                console.error(`Failed to cleanup session ${sessionId}:`, error);
            });
        });
    }

    /**
     * Validate session-socket consistency for production monitoring
     * Detects orphaned sessions and socket mismatches
     * @returns Object with validation results and issue descriptions
     */
    validateConsistency(): { valid: boolean; issues: string[] } {
        const issues: string[] = [];

        this.sessions.forEach((session, sessionId) => {
            if (session.socketId !== sessionId) {
                issues.push(`Session ID mismatch: ${sessionId} vs ${session.socketId}`);
            }

            if (!session.socket.connected && session.agent.active) {
                issues.push(`Active agent with disconnected socket: ${sessionId}`);
            }
        });

        return {
            valid: issues.length === 0,
            issues
        };
    }

    /**
     * Get session statistics for production monitoring
     * Used by health check endpoints to track resource usage
     * @returns Statistics object with total, active, and disconnected counts
     */
    getStats(): { total: number; active: number; disconnected: number } {
        let active = 0;
        let disconnected = 0;

        this.sessions.forEach(session => {
            if (session.socket.connected) {
                active++;
            } else {
                disconnected++;
            }
        });

        return {
            total: this.sessions.size,
            active,
            disconnected
        };
    }

    /**
     * Cleanup all sessions and stop timer
     */
    async destroy(): Promise<void> {
        console.log('Destroying SessionManager...');
        clearInterval(this.cleanupInterval);
        clearInterval(this.historySyncInterval);

        const sessionIds = Array.from(this.sessions.keys());
        await Promise.all(
            sessionIds.map(id => this.removeSession(id))
        );

        console.log(`SessionManager destroyed. Cleaned up ${sessionIds.length} sessions.`);
    }
}
