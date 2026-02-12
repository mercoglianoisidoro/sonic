import { Injectable } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class ReconnectionService {
  private attempts = 0;
  private lastAttemptTime = 0;
  private sessionStartTime = 0;

  private readonly MAX_ATTEMPTS = 3;
  private readonly MIN_DELAY = 2000; // 2 seconds between attempts
  private readonly MIN_SESSION_DURATION = 5000; // 5 seconds

  canAttempt(): boolean {
    if (this.attempts >= this.MAX_ATTEMPTS) {
      return false;
    }

    const timeSinceLastAttempt = Date.now() - this.lastAttemptTime;
    return timeSinceLastAttempt >= this.MIN_DELAY;
  }

  recordAttempt(): void {
    this.attempts++;
    this.lastAttemptTime = Date.now();
  }

  recordSuccess(): void {
    this.attempts = 0;
  }

  recordSessionStart(): void {
    this.sessionStartTime = Date.now();
  }

  isImmediateFailure(): boolean {
    const sessionDuration = Date.now() - this.sessionStartTime;
    return sessionDuration < this.MIN_SESSION_DURATION;
  }

  getAttemptCount(): number {
    return this.attempts;
  }

  getMaxAttempts(): number {
    return this.MAX_ATTEMPTS;
  }

  reset(): void {
    this.attempts = 0;
    this.lastAttemptTime = 0;
    this.sessionStartTime = 0;
  }
}
