# AWS Sonic Voice Chat - Classes Architecture

## Overview

This document describes all classes in the AWS Sonic Voice Chat application, their responsibilities, and how they interact to provide a resilient voice AI agent with conversation recovery.

---

## Server-Side Classes

### 1. **SonicAgent** (`packages/server/src/SonicAgent.ts`)

**Goal:** Self-contained AI agent for AWS Nova Sonic bidirectional streaming

**Responsibilities:**
- Manages AWS Bedrock bidirectional streaming connection
- Handles audio/text input and output
- Processes tool use requests from AI
- Implements watchdog timer for stuck stream detection
- Manages conversation context and history restoration

**Key Features:**
- Event-based architecture with handlers (onTextDelta, onAudioDelta, onToolUse, onError, onStreamExpiring)
- Audio buffer queue (max 200 chunks) for smooth streaming
- Tool loop detection (max 10 calls with same input within 3 seconds)
- Automatic recovery from stream timeouts
- Proactive stream restart (3 minutes) to prevent AWS duration limit
- Session lifecycle: start() → streaming → stop() (normal) or forceCleanup() (disconnect)

**State Management:**
- `isActive`: Agent running state
- `isGenerating`: AWS actively generating content
- `isStopping`: User-initiated stop (not error)
- `isRecovering`: In recovery mode
- `lastActivityTime`: For watchdog timeout detection (only updated for text/audio content)
- `streamStartTime`: For proactive restart timing
- `isAudioContentStartSent`: Track if audio content block started (AWS protocol)
- `isPromptStartSent`: Track if prompt started (AWS protocol)
- `isCleanupInProgress`: Prevent duplicate cleanup (race condition protection)
- `pendingToolUse`: Store tool info until contentEnd (AWS protocol)
- `isWaitingForAudioAfterText`: Track if text received but waiting for audio (stuck detection)
- `sessionToolCallCount`: Count tool calls for adaptive restart timing

**Timers:**
- `watchdogTimer`: Detects stuck streams (45s idle, 25s generating, 30s tool execution, 10s text-without-audio)
- `streamDurationTimer`: Proactive restart at 3 minutes (2.5 min for tool-heavy sessions)

**AWS Bedrock Protocol Events:**
- `sessionStart`: Initialize conversation with AI config
- `promptStart`: Configure tools and output formats
- `contentStart/End`: Begin/end content blocks (text/audio/tool)
- `textInput/audioInput`: Send user input
- `toolResult`: Return tool execution result
- `promptEnd/sessionEnd`: Terminate session

---

### 2. **SessionManager** (`packages/server/src/SessionManager.ts`)

**Goal:** Global session lifecycle management and resource cleanup

**Responsibilities:**
- Store and track all active sessions (Map<sessionId, Session>)
- Maintain socket-to-session mapping for recovery scenarios
- Activity tracking for timeout management (5min default)
- Automatic cleanup of inactive/disconnected sessions
- Conversation history management (in-memory + persistent store)
- Session validation and consistency checks

**Session Structure:**
```typescript
interface Session {
  agent: SonicAgent;           // AI agent instance
  socketId: string;            // Session identifier (may differ from socket.id after recovery)
  socket: Socket;              // Socket.IO connection
  lastActivity: number;        // Timestamp for timeout
  createdAt: number;           // Session creation time
  conversationHistory: Array<{ // For context restoration
    role: 'user' | 'assistant';
    text: string;
  }>;
}
```

**Key Data Structures:**
- `sessions: Map<sessionId, Session>` - Primary session storage
- `socketToSession: Map<socket.id, sessionId>` - Reverse lookup for recovery

**Background Tasks:**
- Cleanup timer: Runs every 60s to remove inactive sessions (5min timeout)
- History sync timer: Copies history to ConversationHistoryStore every 5s (in-memory backup)

**Key Methods:**
- `createSession()`: Create new session with agent
- `getAgent()`: Get agent for audio streaming
- `getSessionIdBySocketId()`: Reverse lookup for socket.id → sessionId
- `updateSocketMapping()`: Update mapping when socket changes (recovery)
- `addToHistory()`: Track conversation messages
- `saveHistoryToPersistentStore()`: Persist for recovery
- `removeHistoryFromStore()`: Clear stale history (unclosed prompts error)
- `removeSession()`: Cleanup with history preservation

**Session ID vs Socket ID:**
- Session ID: Persistent identifier for conversation (survives reconnection)
- Socket ID: Changes on every Socket.IO reconnection
- Mapping maintained to handle audio/stop/disconnect after recovery

---

### 3. **SocketHandler** (`packages/server/src/SocketHandler.ts`)

**Goal:** Protocol translation between Socket.IO and SonicAgent

**Responsibilities:**
- Handle Socket.IO events (initializeConnection, audioInput, stopAudio)
- Bridge client requests to SonicAgent
- Setup agent event handlers for responses
- Track ended sessions to prevent audio spam
- Emit recovery events to client
- Manage session ID persistence across reconnections

**Event Flow:**
```
Client Event → SocketHandler → SessionManager/SonicAgent
SonicAgent Response → SocketHandler → Client Event
```

**Key Handlers:**
- `initializeConnection`: Create session with optional config name and session ID (for recovery)
- `audioInput`: Forward audio to agent using session ID lookup (handles recovery)
- `stopAudio`: Clean stop with history preservation
- `disconnect`: Cleanup on client disconnect

**Agent Event Mapping:**
- `onTextDelta` → emit 'textOutput'
- `onAudioDelta` → emit 'audioOutput'
- `onContentStart/End` → emit 'contentStart/End' + track history
- `onError` → save history, remove session, emit 'sessionEnded' with sessionId for recovery

**Text Filtering:**
- Tracks generation stage (SPECULATIVE vs FINAL) from AWS additionalModelFields
- Only saves FINAL text to history (prevents duplicates)
- SPECULATIVE text shown to user but not persisted
- USER messages always saved (no stage filtering)

**Recovery Support:**
- Accepts session ID from client on reconnection
- Uses session ID (not socket.id) for all operations
- Sends session ID in sessionEnded event for client storage

---

### 4. **VoiceChatServer** (`packages/server/src/VoiceChatServer.ts`)

**Goal:** Main server orchestrator

**Responsibilities:**
- Coordinate all server modules
- Initialize SessionManager, SocketHandler, WebServer
- Setup Socket.IO connection handling
- Provide unified server start interface

**Architecture:**
```
VoiceChatServer
├── SessionManager (session lifecycle)
├── SocketHandler (protocol translation)
├── WebServer (HTTP + Socket.IO)
└── SonicConfig (configuration)
```

---

### 5. **WebServer** (`packages/server/src/WebServer.ts`)

**Goal:** Express server setup and HTTP endpoints

**Responsibilities:**
- Serve static files (optional)
- Health check endpoint with session stats
- Debug endpoint for session monitoring
- Graceful shutdown handling
- Socket.IO server initialization

**Endpoints:**
- `GET /health`: Server status + session statistics
- `GET /debug/sessions`: Detailed session information

---

### 6. **SonicConfig** (`packages/server/src/SonicConfig.ts`)

**Goal:** Configuration management for AWS Bedrock

**Responsibilities:**
- Load config.json and system-prompt.md
- Provide AWS credentials and region
- Configure audio input/output (sample rate, voice ID)
- Setup model parameters (temperature, maxTokens)
- Initialize tools (date/time, weather)
- Support conversation history injection

**Configuration Structure:**
```json
{
  "aws": { "profile": "default", "region": "us-east-1" },
  "model": { "modelId": "...", "inferenceConfig": {...} },
  "audio": {
    "input": { "sampleRate": 16000 },
    "output": { "sampleRate": 24000, "voiceId": "..." }
  },
  "timeouts": { "request": 300000, "session": 300000 },
  "http2": { "maxConcurrentStreams": 100 },
  "queue": { "maxSize": 200, "chunksPerBatch": 5 }
}
```

---

### 7. **ConversationHistoryStore** (`packages/server/src/ConversationHistoryStore.ts`)

**Goal:** In-memory conversation history backup for recovery

**Responsibilities:**
- Store conversation messages in RAM (Map)
- Load history for session recovery
- Automatic cleanup of expired histories (3 hours)
- Extend TTL on access

**Storage Format:**
```typescript
interface ConversationMessage {
  role: 'USER' | 'ASSISTANT';
  content: string;
  timestamp: number;
}
```

**Storage Location:** In-memory Map (RAM only, lost on server restart)

---

## Client-Side Classes

### 8. **SocketManager** (`packages/client/src/SocketManager.ts`)

**Goal:** Socket.IO communication with server

**Responsibilities:**
- Manage Socket.IO connection lifecycle
- Send audio input to server
- Receive text/audio output from server
- Handle session events (start, end, error)
- Emit events to UI via handlers

**Event Handlers:**
```typescript
interface SocketManagerHandlers {
  onConnect?: () => void;
  onDisconnect?: () => void;
  onContentStart?: (data: any) => void;
  onContentEnd?: (data: any) => void;
  onTextOutput?: (text: string) => void;
  onAudioOutput?: (base64Audio: string) => void;
  onError?: (message: string) => void;
  onSessionEnded?: (data: any) => void;
}
```

**Key Methods:**
- `initializeConnection()`: Start session with optional config
- `sendAudioInput()`: Stream audio to server
- `stopAudio()`: End session

---

### 9. **AudioManager** (`packages/client/src/AudioManager.ts`)

**Goal:** Unified audio capture and playback

**Responsibilities:**
- Coordinate AudioCapture and AudioPlayer
- Convert audio formats (PCM16 ↔ base64)
- Manage recording state
- Handle audio errors

**Workflow:**
```
Microphone → AudioCapture → PCM16 → base64 → Server
Server → base64 → PCM16 → AudioPlayer → Speaker
Interruption: AWS Nova Sonic (server-side) → AudioPlayer.bargeIn() → Clear buffer
```

---

### 10. **AudioCapture** (`packages/client/src/AudioCapture.ts`)

**Goal:** Capture audio from microphone

**Responsibilities:**
- Request microphone access via getUserMedia
- Real-time PCM16 conversion using AudioWorklet
- Configurable sample rate (16kHz for AWS Sonic)
- Firefox compatibility with automatic resampling
- Echo cancellation, noise suppression, auto gain

**Technical Details:**
- Uses AudioWorklet for low-latency processing
- Converts Float32 samples to Int16 (PCM16)
- **Barge-in Detection**: Handled server-side by AWS Nova Sonic (echo-aware)
- Handles browser-specific sample rate differences
- Sampling ratio calculation for resampling

---

### 11. **AudioPlayer** (`packages/client/src/AudioPlayer.ts`)

**Goal:** Play audio from server

**Responsibilities:**
- Real-time audio playback using AudioWorklet
- Expandable buffer for smooth playback (prevents underflow)
- Configurable sample rate (24kHz for AWS Sonic output)
- Audio analysis support via AnalyserNode
- **Hardware Suspension**: Uses `AudioContext.suspend()` for guaranteed silence
- Barge-in support (interrupt AI speech)

**Buffer Management:**
- Initial buffer: 24000 samples (1 second at 24kHz)
- **Max Buffer:** 5 minutes (7.2M samples) - increased from 10s to support long AI responses
- Auto-expand when full
- Shift/compact to prevent memory growth
- Underflow detection and logging

---

### 12. **ConversationStateService** (`ionic-sonic-client/src/app/talk/services/conversation-state.service.ts`)

**Goal:** State machine for conversation lifecycle

**Responsibilities:**
- Manage 5 explicit states (not boolean flags)
- Validate state transitions
- Log state transitions for debugging
- Lifecycle callbacks (onEnter, onExit)
- Observable state for reactive UI

**Note:** History saving is handled by SocketHandler.onError, not by state machine callbacks.

**States:**
1. `SERVER_NOT_CONNECTED`: Socket.IO disconnected
2. `SERVER_CONNECTED`: Connected, no session
3. `CONVERSATION_ONGOING`: Active conversation
4. `CONVERSATION_PAUSED`: User paused
5. `RECOVERING`: Restoring after error

**State Transitions:**
```
SERVER_NOT_CONNECTED → SERVER_CONNECTED
SERVER_CONNECTED → CONVERSATION_ONGOING | RECOVERING
CONVERSATION_ONGOING → CONVERSATION_PAUSED | SERVER_CONNECTED | RECOVERING
CONVERSATION_PAUSED → CONVERSATION_ONGOING | SERVER_CONNECTED | RECOVERING
RECOVERING → CONVERSATION_ONGOING | SERVER_CONNECTED | SERVER_NOT_CONNECTED
```

---

### 13. **ReconnectionService** (`ionic-sonic-client/src/app/talk/services/reconnection.service.ts`)

**Goal:** Manage reconnection attempts with limits

**Responsibilities:**
- Track reconnection attempts (max 3)
- Implement delays between attempts (2 seconds)
- Prevent infinite reconnection loops
- Emit events for UI feedback
- Reset counter on successful connection

**Configuration:**
- Max attempts: 3
- Delay between attempts: 2000ms
- Exponential backoff: Not implemented (fixed delay)

---

### 14. **SessionStorage** (`packages/client/src/SessionStorage.ts`)

**Goal:** Client-side session persistence

**Responsibilities:**
- Store session ID in localStorage
- Persist conversation history
- Support session recovery after page reload
- Clear storage on explicit stop

---

## Tool Classes

### 15. **SonicTool** (Base Class - `packages/server/src/tools/index.ts`)

**Goal:** Abstract base for AI tools

**Responsibilities:**
- Define tool specification (name, description, input schema)
- Execute tool logic
- Optional cleanup on termination

**Built-in Tools:**
- **DateTimeTool**: Get current date/time
- **WeatherTool**: Get weather information (mock implementation)

**Tool Specification Format:**
```typescript
{
  name: "get_current_time",
  description: "Get the current date and time",
  inputSchema: {
    json: {
      type: "object",
      properties: {
        timezone: { type: "string" }
      }
    }
  }
}
```

---

## Class Interaction Diagram

```
┌─────────────────────────────────────────────────────────────┐
│                         CLIENT                               │
├─────────────────────────────────────────────────────────────┤
│                                                               │
│  ConversationStateService (State Machine)                    │
│         ↓                                                     │
│  SocketManager ←→ AudioManager                               │
│         ↓              ↓         ↓                            │
│    Socket.IO    AudioCapture  AudioPlayer                    │
│         ↓                                                     │
└─────────┼─────────────────────────────────────────────────────┘
          │ (WebSocket)
          ↓
┌─────────┼─────────────────────────────────────────────────────┐
│         ↓              SERVER                                 │
├─────────────────────────────────────────────────────────────┤
│                                                               │
│  VoiceChatServer                                             │
│         ↓                                                     │
│  WebServer (Socket.IO Server)                                │
│         ↓                                                     │
│  SocketHandler ←→ SessionManager ←→ ConversationHistoryStore│
│         ↓              ↓                                      │
│    SonicAgent    Session Storage                             │
│         ↓              ↓                                      │
│    AWS Bedrock   History Tracking                            │
│         ↓                                                     │
│    Tools (DateTime, Weather)                                 │
│                                                               │
└─────────────────────────────────────────────────────────────┘
```

---

## Key Design Patterns

### 1. **Event-Driven Architecture**
- SonicAgent uses event handlers for async responses
- SocketHandler bridges events between Socket.IO and SonicAgent
- Client uses callbacks for UI updates

### 2. **State Machine Pattern**
- ConversationStateService manages explicit states
- Validates transitions to prevent invalid states
- Logs state transitions (actual history saving in SocketHandler)

### 3. **Session Management Pattern**
- SessionManager as central registry
- Bidirectional tracking (socket ↔ session via socketToSession Map)
- Session ID decoupled from socket.id for recovery
- Background cleanup for resource management

### 4. **Recovery Pattern**
- Conversation history preserved on errors
- Client receives recovery metadata
- Automatic context restoration on restart

### 5. **Separation of Concerns**
- Protocol layer (SocketHandler) separate from business logic (SonicAgent)
- Audio processing separate from network communication
- State management separate from UI rendering

---

## Critical Requirements Implementation

### Recovery Pattern

**Problem:** AWS Bedrock can timeout, disconnect, or fail silently

**Solution:**
1. **Watchdog Timer** (SonicAgent): Detects stuck streams (45s idle, 25s generating, 30s tool execution, 10s text-without-audio)
2. **History Preservation** (SessionManager): Copies conversation to ConversationHistoryStore (in-memory backup)
3. **Session Removal** (SocketHandler): Removes session completely on error to ensure clean state
4. **Recovery Events** (SocketHandler): Emits sessionEnded with canRestore flag
5. **State Machine** (ConversationStateService): RECOVERING state for restoration
6. **In-Memory Storage** (ConversationHistoryStore): 3-hour TTL (lost on server restart)
7. **Unclosed Prompts Handling** (Error #6): Detects AWS "unclosed prompts" error, clears stale session state, forces fresh session ID
8. **Empty Content Block Detection**: 3 consecutive empty blocks trigger proactive restart
9. **Adaptive Restart Timer**: Tool-heavy sessions (3+ calls) use 2.5 min instead of 3 min

**Recovery Flow:**
```
Error Occurs → Save History to Store → Remove Session → Emit sessionEnded
Client Receives → Show Recovery UI → User Clicks Restart
Initialize with History → Create New Session → Restore Context → Continue Conversation

If "Unclosed Prompts" Error:
→ Server detects error pattern → Clears history from store
→ Returns requiresNewSession flag → Client clears session ID
→ Next attempt uses fresh session ID → AWS accepts new session
```

**⚠️ Limitation:** History lost on server restart (in-memory only)

---

## Performance Considerations

### Audio Buffering
- **Client**: AudioPlayer uses expandable buffer (prevents underflow)
- **Server**: SonicAgent queues max 200 audio chunks (prevents overflow)
- **Batch Processing**: 5 chunks per cycle for efficiency

### Session Cleanup
- **Automatic**: 60s timer removes inactive sessions (5min timeout)
- **Manual**: User stop or disconnect triggers immediate cleanup
- **Validation**: Health check endpoint monitors orphaned sessions

### Memory Management
- **Audio Buffers**: Auto-compact when full
- **History**: Periodic sync to backup Map (5s interval, in-memory)
- **Old Sessions**: 3-hour cleanup for conversation histories (in-memory)
- **⚠️ Note**: All history lost on server restart

---

## Error Handling Strategy

### Server-Side
1. **SonicAgent**: Catches AWS Bedrock errors, emits onError
2. **SocketHandler**: Saves history, emits sessionEnded to client
3. **SessionManager**: Ensures cleanup even if agent fails

### Client-Side
1. **SocketManager**: Receives error events, notifies UI
2. **ConversationStateService**: Transitions to RECOVERING state
3. **UI**: Shows recovery message with restart option

### Error Types
- **Retryable**: Timeout, network, AWS throttling → Auto-recovery
- **Non-Retryable**: Invalid config, auth failure → Manual fix required

---

## Configuration Management

### Multi-Environment Support
- **Directory Structure**: `config/<env-name>/config.json`
- **Runtime Selection**: Client specifies config name on init
- **Default Fallback**: Uses 'default' if not specified

### Configuration Hierarchy
1. **System Prompt**: Defines AI behavior
2. **Model Config**: AWS Bedrock model and inference params
3. **Audio Config**: Sample rates and voice selection
4. **Timeout Config**: Request and session timeouts
5. **Queue Config**: Buffer sizes and batch processing

---

## Testing Considerations

### Unit Tests
- **SonicAgent**: Mock AWS Bedrock responses
- **SessionManager**: Test cleanup and history tracking
- **AudioCapture/Player**: Mock Web Audio API

### Integration Tests
- **SocketHandler**: Test event flow with mock socket
- **Recovery Flow**: Simulate errors and verify restoration
- **State Machine**: Validate all transitions

### End-to-End Tests
- **Full Conversation**: Record → AI Response → Playback
- **Error Recovery**: Force timeout → Verify history → Restart
- **Multi-Session**: Multiple concurrent conversations

---

## Future Enhancements

### Potential Improvements
1. **Streaming Text-to-Speech**: Real-time audio generation
2. **Multi-Language Support**: Dynamic voice selection
3. **Custom Tools**: Plugin architecture for extensibility
4. **Analytics**: Conversation metrics and insights
5. **Offline Mode**: Local speech recognition fallback

### Scalability Considerations
1. **Load Balancing**: Multiple server instances
2. **Redis Session Store**: Shared session state
3. **Message Queue**: Decouple audio processing
4. **CDN**: Static file delivery
5. **Database**: Persistent conversation storage
