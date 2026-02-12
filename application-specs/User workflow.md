# User workflow

This document describe the goal and the workflows of the users of this application ionic.

## Overview

Sonic Client is a real-time voice conversation application built with Ionic/Angular that enables users to have interactive voice conversations with an AI assistant powered by AWS Nova Speech (AWS Sonic).

## Goal

Enable users to have natural, real-time voice conversations with an AI assistant through a mobile-friendly interface, with support for multiple conversation configurations and session persistence.

## Application States

The application operates in one of the following states at any given time:

- **SERVER_NOT_CONNECTED**: No server connection. UI shows "Not connected" (red), all buttons disabled.
- **SERVER_CONNECTED**: Server connected, ready to start conversation. UI shows "Connected" (green), Start button enabled. Microphone initialization happens during transition to CONVERSATION_ONGOING.
- **CONVERSATION_ONGOING**: Active conversation, capturing and transmitting audio. UI shows "Recording..." (blue), Pause/Stop enabled.
- **CONVERSATION_PAUSED**: Session active but audio recording paused. UI shows "Paused" (yellow), Resume/Stop enabled.
- **RECOVERING**: Attempting to restore lost connection during active session. UI shows "Reconnecting... (X/3)" (orange), Stop enabled.

---

## Data Management

### Session Object
- **Location**: localStorage (key: `sonicSessionId`)
- **Content**: Unique session identifier (string)
- **Lifecycle**: Created on session start, persists across disconnections, cleared on stop
- **Purpose**: Enables session recovery after connection loss
- **Note**: For new sessions, sessionId equals socket.id. During recovery, the original sessionId is preserved while socket.id changes, requiring bidirectional mapping (SessionManager.socketToSession)

### Chat History
- **Location**: Server-side (in-memory with 3-hour TTL)
- **Content**: Array of user and assistant messages with timestamps
- **Lifecycle**: Built during conversation, synced every 5s to backup Map, restored on reconnection, cleared after 3 hours
- **Purpose**: Maintains conversation context across disconnections (but NOT server restarts)
- **⚠️ Limitation**: History lost on server restart (in-memory only, no disk persistence)

### Data States

| State | Session | Chat History |
|-------|---------|--------------|
| **SERVER_NOT_CONNECTED** | None | Empty |
| **SERVER_CONNECTED** | None | Empty |
| **CONVERSATION_ONGOING** | Stored | Building |
| **CONVERSATION_PAUSED** | Stored | Preserved |
| **RECOVERING** | Stored | Restoring |

### Important: Session vs History Timeouts

**Session Timeout:** 5 minutes of inactivity
- Active sessions expire after 5 minutes without user activity
- Triggers automatic cleanup and requires manual restart
- Prevents resource waste from abandoned sessions

**History Retention:** 3 hours (in-memory)
- Conversation history persists in server RAM for 3 hours
- Enables recovery after session timeout (if server still running)
- Automatically cleaned up after 3 hours
- **⚠️ Lost on server restart** (not persisted to disk)

**Key Difference:** A session can timeout (5 min) while its history remains available (3 hours) for recovery. However, both are lost if the server restarts.

---

## User Workflows

### 1. Starting a New Conversation

**Initial State**: SERVER_CONNECTED
**Final State**: CONVERSATION_ONGOING

**Data State Changes**:
```
Before: Session=None, History=Empty
After:  Session=Stored (localStorage), History=Empty (ready to build)
```

#### Workflow

```mermaid
flowchart TD
    A["[STATE] SERVER_CONNECTED<br/>Session=None, History=Empty"] --> B{User Clicks Start}
    B --> C{Mic Permission?}
    C -->|Denied| D["[ERROR] Permission Denied"]
    C -->|Granted| E[Send initializeConnection]
    E --> F{Session Created?}
    F -->|No| D
    F -->|Yes| G["[DATA] Store Session + Init History"]
    G --> H["[STATE] CONVERSATION_ONGOING<br/>Session=Stored, History=Building"]
    H --> I["[LOOP] Conversation:<br/>Audio ↔ Server ↔ History"]
    I --> H

    D --> A
```

**Success Criteria**: User sees transcription, hears assistant responses, session stored
**Error Paths**: Mic denied → SERVER_CONNECTED; Init failed → SERVER_CONNECTED; Connection lost → SERVER_NOT_CONNECTED

---

### 2. Pausing and Resuming Conversation

**Initial State**: CONVERSATION_ONGOING
**Final State**: CONVERSATION_PAUSED (on pause) or CONVERSATION_ONGOING (on resume)

**Data State Changes**:
```
Pause:  Session=Stored (unchanged), History=Preserved
Resume: Session=Stored (unchanged), History=Continues building
```

#### Workflow

```mermaid
flowchart TD
    A["[STATE] CONVERSATION_ONGOING<br/>Session=Stored, History=Building"] -->|User Clicks Pause| B["[STATE] CONVERSATION_PAUSED<br/>Session=Stored, History=Preserved"]
    B -->|User Clicks Resume| A

    A -->|Connection Lost| C["[STATE] RECOVERING"]
    B -->|Connection Lost| C
```

**Success Criteria**: Audio stops/starts without disconnecting, session and history preserved
**Error Paths**: Connection lost → RECOVERING

---

### 3. Stopping Conversation

**Initial State**: CONVERSATION_ONGOING or CONVERSATION_PAUSED
**Final State**: SERVER_CONNECTED

**Data State Changes**:
```
Before: Session=Stored, History=Populated
After:  Session=None (cleared), History=Empty (cleared)
```

#### Workflow

```mermaid
flowchart TD
    A["[STATE] CONVERSATION_ONGOING/PAUSED<br/>Session=Stored, History=Populated"] -->|User Clicks Stop| B[Send stopAudio]
    B --> C["[DATA] Clear Session + History"]
    C --> D["[STATE] SERVER_CONNECTED<br/>Session=None, History=Empty"]

    A -->|Connection Lost| E["[DATA] Clear Session + History Locally"]
    E --> F["[STATE] SERVER_NOT_CONNECTED<br/>Session=None, History=Empty"]
```

**Success Criteria**: Session closed, history cleared, UI reset
**Error Paths**: Connection lost → Cleanup locally, return to SERVER_NOT_CONNECTED

---

### 4. Semi-Automatic Session Recovery

**Initial State**: CONVERSATION_ONGOING or CONVERSATION_PAUSED
**Final State**: CONVERSATION_ONGOING (success) or SERVER_CONNECTED (failure)

**Data State Changes**:
```
Before: Session=Stored (localStorage), History=Partial (in memory)
Success: Session=Active (validated), History=Complete (restored from server)
Failure: Session=None (cleared), History=Empty (lost)
```

#### Workflow

```mermaid
flowchart TD
    A["[STATE] Active Conversation<br/>Session=Stored, History=Partial"] -->|Connection Lost/Error| B["[CRITICAL] Save History to Store"]
    B --> C["[CRITICAL] Remove Session Completely"]
    C --> D["[STATE] RECOVERING"]
    D --> E["[DATA] Load Session from localStorage"]
    E --> F{Session Exists?}
    F -->|No| G["[ERROR] No Session"]
    F -->|Yes| H[Attempt Reconnect]
    H --> I{Connected?}
    I -->|No| J{Retries < 3?}
    J -->|Yes| K[Wait 2s & Retry]
    K --> H
    J -->|No| G
    I -->|Yes| L[Send Session ID]
    L --> M{History in Store?}
    M -->|No| G
    M -->|Yes| N["[DATA] Restore History from Store"]
    N --> O["[STATE] CONVERSATION_ONGOING<br/>Session=Active, History=Complete"]

    G --> P["[DATA] Clear Session + History"]
    P --> Q["[STATE] SERVER_CONNECTED<br/>Session=None, History=Empty"]
```

**Critical Step - History Preservation:**
Before entering RECOVERING state, the server performs two critical operations:
1. **Saves conversation history** to ConversationHistoryStore via `saveHistoryToPersistentStore()`
2. **Removes the session completely** via `removeSession()` to ensure clean state

This ensures:
- History survives in ConversationHistoryStore (3-hour TTL, in-memory)
- No race condition with cleanup timer (60s interval)
- No stale agent in session causing issues
- Clean session creation on recovery
- History available for debugging
- Recovery can restore full conversation context from ConversationHistoryStore

**Proactive Stream Restart:**
AWS Nova Sonic may proactively restart streams for optimal performance after extended conversations. This is handled transparently:
- No error message shown to user
- Session and history preserved automatically
- Does not count toward reconnection limits (3 attempts)
- Seamless continuation of conversation
- Triggered by server-side duration monitoring

**Success Criteria**: Session restored, full history retrieved, conversation continues
**Error Paths**: Max retries (3) / Invalid session / Server rejects → Clear session + history, return to SERVER_CONNECTED

---

### 5. Changing Configuration

**Initial State**: SERVER_CONNECTED
**Final State**: SERVER_CONNECTED

**Data State Changes**:
```
No session/history changes: Config stored for next session
```

#### Workflow

```mermaid
flowchart TD
    A["[STATE] SERVER_CONNECTED<br/>Session=None, History=Empty"] -->|User Selects Config| B["[DATA] Store Config for Next Session"]
    B --> A

    C["[DISABLED] Other States"] -->|Config Selector Disabled| C
```

**Success Criteria**: Config sent to server on next initialization
**Error Paths**: None (UI prevents invalid operations)

---

## Data Lifecycle

```mermaid
flowchart LR
    A["[START]<br/>Session=None<br/>History=Empty"] --> B[Start]
    B --> C["[ACTIVE]<br/>Session=Stored<br/>History=Building"]
    C --> D{Action}
    D -->|Pause| E["[PAUSED]<br/>Session=Stored<br/>History=Preserved"]
    E --> D
    D -->|Stop| A
    D -->|Connection Lost| F["💾 Save History to Store"]
    F --> G["🗑️ Remove Session"]
    G --> H["[RECOVERING]<br/>Session=None (localStorage only)<br/>History=Saved in Store"]
    H --> I{Reconnect?}
    I -->|Success| J["[RESTORED]<br/>Session=New (socket.id)<br/>History=Complete"]
    J --> D
    I -->|Failure| A
```

**Note:** The 💾 step represents `saveHistoryToPersistentStore()` and 🗑️ represents `removeSession()` - critical operations that ensure conversation history is preserved in ConversationHistoryStore while removing the stale session before attempting recovery. This prevents race conditions with the cleanup timer.

---

## Diagram Legend

- **[STATE]** - Application state
- **[DATA]** - Data operation (session/history)
- **[ERROR]** - Error condition
- **[LOOP]** - Repeating operation
- **[DISABLED]** - Disabled/unavailable state
- **[START]** - Initial state (SERVER_CONNECTED)
- **[ACTIVE]** - Active conversation (CONVERSATION_ONGOING)
- **[PAUSED]** - Paused state (CONVERSATION_PAUSED)
- **[RECOVERING]** - Reconnection in progress
- **[RESTORED]** - Successfully restored

---

## Technical Requirements

### Connection Requirements
- WebSocket (Socket.IO) with auto-reconnect (max 3 attempts during active session)
- HTTPS for production, HTTP allowed for development (Android)
- Polling + WebSocket transports

### Audio Requirements
- Microphone: getUserMedia API, 16kHz capture, Base64 encoding
- Playback: 24kHz, supports barge-in

### Session Requirements
- Server-generated session IDs (unique string)
- localStorage persistence (key: `sonicSessionId`)
- Recovery within session timeout (server-side: 5 minutes inactivity)
- Session cleanup on stop or invalid session
- Note: History retention (7 days) is separate from session timeout

### Chat History Requirements
- Server-side storage (in-memory Map, no disk persistence)
- Synchronized with session lifecycle
- Periodic sync to backup Map every 5 seconds during active conversations
- Restored on successful reconnection (if server hasn't restarted)
- Cleared after 3-hour TTL or on server restart
- Contains: user messages, assistant responses, timestamps
- **⚠️ Limitation**: Lost on server restart (not persisted to disk)

### UI Requirements
- Responsive layout
- Real-time status indicators
- Connection icon (green ✓ / red ✗)
- Speaking indicator during assistant responses
- Session ID display (when active)

---

## Error Management

This section analyzes possible errors in each application state and the actions performed by the application.

### SERVER_NOT_CONNECTED State

| Error | Trigger | Data Impact | Application Action | Final State |
|-------|---------|-------------|-------------------|-------------|
| **Auto-connect failure** | Network unavailable | Session=None, History=Empty | Log error, show "Not connected" status, retry connection after delay | SERVER_NOT_CONNECTED |
| **WebSocket initialization error** | Invalid server URL | Session=None, History=Empty | Log error, show error message, disable Start button | SERVER_NOT_CONNECTED |
| **Network timeout** | Server unreachable | Session=None, History=Empty | Log timeout, retry connection with exponential backoff | SERVER_NOT_CONNECTED |

**Recovery Strategy**: Automatic retry with exponential backoff (1s, 2s, 4s, 8s, 16s max)

---

### SERVER_CONNECTED State

| Error | Trigger | Data Impact | Application Action | Final State |
|-------|---------|-------------|-------------------|-------------|
| **Connection lost** | Network interruption | Session=None, History=Empty | Log disconnect, show "Not connected" status, attempt reconnection | SERVER_NOT_CONNECTED |
| **Server shutdown** | Server stops responding | Session=None, History=Empty | Log error, show error message, transition to SERVER_NOT_CONNECTED | SERVER_NOT_CONNECTED |
| **Invalid configuration** | User selects corrupted config | Session=None, History=Empty | Log error, show error message, reset to default config | SERVER_CONNECTED |
| **Microphone permission denied** | User denies permission during start | Session=None, History=Empty | Log error, show "Microphone access required" message, enable Start button for retry | SERVER_CONNECTED |
| **Microphone not available** | No audio input device | Session=None, History=Empty | Log error, show "No microphone detected" message | SERVER_CONNECTED |
| **Session creation failed** | Server error during init | Session=None, History=Empty | Log error, show "Failed to initialize session" message, enable Start button | SERVER_CONNECTED |
| **Audio initialization timeout** | AudioManager fails to start | Session=None, History=Empty | Log timeout, show "Audio initialization failed" message | SERVER_CONNECTED |
| **Invalid session response** | Server returns malformed data | Session=None, History=Empty | Log error, show "Server error" message | SERVER_CONNECTED |

**Recovery Strategy**: Automatic reconnection for network issues, manual intervention for configuration/audio errors. No automatic retry for microphone permission to avoid prompt loops.

---

### CONVERSATION_ONGOING State

| Error | Trigger | Data Impact | Application Action | Final State |
|-------|---------|-------------|-------------------|-------------|
| **Connection lost** | Network interruption | Session=Stored, History=Partial | Stop recording, save session ID, attempt semi-automatic reconnection (3 attempts, 2s delay) | RECOVERING |
| **Microphone disconnected** | Audio device removed | Session=Stored, History=Partial | Log error, show "Microphone disconnected" message, attempt reconnection | RECOVERING |
| **Audio capture error** | AudioManager failure | Session=Cleared, History=Lost | Log error, stop recording, clear session, show error message | SERVER_CONNECTED |
| **Tool loop detected** | Tool called 10+ times with same input within 3s | Session=Cleared, History=Lost | Log error, stop session, show "Tool loop detected" message | SERVER_CONNECTED |
| **Server stops responding** | Server timeout | Session=Stored, History=Partial | Stop recording, attempt reconnection with session recovery | RECOVERING |
| **WebSocket error** | Socket.IO error event | Session=Stored, History=Partial | Log error, attempt reconnection | RECOVERING |
| **Audio encoding error** | Base64 encoding fails | Session=Stored, History=Preserved | Log error, skip corrupted chunk, continue recording | CONVERSATION_ONGOING |
| **Server rejects audio** | Invalid audio format | Session=Stored, History=Preserved | Log error, show warning, continue recording | CONVERSATION_ONGOING |
| **History append failure** | Memory/storage issue | Session=Stored, History=Incomplete | Log error, continue recording (history may have gaps) | CONVERSATION_ONGOING |

**Recovery Strategy**:
- Network errors → Semi-automatic reconnection (3 attempts with 2s delay, user sees progress)
- Audio errors → Stop and clear session (require manual restart)
- Tool loop errors → Stop and clear session (require manual restart)
- Non-critical errors → Log and continue

---

### CONVERSATION_PAUSED State

| Error | Trigger | Data Impact | Application Action | Final State |
|-------|---------|-------------|-------------------|-------------|
| **Connection lost** | Network interruption | Session=Stored, History=Preserved | Log disconnect, attempt semi-automatic reconnection (3 attempts, 2s delay) | RECOVERING |
| **Session timeout** | Idle > 5 minutes | Session=Expired, History=Lost | Log timeout, clear session, show "Session expired" message | SERVER_CONNECTED |
| **Server closes session** | Server-side cleanup | Session=Invalid, History=Lost | Log closure, clear session, show "Session closed by server" message | SERVER_CONNECTED |
| **WebSocket error** | Socket.IO error event | Session=Stored, History=Preserved | Log error, attempt reconnection | RECOVERING |

**Recovery Strategy**:
- Network errors → Semi-automatic reconnection (3 attempts with 2s delay)
- Session expiration → Clear and return to SERVER_CONNECTED (manual restart required)

---

### RECOVERING State

| Error | Trigger | Data Impact | Application Action | Final State |
|-------|---------|-------------|-------------------|-------------|
| **Max reconnection attempts** | 3 failed attempts | Session=Cleared, History=Lost | Log failure, clear session, show "Unable to reconnect" message | SERVER_CONNECTED |
| **Session not found** | Server doesn't have session | Session=Cleared, History=Lost | Log error, clear session, show "Session expired" message | SERVER_CONNECTED |
| **Invalid session ID** | Corrupted localStorage | Session=Cleared, History=Lost | Log error, clear session, show "Invalid session" message | SERVER_CONNECTED |
| **Session expired** | Session > 5 minutes old | Session=Cleared, History=Lost | Log expiration, clear session, show "Session expired" message | SERVER_CONNECTED |
| **History restoration failed** | Server error retrieving history | Session=Cleared, History=Lost | Log error, clear session, show "Unable to restore conversation" message | SERVER_CONNECTED |
| **Network still unavailable** | Persistent network issue | Session=Stored, History=Partial | Continue retry attempts with backoff | RECOVERING |
| **Server rejects session** | Session validation fails | Session=Cleared, History=Lost | Log rejection, clear session, show "Session invalid" message | SERVER_CONNECTED |

**Recovery Strategy**:
- Continue retries up to 3 attempts with exponential backoff
- On failure, clear all data and return to SERVER_CONNECTED state
- Preserve session ID during retries for potential recovery

---

## Error Handling Summary

### Error Categories

```mermaid
flowchart TD
    A[Error Occurs] --> B{Error Type}
    B -->|Network| C{Session Active?}
    C -->|Yes| D[RECOVERING State]
    C -->|No| E[SERVER_NOT_CONNECTED State]

    B -->|Audio| F[Stop Recording]
    F --> G[Clear Session]
    G --> H[SERVER_CONNECTED State]

    B -->|Session| I{Recoverable?}
    I -->|Yes| D
    I -->|No| G

    B -->|Server| J{Critical?}
    J -->|Yes| G
    J -->|No| K[Log & Continue]

    D --> L{Reconnect Success?}
    L -->|Yes| M[CONVERSATION_ONGOING State]
    L -->|No| G
```

### Data Preservation Rules

| Error Category | Session Preserved | History Preserved | Recovery Possible |
|----------------|-------------------|-------------------|-------------------|
| **Network (with active session)** | ✓ Yes (localStorage) | ✓ Yes (server) | ✓ Yes (semi-automatic, 3 attempts) |
| **Network (no session)** | ✗ No | ✗ No | ✓ Yes (reconnect) |
| **Audio** | ✗ No | ✗ No | ✓ Yes (manual restart) |
| **Session expired** | ✗ No | ✗ No | ✓ Yes (new session) |
| **Session invalid** | ✗ No | ✗ No | ✓ Yes (new session) |
| **Server critical** | ✗ No | ✗ No | ✓ Yes (after server recovery) |
| **Server non-critical** | ✓ Yes | ✓ Yes | ✓ Yes (semi-automatic, 3 attempts) |

### Semi-Automatic vs Manual Recovery

**Semi-Automatic Recovery** (visible to user, limited attempts):
- Network interruptions during active session (3 attempts with 2-second delays)
- Temporary server unavailability (retryable errors only)
- Non-critical server errors
- WebSocket reconnection
- User sees "Reconnecting... (X/3)" progress indicator
- After 3 failed attempts, requires manual restart

**Manual Recovery** (user must restart):
- Microphone permission denied
- Audio device errors
- Session expiration (> 5 minutes inactivity)
- Max reconnection attempts exceeded
- Invalid session ID

---

## Debugging Guide

### Checking Session State

**localStorage inspection**:
```javascript
localStorage.getItem('sonicSessionId')
// Returns: session ID string or null
```

**Expected values by state**:
- SERVER_NOT_CONNECTED/SERVER_CONNECTED: `null`
- CONVERSATION_ONGOING/CONVERSATION_PAUSED: `"<session-id>"`
- RECOVERING: `"<session-id>"` (attempting restore)

### Checking History State

**Server-side** (via logs):
- History stored in SessionManager
- Check logs for "History saved" / "History restored"
- Verify history length matches conversation

**Client-side** (via UI):
- Transcript panel shows all messages
- Check logs for "Append to history" entries
- Verify no duplicate or missing messages

### Common Issues

**Session not restoring**:
1. Check localStorage has session ID
2. Verify session not expired (< 5 minutes inactivity)
3. Check server logs for session validation
4. Confirm network allows reconnection

**History lost after reconnect**:
1. Check server has history for session ID
2. Verify history restoration in logs
3. Confirm no session timeout occurred
4. Check for server-side history storage errors

---

## Platform Support

- **Web Browser**: Chrome, Firefox, Safari (requires HTTPS for getUserMedia)
- **Android**: Native app via Capacitor (supports HTTP in development with cleartext traffic enabled)
- **iOS**: Native app via Capacitor (requires HTTPS)

---

## Configuration Options

Available conversation configurations:
- **default**: Standard conversation mode
- **development**: Development/testing mode with verbose logging
- **production**: Production-optimized mode
- **italiana**: Italian language mode

Configuration is sent to server during session initialization and cannot be changed during an active conversation.
