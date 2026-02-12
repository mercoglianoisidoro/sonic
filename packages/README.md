# @sonic Packages

Core reusable libraries for AWS Nova Sonic voice chat applications.

## Overview

The `@sonic` packages provide a modular, type-safe foundation for building real-time voice chat applications powered by AWS Nova Sonic (AWS Bedrock).

```mermaid
graph TB
    subgraph "Application Layer"
        APP[Your Application]
    end
    
    subgraph "@sonic Packages"
        CLIENT[@sonic/client]
        SERVER[@sonic/server]
        SHARED[@sonic/shared]
    end
    
    subgraph "External Services"
        BEDROCK[AWS Bedrock<br/>Nova Sonic]
        BROWSER[Browser APIs<br/>WebAudio, WebRTC]
    end
    
    APP --> CLIENT
    APP --> SERVER
    CLIENT --> SHARED
    SERVER --> SHARED
    CLIENT --> BROWSER
    SERVER --> BEDROCK
    
    style CLIENT fill:#e1f5ff
    style SERVER fill:#fff3e0
    style SHARED fill:#f3e5f5
```

## Packages

### [@sonic/client](./client/)
**Browser-side audio and communication**

- 🎤 Audio capture from microphone (PCM16, 16kHz)
- 🔊 Audio playback (PCM16, 24kHz)
- 🔌 Socket.IO client wrapper
- 📦 Bundler-ready (works with esbuild, webpack, rollup)

**Key Classes:**
- `AudioCapture` - Microphone input with AudioWorklet
- `AudioPlayer` - Real-time audio playback with buffering
- `AudioManager` - Unified capture + playback
- `SocketManager` - Socket.IO communication

### [@sonic/server](./server/)
**Node.js server-side orchestration**

- 🤖 AWS Bedrock Nova Sonic integration
- 📡 Socket.IO server handling
- 🔄 Session lifecycle management
- 🛠️ Tool system (extensible AI capabilities)
- 🌐 Express web server setup

**Key Classes:**
- `SonicAgent` - AWS Bedrock client with streaming
- `SessionManager` - Session lifecycle and cleanup
- `SocketHandler` - Socket.IO event handling
- `VoiceChatServer` - Complete server orchestration
- `WebServer` - Express + Socket.IO setup

### [@sonic/shared](./shared/)
**Shared TypeScript types**

- 📝 Interface definitions
- 🔗 Type safety across client/server boundary
- 🎯 Single source of truth for contracts

**Key Types:**
- `SocketManagerHandlers` - Socket event callbacks
- `AudioManagerHandlers` - Audio event callbacks
- `InitResponse` - Connection initialization response

## Architecture

### Data Flow

```mermaid
sequenceDiagram
    participant User
    participant Browser
    participant Client as @sonic/client
    participant Server as @sonic/server
    participant Bedrock as AWS Bedrock

    User->>Browser: Speak
    Browser->>Client: Audio samples
    Client->>Client: Convert to PCM16
    Client->>Server: Send audio (Socket.IO)
    Server->>Bedrock: Stream audio
    Bedrock->>Server: Text + Audio response
    Server->>Client: Stream response
    Client->>Browser: Play audio
    Browser->>User: Hear response
```

### Component Interaction

```mermaid
graph LR
    subgraph "Browser"
        MIC[Microphone] --> AC[AudioCapture]
        AC --> AM[AudioManager]
        AM --> SM[SocketManager]
        SM --> SO[Socket.IO]
        SO --> SM
        SM --> AM
        AM --> AP[AudioPlayer]
        AP --> SPK[Speaker]
    end
    
    subgraph "Server"
        SO2[Socket.IO] --> SH[SocketHandler]
        SH --> SESS[SessionManager]
        SESS --> SA[SonicAgent]
        SA --> AWS[AWS Bedrock]
        AWS --> SA
        SA --> SESS
        SESS --> SH
        SH --> SO2
    end
    
    SO -.WebSocket.-> SO2
    
    style AC fill:#e1f5ff
    style AP fill:#e1f5ff
    style AM fill:#e1f5ff
    style SM fill:#e1f5ff
    style SH fill:#fff3e0
    style SESS fill:#fff3e0
    style SA fill:#fff3e0
```

## Installation

### As Workspace Dependencies

```bash
# In your project's package.json
{
  "dependencies": {
    "@sonic/client": "workspace:*",
    "@sonic/server": "workspace:*",
    "@sonic/shared": "workspace:*"
  }
}
```

### Building

```bash
# Build all packages
npm run build

# Or individually
cd packages/client && npm run build
cd packages/server && npm run build
cd packages/shared && npm run build
```

## Usage Examples

### Client-Side (Browser)

```typescript
import { AudioManager, SocketManager } from '@sonic/client';
import { io } from 'socket.io-client';

// Setup audio
const audioManager = new AudioManager({
  onAudioData: (base64) => socketManager.sendAudioInput(base64),
  onError: (error) => console.error('Audio error:', error)
});

// Setup socket
const socketManager = new SocketManager(io(), {
  onConnect: () => console.log('Connected'),
  onTextOutput: (text) => console.log('AI:', text),
  onAudioOutput: (audio) => audioManager.playAudio(audio)
});

// Start conversation
await audioManager.initAudio();
audioManager.isRecording = true;
socketManager.initializeConnection((response) => {
  if (response.success) {
    console.log('Session started:', response.sessionId);
  }
});
```

### Server-Side (Node.js)

```typescript
import { VoiceChatServer } from '@sonic/server';

const server = new VoiceChatServer({
  configDir: './config/development',
  port: 3000,
  sessionTimeout: 5 * 60 * 1000,
  staticPath: './public',
  socketCallbacks: {
    onConnect: (id) => console.log('Client connected:', id),
    onError: (err, id) => console.error('Error:', err)
  }
});

server.start();
```

## Configuration

### AWS Credentials

```json
// config/development/config.json
{
  "aws": {
    "profile": "default",
    "region": "us-east-1"
  }
}
```

### System Prompt

```markdown
<!-- config/development/system-prompt.md -->
You are a helpful AI assistant...
```

## Development

### Project Structure

```
packages/
├── client/
│   ├── src/
│   │   ├── AudioCapture.ts      # Microphone input
│   │   ├── AudioPlayer.ts       # Audio output
│   │   ├── AudioManager.ts      # Unified audio
│   │   ├── SocketManager.ts     # Socket.IO client
│   │   └── index.ts             # Exports
│   ├── package.json
│   └── tsconfig.json
├── server/
│   ├── src/
│   │   ├── SonicAgent.ts        # AWS Bedrock client
│   │   ├── SessionManager.ts    # Session lifecycle
│   │   ├── SocketHandler.ts     # Socket.IO server
│   │   ├── VoiceChatServer.ts   # Server orchestration
│   │   ├── WebServer.ts         # Express setup
│   │   ├── SonicConfig.ts       # Configuration loader
│   │   ├── tools/               # Tool system
│   │   └── index.ts             # Exports
│   ├── package.json
│   └── tsconfig.json
└── shared/
    ├── src/
    │   ├── types.ts             # Shared interfaces
    │   └── index.ts             # Exports
    ├── package.json
    └── tsconfig.json
```

### Adding New Features

1. **Client feature**: Add to `packages/client/src/`
2. **Server feature**: Add to `packages/server/src/`
3. **Shared types**: Add to `packages/shared/src/types.ts`
4. **Build**: Run `npm run build` in package directory
5. **Export**: Add to package's `index.ts`

## Testing

```bash
# Run tests (when available)
npm test

# Type checking
npm run build
```

## Documentation

- [Client API](./client/README.md)
- [Server API](./server/README.md)
- [Tools System](./server/src/tools/README.md)
- [MCP Integration](./server/src/tools/MCP_INTEGRATION.md)

## License

See root LICENSE file.
