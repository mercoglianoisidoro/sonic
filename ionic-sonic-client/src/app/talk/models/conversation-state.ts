/**
 * Conversation State Machine
 * 
 * Manages the lifecycle of a conversation session with explicit states
 * that separate connection status from conversation status.
 * 
 * State Diagram:
 * 
 *   SERVER_NOT_CONNECTED
 *          ↓
 *   SERVER_CONNECTED ←──────────┐
 *          ↓                     │
 *   CONVERSATION_ONGOING ←──┐   │
 *          ↓                 │   │
 *   CONVERSATION_PAUSED ────┘   │
 *          ↓                     │
 *   RECOVERING ─────────────────┘
 * 
 * History is automatically saved when exiting CONVERSATION_ONGOING or CONVERSATION_PAUSED.
 */

export enum ConversationState {
  /** Socket.IO not connected to server */
  SERVER_NOT_CONNECTED = 'server_not_connected',
  
  /** Socket.IO connected, no active session */
  SERVER_CONNECTED = 'server_connected',
  
  /** Active conversation session (recording/listening) */
  CONVERSATION_ONGOING = 'conversation_ongoing',
  
  /** Session paused by user */
  CONVERSATION_PAUSED = 'conversation_paused',
  
  /** Attempting to restore session after error */
  RECOVERING = 'recovering'
}

/**
 * Valid state transitions
 */
export const STATE_TRANSITIONS: Record<ConversationState, ConversationState[]> = {
  [ConversationState.SERVER_NOT_CONNECTED]: [
    ConversationState.SERVER_CONNECTED
  ],
  
  [ConversationState.SERVER_CONNECTED]: [
    ConversationState.CONVERSATION_ONGOING,
    ConversationState.SERVER_NOT_CONNECTED,
    ConversationState.RECOVERING
  ],
  
  [ConversationState.CONVERSATION_ONGOING]: [
    ConversationState.CONVERSATION_PAUSED,
    ConversationState.SERVER_CONNECTED,
    ConversationState.RECOVERING
  ],
  
  [ConversationState.CONVERSATION_PAUSED]: [
    ConversationState.CONVERSATION_ONGOING,
    ConversationState.SERVER_CONNECTED,
    ConversationState.RECOVERING
  ],
  
  [ConversationState.RECOVERING]: [
    ConversationState.CONVERSATION_ONGOING,
    ConversationState.SERVER_CONNECTED,
    ConversationState.SERVER_NOT_CONNECTED
  ]
};

/**
 * State metadata for UI display
 */
export const STATE_METADATA: Record<ConversationState, {
  label: string;
  cssClass: string;
  canStart: boolean;
  canPause: boolean;
  canStop: boolean;
}> = {
  [ConversationState.SERVER_NOT_CONNECTED]: {
    label: 'Not connected',
    cssClass: 'disconnected',
    canStart: false,
    canPause: false,
    canStop: false
  },
  
  [ConversationState.SERVER_CONNECTED]: {
    label: 'Connected',
    cssClass: 'connected',
    canStart: true,
    canPause: false,
    canStop: false
  },
  
  [ConversationState.CONVERSATION_ONGOING]: {
    label: 'Recording...',
    cssClass: 'recording',
    canStart: false,
    canPause: true,
    canStop: true
  },
  
  [ConversationState.CONVERSATION_PAUSED]: {
    label: 'Paused',
    cssClass: 'paused',
    canStart: false,
    canPause: true,
    canStop: true
  },
  
  [ConversationState.RECOVERING]: {
    label: 'Reconnecting...',
    cssClass: 'reconnecting',
    canStart: false,
    canPause: false,
    canStop: true
  }
};
