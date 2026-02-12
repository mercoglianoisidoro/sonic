# @sonic/client

Browser-side audio capture, playback, and Socket.IO communication for AWS Nova Sonic voice chat.

## Overview

The `@sonic/client` package provides everything needed to build a voice chat interface in the browser. It handles microphone input, audio playback, and real-time communication with the server.

```mermaid
graph TB
    subgraph "User Interface"
        UI[Your UI Components]
    end
    
    subgraph "@sonic/client"
        AM[AudioManager]
        SM[SocketManager]
        AC[AudioCapture]
        AP[AudioPlayer]
    end
    
    subgraph "Browser APIs"
        MIC[getUserMedia]
        AUDIO[Web Audio API]
        WS[WebSocket]
    end
    
    UI --> AM
    UI --> SM
    AM --> AC
    AM --> AP
    AC --> MIC
    AC --> AUDIO
    AP --> AUDIO
    SM --> WS
    
    style AM fill:#e1f5ff
    style SM fill:#e1f5ff
    style AC fill:#b3e5fc
    style AP fill:#b3e5fc
```

## Installation

```bash
npm install @sonic/client @sonic/shared socket.io-client
```

## Core Classes

### SessionStorage

**Purpose:** Persist session ID in browser localStorage for recovery after page reloads.

**Usage:**
```typescript
import { SessionStorage } from '@sonic/client';

const storage = new SessionStorage();

// Save session ID when connection established
storage.setSessionId('abc123');

// Retrieve on page reload
const sessionId = storage.getSessionId();
if (sessionId) {
  console.log('Restoring session:', sessionId);
}

// Clear when conversation ends
storage.clearSession();

// Check if session exists
if (storage.hasActiveSession()) {
  console.log('Session found');
}
```

**Custom storage key:**
```typescript
const storage = new SessionStorage('myCustomKey');
```

**Framework Integration:**

Angular:
```typescript
@Injectable({ providedIn: 'root' })
export class SessionService extends SessionStorage {
  constructor() {
    super('sonicSessionId');
  }
}
```

React:
```typescript
const storage = new SessionStorage();

function useSession() {
  const [sessionId, setSessionId] = useState(storage.getSessionId());
  
  const saveSession = (id: string) => {
    storage.setSessionId(id);
    setSessionId(id);
  };
  
  return { sessionId, saveSession };
}
```

---

### AudioManager

### AudioManager

Unified audio capture and playback manager.

**Features:**
- Microphone capture at 16kHz (AWS Sonic input format)
- Audio playback at 24kHz (AWS Sonic output format)
- Event-driven architecture
- Automatic format conversion

**Usage:**

```typescript
import { AudioManager } from '@sonic/client';

const audioManager = new AudioManager({
  onAudioData: (base64Audio) => {
    // Send to server
    socket.emit('audioInput', base64Audio);
  },
  onRecordingStart: () => console.log('Recording started'),
  onRecordingStop: () => console.log('Recording stopped'),
  onError: (error) => console.error('Audio error:', error)
});

// Initialize (requests microphone permission)
await audioManager.initAudio();

// Start recording
audioManager.isRecording = true;

// Play audio from server
await audioManager.playAudio(base64AudioFromServer);

// Stop everything
audioManager.stop();
```

**Audio Flow:**

```mermaid
sequenceDiagram
    participant User
    participant AudioManager
    participant AudioCapture
    participant AudioPlayer
    participant Server

    User->>AudioManager: initAudio()
    AudioManager->>AudioCapture: start()
    AudioCapture->>User: Request mic permission
    User->>AudioCapture: Grant permission
    
    User->>AudioManager: isRecording = true
    
    loop While recording
        AudioCapture->>AudioManager: onAudioData(pcm16)
        AudioManager->>AudioManager: Convert to base64
        AudioManager->>Server: Send audio
    end
    
    Server->>AudioManager: playAudio(base64)
    AudioManager->>AudioManager: Decode base64
    AudioManager->>AudioPlayer: playAudio(float32)
    AudioPlayer->>User: Play sound
```

### AudioCapture

Low-level microphone capture with PCM16 conversion.

**Features:**
- Real-time audio capture using AudioWorklet
- Automatic resampling to 16kHz
- Firefox compatibility
- Echo cancellation, noise suppression, auto gain control

**Usage:**

```typescript
import { AudioCapture } from '@sonic/client';

const capture = new AudioCapture(16000); // 16kHz

await capture.start((pcmData: Int16Array) => {
  // Receive PCM16 audio chunks
  const base64 = capture.toBase64(pcmData);
  sendToServer(base64);
});

capture.stop(); // Release microphone
```

**Technical Details:**

```mermaid
graph LR
    MIC[Microphone] --> CTX[AudioContext]
    CTX --> SRC[MediaStreamSource]
    SRC --> WKL[AudioWorklet]
    WKL --> PCM[PCM16 Conversion]
    PCM --> CB[Callback]
    
    style WKL fill:#ffeb3b
    style PCM fill:#4caf50
```

- **Sample Rate**: 16kHz (AWS Sonic requirement)
- **Format**: PCM16 (16-bit signed integer)
- **Channels**: Mono
- **Chunk Size**: Variable (depends on browser)

### AudioPlayer

Low-level audio playback with buffering.

**Features:**
- Real-time playback using AudioWorklet
- Expandable buffer for smooth playback
- Initial buffering to prevent stuttering
- Barge-in support (interrupt playback)

**Usage:**

```typescript
import { AudioPlayer } from '@sonic/client';

const player = new AudioPlayer(24000); // 24kHz

await player.start();

// Play audio samples
player.playAudio(float32Samples);

// Interrupt current playback
player.bargeIn();

// Get frequency data for visualization
const samples = player.getSamples();

player.stop();
```

**Buffering Strategy:**

```mermaid
graph TB
    INPUT[Audio Input] --> BUF[Expandable Buffer]
    BUF --> CHECK{Buffer Full?}
    CHECK -->|No| WAIT[Wait for more data]
    CHECK -->|Yes| PLAY[Play Audio]
    PLAY --> OUTPUT[Speaker]
    
    WAIT --> BUF
    
    style BUF fill:#ffeb3b
    style PLAY fill:#4caf50
```

### SocketManager

Socket.IO client wrapper with typed event handlers.

**Features:**
- Type-safe event handling
- Automatic reconnection
- Timeout handling
- Event callbacks for all server events

**Usage:**

```typescript
import { SocketManager } from '@sonic/client';
import { io } from 'socket.io-client';

const socketManager = new SocketManager(io('http://localhost:3000'), {
  onConnect: () => console.log('Connected'),
  onDisconnect: () => console.log('Disconnected'),
  
  onContentStart: (data) => {
    if (data.type === 'TEXT') {
      console.log('AI starting to speak');
    }
  },
  
  onTextOutput: (text) => {
    console.log('AI text:', text);
  },
  
  onAudioOutput: (base64Audio) => {
    audioManager.playAudio(base64Audio);
  },
  
  onError: (message) => {
    console.error('Error:', message);
  },
  
  onStreamComplete: () => {
    console.log('AI finished speaking');
  }
});

// Initialize connection
socketManager.initializeConnection((response) => {
  if (response.success) {
    console.log('Session ID:', response.sessionId);
  } else {
    console.error('Failed:', response.error);
  }
});

// Send audio
socketManager.sendAudioInput(base64Audio);

// Stop session
socketManager.stopAudio();

// Check connection
if (socketManager.connected) {
  console.log('Socket is connected');
}
```

**Event Flow:**

```mermaid
sequenceDiagram
    participant Client as SocketManager
    participant Server
    participant AI as AWS Bedrock

    Client->>Server: initializeConnection
    Server->>AI: Create session
    AI->>Server: Session ready
    Server->>Client: {success: true, sessionId}
    
    loop Audio streaming
        Client->>Server: audioInput (base64)
        Server->>AI: Stream audio
        AI->>Server: textOutput
        Server->>Client: textOutput
        AI->>Server: audioOutput
        Server->>Client: audioOutput
    end
    
    Client->>Server: stopAudio
    Server->>AI: Close session
    Server->>Client: sessionClosed
```

## Socket.IO Events

### Client → Server

| Event | Payload | Description |
|-------|---------|-------------|
| `initializeConnection` | callback | Start new session |
| `audioInput` | `string` (base64) | Send audio chunk |
| `stopAudio` | - | End session |

### Server → Client

| Event | Payload | Description |
|-------|---------|-------------|
| `connect` | - | Socket connected |
| `disconnect` | - | Socket disconnected |
| `contentStart` | `{type, role}` | Content block started |
| `contentEnd` | `{type}` | Content block ended |
| `textOutput` | `{content}` | Text from AI |
| `audioOutput` | `{content}` | Audio from AI (base64) |
| `error` | `{message}` | Error occurred |
| `streamComplete` | - | AI finished response |
| `sessionClosed` | - | Session ended |

## Complete Example

```typescript
import { AudioManager, SocketManager } from '@sonic/client';
import { io } from 'socket.io-client';

class VoiceChat {
  private audioManager: AudioManager;
  private socketManager: SocketManager;
  
  constructor() {
    // Setup audio
    this.audioManager = new AudioManager({
      onAudioData: (base64) => {
        if (this.audioManager.isRecording) {
          this.socketManager.sendAudioInput(base64);
        }
      },
      onError: (error) => console.error('Audio error:', error)
    });
    
    // Setup socket
    this.socketManager = new SocketManager(io(), {
      onConnect: () => this.updateStatus('Connected'),
      onDisconnect: () => this.updateStatus('Disconnected'),
      onTextOutput: (text) => this.displayText(text),
      onAudioOutput: (audio) => this.audioManager.playAudio(audio),
      onError: (msg) => this.showError(msg)
    });
  }
  
  async start() {
    // Initialize audio
    await this.audioManager.initAudio();
    
    // Initialize connection
    this.socketManager.initializeConnection((response) => {
      if (response.success) {
        this.audioManager.isRecording = true;
        this.updateStatus('Recording...');
      } else {
        this.showError(response.error);
      }
    });
  }
  
  stop() {
    this.audioManager.stop();
    this.socketManager.stopAudio();
  }
  
  private updateStatus(status: string) {
    document.getElementById('status').textContent = status;
  }
  
  private displayText(text: string) {
    const div = document.createElement('div');
    div.textContent = text;
    document.getElementById('transcript').appendChild(div);
  }
  
  private showError(error: string) {
    alert('Error: ' + error);
  }
}

// Usage
const chat = new VoiceChat();
document.getElementById('startBtn').onclick = () => chat.start();
document.getElementById('stopBtn').onclick = () => chat.stop();
```

## Browser Compatibility

- ✅ Chrome 89+
- ✅ Firefox 88+
- ✅ Safari 14.1+
- ✅ Edge 89+

**Requirements:**
- HTTPS (required for getUserMedia)
- Web Audio API support
- AudioWorklet support
- WebSocket support

## Bundling

Works with all modern bundlers:

**esbuild:**
```bash
esbuild src/main.ts --bundle --outfile=dist/bundle.js
```

**webpack:**
```javascript
module.exports = {
  entry: './src/main.ts',
  output: { filename: 'bundle.js' }
};
```

**Vite:**
```javascript
export default {
  build: { lib: { entry: './src/main.ts' } }
};
```

## TypeScript

Full TypeScript support with type definitions included.

```typescript
import type { 
  AudioManagerHandlers,
  SocketManagerHandlers,
  InitResponse 
} from '@sonic/shared';
```

## Troubleshooting

### Microphone Permission Denied

```typescript
try {
  await audioManager.initAudio();
} catch (error) {
  if (error.name === 'NotAllowedError') {
    alert('Please allow microphone access');
  }
}
```

### Audio Not Playing

- Check browser console for errors
- Verify audio format (should be base64 PCM16)
- Ensure AudioPlayer is initialized (`await player.start()`)

### Socket Connection Failed

- Verify server is running
- Check CORS settings
- Ensure Socket.IO versions match

## API Reference

See [TypeScript definitions](./dist/index.d.ts) for complete API documentation.

## License

See root LICENSE file.
