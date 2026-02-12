# AWS Sonic Voice Chat

Voice conversation application powered by AWS Nova Speech (AWS Sonic) with automatic error recovery and conversation persistence.





## Overview

Voice AI agent that enables natural conversations with an AI assistant. Built with Ionic/Angular frontend and Node.js backend, featuring resilient session management, automatic recovery from errors, and seamless conversation continuity.

![Application Example](./example.png)

**Key Features:**
- 🎤 Real-time bidirectional voice streaming
- 🔄 Automatic error recovery with conversation history
- 💾 Session persistence across disconnections
- 🛠️ Extensible tool system for AI capabilities
- 📱 Cross-platform (Web, iOS, Android via Capacitor)
- 🎯 State machine architecture for reliability

## Prerequisites

- Node.js 18+
- AWS account with Bedrock access
- AWS CLI configured with credentials


## Installation

```bash
# Install dependencies
npm install

# Build packages
npm run build
```

## Server Configuration

### Quick Setup (Default Config)

1. **Configure AWS credentials:**
```bash
aws configure --profile default
```

2. **Edit `sonic-server/config/default/config.json`:**
```json
{
  "aws": {
    "profile": "default",
    "region": "us-east-1"
  }
}
```

3. **Customize AI behavior in `sonic-server/config/default/system-prompt.md`**

For multiple environments, language-specific configs, and advanced options, see [sonic-server/config/README.md](./sonic-server/config/README.md).

### Start Server

**Manual:**
```bash
cd sonic-server
npm run dev
```

Server runs on `http://localhost:3000`

## Client Configuration

Edit `ionic-sonic-client/src/environments/environment.ts`:

```typescript
export const environment = {
  serverUrl: 'http://localhost:3000'
};
```

### Start Client

```bash
cd ionic-sonic-client
rm -rf .angular && ionic serve --host=0.0.0.0
```

Client runs on `http://localhost:8100`

## Using the Application

1. Open `http://localhost:8100` in your browser
2. Click **Start** and grant microphone permissions
3. Speak naturally - the AI will respond with voice
4. Use **Pause**/**Resume**/**Stop** to control the conversation

If connection is lost, the app automatically attempts recovery (up to 3 attempts) while preserving conversation history.

## Project Structure

```
sonic/
├── packages/                    # Reusable libraries
│   ├── client/                 # Browser audio & Socket.IO client
│   ├── server/                 # AWS Bedrock & session management
│   └── shared/                 # TypeScript types
├── ionic-sonic-client/         # Ionic/Angular application
├── sonic-server/               # Node.js server
└── application-specs/          # Architecture documentation
```

### Main Components

**Packages (`packages/`)** - Framework-agnostic libraries:
- `@sonic/client`: Audio capture/playback, Socket.IO client
- `@sonic/server`: AWS Bedrock integration, session management
- `@sonic/shared`: TypeScript types

**Client (`ionic-sonic-client/`)** - Ionic/Angular app:
- State machine for conversation lifecycle
- Session recovery logic
- Real-time audio streaming UI

**Server (`sonic-server/`)** - Node.js backend:
- AWS Bedrock bidirectional streaming
- Session lifecycle management
- Tool execution system

**Documentation (`application-specs/`)** - Detailed specs:
- [Intro.md](./application-specs/Intro.md): Architecture overview
- [User workflow.md](./application-specs/User%20workflow.md): User interactions
- [State-Machine.md](./application-specs/State-Machine.md): 5-state lifecycle
- [Session-And-History-Logic.md](./application-specs/Session-And-History-Logic.md): Persistence
- [Classes-Architecture.md](./application-specs/Classes-Architecture.md): Class design
- [Lessons-Learned.md](./application-specs/Lessons-Learned.md): Production insights

## License

MIT
