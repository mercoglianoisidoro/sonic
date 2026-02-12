# @sonic/server

Node.js server-side orchestration for AWS Nova Sonic voice chat applications.

## Overview

The `@sonic/server` package provides a complete server implementation for AWS Nova Sonic voice chat, including AWS Bedrock integration, session management, Socket.IO handling, and an extensible tool system.

```mermaid
graph TB
    subgraph "Your Application"
        APP[Server Entry Point]
    end
    
    subgraph "@sonic/server"
        VCS[VoiceChatServer]
        WS[WebServer]
        SH[SocketHandler]
        SM[SessionManager]
        SA[SonicAgent]
        SC[SonicConfig]
    end
    
    subgraph "External Services"
        BEDROCK[AWS Bedrock<br/>Nova Sonic]
        MCP[MCP Servers<br/>Optional]
    end
    
    APP --> VCS
    VCS --> WS
    VCS --> SH
    VCS --> SM
    VCS --> SC
    SH --> SA
    SM --> SA
    SC --> SA
    SA --> BEDROCK
    SA -.-> MCP
    
    style VCS fill:#fff3e0
    style SA fill:#ffccbc
```

## Installation

```bash
npm install @sonic/server @sonic/shared express socket.io
```

## Quick Start

```typescript
import { VoiceChatServer } from '@sonic/server';

const server = new VoiceChatServer({
  configDir: './config/development',
  port: 3000,
  sessionTimeout: 5 * 60 * 1000, // 5 minutes
  staticPath: './public',
  socketCallbacks: {
    onConnect: (id) => console.log('Connected:', id),
    onDisconnect: (id) => console.log('Disconnected:', id),
    onError: (err, id) => console.error('Error:', err)
  }
});

server.start();
```

## Core Classes

### VoiceChatServer

Complete server orchestration - the easiest way to start.

**What it does:**
- Creates and configures all server components
- Sets up Express web server with Socket.IO
- Manages session lifecycle
- Handles Socket.IO connections
- Loads configuration from files

**Usage:**

```typescript
import { VoiceChatServer } from '@sonic/server';
import path from 'path';

const server = new VoiceChatServer({
  // Required
  configDir: path.join(__dirname, '../config/development'),
  port: 3000,
  
  // Optional
  sessionTimeout: 5 * 60 * 1000,  // 5 minutes
  staticPath: path.join(__dirname, '../public'),
  
  // Optional callbacks for logging/monitoring
  socketCallbacks: {
    onConnect: (socketId) => {
      console.log(`Client connected: ${socketId}`);
    },
    onDisconnect: (socketId) => {
      console.log(`Client disconnected: ${socketId}`);
    },
    onInitialize: (socketId) => {
      console.log(`Initializing session: ${socketId}`);
    },
    onError: (error, socketId) => {
      console.error(`Error for ${socketId}:`, error);
    }
  }
});

server.start();
// Server listening on port 3000
// Open http://localhost:3000 in your browser
```

**Server Startup Flow:**

```mermaid
sequenceDiagram
    participant App
    participant VCS as VoiceChatServer
    participant SC as SonicConfig
    participant SM as SessionManager
    participant WS as WebServer
    participant SH as SocketHandler

    App->>VCS: new VoiceChatServer(config)
    VCS->>SC: Load config files
    SC->>VCS: Config ready
    VCS->>SM: Create SessionManager
    VCS->>SH: Create SocketHandler
    VCS->>WS: Create WebServer
    VCS->>WS: Setup Socket.IO handlers
    App->>VCS: start()
    VCS->>WS: listen(port)
    WS->>App: Server ready
```

### SonicAgent

AWS Bedrock Nova Sonic client with bidirectional streaming.

**Features:**
- Real-time audio streaming to/from AWS Bedrock
- Text output streaming
- Tool execution support
- Session management
- Event-driven architecture

**Usage:**

```typescript
import { SonicAgent, SonicConfig } from '@sonic/server';

const config = new SonicConfig('./config/development');
const agent = new SonicAgent(config);

// Setup event handlers
agent.on({
  onTextDelta: (text) => {
    console.log('AI text:', text);
  },
  onAudioDelta: (audio) => {
    // Send to client
    socket.emit('audioOutput', { content: audio.toString('base64') });
  },
  onContentStart: (data) => {
    console.log('Content started:', data.type);
  },
  onContentEnd: (data) => {
    console.log('Content ended:', data.type);
  },
  onError: (error) => {
    console.error('Agent error:', error);
  },
  onSessionEnd: () => {
    console.log('Session ended');
  }
});

// Start agent
await agent.start();

// Stream audio to agent
await agent.streamAudio(audioBuffer);

// Stop agent
await agent.stop();
```

**Agent Communication Flow:**

```mermaid
sequenceDiagram
    participant Client
    participant Agent as SonicAgent
    participant Bedrock as AWS Bedrock

    Client->>Agent: start()
    Agent->>Bedrock: Open bidirectional stream
    Bedrock->>Agent: Session ready
    
    loop Audio streaming
        Client->>Agent: streamAudio(buffer)
        Agent->>Bedrock: Send audio chunk
        Bedrock->>Agent: Text delta
        Agent->>Client: onTextDelta(text)
        Bedrock->>Agent: Audio delta
        Agent->>Client: onAudioDelta(audio)
    end
    
    Client->>Agent: stop()
    Agent->>Bedrock: Close stream
    Agent->>Client: onSessionEnd()
```

### SessionManager

Global session lifecycle management and automatic cleanup.

**What is a Session?**
A session represents an active voice conversation:
- Unique identifier (socket.id)
- SonicAgent instance (AWS Bedrock connection)
- Socket.IO connection
- Activity tracking for timeout

**Features:**
- Session storage and retrieval
- Automatic timeout cleanup (default: 5 minutes)
- Activity tracking
- Consistency validation
- Statistics and debugging

**Usage:**

```typescript
import { SessionManager, SonicAgent } from '@sonic/server';

const sessionManager = new SessionManager(5 * 60 * 1000); // 5 min timeout

// Create session
const agent = new SonicAgent(config);
sessionManager.createSession(socketId, agent, socket);

// Get session
const session = sessionManager.getSession(socketId);
const agent = sessionManager.getAgent(socketId);

// Update activity (resets timeout)
sessionManager.updateActivity(socketId);

// Remove session
await sessionManager.removeSession(socketId);

// Get statistics
const stats = sessionManager.getStats();
console.log('Active sessions:', stats.activeSessions);
console.log('Total created:', stats.totalCreated);

// Validate consistency
const check = sessionManager.validateConsistency();
if (!check.valid) {
  console.error('Consistency issues:', check.issues);
}

// Cleanup all sessions
await sessionManager.destroy();
```

**Session Lifecycle:**

```mermaid
stateDiagram-v2
    [*] --> Created: createSession()
    Created --> Active: Agent started
    Active --> Active: updateActivity()
    Active --> TimedOut: 5 min inactive
    Active --> Closed: removeSession()
    TimedOut --> Closed: Auto cleanup
    Closed --> [*]
    
    note right of Active
        Session is active
        Agent streaming
        Socket connected
    end note
    
    note right of TimedOut
        No activity for 5 min
        Auto cleanup triggered
    end note
```

### SocketHandler

Protocol translation between Socket.IO and SonicAgent.

**Features:**
- Handles all Socket.IO events
- Creates and manages SonicAgent instances
- Bridges Socket.IO ↔ AWS Bedrock
- Optional callbacks for logging/monitoring

**Usage:**

```typescript
import { SocketHandler, SessionManager, SonicConfig } from '@sonic/server';

const sessionManager = new SessionManager();
const sonicConfig = new SonicConfig('./config');

const socketHandler = new SocketHandler(
  sessionManager,
  sonicConfig,
  {
    onConnect: (socketId) => console.log('Connected:', socketId),
    onDisconnect: (socketId) => console.log('Disconnected:', socketId),
    onInitialize: (socketId) => console.log('Initialize:', socketId),
    onAudioInput: (socketId, length) => console.log('Audio:', length),
    onStop: (socketId) => console.log('Stopped:', socketId),
    onError: (error, socketId) => console.error('Error:', error)
  }
);

// Setup socket
io.on('connection', (socket) => {
  socketHandler.setupSocket(socket);
});
```

**Socket Event Handling:**

```mermaid
graph TB
    subgraph "Socket.IO Events"
        CONN[connection]
        INIT[initializeConnection]
        AUDIO[audioInput]
        STOP[stopAudio]
        DISC[disconnect]
    end
    
    subgraph "SocketHandler"
        SH[setupSocket]
        HI[handleInitialize]
        HA[handleAudioInput]
        HS[handleStop]
        HD[handleDisconnect]
    end
    
    subgraph "SonicAgent"
        CREATE[Create Agent]
        STREAM[Stream Audio]
        CLOSE[Close Agent]
    end
    
    CONN --> SH
    SH --> INIT
    INIT --> HI
    HI --> CREATE
    
    AUDIO --> HA
    HA --> STREAM
    
    STOP --> HS
    HS --> CLOSE
    
    DISC --> HD
    HD --> CLOSE
    
    style SH fill:#fff3e0
    style CREATE fill:#ffccbc
    style STREAM fill:#ffccbc
    style CLOSE fill:#ffccbc
```

### WebServer

Express server with Socket.IO and health endpoints.

**Features:**
- Express application setup
- Socket.IO server integration
- Static file serving
- Health check endpoint
- Debug endpoints
- Graceful shutdown

**Usage:**

```typescript
import { WebServer, SessionManager } from '@sonic/server';

const sessionManager = new SessionManager();

const webServer = new WebServer({
  sessionManager,
  staticPath: './public'  // Optional
});

// Get Socket.IO server
const io = webServer.socketServer;

io.on('connection', (socket) => {
  console.log('Client connected');
});

// Start server
webServer.listen(3000);
```

**Endpoints:**

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/` | GET | Serve static files |
| `/health` | GET | Health check + session stats |
| `/debug/sessions` | GET | Detailed session information |

**Health Check Response:**

```json
{
  "status": "ok",
  "activeAgents": 3,
  "sessions": {
    "activeSessions": 3,
    "totalCreated": 15,
    "totalRemoved": 12
  },
  "consistency": {
    "valid": true,
    "issues": []
  },
  "timestamp": "2025-12-09T22:00:00.000Z"
}
```

### SonicConfig

Configuration loader for AWS and AI settings.

**Configuration Files:**

```
config/
├── development/
│   ├── config.json          # AWS and MCP config
│   └── system-prompt.md     # AI behavior instructions
└── production/
    ├── config.json
    └── system-prompt.md
```

**config.json:**

```json
{
  "aws": {
    "profile": "default",
    "region": "us-east-1"
  },
  "mcp": {
    "servers": [
      {
        "name": "filesystem",
        "command": "npx",
        "args": ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"]
      }
    ]
  }
}
```

**system-prompt.md:**

```markdown
You are a helpful AI assistant with access to real-time information.

When users ask questions:
- Be concise and clear
- Use tools when appropriate
- Provide accurate information

Available tools:
- getWeatherTool: Get current weather
- getDateTimeTool: Get current date/time
```

**Usage:**

```typescript
import { SonicConfig } from '@sonic/server';

const config = new SonicConfig('./config/development');

// Create agent with config
const agent = await config.createAgent();

// Or access config directly
const awsConfig = config.getAWSConfig();
const systemPrompt = config.getSystemPrompt();
```

## Tool System

Extend AI capabilities with custom tools.

**Built-in Tools:**
- `DateTimeTool` - Current date and time
- `WeatherTool` - Weather data from Open-Meteo
- `MCPToolAdapter` - MCP server integration

**Creating Custom Tools:**

```typescript
import { SonicTool, ToolSpec, ToolResult } from '@sonic/server';

export class CalculatorTool implements SonicTool {
  getToolSpec(): ToolSpec {
    return {
      name: "calculator",
      description: "Perform basic math calculations",
      inputSchema: {
        json: JSON.stringify({
          type: "object",
          properties: {
            operation: {
              type: "string",
              enum: ["add", "subtract", "multiply", "divide"]
            },
            a: { type: "number" },
            b: { type: "number" }
          },
          required: ["operation", "a", "b"]
        })
      }
    };
  }

  async execute(input: any): Promise<ToolResult> {
    const { operation, a, b } = input;
    
    let result: number;
    switch (operation) {
      case 'add': result = a + b; break;
      case 'subtract': result = a - b; break;
      case 'multiply': result = a * b; break;
      case 'divide': result = a / b; break;
      default: throw new Error('Invalid operation');
    }
    
    return { result };
  }
}
```

**Using Tools:**

```typescript
import { SonicAgent, DateTimeTool, WeatherTool } from '@sonic/server';
import { CalculatorTool } from './CalculatorTool.js';

const agent = new SonicAgent({
  clientConfig: { region: 'us-east-1' },
  tools: [
    new DateTimeTool(),
    new WeatherTool(),
    new CalculatorTool()
  ]
});
```

**Tool Execution Flow:**

```mermaid
sequenceDiagram
    participant User
    participant Agent as SonicAgent
    participant Bedrock as AWS Bedrock
    participant Tool

    User->>Agent: "What's 25 + 17?"
    Agent->>Bedrock: Stream question
    Bedrock->>Agent: toolUse(calculator)
    Agent->>Tool: execute({operation: "add", a: 25, b: 17})
    Tool->>Agent: {result: 42}
    Agent->>Bedrock: toolResult({result: 42})
    Bedrock->>Agent: "The answer is 42"
    Agent->>User: Text + Audio response
```

See [Tools Documentation](./src/tools/README.md) for more details.

## Complete Example

```typescript
import { VoiceChatServer } from '@sonic/server';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const environment = process.env.NODE_ENV || 'development';

const server = new VoiceChatServer({
  configDir: path.join(__dirname, `../config/${environment}`),
  port: parseInt(process.env.PORT || '3000'),
  sessionTimeout: 5 * 60 * 1000,
  staticPath: path.join(__dirname, '../public'),
  socketCallbacks: {
    onConnect: (socketId) => {
      console.log(`[${new Date().toISOString()}] Client connected: ${socketId}`);
    },
    onDisconnect: (socketId) => {
      console.log(`[${new Date().toISOString()}] Client disconnected: ${socketId}`);
    },
    onInitialize: (socketId) => {
      console.log(`[${new Date().toISOString()}] Initializing session: ${socketId}`);
    },
    onError: (error, socketId) => {
      console.error(`[${new Date().toISOString()}] Error for ${socketId}:`, error.message);
    }
  }
});

console.log(`Starting server in ${environment} mode...`);
server.start();
```

## AWS Configuration

### Credentials

Use AWS CLI profiles or environment variables:

```bash
# Using profile
export AWS_PROFILE=default

# Or environment variables
export AWS_ACCESS_KEY_ID=your_key
export AWS_SECRET_ACCESS_KEY=your_secret
export AWS_REGION=us-east-1
```

### Required Permissions

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "bedrock:InvokeModelWithBidirectionalStream"
      ],
      "Resource": "arn:aws:bedrock:*:*:model/amazon.nova-sonic-v1:0"
    }
  ]
}
```

## Monitoring

### Health Checks

```bash
curl http://localhost:3000/health
```

### Session Statistics

```bash
curl http://localhost:3000/debug/sessions
```

### Logging

Add custom logging via callbacks:

```typescript
const server = new VoiceChatServer({
  // ...
  socketCallbacks: {
    onConnect: (id) => logger.info('Connected', { socketId: id }),
    onError: (err, id) => logger.error('Error', { socketId: id, error: err })
  }
});
```

## Troubleshooting

### AWS Credentials Not Found

```
Error: Could not load credentials from any providers
```

**Solution:** Set AWS credentials via profile or environment variables.

### Session Timeout Too Short

```typescript
const server = new VoiceChatServer({
  sessionTimeout: 10 * 60 * 1000  // 10 minutes
});
```

### Memory Leaks

Check session cleanup:

```typescript
const stats = sessionManager.getStats();
console.log('Active sessions:', stats.activeSessions);

const consistency = sessionManager.validateConsistency();
if (!consistency.valid) {
  console.error('Issues:', consistency.issues);
}
```

## API Reference

See [TypeScript definitions](./dist/index.d.ts) for complete API documentation.

## Documentation

- [Tools System](./src/tools/README.md)
- [MCP Integration](./src/tools/MCP_INTEGRATION.md)

## License

See root LICENSE file.
