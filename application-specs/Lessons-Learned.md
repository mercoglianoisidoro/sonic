# Lessons Learned - AWS Sonic Voice Chat Application

**Last Updated:** January 2026  
**Purpose:** Comprehensive collection of lessons learned, best practices, and critical insights from development and production issues

---

## Table of Contents

1. [AWS Bedrock Streaming](#1-aws-bedrock-streaming)
2. [Session & History Management](#2-session--history-management)
3. [Audio Subsystem](#3-audio-subsystem)
4. [Error Detection & Recovery](#4-error-detection--recovery)
5. [Tool Execution](#5-tool-execution)
6. [Protocol Compliance](#6-protocol-compliance)
7. [Development & Debugging](#7-development--debugging)

---

## 1. AWS Bedrock Streaming

### 1.1 Stream Duration Limits

**Lesson:** AWS Bedrock bidirectional streaming has undocumented duration limits (5-10 minutes).

**Key Insights:**
- AWS stops sending content without warning when limit reached
- No error sent - stream just goes silent mid-response
- Leaves prompts unclosed, causing recovery failures
- Duration varies by workload (tool-heavy = shorter, ~2.5-3.5 min)

**Solution:**
- Implement proactive restart at 3 minutes (before AWS limit)
- **Tool-heavy sessions**: Use shorter timeout (2.5 min) when 3+ tool calls detected
- Use conversation history to maintain context across restarts
- Make restart transparent to user (no error message)
- Monitor stream age and log at key points

**Implementation:**
```typescript
// Base restart timeout
export const AWS_STREAM_MAX_DURATION = 180000;  // 3 minutes

// Adaptive timeout for tool-heavy sessions
const effectiveTimeout = this.sessionToolCallCount >= 3 ? 150000 : AWS_STREAM_MAX_DURATION;

// Trigger seamless restart
const restartError = new Error('Proactive stream restart');
(restartError as any).errorType = 'StreamRestartRequired';
this.handlers.onError?.(restartError);
```

**Prevention:**
1. Always implement proactive stream restart for long conversations
2. Use adaptive timeouts based on workload
3. Monitor stream health (empty blocks, activity patterns)
4. Test with 10+ minute conversations
5. Log stream age for debugging and tuning

**References:** Error #13, Error #11

---

### 1.2 SPECULATIVE vs FINAL Text

**Lesson:** AWS Nova Sonic sends assistant text in two stages - SPECULATIVE (preview) and FINAL (actual response).

**Key Insights:**
- SPECULATIVE is sent first for low-latency UI updates
- FINAL contains the actual response
- Both trigger contentStart/contentEnd events
- Saving both creates duplicate history entries

**Solution:**
- Track generation stage from `additionalModelFields`
- Only save FINAL messages to conversation history
- Display both stages in UI for responsiveness
- Filter duplicates before persisting

**Implementation:**
```typescript
// Track stage
let currentStage: 'SPECULATIVE' | 'FINAL' | null = null;

onContentStart: (data) => {
  if (data.additionalModelFields) {
    const fields = JSON.parse(data.additionalModelFields);
    currentStage = fields.generationStage || 'FINAL';
  }
}

onContentEnd: (data) => {
  // Only save FINAL to history
  if (currentStage === 'FINAL' || currentStage === null) {
    this.sessionManager.addToHistory(sessionId, 'assistant', text);
  }
}
```

**Prevention:**
1. Understand AWS generation stages
2. Only persist FINAL messages
3. Test with long conversations to detect duplicates
4. Monitor history size growth

**References:** Error #12

---

### 1.3 Empty Content Blocks

**Lesson:** Empty contentStart/contentEnd pairs indicate stream degradation.

**Key Insights:**
- AWS sends empty blocks when stream is degrading
- Precursor to complete stream freeze
- Can detect issues before watchdog timeout
- Allows proactive restart before user notices

**Solution:**
- Count consecutive empty blocks
- Trigger restart after 3 empty blocks
- Prevents complete freeze
- Better user experience than timeout

**Implementation:**
```typescript
private emptyContentBlockCount = 0;
private readonly MAX_EMPTY_BLOCKS = 3;

if (contentEnd.type === 'TEXT' && !hadContent) {
  this.emptyContentBlockCount++;
  if (this.emptyContentBlockCount >= MAX_EMPTY_BLOCKS) {
    // Trigger proactive restart
    const degradationError = new Error('Stream degradation detected');
    (degradationError as any).errorType = 'StreamRestartRequired';
    this.cleanup();
    this.handlers.onError?.(degradationError);
  }
}
```

**Prevention:**
1. Monitor stream health indicators
2. Implement early warning detection
3. Restart before complete failure
4. Log degradation patterns

**References:** Error #13

---

## 2. Session & History Management

### 2.1 History Must Be Saved During Active Session

**Lesson:** Conversation history must be saved as messages complete, not just on errors.

**Key Insights:**
- AWS `contentEnd` event doesn't include `role` property
- Cannot rely on event data for role determination
- Must track role from `contentStart` event
- History lost if only saved on error

**Solution:**
- Track `currentRole` from `contentStart` (which has role)
- Use tracked role in `contentEnd` handler
- Save messages as they complete
- Periodic sync every 5 seconds as backup

**Implementation:**
```typescript
let currentRole: 'USER' | 'ASSISTANT' | null = null;

onContentStart: (data) => {
  currentRole = data.role as 'USER' | 'ASSISTANT';
}

onContentEnd: (data) => {
  // Use tracked role, not data.role (undefined)
  if (currentRole === 'USER' && currentUserMessage) {
    this.sessionManager.addToHistory(sessionId, 'user', currentUserMessage);
  }
}
```

**Prevention:**
1. Check AWS documentation for event properties
2. Don't assume all events have same structure
3. Use tracked state when event data incomplete
4. Add logging to verify event structure

**References:** Error #2

---

### 2.2 Activity Tracking Must Reflect All Activity

**Lesson:** Session activity timestamps must update on ALL forms of activity, not just explicit actions.

**Key Insights:**
- Message exchange is activity
- Adding to history is activity
- Inactivity timeout checks `lastActivity` timestamp
- Active sessions incorrectly marked inactive if timestamp not updated

**Solution:**
- Update `lastActivity` when messages added to history
- Update on audio chunks sent/received
- Update on tool execution
- Comprehensive activity tracking

**Implementation:**
```typescript
addToHistory(sessionId: string, role: 'user' | 'assistant', text: string): void {
  const session = this.sessions.get(sessionId);
  if (session && text.trim()) {
    session.conversationHistory.push({ role, text: text.trim() });
    session.lastActivity = Date.now(); // ✅ Update activity
  }
}
```

**Prevention:**
1. Update activity on ALL session operations
2. Consider message exchange as activity
3. Test long-running sessions (> timeout period)
4. Monitor cleanup timer behavior
5. Log activity updates for debugging

**References:** Error #9

---

### 2.3 Session ID vs Socket ID

**Lesson:** Session ID (persistent) and Socket ID (transient) are different concepts.

**Key Insights:**
- New sessions: `sessionId === socket.id`
- Recovery: `sessionId !== socket.id` (old session, new socket)
- Server must maintain bidirectional mapping
- Critical for recovery mechanism

**Solution:**
- Store both mappings: `sessions` (sessionId → Session) and `socketToSession` (socket.id → sessionId)
- Update mapping when socket changes during recovery
- Use sessionId for persistence, socket.id for communication

**Implementation:**
```typescript
private sessions = new Map<string, Session>();
private socketToSession = new Map<string, string>();

updateSocketMapping(sessionId: string, newSocketId: string): void {
  const session = this.sessions.get(sessionId);
  if (session) {
    this.socketToSession.delete(session.socket.id);
    this.socketToSession.set(newSocketId, sessionId);
  }
}
```

**Prevention:**
1. Understand persistent vs transient identifiers
2. Maintain bidirectional mappings
3. Update mappings during recovery
4. Test recovery scenarios

**References:** Session-And-History-Logic.md

---

## 3. Audio Subsystem

### 3.1 Hardware-Level Audio Control

**Lesson:** Software buffer clearing is insufficient - must control audio hardware directly.

**Key Insights:**
- Browser and OS maintain their own audio buffers
- Software buffer clear doesn't stop hardware playback
- Race conditions allow continued playback during teardown
- 1-2 second audio "runaway" after stop command

**Solution:**
- Use `AudioContext.suspend()` for immediate silence
- Hardware-level control (0ms latency)
- Guaranteed audio stop
- No race conditions

**Implementation:**
```typescript
async suspend(): Promise<void> {
  if (this.audioContext && this.audioContext.state === 'running') {
    await this.audioContext.suspend(); // Freezes audio hardware
  }
}
```

**Prevention:**
1. Control audio at hardware level, not just software
2. Use AudioContext state management
3. Test pause/stop with immediate verification
4. Verify no audio continues after command

**References:** Audio-Troubleshooting-Report.md

---

### 3.2 Client-Side Voice Activity Detection

**Lesson:** Server-side VAD introduces unacceptable latency for interruption detection.

**Key Insights:**
- Network RTT delays interruption detection
- Server-side VAD too slow for natural conversation
- Threshold must be calibrated for real-world environments
- Initial threshold (0.05 RMS) too conservative

**Solution:**
- Implement client-side VAD in AudioWorkletProcessor
- Lower threshold to 0.002 RMS for normal speech
- Add debouncing to prevent false triggers
- Immediate interruption detection

**Implementation:**
```typescript
// AudioWorkletProcessor
const rms = Math.sqrt(sum / samples.length);
if (rms > 0.002) {  // Calibrated threshold
  this.port.postMessage({ type: 'voiceStart' });
}
```

**Prevention:**
1. Use client-side VAD for low latency
2. Calibrate thresholds with real microphones
3. Test in various environments
4. Add debouncing for stability

**References:** Audio-Troubleshooting-Report.md

---

### 3.3 Audio Must Stop Before Reconnection

**Lesson:** Audio recording must stop immediately when session ends, before scheduling reconnection.

**Key Insights:**
- Reconnection scheduled with 2-second delay
- Audio continued recording during delay
- Sent audio chunks to deleted session
- Caused "No session found" spam (44+ errors)
- Led to "unclosed prompts" errors

**Solution:**
- Stop audio immediately in `onSessionEnded` handler
- Stop before scheduling reconnection timeout
- Prevent audio chunks to deleted session
- Clean recovery without spam

**Implementation:**
```typescript
if (data.canRestore && this.reconnectionService.canAttempt()) {
  // CRITICAL: Stop audio immediately
  this.audioManager.stop();
  this.audioManager.isRecording = false;
  this.conversationState.isRecording = false;
  
  // Then schedule reconnection
  this.reconnectionTimeout = setTimeout(() => {
    this.reconnectWithHistory();
  }, 2000);
}
```

**Prevention:**
1. Stop audio/recording BEFORE async operations
2. Ensure cleanup happens immediately
3. Test error scenarios with server logs
4. Verify no spam patterns

**References:** Error #3

---

## 4. Error Detection & Recovery

### 4.1 Adaptive Watchdog Timeouts

**Lesson:** Fixed timeouts don't account for different activity states.

**Key Insights:**
- Tool execution legitimately takes longer (30s)
- Content generation has moderate delays (25s)
- Idle state should detect issues quickly (45s)
- Single timeout either too aggressive or too conservative
- **Text without audio**: If text received but no audio follows within 10s, stream is stuck

**Solution:**
- Adaptive timeout based on current activity
- Tool execution: 30s (safe for slow tools)
- Waiting for AI after tool: 20s
- Generating: 25s
- Idle: 45s (reduced from 120s)
- **Text-without-audio detection**: 10s timeout after text received
- Check every 2s
- Log stream age when stuck detected

**Implementation:**
```typescript
const timeout = this.isToolExecuting ? 30000 :       // Tools need time
  this.isWaitingForToolResponse ? 20000 :            // Waiting for AI after tool
    this.isGenerating ? 25000 :                        // Generation moderate
      45000;                                            // Idle (reduced from 120s)

// Detect text received but no audio following (stuck mid-response)
if (this.isWaitingForAudioAfterText && this.textReceivedTime > 0) {
  const timeSinceText = Date.now() - this.textReceivedTime;
  if (timeSinceText > 10000) { // 10 seconds without audio after text
    console.error(`Text received ${timeSinceText}ms ago but no audio - stream stuck`);
    this.triggerStuckStreamRecovery('text_without_audio', streamAge);
  }
}
```

**Prevention:**
1. Use adaptive timeouts based on activity
2. Consider legitimate delays
3. Balance fast detection vs false positives
4. Check frequently for precision
5. Log timeout state and stream age for debugging
6. Track text-without-audio as early stuck indicator

**References:** Error #4

---

### 4.2 Activity Tracking Must Distinguish Content from Metadata

**Lesson:** Only actual content delivery (text/audio) should update activity timestamps, not metadata events.

**Key Insights:**
- AWS sends many event types (contentStart, contentEnd, metadata)
- Updating activity on metadata keeps watchdog alive
- Stream can be stuck but still sending metadata
- Defeats purpose of timeout detection
- Caused 65-second delay instead of 10 seconds

**Solution:**
- Only update `lastActivityTime` for text/audio chunks
- Don't update for metadata events
- Watchdog accurately detects stuck streams
- Fast timeout detection (10-15 seconds)

**Implementation:**
```typescript
if (event.chunk?.bytes) {
  const jsonResponse = JSON.parse(textResponse);
  
  if (jsonResponse.event?.textOutput) {
    this.lastActivityTime = Date.now();  // ✅ Only for text
  } else if (jsonResponse.event?.audioOutput) {
    this.lastActivityTime = Date.now();  // ✅ Only for audio
  }
  // Don't update for contentStart, contentEnd, etc.
}
```

**Prevention:**
1. Distinguish between content and metadata
2. Only track activity for actual content
3. Test with various AWS response patterns
4. Monitor timeout detection speed
5. Log state changes for debugging

**References:** Error #10

---

### 4.3 Stuck Streams Cannot Be Gracefully Closed

**Lesson:** Watchdog timeout means stream is broken - attempting graceful close causes race conditions.

**Key Insights:**
- Stuck stream cannot respond to close events
- Async close operation takes time
- AWS sends more events during close attempt
- Multiple paths call removeSession() concurrently
- Session removed before close completes
- Inconsistent state and "unclosed prompts" errors

**Solution:**
- Call `cleanup()` directly (synchronous)
- No graceful close for stuck streams
- Immediate cleanup
- Recovery creates fresh AWS session
- "Unclosed prompts" error is expected for stuck streams

**Implementation:**
```typescript
// Watchdog timeout
this.watchdogTimer = setInterval(() => {
  if (timeSinceActivity > timeout) {
    console.error('Stream stuck - forcing cleanup');
    this.cleanup();  // ✅ Synchronous, immediate
    this.handlers.onError?.(timeoutError);
  }
}, 2000);
```

**Prevention:**
1. Don't use async callbacks in setInterval
2. Stuck streams cannot be gracefully closed
3. Use synchronous cleanup for timeouts
4. Reserve graceful close for user-initiated stops
5. Test for race conditions

**References:** Error #5

---

### 4.4 Unclosed Prompts Require Fresh Session

**Lesson:** AWS Bedrock session state persists beyond client cleanup - reusing session ID after "unclosed prompts" error will fail.

**Key Insights:**
- Forceful stream close leaves AWS session in invalid state
- AWS retains session state with unclosed prompts
- Attempting to reuse same session ID fails
- All 3 recovery attempts fail with same error
- Must force fresh session ID

**Solution:**
- Detect "unclosed prompts" error pattern
- Clear history from ConversationHistoryStore
- Signal client to clear session ID
- Next attempt uses fresh session ID
- AWS accepts new session

**Implementation:**
```typescript
const isUnclosedPromptsError = error.message.includes('unclosed') ||
  error.message.includes('prompts were not closed');

if (isUnclosedPromptsError) {
  // Clear stale state
  await this.sessionManager.removeHistoryFromStore(sessionId);
  
  // Signal client
  socket.emit('sessionEnded', {
    requiresNewSession: true,  // Client clears session ID
    canRestore: false
  });
}
```

**Prevention:**
1. Detect specific error patterns
2. Clear stale state when AWS rejects session
3. Signal client to generate new session ID
4. Test recovery with various AWS errors
5. Log full error details

**References:** Error #6

---

### 4.5 Reconnection Attempt Limits

**Lesson:** Limit recovery attempts to prevent infinite loops.

**Key Insights:**
- Maximum 3 attempts with 2-second delays
- Prevents infinite retry loops
- Shows progress to user
- Gives up after 3 failures
- Requires manual restart

**Solution:**
- Track attempt count and timing
- Enforce maximum attempts
- Show progress indicator
- Reset on successful recovery
- Detect immediate failures (< 5 seconds)

**Implementation:**
```typescript
class ReconnectionService {
  private readonly MAX_ATTEMPTS = 3;
  private readonly MIN_DELAY = 2000;
  private readonly MIN_SESSION_DURATION = 5000;
  
  canAttempt(): boolean {
    return this.attempts < this.MAX_ATTEMPTS &&
           Date.now() - this.lastAttemptTime >= this.MIN_DELAY;
  }
}
```

**Prevention:**
1. Always limit retry attempts
2. Add delays between attempts
3. Show progress to user
4. Detect immediate failures
5. Reset on success

**References:** Session-And-History-Logic.md

---

## 5. Tool Execution

### 5.1 Tool Loop Detection with Time Windows

**Lesson:** Not all repeated tool calls are loops - must distinguish rapid loops from normal usage.

**Key Insights:**
- Stateful tools (flashcards, pagination) designed for repeated calls
- Same input, different results each time
- Session-wide counter causes false positives
- Normal usage: calls every 5-10 seconds
- Actual loops: multiple calls per second

**Solution:**
- Use 3-second sliding time window
- Only count calls within last 3 seconds
- Old calls automatically expire
- Rapid-fire calls (>1/second) trigger detection
- Spaced calls (normal usage) don't trigger

**Implementation:**
```typescript
private toolCallHistory: Map<string, Array<{ inputHash: string; timestamp: number }>>;
private readonly TOOL_LOOP_WINDOW_MS = 3000;

const now = Date.now();
const recentCalls = callHistory.filter(call => now - call.timestamp < 3000);
const sameInputCount = recentCalls.filter(call => call.inputHash === inputHash).length;

if (sameInputCount >= 10) {
  // Loop detected - 10+ calls within 3 seconds
}
```

**Prevention:**
1. Consider legitimate repeated calls
2. Use time windows for loop detection
3. Test with real usage patterns
4. Log timing information
5. Document expected call frequency

**References:** Error #7

---

## 6. Protocol Compliance

### 6.1 AWS Event Processing Order

**Lesson:** AWS Bedrock has strict protocol state machine - events must be processed in correct order.

**Key Insights:**
- Tool processing must wait for `contentEnd` with `type === 'TOOL'`
- Processing immediately on `toolUse` event causes race conditions
- Tool results sent out of order
- Stream corruption

**Solution:**
- Store tool when `toolUse` received
- Process after AWS closes tool content block
- Wait for `contentEnd` with `type === 'TOOL'`
- Synchronized with AWS state machine

**Implementation:**
```typescript
// Store tool
else if (jsonResponse.event?.toolUse) {
  this.pendingToolUse = jsonResponse.event.toolUse;
}

// Process after AWS closes block
else if (jsonResponse.event?.contentEnd && contentEnd.type === 'TOOL') {
  await this.handleToolUse(this.pendingToolUse);
  this.pendingToolUse = null;
}
```

**Prevention:**
1. Follow AWS example patterns
2. Wait for AWS to close content blocks
3. Don't process events immediately
4. Synchronize with AWS state machine
5. Test tool execution scenarios

**References:** Error #8, AWS-Interaction-Analysis.md

---

### 6.2 Content Block State Tracking

**Lesson:** Must track whether content blocks were opened before attempting to close them.

**Key Insights:**
- Sending `contentEnd` without `contentStart` causes "unclosed prompts"
- Must track flags for each content type
- Check flags before sending cleanup events
- Prevent duplicate cleanup attempts

**Solution:**
- Track `isAudioContentStartSent` and `isPromptStartSent` flags
- Set flags when events sent
- Check flags before cleanup
- Guard against concurrent cleanup

**Implementation:**
```typescript
private isAudioContentStartSent = false;
private isPromptStartSent = false;
private isCleanupInProgress = false;

async stop() {
  if (!this.isActive || this.isCleanupInProgress) return;
  this.isCleanupInProgress = true;
  
  try {
    if (this.isAudioContentStartSent) {
      this.addToQueue({ event: { contentEnd: {...} } });
    }
    if (this.isPromptStartSent) {
      this.addToQueue({ event: { promptEnd: {...} } });
    }
  } finally {
    this.isCleanupInProgress = false;
  }
}
```

**Prevention:**
1. Track state flags for all content blocks
2. Check flags before sending cleanup
3. Protect against duplicate cleanup
4. Match AWS example patterns
5. Test rapid stop/start cycles

**References:** Error #8, AWS-Interaction-Analysis.md

---

## 7. Development & Debugging

### 7.1 Build Cache Issues

**Lesson:** Angular/Ionic CLI cache can hold stale code despite successful builds.

**Key Insights:**
- `.angular` cache directory holds compiled code
- Browser cache also caches old versions
- Changes not reflected at runtime
- Logs show old error messages
- New methods appear unavailable

**Solution:**
- Clear `.angular` cache directory
- Run `npm run clean` on packages
- Hard refresh browser (Cmd+Shift+R)
- Add availability checks with debug logging
- Verify method existence before calling

**Implementation:**
```bash
# Clear caches
rm -rf ionic-sonic-client/.angular
npm run clean

# Rebuild
npm run build
```

**Prevention:**
1. Clear caches when changes not reflected
2. Add availability checks for new methods
3. Use debug logging to verify code version
4. Test in incognito mode
5. Document cache clearing steps

**References:** Audio-Troubleshooting-Report.md

---

### 7.2 Enhanced Error Logging

**Lesson:** Full error details are critical for diagnosing AWS errors.

**Key Insights:**
- AWS errors often cryptic without context
- Need error message, type, stack trace
- Need agent state (active, generating, tool executing)
- Need session context (ID, history length)
- Specific error patterns need detection

**Solution:**
- Log full error details in catch blocks
- Include agent state in error logs
- Detect specific patterns ("unclosed prompts")
- Log session context
- Add structured logging

**Implementation:**
```typescript
catch (error) {
  console.error(`[${sessionId}] Failed to initialize`, {
    error: error.message,
    errorType: (error as any).name,
    stack: error.stack,
    sessionId,
    hasHistory: !!existingHistory?.length,
    agentState: {
      active: this.isActive,
      generating: this.isGenerating,
      toolExecuting: this.isToolExecuting
    }
  });
}
```

**Prevention:**
1. Always log full error details
2. Include context (session, state, history)
3. Detect specific error patterns
4. Use structured logging
5. Test error scenarios

**References:** Error #6

---

### 7.3 Stream Age Monitoring

**Lesson:** Logging stream age at key points helps identify timing patterns and tune timeouts.

**Key Insights:**
- Stream age reveals duration patterns
- Helps identify when AWS limits hit
- Useful for tuning proactive restart timer
- Helps debug timeout issues
- Provides data for optimization

**Solution:**
- Track stream start time
- Log age at key points (tool execution, restart, timeout)
- Calculate age in seconds for readability
- Use for debugging and tuning

**Implementation:**
```typescript
private streamStartTime = 0;

private logStreamAge(context: string): void {
  const age = Math.floor((Date.now() - this.streamStartTime) / 1000);
  console.log(`[Stream Age] ${age}s - ${context}`);
}

// Called at:
// - Tool execution start
// - Proactive restart trigger
// - Watchdog timeout
// - Stream degradation detection
```

**Prevention:**
1. Log stream age at key points
2. Use for debugging timing issues
3. Analyze patterns to tune timeouts
4. Monitor in production
5. Document observed patterns

**References:** Error #13

---

## Summary of Critical Lessons

### AWS Bedrock
1. **Duration Limits**: Restart at 3 minutes, before AWS limit
2. **SPECULATIVE/FINAL**: Only save FINAL messages to history
3. **Empty Blocks**: Early warning of stream degradation
4. **Protocol Order**: Wait for contentEnd before processing tools
5. **State Tracking**: Track flags for all content blocks

### Session Management
1. **History Saving**: Save as messages complete, not just on error
2. **Activity Tracking**: Update on ALL activity, including messages
3. **Session vs Socket**: Maintain bidirectional mapping for recovery
4. **Unclosed Prompts**: Require fresh session ID after error

### Audio
1. **Hardware Control**: Use AudioContext.suspend() for immediate silence
2. **Client-Side VAD**: Low latency, calibrated threshold (0.002 RMS)
3. **Stop Before Reconnect**: Stop audio immediately, before scheduling

### Error Detection
1. **Adaptive Timeouts**: Different timeouts for different activities
2. **Content vs Metadata**: Only track activity on actual content
3. **Stuck Streams**: Cannot be gracefully closed, use cleanup()
4. **Retry Limits**: Maximum 3 attempts with 2-second delays

### Tools
1. **Time Windows**: 3-second window for loop detection
2. **Stateful Tools**: Normal repeated calls are not loops

### Development
1. **Cache Clearing**: Clear .angular cache when changes not reflected
2. **Error Logging**: Full details with context
3. **Stream Age**: Monitor and log for tuning

---

## Quick Reference

**When implementing AWS Bedrock streaming:**
- ✅ Proactive restart at 3 minutes
- ✅ Track SPECULATIVE/FINAL stages
- ✅ Wait for contentEnd before processing tools
- ✅ Track content block flags
- ✅ Only update activity on content, not metadata

**When implementing session management:**
- ✅ Save history as messages complete
- ✅ Update activity on all operations
- ✅ Maintain session/socket bidirectional mapping
- ✅ Clear stale state on "unclosed prompts"

**When implementing audio:**
- ✅ Use AudioContext.suspend() for immediate stop
- ✅ Client-side VAD with calibrated threshold
- ✅ Stop audio before scheduling reconnection

**When implementing error detection:**
- ✅ Adaptive timeouts based on activity
- ✅ Only track activity on content delivery
- ✅ Synchronous cleanup for stuck streams
- ✅ Limit retry attempts (3 max)

**When implementing tools:**
- ✅ Time windows for loop detection (3 seconds)
- ✅ Consider stateful tools in design

**When debugging:**
- ✅ Clear caches if changes not reflected
- ✅ Log full error details with context
- ✅ Monitor stream age for tuning
