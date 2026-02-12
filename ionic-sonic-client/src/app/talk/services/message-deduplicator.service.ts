import { Injectable } from '@angular/core';

/**
 * MessageDeduplicator - Prevents duplicate messages from appearing in transcript
 * 
 * Issue: The server sometimes sends duplicate textOutput events for the same content,
 * causing messages to appear multiple times in the transcript.
 * 
 * Solution: Track each unique speaker:text combination in a Set. Before displaying
 * a text chunk, check if it was already shown. This ensures each piece of content
 * appears only once, even if the server sends it multiple times.
 */
@Injectable({
  providedIn: 'root'
})
export class MessageDeduplicatorService {
  private displayedMessages: Set<string> = new Set();

  /**
   * Check if a message chunk has already been displayed
   * @param speaker - Message speaker ('user' or 'assistant')
   * @param text - Message text content
   * @returns true if already displayed, false if new
   */
  isDuplicate(speaker: string, text: string): boolean {
    const messageKey = `${speaker}:${text}`;
    return this.displayedMessages.has(messageKey);
  }

  /**
   * Mark a message chunk as displayed
   * @param speaker - Message speaker ('user' or 'assistant')
   * @param text - Message text content
   */
  markAsDisplayed(speaker: string, text: string): void {
    const messageKey = `${speaker}:${text}`;
    this.displayedMessages.add(messageKey);
  }

  /**
   * Clear all tracked messages (call when starting new conversation)
   */
  clear(): void {
    this.displayedMessages.clear();
  }
}
