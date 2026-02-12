/**
 * SessionStorage - Browser-side session ID persistence
 * 
 * Stores session ID in localStorage to enable session recovery after page reloads.
 * Framework-agnostic - works with any client implementation.
 * 
 * @example
 * ```typescript
 * const storage = new SessionStorage();
 * 
 * // Save session ID
 * storage.setSessionId('abc123');
 * 
 * // Retrieve on page reload
 * const sessionId = storage.getSessionId();
 * 
 * // Clear when done
 * storage.clearSession();
 * ```
 */
export class SessionStorage {
  private readonly key: string;

  /**
   * Create a SessionStorage instance
   * @param key - localStorage key (default: 'sonicSessionId')
   */
  constructor(key: string = 'sonicSessionId') {
    this.key = key;
  }

  /**
   * Get stored session ID
   * @returns Session ID or null if not found
   */
  getSessionId(): string | null {
    return localStorage.getItem(this.key);
  }

  /**
   * Store session ID in localStorage
   * @param sessionId - Session identifier to store
   */
  setSessionId(sessionId: string): void {
    localStorage.setItem(this.key, sessionId);
  }

  /**
   * Remove stored session ID
   */
  clearSession(): void {
    localStorage.removeItem(this.key);
  }

  /**
   * Check if a session ID is stored
   * @returns true if session ID exists
   */
  hasActiveSession(): boolean {
    return this.getSessionId() !== null;
  }
}
