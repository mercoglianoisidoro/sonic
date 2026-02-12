/**
 * ConversationHistoryStore
 * 
 * Manages conversation history with file-based persistence.
 * Designed to survive server restarts and crashes.
 */
import fs from 'fs';
import * as path from 'path';

export interface ConversationMessage {
    role: 'USER' | 'ASSISTANT' | 'SYSTEM';
    content: string;
    timestamp: number;
}

export interface StoredSession {
    sessionId: string;
    messages: ConversationMessage[];
    createdAt: number;
    lastAccessedAt: number;
    expiresAt: number;
}

export class ConversationHistoryStore {
    private sessions: Map<string, StoredSession> = new Map();
    private readonly TTL = 3 * 60 * 60 * 1000; // 3 hours in milliseconds
    private cleanupInterval: NodeJS.Timeout;
    private storagePath: string | null = null;
    private isDirty: boolean = false;
    private savePromise: Promise<void> | null = null;

    constructor(storagePath?: string) {
        if (storagePath) {
            this.storagePath = storagePath;
            this.loadFromDisk();
        }

        // Run cleanup every 30 minutes
        this.cleanupInterval = setInterval(() => this.cleanup(), 30 * 60 * 1000);
    }

    /**
     * Load sessions from disk
     */
    private async loadFromDisk() {
        if (!this.storagePath) return;

        try {
            // Ensure directory exists
            await fs.promises.mkdir(path.dirname(this.storagePath), { recursive: true });

            try {
                const data = await fs.promises.readFile(this.storagePath, 'utf-8');
                const parsed = JSON.parse(data);

                if (Array.isArray(parsed)) {
                    this.sessions.clear();
                    parsed.forEach((session: StoredSession) => {
                        this.sessions.set(session.sessionId, session);
                    });
                    console.log(`[History] Loaded ${this.sessions.size} sessions from disk`);
                }
            } catch (err: any) {
                if (err.code !== 'ENOENT') {
                    console.error('[History] Error loading history from disk:', err);
                }
            }
        } catch (error) {
            console.error('[History] Failed to initialize storage:', error);
        }
    }

    /**
     * Save sessions to disk
     * Uses atomic writes (write to tmp + rename) to prevent corruption
     */
    private async saveToDisk() {
        if (!this.storagePath) return;

        // If a save is already pending, marks as dirty to trigger another save after
        if (this.savePromise) {
            this.isDirty = true;
            return;
        }

        this.isDirty = false;

        this.savePromise = (async () => {
            try {
                // Remove expired sessions before saving
                const sessionsArray = Array.from(this.sessions.values());
                const data = JSON.stringify(sessionsArray, null, 2);
                const tempPath = `${this.storagePath}.tmp`;

                // Write to temp file first (Atomic Write Pattern)
                await fs.promises.writeFile(tempPath, data);
                // Rename to actual file (Atomic operation on POSIX)
                await fs.promises.rename(tempPath, this.storagePath!);

            } catch (error) {
                console.error('[History] Error saving history to disk:', error);
            } finally {
                this.savePromise = null;
                // If changes happened during save, save again
                if (this.isDirty) {
                    this.saveToDisk();
                }
            }
        })();
    }

    /**
     * Save or update a session's conversation history
     */
    save(sessionId: string, messages: ConversationMessage[]): void {
        const now = Date.now();
        const existing = this.sessions.get(sessionId);

        const session: StoredSession = {
            sessionId,
            messages,
            createdAt: existing?.createdAt || now,
            lastAccessedAt: now,
            expiresAt: now + this.TTL
        };

        this.sessions.set(sessionId, session);
        this.saveToDisk();
        console.log(`[History] Saved session ${sessionId} with ${messages.length} messages`);
    }

    /**
     * Load a session's conversation history
     */
    load(sessionId: string): ConversationMessage[] | null {
        const session = this.sessions.get(sessionId);

        if (!session) {
            console.log(`[History] Session ${sessionId} not found`);
            return null;
        }

        // Check if expired
        if (Date.now() > session.expiresAt) {
            console.log(`[History] Session ${sessionId} expired`);
            this.sessions.delete(sessionId);
            this.saveToDisk();
            return null;
        }

        // Update last accessed time and extend expiration
        session.lastAccessedAt = Date.now();
        session.expiresAt = Date.now() + this.TTL;
        this.saveToDisk();

        console.log(`[History] Loaded session ${sessionId} with ${session.messages.length} messages`);
        return session.messages;
    }

    /**
     * Add a message to an existing session
     */
    addMessage(sessionId: string, message: ConversationMessage): void {
        const session = this.sessions.get(sessionId);

        if (session) {
            session.messages.push(message);
            session.lastAccessedAt = Date.now();
            session.expiresAt = Date.now() + this.TTL;
            this.saveToDisk();
            console.log(`[History] Added message to session ${sessionId}`);
        }
    }

    /**
     * Delete a session
     */
    delete(sessionId: string): void {
        if (this.sessions.has(sessionId)) {
            this.sessions.delete(sessionId);
            this.saveToDisk();
            console.log(`[History] Deleted session ${sessionId}`);
        }
    }

    /**
     * Remove expired sessions
     */
    private cleanup(): void {
        const now = Date.now();
        let removed = 0;

        for (const [sessionId, session] of this.sessions.entries()) {
            if (now > session.expiresAt) {
                this.sessions.delete(sessionId);
                removed++;
            }
        }

        if (removed > 0) {
            this.saveToDisk();
            console.log(`[History] Cleanup: removed ${removed} expired sessions`);
        }
    }

    /**
     * Get statistics
     */
    getStats(): { totalSessions: number; totalMessages: number } {
        let totalMessages = 0;
        for (const session of this.sessions.values()) {
            totalMessages += session.messages.length;
        }

        return {
            totalSessions: this.sessions.size,
            totalMessages
        };
    }

    /**
     * Cleanup on shutdown
     */
    destroy(): void {
        clearInterval(this.cleanupInterval);
        // Force final save
        if (this.storagePath) {
            const sessionsArray = Array.from(this.sessions.values());
            // We use sync write here to ensure data is saved on exit
            try {
                // Ensure directory exists (should exist if we loaded)
                fs.mkdirSync(path.dirname(this.storagePath), { recursive: true });
                fs.writeFileSync(this.storagePath, JSON.stringify(sessionsArray, null, 2));
            } catch (e) {
                console.error('[History] Failed to save on destroy:', e);
            }
        }
        this.sessions.clear();
    }
}
