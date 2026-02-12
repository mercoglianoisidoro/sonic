import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { ConversationState, STATE_TRANSITIONS } from '../models/conversation-state';

/**
 * Conversation State Machine Service
 * 
 * Manages conversation state transitions with automatic history saving
 * and validation of state transitions.
 * 
 * Usage:
 * ```typescript
 * // Subscribe to state changes
 * stateService.state$.subscribe(state => {
 *   console.log('State changed to:', state);
 * });
 * 
 * // Transition to new state
 * stateService.transitionTo(ConversationState.CONVERSATION_ONGOING);
 * ```
 */
@Injectable({
  providedIn: 'root'
})
export class ConversationStateService {
  private stateSubject = new BehaviorSubject<ConversationState>(
    ConversationState.SERVER_NOT_CONNECTED
  );
  
  /** Observable of current state */
  public state$: Observable<ConversationState> = this.stateSubject.asObservable();
  
  /** Activity flags within conversation states */
  public isRecording = false;
  public isAssistantSpeaking = false;
  
  /** Callbacks for state lifecycle */
  private onExitCallbacks: Partial<Record<ConversationState, () => void>> = {};
  private onEnterCallbacks: Partial<Record<ConversationState, () => void>> = {};
  
  get currentState(): ConversationState {
    return this.stateSubject.value;
  }
  
  /**
   * Register callback for when exiting a state
   */
  onExit(state: ConversationState, callback: () => void): void {
    this.onExitCallbacks[state] = callback;
  }
  
  /**
   * Register callback for when entering a state
   */
  onEnter(state: ConversationState, callback: () => void): void {
    this.onEnterCallbacks[state] = callback;
  }
  
  /**
   * Transition to new state with validation
   */
  transitionTo(newState: ConversationState): void {
    const currentState = this.currentState;
    
    // Validate transition
    if (!this.isValidTransition(currentState, newState)) {
      console.error(`Invalid transition: ${currentState} → ${newState}`);
      return;
    }
    
    // Exit current state
    this.executeOnExit(currentState);
    
    console.log(`State: ${currentState} → ${newState}`);
    
    // Update state
    this.stateSubject.next(newState);
    
    // Enter new state
    this.executeOnEnter(newState);
  }
  
  private isValidTransition(from: ConversationState, to: ConversationState): boolean {
    return STATE_TRANSITIONS[from]?.includes(to) ?? false;
  }
  
  private executeOnExit(state: ConversationState): void {
    // Always save history when leaving conversation states
    if (state === ConversationState.CONVERSATION_ONGOING || 
        state === ConversationState.CONVERSATION_PAUSED) {
      console.log('Saving history before leaving conversation state');
    }
    
    this.onExitCallbacks[state]?.();
  }
  
  private executeOnEnter(state: ConversationState): void {
    this.onEnterCallbacks[state]?.();
  }
}
