# Sonic Server

Backend server for the Ionic Sonic Client application using AWS Nova Speech.

## Setup

```bash
npm install
```

## Running

```bash
cd sonic-server
npm run dev
```

Server starts on port 3000 (or PORT environment variable).

## Build

```bash
npm run build
npm start
```

## Configuration

Edit `config/development/config.json` to configure:
- AWS profile and region
- MCP servers
- Built-in tools

Edit `config/development/system-prompt.md` to customize the assistant's behavior.

## Environment Variables

- `PORT` - Server port (default: 3000)
- `NODE_ENV` - Environment (default: development)
