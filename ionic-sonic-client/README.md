# Ionic Sonic Client

Voice conversation application using AWS Sonic (AWS Nova Speech) with Ionic Framework.

## Features

- Real-time voice conversations with AI assistant
- Automatic session recovery on errors
- Conversation history persistence
- Multiple voice configurations
- Pause/resume functionality

## Architecture

### Conversation State Machine

The application uses a 5-state machine to manage conversation lifecycle:

```
SERVER_NOT_CONNECTED
       ↓
SERVER_CONNECTED ←──────────┐
       ↓                     │
CONVERSATION_ONGOING ←──┐   │
       ↓                 │   │
CONVERSATION_PAUSED ────┘   │
       ↓                     │
RECOVERING ─────────────────┘
```

#### States

1. **SERVER_NOT_CONNECTED**
   - Socket.IO not connected to server
   - User sees: "Not connected"
   - Actions: Attempting to connect

2. **SERVER_CONNECTED**
   - Socket.IO connected, no active session
   - User sees: "Connected"
   - Actions: Can click "Start" to begin conversation

3. **CONVERSATION_ONGOING**
   - Active conversation session
   - User sees: "Recording..."
   - Actions: Can pause or stop conversation
   - Recording audio and sending to server
   - Receiving and playing assistant responses

4. **CONVERSATION_PAUSED**
   - Session active but recording paused
   - User sees: "Paused"
   - Actions: Can resume or stop conversation
   - Not recording audio
   - Can still receive assistant responses

5. **RECOVERING**
   - Attempting to restore session after error
   - User sees: "Reconnecting... (attempt X/3)"
   - Actions: Automatic recovery in progress
   - Loading conversation history
   - Reconnecting to server

#### State Transitions

| From | To | Trigger |
|------|-----|---------|
| SERVER_NOT_CONNECTED | SERVER_CONNECTED | Socket connects |
| SERVER_CONNECTED | CONVERSATION_ONGOING | User clicks "Start" |
| SERVER_CONNECTED | RECOVERING | Restore previous session |
| CONVERSATION_ONGOING | CONVERSATION_PAUSED | User clicks "Pause" |
| CONVERSATION_ONGOING | SERVER_CONNECTED | User clicks "Stop" |
| CONVERSATION_ONGOING | RECOVERING | Error occurs |
| CONVERSATION_PAUSED | CONVERSATION_ONGOING | User clicks "Resume" |
| CONVERSATION_PAUSED | SERVER_CONNECTED | User clicks "Stop" |
| CONVERSATION_PAUSED | RECOVERING | Error occurs |
| RECOVERING | CONVERSATION_ONGOING | Recovery successful |
| RECOVERING | SERVER_CONNECTED | Recovery failed |

#### History Saving

Conversation history is **automatically saved** when exiting these states:
- `CONVERSATION_ONGOING` → Any state
- `CONVERSATION_PAUSED` → Any state

This ensures history is preserved when:
- User clicks "Stop"
- Error occurs
- Connection lost
- User pauses then stops

### Services

#### ConversationStateService
Manages state transitions with validation and lifecycle callbacks.

```typescript
// Subscribe to state changes
conversationState.state$.subscribe(state => {
  console.log('State:', state);
});

// Transition to new state
conversationState.transitionTo(ConversationState.CONVERSATION_ONGOING);

// Register lifecycle callbacks
conversationState.onExit(ConversationState.CONVERSATION_ONGOING, () => {
  saveHistory();
});
```

#### SessionService
Persists session ID to localStorage for recovery.

#### ReconnectionService
Manages reconnection attempts with circuit breaker pattern.

#### MessageDeduplicatorService
Prevents duplicate messages in UI.

## Development

### Prerequisites
- Node.js 18+
- Ionic CLI
- AWS Sonic server running

### Setup

```bash
# Install dependencies
npm install

# Start development server
npm start

# Build for production
npm run build
```

### Configuration

Edit `src/environments/environment.ts`:

```typescript
export const environment = {
  serverUrl: 'http://localhost:3000',
  availableConfigs: ['server50', 'server51']
};
```

## Usage

1. **Start Conversation**
   - Click "Start" button
   - Speak into microphone
   - Listen to assistant responses

2. **Pause Conversation**
   - Click "Pause" to stop recording
   - Click "Resume" to continue

3. **Stop Conversation**
   - Click "Stop" to end session
   - History is automatically saved

4. **Automatic Recovery**
   - If error occurs, app attempts to reconnect
   - Up to 3 attempts with conversation history
   - Manual restart required if recovery fails

## Project Structure

```
src/app/talk/
├── models/
│   └── conversation-state.ts      # State machine definitions
├── services/
│   ├── conversation-state.service.ts  # State management
│   ├── session.service.ts         # Session persistence
│   ├── reconnection.service.ts    # Reconnection logic
│   └── message-deduplicator.service.ts  # Duplicate prevention
├── talk.page.ts                   # Main component
├── talk.page.html                 # Template
└── talk.page.scss                 # Styles
```

## State Machine Benefits

- **Explicit states**: Clear understanding of app status
- **Validated transitions**: Prevents invalid state combinations
- **Automatic history saving**: Guaranteed on state exit
- **Separation of concerns**: Connection vs conversation status
- **Easier debugging**: State transitions logged
- **Predictable behavior**: No hidden state flags

## Troubleshooting

### Connection Issues
- Check server URL in environment config
- Verify server is running
- Check browser console for errors

### Audio Issues
- Grant microphone permissions
- Check browser audio settings
- Verify audio device is working

### Recovery Issues
- Check session ID in localStorage
- Verify server has conversation history
- Check reconnection attempt count

## License

MIT
