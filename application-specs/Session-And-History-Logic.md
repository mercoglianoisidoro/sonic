# Session and Conversation History Logic

## Overview

The application uses **two separate mechanisms** for persistence:
1. **Session ID** - Identifies an active AWS Bedrock connection
2. **Conversation History** - Stores message content for context restoration

---

## 1. Session ID

### What It Is
A unique identifier (string) that links:
- Client (browser localStorage)
- Server (SessionManager Map)
- AWS Bedrock connection (SonicAgent)

### Implementation

**Client Side:**
```typescript
// packages/client/src/SessionStorage.ts
class SessionStorage {
  setSessionId(id: string): void {
    localStorage.setItem('sonicSessionId', id);
  }
  
  getSessionId(): string | null {
    return localStorage.getItem('sonicSessionId');
  }
}
```

**Server Side:**
```typescript
// packages/server/src/SessionManager.ts
interface Session {
  agent: SonicAgent;           // AWS connection
  socketId: string;            // Session ID
  socket: Socket;              // WebSocket
  lastActivity: number;        // For 5min timeout
  conversationHistory: Array<{role, text}>;
}

private sessions = new Map<string, Session>();
```

### Lifecycle
1. **Created:** User clicks "Start" → Server generates ID → Sent to client
2. **Stored:** Client saves to localStorage
3. **Active:** Server tracks in Map with 5-minute inactivity timeout
4. **Destroyed:** User stops, timeout expires, or error occurs

### Used For
- Linking client to server session
- Identifying which AWS Bedrock connection to use
- Recovery: Client sends stored ID to restore session

### Session ID vs Socket ID

**Critical Distinction:**

**New Session:**
```typescript
sessionId === socket.id  // Same value
```

**Recovery:**
```typescript
sessionId !== socket.id  // Different values
// sessionId: Original session (from localStorage)
// socket.id: New WebSocket connection
```

**Why This Matters:**

When a client reconnects after an error:
1. Client has **old sessionId** in localStorage
2. Socket.IO assigns **new socket.id** to connection
3. Server must map new socket.id → old sessionId

**Implementation:**

```typescript
// SessionManager.ts - Bidirectional mapping
private sessions = new Map<string, Session>();           // sessionId → Session
private socketToSession = new Map<string, string>();     // socket.id → sessionId

updateSocketMapping(sessionId: string, newSocketId: string): void {
  const session = this.sessions.get(sessionId);
  if (session) {
    // Remove old socket.id mapping
    this.socketToSession.delete(session.socket.id);
    // Add new socket.id mapping
    this.socketToSession.set(newSocketId, sessionId);
    console.log(`[${sessionId}] Socket mapping updated: ${session.socket.id} → ${newSocketId}`);
  }
}

getSessionIdBySocketId(socketId: string): string | undefined {
  return this.socketToSession.get(socketId);
}
```

**Usage in Recovery:**

```typescript
// SocketHandler.ts - initializeConnection
const sessionId = providedSessionId || socket.id;

if (providedSessionId) {
  // Recovery: Update socket mapping for new connection
  this.sessionManager.updateSocketMapping(sessionId, socket.id);
}
```

**Key Takeaway:** Session ID is persistent (localStorage), Socket ID is transient (changes on reconnect). Server maintains bidirectional mapping to handle recovery.

---

## 2. Conversation History

### What It Is
Array of messages exchanged between user and AI:
```typescript
interface ConversationMessage {
  role: 'USER' | 'ASSISTANT';
  content: string;
  timestamp: number;
}
```

### Storage Location: SERVER ONLY

**❌ NOT stored on client (browser)**
- Client only displays messages in UI
- No localStorage, no IndexedDB
- Lost on page reload (by design)

**✅ Stored on server in TWO places:**

**1. Active Session (RAM - Fast Access):**
```typescript
// SessionManager.ts - Server
interface Session {
  conversationHistory: Array<{role, text}>;  // ← Stored here
}

addToHistory(sessionId: string, role: 'user' | 'assistant', text: string): void {
  const session = this.sessions.get(sessionId);
  session.conversationHistory.push({ role, text });  // ← Added to RAM
}
```

**2. Persistent Store (RAM - Recovery):**
```typescript
// ConversationHistoryStore.ts - Server
class ConversationHistoryStore {
  private sessions: Map<string, StoredSession> = new Map();  // ← In-memory Map
  private readonly TTL = 3 * 60 * 60 * 1000; // 3 hours
  
  save(sessionId: string, messages: ConversationMessage[]): void {
    this.sessions.set(sessionId, { messages });  // ← Backup copy in RAM
  }
}
```

**⚠️ Important:** Both storage locations are **in-memory (RAM)**. History is **lost on server restart**. No disk persistence currently implemented.

### How Client Gets History

**Client never stores history. It receives it from server:**

```
User speaks → Server adds to history → Server sends text back → Client displays
                    ↓
              (stored on server)
```

**On recovery:**
```
Client: "Reconnect with session ID abc123"
Server: Loads history from ConversationHistoryStore
Server: Creates new SonicAgent with history
Server: Sends restored messages back to client
Client: Displays them in UI
```

### Lifecycle
1. **Building:** Server adds messages via `addToHistory()` as conversation happens
   - Called in `SocketHandler.onContentEnd` when a message completes
   - Uses tracked `currentRole` (from `onContentStart`) since AWS `contentEnd` event doesn't include role
   - **SPECULATIVE text filtering:** Only FINAL stage assistant messages saved (prevents duplicates)
2. **Synced:** Every 5 seconds, server copies from active session to ConversationHistoryStore
3. **Saved on Error:** Server calls `saveHistoryToPersistentStore()` before cleanup
4. **Retained:** 3 hours in ConversationHistoryStore (separate from 5min session timeout)
5. **Cleaned:** Server removes expired histories every 30 minutes

### SPECULATIVE vs FINAL Text Filtering

**Problem:** AWS Nova Sonic sends assistant text in two stages:
1. **SPECULATIVE** - Fast, preliminary response
2. **FINAL** - Complete, refined response

Without filtering, history would contain duplicate assistant messages.

**Solution:**

```typescript
// SocketHandler.ts - onContentStart
let currentStage: 'SPECULATIVE' | 'FINAL' | null = null;

onContentStart: (data) => {
  if (data.role === 'ASSISTANT' && data.additionalModelFields) {
    const fields = JSON.parse(data.additionalModelFields);
    currentStage = fields.generationStage || 'FINAL';
  }
}

// SocketHandler.ts - onContentEnd
onContentEnd: (data) => {
  if (currentRole === 'ASSISTANT' && currentAssistantMessage) {
    // Only save FINAL messages, skip SPECULATIVE
    if (currentStage === 'FINAL' || currentStage === null) {
      this.sessionManager.addToHistory(sessionId, 'assistant', currentAssistantMessage);
    }
    currentAssistantMessage = '';
  }
}
```

**Result:** History contains only final assistant responses, no duplicates.

### Used For
- Server: Restoring context after errors
- Server: Injecting into system prompt for AI continuity
- Client: Displaying transcript (receives from server, doesn't store)

---

## 3. Session Restoration Flow

### Trigger
Error occurs during active conversation (network, AWS timeout, etc.)

### Process

```
1. Error Detected
   ↓
2. SocketHandler.onError() called
   ↓
3. saveHistoryToPersistentStore(sessionId)
   - Saves current history to ConversationHistoryStore
   ↓
4. removeSession(sessionId)
   - Removes session completely from SessionManager
   - Stops agent and cleans up resources
   ↓
5. Emit sessionEnded { canRestore: true }
   ↓
6. Client receives event
   ↓
7. Client calls reconnectWithHistory()
   ↓
8. Client sends initializeConnection(configName)
   - Session ID still in localStorage
   ↓
9. Server: getHistory(sessionId)
   - Checks active session first (empty - session was removed)
   - Falls back to ConversationHistoryStore ✅
   ↓
10. Server: new SonicAgent(config, history)
    - History passed to constructor
    ↓
11. Server: createSession(sessionId, agent, socket)
    - Creates fresh session with new agent
    ↓
12. SonicAgent.start()
    - Calls getSystemPromptWithHistory(history)
    - Appends history to system prompt
    ↓
13. AWS Bedrock receives system prompt with history
    - AI has full conversation context
    ↓
14. Conversation continues seamlessly
```

### Key Code Points

**History Injection:**
```typescript
// SonicConfig.ts
getSystemPromptWithHistory(history: Array<{role, text}>): string {
  const historyText = '\n\n## Previous Conversation Context\n\n' +
    'Continue from where we left off:\n\n' +
    history.map(msg => `${msg.role}: ${msg.text}`).join('\n');
  
  return this.systemPrompt + historyText;
}
```

**Agent Creation with History:**
```typescript
// SocketHandler.ts
const existingHistory = this.sessionManager.getHistory(socket.id);
const agent = new SonicAgent(sonicConfig, existingHistory);
```

**History Retrieval:**
```typescript
// SessionManager.ts
getHistory(sessionId: string): Array<{role, text}> {
  const session = this.sessions.get(sessionId);
  
  // Active session
  if (session) {
    return session.conversationHistory;
  }
  
  // Persistent store
  const stored = this.historyStore.load(sessionId);
  if (stored) {
    return stored.map(msg => ({
      role: msg.role === 'USER' ? 'user' : 'assistant',
      text: msg.content
    }));
  }
  
  return [];
}
```

---

## 4. Why Two Separate Mechanisms?

| Aspect | Session ID | Conversation History |
|--------|-----------|---------------------|
| **Purpose** | Identify connection | Store content |
| **Lifetime** | 5 minutes (active) | 3 hours (persistent) |
| **Client Storage** | ✅ localStorage | ❌ None |
| **Server Storage** | ✅ Map (RAM) | ✅ Map (RAM, 2 copies) |
| **Size** | ~20 bytes | Variable (KB) |
| **Recovery** | Links client to server | Provides context |

### Storage Architecture Diagram

```
┌─────────────────────────────────────────────────────────────┐
│                         CLIENT                               │
├─────────────────────────────────────────────────────────────┤
│                                                               │
│  localStorage                    UI Display                  │
│  ├─ sessionId: "abc123"          ├─ User: "Hello"           │
│  └─ (that's it)                  ├─ AI: "Hi there"          │
│                                  └─ (not stored, just shown) │
│                                                               │
└───────────────────────────┬─────────────────────────────────┘
                            │
                            │ WebSocket
                            │
┌───────────────────────────┴─────────────────────────────────┐
│                         SERVER                               │
├─────────────────────────────────────────────────────────────┤
│                                                               │
│  SessionManager.sessions (Map)                               │
│  └─ "abc123" → Session {                                     │
│       agent: SonicAgent,                                     │
│       conversationHistory: [                                 │
│         { role: 'user', text: 'Hello' },      ← COPY 1      │
│         { role: 'assistant', text: 'Hi there' }              │
│       ]                                                       │
│     }                                                         │
│                                                               │
│  ConversationHistoryStore.sessions (Map)                     │
│  └─ "abc123" → StoredSession {                               │
│       messages: [                                            │
│         { role: 'USER', content: 'Hello' },   ← COPY 2      │
│         { role: 'ASSISTANT', content: 'Hi there' }           │
│       ],                                                      │
│       expiresAt: timestamp + 3 hours                         │
│     }                                                         │
│                                                               │
└─────────────────────────────────────────────────────────────┘
```

**Key Points:**
- Client stores **only session ID** (20 bytes)
- Server stores **history in 2 places** (both RAM):
  - Copy 1: Active session (fast access, 5min lifetime)
  - Copy 2: Persistent store (recovery, 3hr lifetime)
- Client UI displays messages but **doesn't persist them**
- On page reload: Client loses UI, server still has history

**Separation Benefits:**
- Session can timeout while history remains (debugging)
- History survives session cleanup (recovery)
- Different retention policies for different needs
- Efficient: Don't store large history in localStorage
- Client stays lightweight (only ID, not full conversation)

---

## 5. Critical Design Decisions

### History Saved Before Cleanup
```typescript
// SocketHandler.ts - onError handler
onError: (error) => {
  // CRITICAL: Save BEFORE cleanup
  this.sessionManager.saveHistoryToPersistentStore(socket.id);
  
  // Then cleanup
  session.agent.stop();
}
```
**Why:** Ensures history survives even if recovery fails

### Periodic Sync (5s)
```typescript
// SessionManager.ts
private startHistorySyncTimer(): NodeJS.Timeout {
  return setInterval(() => {
    this.syncAllHistories();
  }, 5000);  // Every 5 seconds
}
```
**Why:** Prevents data loss if session crashes unexpectedly. Frequent sync (5s) ensures minimal history loss.

### History in System Prompt
```typescript
// SonicAgent.ts
const systemPrompt = this.conversationHistory?.length > 0
  ? this.sonicConfig.getSystemPromptWithHistory(this.conversationHistory)
  : this.sonicConfig.getSystemPrompt();
```
**Why:** AWS Bedrock is stateless - must inject context in prompt

### Dual Storage Check
```typescript
// SessionManager.ts
getHistory(sessionId: string) {
  // Try active session first (fast)
  if (session) return session.conversationHistory;
  
  // Fall back to persistent store (recovery)
  return this.historyStore.load(sessionId);
}
```
**Why:** Active sessions are faster, persistent store enables recovery

---

---

## 6. Special Recovery Cases

### Proactive Stream Restart

**What:** AWS Nova Sonic proactively restarts streams after extended conversations for optimal performance.

**Behavior:**
- Triggered by server-side duration monitoring
- Transparent to user (no error message)
- Session and history preserved automatically
- Does not count toward reconnection limits

**Implementation:**

```typescript
// SocketHandler.ts - onError handler
if (data.isProactiveRestart) {
  console.log(`[${sessionId}] Proactive stream restart - duration: ${data.duration}s`);
  
  // Save history before restart
  this.sessionManager.saveHistoryToPersistentStore(sessionId);
  
  // Remove session
  await this.sessionManager.removeSession(sessionId);
  
  // Notify client (transparent restart)
  socket.emit('sessionEnded', {
    reason: 'restart',
    isProactiveRestart: true,
    canRestore: true,
    sessionId: sessionId
  });
}
```

**User Experience:** Conversation continues seamlessly without interruption or error message.

---

### Unclosed Prompts Error

**What:** AWS Bedrock error when session has unclosed content blocks, preventing reuse.

**Scenario:** Session terminated abnormally, leaving prompts in invalid state.

**Behavior:**
- Detected by error message pattern
- History cleared from ConversationHistoryStore
- Client signaled to generate new session ID
- Recovery not possible with stale session

**Implementation:**

```typescript
// SocketHandler.ts - onError handler
const isUnclosedPromptsError = error.message.includes('unclosed') ||
  error.message.includes('prompts were not closed') ||
  error.message.includes('has unclosed contents');

if (isUnclosedPromptsError) {
  console.warn(`[${sessionId}] Detected unclosed prompts error - clearing stale session`);
  
  // Clear history to prevent reuse
  await this.sessionManager.removeHistoryFromStore(sessionId);
  
  socket.emit('sessionEnded', {
    reason: 'error',
    errorType: 'UnclosedPromptsError',
    requiresNewSession: true,  // Signal client to clear session ID
    canRestore: false
  });
}
```

**User Experience:** Clean restart required, no recovery possible.

---

### Reconnection Attempt Limits

**What:** Maximum 3 reconnection attempts with 2-second delays to prevent infinite loops.

**Configuration:**

```typescript
// ReconnectionService.ts
class ReconnectionService {
  private readonly MAX_ATTEMPTS = 3;
  private readonly MIN_DELAY = 2000; // 2 seconds
  private readonly MIN_SESSION_DURATION = 5000; // 5 seconds
  
  canAttempt(): boolean {
    if (this.attempts >= this.MAX_ATTEMPTS) {
      return false;
    }
    
    const timeSinceLastAttempt = Date.now() - this.lastAttemptTime;
    return timeSinceLastAttempt >= this.MIN_DELAY;
  }
  
  isImmediateFailure(): boolean {
    const sessionDuration = Date.now() - this.sessionStartTime;
    return sessionDuration < this.MIN_SESSION_DURATION;
  }
}
```

**Client Logic:**

```typescript
// talk.page.ts - onSessionEnded handler
if (data.canRestore && this.reconnectionService.canAttempt()) {
  this.reconnectionService.recordAttempt();
  this.reconnectionAttempt = this.reconnectionService.getAttemptCount();
  this.maxReconnectionAttempts = this.reconnectionService.getMaxAttempts();
  
  // Show progress: "Reconnecting... (1/3)"
  this.statusText = `Reconnecting... (${this.reconnectionAttempt}/${this.maxReconnectionAttempts})`;
  
  // Schedule reconnection with 2-second delay
  this.reconnectionTimeout = setTimeout(() => {
    this.reconnectWithHistory();
  }, 2000);
} else {
  // Max attempts reached or cannot retry
  this.addMessage('⚠️ Unable to reconnect. Please click START to try again.', 'error');
  this.stopConversation();
}
```

**User Experience:** Progress indicator shows "Reconnecting... (X/3)" with attempt count.

---

### Orphaned Session Detection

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
  this.isConnected = true;
  this.addLog(`✓ WebSocket connected to ${environment.serverUrl}`, 'success');
  
  const storedSession = this.sessionService.getSessionId();
  if (storedSession) {
    this.addLog(`Previous session found: ${storedSession}`, 'info');
  }
  
  this.conversationState.transitionTo(ConversationState.SERVER_CONNECTED);
  
  // Check for orphaned session (disconnect missed sessionEnded event)
  if (storedSession &&
      this.conversationState.currentState === ConversationState.SERVER_CONNECTED &&
      !this.isReconnecting) {
    this.addLog('Orphaned session detected - attempting automatic recovery', 'info');
    this.reconnectWithHistory();
  }
}
```

**User Experience:** Seamless recovery after temporary disconnection, no manual action required.

---

## Summary

**Session ID:** Lightweight identifier linking client ↔ server ↔ AWS  
**Socket ID:** Transient WebSocket connection identifier (changes on reconnect)  
**Conversation History:** Message content for context restoration  
**Restoration:** History injected into system prompt when creating new SonicAgent  
**Resilience:** History saved before cleanup + periodic sync (5s) prevents data loss  
**Recovery Limits:** Maximum 3 attempts with 2-second delays  
**Special Cases:** Proactive restart (transparent), unclosed prompts (requires new session), orphaned sessions (automatic recovery)
