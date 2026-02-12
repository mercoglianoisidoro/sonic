# AWS Sonic Voice Chat - State Machine Documentation

## Overview

The application implements a **5-state finite state machine** to manage the conversation lifecycle. This replaces the previous approach of using multiple boolean flags (isConnected, isRecording, isPaused, etc.) which created 64 possible combinations, many of which were invalid.

> **Implementation Note**: This document describes the state machine architecture. While the state machine tracks and validates state transitions, the actual business logic (audio management, session handling) is implemented in `talk.page.ts` for pragmatic Angular integration. See [Implementation vs Design](#implementation-vs-design) section for details.

---

## Why a State Machine?

### Problems with Boolean Flags

**Before (Boolean Flags):**
```typescript
isConnected: boolean;
isRecording: boolean;
isPaused: boolean;
isReconnecting: boolean;
isInitializing: boolean;
isAssistantSpeaking: boolean;
```

**Issues:**
- 2^6 = 64 possible combinations
- Many combinations are invalid (e.g., recording while disconnected)
- No validation of state transitions
- Manual history saving (easy to forget)
- Scattered UI update logic
- Hard to debug state-related bugs

**After (State Machine):**
```typescript
enum ConversationState {
  SERVER_NOT_CONNECTED,
  SERVER_CONNECTED,
  CONVERSATION_ONGOING,
  CONVERSATION_PAUSED,
  RECOVERING
}
```

**Benefits:**
- Only 5 valid states
- Validated transitions (impossible to enter invalid state)
- Explicit history saving triggers
- Centralized UI updates via STATE_METADATA
- Clear separation: connection vs conversation
- Easy to debug (single state value)

---

## State Definitions

### 1. SERVER_NOT_CONNECTED

**Meaning:** Socket.IO is not connected to the server

**Characteristics:**
- Initial state when app loads
- No network connection established
- Cannot start conversation
- No session exists

**UI State:**
- Status: "Not connected"
- CSS Class: `disconnected`
- Start button: Disabled
- Pause button: Disabled
- Stop button: Disabled

**Valid Transitions:**
- → `SERVER_CONNECTED` (when Socket.IO connects)

**Implementation Actions** (in talk.page.ts):
- Entry: None
- Exit: None

---

### 2. SERVER_CONNECTED

**Meaning:** Socket.IO connected, but no active conversation session

**Characteristics:**
- Network connection established
- No AWS Bedrock session active
- Ready to start conversation
- No audio streaming
- **Orphaned Session Detection**: Automatically attempts recovery if session ID exists in localStorage

**UI State:**
- Status: "Connected"
- CSS Class: `connected`
- Start button: Enabled
- Pause button: Disabled
- Stop button: Disabled

**Valid Transitions:**
- → `CONVERSATION_ONGOING` (user clicks Start)
- → `SERVER_NOT_CONNECTED` (Socket.IO disconnects)
- → `RECOVERING` (orphaned session detected or manual recovery)

**Implementation Actions** (in talk.page.ts):
- Entry: Enable Start button, check for orphaned sessions
- Exit: None

---

### 3. CONVERSATION_ONGOING

**Meaning:** Active conversation session with AWS Bedrock

**Characteristics:**
- AWS Bedrock session active
- Audio streaming enabled
- User can speak and hear AI responses
- Recording microphone input
- Playing AI audio output
- Session ID stored in localStorage

**UI State:**
- Status: "Recording..."
- CSS Class: `recording`
- Start button: Disabled
- Pause button: Enabled
- Stop button: Enabled
- Microphone indicator: Active

**Valid Transitions:**
- → `CONVERSATION_PAUSED` (user clicks Pause)
- → `SERVER_CONNECTED` (user clicks Stop)
- → `RECOVERING` (error occurs with retryable error)

**Implementation Actions** (in talk.page.ts):
- Entry: Initialize audio, start recording, store session ID
- Exit: Stop audio, save history (via SocketHandler.onError), clear session if stopping

---

### 4. CONVERSATION_PAUSED

**Meaning:** Conversation paused by user

**Characteristics:**
- **AWS Bedrock session stopped** (not just audio paused)
- History preserved in ConversationHistoryStore
- Session ID preserved in localStorage
- User can resume (creates new session with history) or stop

**UI State:**
- Status: "Paused"
- CSS Class: `paused`
- Start button: Disabled
- Pause button: Enabled (shows "Resume" text)
- Stop button: Enabled
- Microphone indicator: Inactive

**Valid Transitions:**
- → `CONVERSATION_ONGOING` (user clicks Resume - creates new session with history)
- → `SERVER_CONNECTED` (user clicks Stop)
- → `RECOVERING` (error occurs)

**Implementation Actions** (in talk.page.ts):
- Entry: Stop session via `stopConversation(false)` - preserves history
- Exit: If resuming, start new session with history; if stopping, clear session

**Implementation Note**: Pause stops the entire AWS Bedrock session (not just audio) to ensure clean audio stream and prevent Nova Sonic from getting confused about stream state. Resume creates a new session with preserved history.

---

### 5. RECOVERING

**Meaning:** Attempting to restore session after error

**Characteristics:**
- Previous session encountered retryable error
- Conversation history preserved in ConversationHistoryStore
- Attempting to reconnect to AWS Bedrock with history
- User sees recovery progress (X/3 attempts)
- Maximum 3 attempts with 2-second delays
- Session ID preserved in localStorage

**UI State:**
- Status: "Reconnecting... (X/3)"
- CSS Class: `reconnecting`
- Start button: Disabled
- Pause button: Disabled
- Stop button: Enabled (cancel recovery)
- Progress indicator: Visible

**Valid Transitions:**
- → `CONVERSATION_ONGOING` (recovery successful)
- → `SERVER_CONNECTED` (recovery failed, cancelled, or max attempts reached)
- → `SERVER_NOT_CONNECTED` (Socket.IO disconnects)

**Implementation Actions** (in talk.page.ts):
- Entry: Show recovery message, load session ID from localStorage, attempt reconnection
- Exit: Hide recovery message, reset reconnection counter

**Reconnection Logic** (ReconnectionService):
- Max attempts: 3
- Delay between attempts: 2 seconds
- Tracks attempt count and timing
- Resets on successful recovery or manual stop

---

## State Transition Diagram

```mermaid
flowchart TD
    A[SERVER_NOT_CONNECTED] -->|Socket.IO connects| B[SERVER_CONNECTED]
    B -->|User clicks Start| C[CONVERSATION_ONGOING]
    B -->|Orphaned session detected| D[RECOVERING]
    B -->|Socket.IO disconnects| A
    
    C -->|User clicks Pause| E[CONVERSATION_PAUSED]
    C -->|User clicks Stop| B
    C -->|Retryable error| D
    
    E -->|User clicks Resume| C
    E -->|User clicks Stop| B
    E -->|Error occurs| D
    
    D -->|Recovery successful| C
    D -->|Recovery failed/cancelled| B
    D -->|Socket.IO disconnects| A
    
    style A fill:#ffcccc
    style B fill:#ccffcc
    style C fill:#ccccff
    style E fill:#ffffcc
    style D fill:#ffcc99
```

---

## State Transition Rules

### Validation Matrix

| From State              | To State                | Valid? | Trigger                          |
|-------------------------|-------------------------|--------|----------------------------------|
| SERVER_NOT_CONNECTED    | SERVER_CONNECTED        | ✅     | Socket.IO connects               |
| SERVER_NOT_CONNECTED    | CONVERSATION_ONGOING    | ❌     | Cannot start without connection  |
| SERVER_CONNECTED        | CONVERSATION_ONGOING    | ✅     | User clicks Start                |
| SERVER_CONNECTED        | RECOVERING              | ✅     | Orphaned session / manual recovery |
| SERVER_CONNECTED        | SERVER_NOT_CONNECTED    | ✅     | Socket.IO disconnects            |
| CONVERSATION_ONGOING    | CONVERSATION_PAUSED     | ✅     | User clicks Pause                |
| CONVERSATION_ONGOING    | SERVER_CONNECTED        | ✅     | User clicks Stop                 |
| CONVERSATION_ONGOING    | RECOVERING              | ✅     | Retryable error occurs           |
| CONVERSATION_PAUSED     | CONVERSATION_ONGOING    | ✅     | User clicks Resume               |
| CONVERSATION_PAUSED     | SERVER_CONNECTED        | ✅     | User clicks Stop                 |
| CONVERSATION_PAUSED     | RECOVERING              | ✅     | Error occurs                     |
| RECOVERING              | CONVERSATION_ONGOING    | ✅     | Recovery successful              |
| RECOVERING              | SERVER_CONNECTED        | ✅     | Recovery failed/cancelled        |
| RECOVERING              | SERVER_NOT_CONNECTED    | ✅     | Socket.IO disconnects            |

---

## Implementation Details

### ConversationStateService

**Location:** `ionic-sonic-client/src/app/talk/services/conversation-state.service.ts`

**Key Features:**
1. **State Observable:** Reactive state updates for UI (`state$`)
2. **Transition Validation:** Prevents invalid state changes via `STATE_TRANSITIONS` matrix
3. **Lifecycle Callbacks:** onEnter/onExit hooks (available but not used for history saving)
4. **Activity Flags:** `isRecording` and `isAssistantSpeaking` for sub-state tracking

**Core Methods:**

```typescript
class ConversationStateService {
  // Current state (observable)
  state$: Observable<ConversationState>;
  
  // Get current state
  get currentState(): ConversationState;
  
  // Transition to new state (validated)
  transitionTo(newState: ConversationState): void;
  
  // Register lifecycle callbacks (available but not used for critical actions)
  onEnter(state: ConversationState, callback: () => void): void;
  onExit(state: ConversationState, callback: () => void): void;
  
  // Activity flags within conversation states
  isRecording: boolean;
  isAssistantSpeaking: boolean;
}
```

**Usage Example:**

```typescript
// Subscribe to state changes for UI updates
stateService.state$.subscribe(state => {
  this.updateUIFromState(state);
});

// Transition to new state (validated)
stateService.transitionTo(ConversationState.CONVERSATION_ONGOING);
```

### Activity Flags

**Location:** Multiple locations (pragmatic implementation)

- `audioManager.isRecording` - Primary source of truth for recording state
- `conversationState.isRecording` - Mirror for state service
- `conversationState.isAssistantSpeaking` - Tracks assistant audio playback
- `talk.page.ts.isAssistantSpeaking` - UI-specific flag

**Note:** Flags are duplicated across components for pragmatic Angular integration. Future refactoring could consolidate to single source of truth.

---

## History Saving Strategy

### Actual Implementation

**When History is Saved:**
- Error occurs during conversation (SocketHandler.onError)
- Session cleanup (SessionManager.removeSession)
- Periodic sync every 5 seconds (SessionManager.syncAllHistories)

**Where History is Saved:**
- Server: `ConversationHistoryStore` (in-memory Map with 3-hour TTL)
- ⚠️ **Not persisted to disk** - lost on server restart

**How History is Saved:**

```typescript
// SocketHandler.ts - onError handler
onError: async (error) => {
  // CRITICAL: Save history BEFORE cleanup
  this.sessionManager.saveHistoryToPersistentStore(sessionId);
  
  // Remove session completely
  await this.sessionManager.removeSession(sessionId);
  
  // Notify client
  socket.emit('sessionEnded', {
    canRestore: history.length > 0 && isRetryable
  });
}
```

**History Format:**

```typescript
interface ConversationMessage {
  role: 'USER' | 'ASSISTANT';
  content: string;
  timestamp: number;
}
```

### Recovery Flow

```mermaid
sequenceDiagram
    participant Client
    participant StateService
    participant SocketHandler
    participant SessionManager
    participant HistoryStore
    
    Note over Client: Error occurs during conversation
    SocketHandler->>SessionManager: saveHistoryToPersistentStore(sessionId)
    SessionManager->>HistoryStore: save(sessionId, messages)
    SocketHandler->>SessionManager: removeSession(sessionId)
    SocketHandler->>Client: emit sessionEnded { canRestore: true }
    
    Client->>StateService: transitionTo(RECOVERING)
    Client->>Client: Show "Reconnecting... (1/3)"
    Client->>SocketHandler: initializeConnection(config, sessionId)
    
    SocketHandler->>SessionManager: getHistory(sessionId)
    SessionManager->>HistoryStore: load(sessionId)
    HistoryStore-->>SessionManager: messages[]
    SessionManager-->>SocketHandler: history
    
    SocketHandler->>SocketHandler: Create SonicAgent with history
    SocketHandler-->>Client: { success: true, restored: true }
    Client->>StateService: transitionTo(CONVERSATION_ONGOING)
    Note over Client: Conversation continues with full context
```

---

## Special Features

### 1. Proactive Stream Restart

**What:** AWS Nova Sonic proactively restarts streams after extended conversations for optimal performance.

**Behavior:**
- Triggered by server-side duration monitoring
- Transparent to user (no error message shown)
- Session and history preserved automatically
- Does not count toward reconnection limits (3 attempts)
- Seamless continuation of conversation

**Implementation:**

```typescript
// SocketHandler.ts - onError handler
if (data.isProactiveRestart) {
  console.log(`[${sessionId}] Proactive stream restart`);
  
  // Stop audio immediately
  this.audioManager.stop();
  
  // Restart after server cleanup (1200ms delay)
  this.reconnectionTimeout = setTimeout(() => {
    this.reconnectWithHistory();
  }, 1200);
  return;
}
```

**User Experience:** Conversation continues without interruption or error message.

---

### 2. Orphaned Session Detection

**What:** Automatic recovery when app reconnects with existing session ID in localStorage.

**Scenario:** User disconnects during conversation, then reconnects before session expires (5 minutes).

**Behavior:**
- Detected in SERVER_CONNECTED state
- Automatically triggers recovery without user action
- Attempts to restore session with full history
- Falls back to clean state if recovery fails

**Implementation:**

```typescript
// talk.page.ts - onConnect handler
onConnect: () => {
  const storedSession = this.sessionService.getSessionId();
  if (storedSession &&
      this.conversationState.currentState === ConversationState.SERVER_CONNECTED &&
      !this.isReconnecting) {
    this.addLog('Orphaned session detected - attempting automatic recovery', 'info');
    this.reconnectWithHistory();
  }
}
```

**User Experience:** Seamless recovery after temporary disconnection.

---

### 3. Reconnection Attempt Tracking

**What:** Limits recovery attempts to prevent infinite loops.

**Configuration:**
- Maximum attempts: 3
- Delay between attempts: 2 seconds
- Minimum session duration: 5 seconds (to detect immediate failures)

**Implementation:**

```typescript
// ReconnectionService.ts
class ReconnectionService {
  private readonly MAX_ATTEMPTS = 3;
  private readonly MIN_DELAY = 2000; // 2 seconds
  private readonly MIN_SESSION_DURATION = 5000; // 5 seconds
  
  canAttempt(): boolean {
    return this.attempts < this.MAX_ATTEMPTS &&
           Date.now() - this.lastAttemptTime >= this.MIN_DELAY;
  }
  
  isImmediateFailure(): boolean {
    return Date.now() - this.sessionStartTime < this.MIN_SESSION_DURATION;
  }
}
```

**User Experience:** Progress indicator shows "Reconnecting... (X/3)" with attempt count.

---

### 4. Unclosed Prompts Error Handling

**What:** Special handling for AWS Bedrock "unclosed prompts" error.

**Scenario:** Session has unclosed content blocks, preventing reuse.

**Behavior:**
- Detected by error message pattern
- Clears history from ConversationHistoryStore
- Signals client to generate new session ID
- Prevents recovery with stale session

**Implementation:**

```typescript
// SocketHandler.ts - onError handler
const isUnclosedPromptsError = error.message.includes('unclosed') ||
  error.message.includes('prompts were not closed');

if (isUnclosedPromptsError) {
  console.warn(`[${sessionId}] Detected unclosed prompts error`);
  await this.sessionManager.removeHistoryFromStore(sessionId);
  
  socket.emit('sessionEnded', {
    requiresNewSession: true  // Signal client to clear session ID
  });
}
```

**User Experience:** Clean restart required, no recovery possible.

---

## Error Handling Integration

### Error Types and State Transitions

| Error Type              | Current State           | Next State          | Action                    | Retryable |
|-------------------------|-------------------------|---------------------|---------------------------|-----------|
| AWS Timeout             | CONVERSATION_ONGOING    | RECOVERING          | Auto-recovery (3 attempts)| ✅        |
| Stream Closed           | CONVERSATION_ONGOING    | RECOVERING          | Auto-recovery (3 attempts)| ✅        |
| Network Error           | CONVERSATION_ONGOING    | RECOVERING          | Auto-recovery (3 attempts)| ✅        |
| Proactive Restart       | CONVERSATION_ONGOING    | RECOVERING          | Transparent restart       | ✅        |
| Tool Loop Detected      | CONVERSATION_ONGOING    | SERVER_CONNECTED    | Stop session, no recovery | ❌        |
| Unclosed Prompts        | CONVERSATION_ONGOING    | SERVER_CONNECTED    | Clear history, new session| ❌        |
| Invalid Config          | SERVER_CONNECTED        | SERVER_CONNECTED    | Show error, stay connected| ❌        |
| Socket.IO Disconnect    | Any                     | SERVER_NOT_CONNECTED| Clear session             | N/A       |

### Retryable vs Non-Retryable Errors

**Retryable (→ RECOVERING):**
- AWS Bedrock timeout
- Network errors
- Stream closed unexpectedly
- Throttling exceptions
- Proactive stream restart

**Non-Retryable (→ SERVER_CONNECTED):**
- Invalid configuration
- Authentication failure
- Tool loop detected (10+ calls in 3 seconds)
- Unclosed prompts error
- User cancellation
- Max reconnection attempts exceeded (3)

---

## UI State Mapping

### Button Visibility

| State                   | Start | Pause | Resume | Stop |
|-------------------------|-------|-------|--------|------|
| SERVER_NOT_CONNECTED    | ❌    | ❌    | ❌     | ❌   |
| SERVER_CONNECTED        | ✅    | ❌    | ❌     | ❌   |
| CONVERSATION_ONGOING    | ❌    | ✅    | ❌     | ✅   |
| CONVERSATION_PAUSED     | ❌    | ❌    | ✅     | ✅   |
| RECOVERING              | ❌    | ❌    | ❌     | ✅   |

### Status Messages

| State                   | Message                                    | CSS Class      |
|-------------------------|--------------------------------------------|--------------------|
| SERVER_NOT_CONNECTED    | "Not connected"                            | `disconnected`     |
| SERVER_CONNECTED        | "Connected"                                | `connected`        |
| CONVERSATION_ONGOING    | "Recording..."                             | `recording`        |
| CONVERSATION_PAUSED     | "Paused"                                   | `paused`           |
| RECOVERING              | "Reconnecting... (X/3)"                    | `reconnecting`     |

### STATE_METADATA Implementation

```typescript
// conversation-state.ts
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
  // ... all 5 states defined
}
```

---

## Implementation vs Design

### Conceptual Design

The state machine was designed with centralized lifecycle management:
- Entry/exit actions executed by state machine
- Automatic history saving via onExit callbacks
- Business logic encapsulated in state service

### Pragmatic Implementation

For Angular integration, a pragmatic approach was chosen:
- State machine tracks and validates state only
- Business logic remains in `talk.page.ts`
- History saving triggered explicitly in `SocketHandler.onError`
- Activity flags duplicated across components

### Why This Approach?

**Advantages:**
- Simpler Angular component integration
- Easier to debug (logic in one place)
- Faster development iteration
- No complex callback orchestration

**Trade-offs:**
- State machine is less "pure"
- Some logic duplication
- Manual coordination required

### Future Refactoring

The codebase could be refactored toward the conceptual design:
1. Move business logic into state service
2. Implement proper entry/exit actions
3. Consolidate activity flags
4. Use lifecycle callbacks for history saving

However, the current implementation is **production-ready** and **maintainable**.

---

## Session ID vs Socket ID

### Key Concept

- **Session ID**: Persistent identifier for conversation session (stored in localStorage)
- **Socket ID**: Transient identifier for Socket.IO connection (changes on reconnect)

### Relationship

**New Session:**
```
sessionId === socket.id
```

**Recovery:**
```
sessionId !== socket.id  (old session ID, new socket)
```

### Bidirectional Mapping

**Implementation:**

```typescript
// SessionManager.ts
private sessions = new Map<string, Session>();  // sessionId -> Session
private socketToSession = new Map<string, string>();  // socket.id -> sessionId

updateSocketMapping(sessionId: string, newSocketId: string): void {
  const session = this.sessions.get(sessionId);
  if (session) {
    // Remove old mapping
    this.socketToSession.delete(session.socket.id);
    // Add new mapping
    this.socketToSession.set(newSocketId, sessionId);
  }
}
```

**Why Needed:** During recovery, client sends old session ID but has new socket.id. Server must map new socket to existing session.

---

## Testing the State Machine

### Unit Tests

**Test Cases:**
1. **Valid Transitions:** Verify all 14 allowed transitions work
2. **Invalid Transitions:** Verify blocked transitions are rejected
3. **Observable Updates:** Verify state$ emits correctly
4. **Transition Validation:** Verify STATE_TRANSITIONS matrix enforced

**Example:**

```typescript
it('should reject invalid transition', () => {
  stateService.transitionTo(ConversationState.SERVER_NOT_CONNECTED);
  
  // Try invalid transition
  stateService.transitionTo(ConversationState.CONVERSATION_ONGOING);
  
  // Should remain in SERVER_NOT_CONNECTED
  expect(stateService.currentState).toBe(ConversationState.SERVER_NOT_CONNECTED);
});
```

### Integration Tests

**Test Scenarios:**
1. **Full Conversation Flow:** NOT_CONNECTED → CONNECTED → ONGOING → PAUSED → ONGOING → CONNECTED
2. **Error Recovery:** ONGOING → RECOVERING → ONGOING (with history)
3. **Max Retry Limit:** ONGOING → RECOVERING (3 failed attempts) → CONNECTED
4. **Orphaned Session:** CONNECTED (with stored session) → RECOVERING → ONGOING
5. **Proactive Restart:** ONGOING → RECOVERING (transparent) → ONGOING

### Manual Testing Checklist

- [ ] Start conversation from connected state
- [ ] Pause conversation (verify session stops, history preserved)
- [ ] Resume conversation (verify new session with history)
- [ ] Stop conversation (verify history cleared)
- [ ] Force error during conversation (disconnect network)
- [ ] Verify recovery UI shows "Reconnecting... (1/3)"
- [ ] Let recovery succeed (verify history restored)
- [ ] Force 3 failed recovery attempts (verify returns to CONNECTED)
- [ ] Disconnect and reconnect (verify orphaned session recovery)
- [ ] Try invalid transitions (should be blocked silently)

---

## Debugging State Issues

### Logging

**Enable State Logging:**

```typescript
// talk.page.ts - ngOnInit
this.conversationState.state$.subscribe(state => {
  console.log(`[State] ${state}`, {
    timestamp: new Date().toISOString(),
    sessionId: this.sessionId,
    isRecording: this.audioManager.isRecording,
    isAssistantSpeaking: this.isAssistantSpeaking
  });
});
```

**Transition Logging:**

```typescript
// conversation-state.service.ts - transitionTo
console.log(`State: ${currentState} → ${newState}`);
```

### Common Issues

**Issue:** UI buttons not updating
- **Cause:** Not subscribing to state$ observable
- **Fix:** Subscribe in ngOnInit and call updateUIFromState()

**Issue:** History not restored after recovery
- **Cause:** Session expired (> 5 min) or server restarted
- **Fix:** Check server logs for history availability

**Issue:** Invalid state transition error
- **Cause:** Trying to transition to invalid state
- **Fix:** Check STATE_TRANSITIONS matrix, ensure valid path

**Issue:** State stuck in RECOVERING
- **Cause:** Recovery logic not transitioning on failure
- **Fix:** Ensure max attempts (3) triggers transition to SERVER_CONNECTED

**Issue:** Pause doesn't preserve history
- **Cause:** Using stopConversation(true) instead of stopConversation(false)
- **Fix:** Verify togglePause() uses clearHistory=false parameter

---

## Comparison: Before vs After

### Before (Boolean Flags)

```typescript
// 6 boolean flags = 64 possible combinations
isConnected = false;
isRecording = false;
isPaused = false;
isReconnecting = false;
isInitializing = false;
isAssistantSpeaking = false;

// Manual state checks everywhere
if (isConnected && !isRecording && !isPaused && !isReconnecting) {
  // Can start?
}

// Manual history saving (easy to forget)
stopConversation() {
  this.isRecording = false;
  // Oops, forgot to save history!
}

// Scattered UI updates
updateUI() {
  if (isConnected && isRecording && !isPaused) {
    this.showPauseButton = true;
  } else if (isConnected && !isRecording && !isPaused) {
    this.showStartButton = true;
  }
  // ... many more conditions
}
```

### After (State Machine)

```typescript
// 5 explicit states
enum ConversationState {
  SERVER_NOT_CONNECTED,
  SERVER_CONNECTED,
  CONVERSATION_ONGOING,
  CONVERSATION_PAUSED,
  RECOVERING
}

// Single state value
currentState = ConversationState.SERVER_NOT_CONNECTED;

// Validated transitions
stateService.transitionTo(ConversationState.CONVERSATION_ONGOING);

// Explicit history saving (in error handler)
onError: async (error) => {
  this.sessionManager.saveHistoryToPersistentStore(sessionId);
  await this.sessionManager.removeSession(sessionId);
}

// Centralized UI updates
updateUIFromState(state: ConversationState) {
  const metadata = STATE_METADATA[state];
  this.startDisabled = !metadata.canStart;
  this.pauseDisabled = !metadata.canPause;
  this.stopDisabled = !metadata.canStop;
}
```

---

## Conclusion

The state machine implementation provides:

✅ **Clarity:** 5 explicit states vs 64 flag combinations  
✅ **Safety:** Validated transitions prevent invalid states  
✅ **Reliability:** Explicit history saving with error recovery  
✅ **Maintainability:** Centralized state logic with STATE_METADATA  
✅ **Debuggability:** Single state value to inspect  
✅ **Testability:** Clear test cases for each transition  
✅ **Resilience:** Automatic recovery with retry limits  
✅ **Transparency:** Proactive restarts without user disruption  

This architecture ensures the application meets the critical requirement of being **resilient and able to recover from any type of error** while maintaining conversation context.

### Key Takeaways

1. **State machine tracks state, business logic in components** - Pragmatic Angular integration
2. **History saved explicitly in error handler** - Not via lifecycle callbacks
3. **Pause stops session, resume creates new one** - Ensures clean audio stream
4. **3 recovery attempts with 2-second delays** - Prevents infinite loops
5. **Orphaned session detection** - Automatic recovery on reconnect
6. **Proactive restart support** - Transparent to user
7. **Unclosed prompts handling** - Requires new session ID

### Production Readiness

The current implementation is **production-ready** with:
- Comprehensive error handling
- Automatic recovery mechanisms
- Clear state validation
- Detailed logging for debugging
- Resilient session management

Future refactoring toward a more "pure" state machine is possible but not required for production use.
