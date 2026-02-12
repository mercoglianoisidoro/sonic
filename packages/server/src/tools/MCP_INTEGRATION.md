# MCP (Model Context Protocol) Integration

This directory includes support for integrating MCP servers with SonicAgent, allowing you to use any MCP-compatible tool with AWS Bedrock Nova Sonic.

## What is MCP?

Model Context Protocol (MCP) is an open protocol that standardizes how applications provide context to LLMs. MCP servers expose tools, resources, and prompts that can be used by AI agents.

## Architecture

```
MCP Server (stdio/HTTP)
    ↓
MCPTools (connection manager)
    ↓
MCPToolAdapter (converts to SonicTool)
    ↓
SonicAgent (uses tools with AWS Bedrock)
```

## Components

### MCPTools
Low-level class that manages MCP server connections and tool invocations.

**Features:**
- Supports stdio (local) and HTTP (remote) transports
- Connection pooling and lifecycle management
- Tool listing and invocation
- Automatic cleanup

### MCPToolAdapter
Adapter that converts individual MCP tools to the `SonicTool` interface.

**Features:**
- Converts MCP tool schemas to AWS Bedrock format
- Handles different MCP response types (text, image)
- Sanitizes names and descriptions for AWS constraints
- Manages tool-specific lifecycle

### createMCPTools()
Factory function that creates SonicTool instances from an MCP server.

## Usage

### Basic Example

```typescript
import { SonicAgent } from './src/SonicAgent.js';
import { createToolsFromMCP, DateTimeTool } from './src/tools/index.js';

// Load tools from MCP server
const mcpTools = await createToolsFromMCP({
  serverName: 'browser-tools',
  StdioClientTransport: {
    serverCommand: 'npx',
    serverArgs: ['@agent-infra/mcp-server-browser@latest']
  }
});

// Create agent with MCP tools + built-in tools
const agent = new SonicAgent({
  clientConfig: {
    region: 'us-east-1',
    credentials: myCredentials
  },
  tools: [
    ...mcpTools,
    new DateTimeTool()
  ]
});

await agent.start();
```

### Stdio Transport (Local MCP Server)

```typescript
const mcpTools = await createToolsFromMCP({
  serverName: 'filesystem',
  debugMode: true,
  StdioClientTransport: {
    serverCommand: 'npx',
    serverArgs: ['@modelcontextprotocol/server-filesystem', '/path/to/directory'],
    env: {
      NODE_ENV: 'production'
    }
  }
});
```

### HTTP Transport (Remote MCP Server)

```typescript
const mcpTools = await createToolsFromMCP({
  serverName: 'remote-api',
  StreamableHTTPClientTransport: {
    baseUrl: 'https://mcp-server.example.com'
  }
});
```

### Multiple MCP Servers

```typescript
const browserTools = await createToolsFromMCP({
  serverName: 'browser',
  StdioClientTransport: {
    serverCommand: 'npx',
    serverArgs: ['@agent-infra/mcp-server-browser@latest']
  }
});

const filesystemTools = await createToolsFromMCP({
  serverName: 'filesystem',
  StdioClientTransport: {
    serverCommand: 'npx',
    serverArgs: ['@modelcontextprotocol/server-filesystem', './workspace']
  }
});

const agent = new SonicAgent({
  clientConfig: { /* ... */ },
  tools: [
    ...browserTools,
    ...filesystemTools,
    new DateTimeTool()
  ]
});
```

## Available MCP Servers

### @agent-infra/mcp-server-browser
Browser automation tools (navigate, click, screenshot, etc.)

```bash
npx @agent-infra/mcp-server-browser@latest
```

### @modelcontextprotocol/server-filesystem
File system operations (read, write, list files)

```bash
npx @modelcontextprotocol/server-filesystem /path/to/directory
```

### @modelcontextprotocol/server-github
GitHub API integration

```bash
npx @modelcontextprotocol/server-github
```

### Custom MCP Servers
You can create your own MCP server following the [MCP specification](https://modelcontextprotocol.io/).

## Configuration Options

```typescript
interface MCPToolsConfig {
  // Optional server name (auto-generated if not provided)
  serverName?: string;
  
  // Enable debug logging
  debugMode?: boolean;
  
  // Local MCP server via stdio
  StdioClientTransport?: {
    serverCommand: string;      // Command to run (e.g., 'npx', 'node')
    serverArgs: string[];        // Arguments to pass
    env?: Record<string, string>; // Environment variables
  };
  
  // Remote MCP server via HTTP
  StreamableHTTPClientTransport?: {
    baseUrl: string;  // Base URL of MCP server
  };
}
```

## Tool Response Formats

MCP tools can return different content types:

### Text Response
```typescript
{
  content: [{
    type: 'text',
    text: 'Response text here'
  }]
}
```

### Image Response
```typescript
{
  content: [{
    type: 'image',
    data: 'base64-encoded-image',
    mimeType: 'image/png'
  }]
}
```

## Error Handling

```typescript
try {
  const mcpTools = await createToolsFromMCP({
    StdioClientTransport: {
      serverCommand: 'npx',
      serverArgs: ['@agent-infra/mcp-server-browser@latest']
    }
  });
} catch (error) {
  console.error('Failed to load MCP tools:', error);
  // Fallback to built-in tools only
}
```

## Cleanup

MCP connections are automatically cleaned up when the agent stops:

```typescript
await agent.stop();  // Calls terminate() on all MCP tools
```

## Debugging

Enable debug mode to see detailed MCP communication:

```typescript
const mcpTools = await createMCPTools({
  debugMode: true,  // Logs connection, tool listing, invocations
  StdioClientTransport: { /* ... */ }
});
```

## Limitations

- Tool names are sanitized to match AWS Bedrock constraints (alphanumeric, underscore, hyphen only)
- Descriptions are truncated to 1200 characters
- Only text and image content types are currently supported
- Each MCP server creates a separate process/connection

## Best Practices

1. **Load MCP tools once** - Create tools during initialization, not per-request
2. **Handle failures gracefully** - MCP servers may fail to start or disconnect
3. **Use descriptive server names** - Helps with debugging and monitoring
4. **Clean up properly** - Always call `agent.stop()` to release resources
5. **Test MCP servers independently** - Verify MCP server works before integrating

## Example: Complete Integration

```typescript
import { SonicAgent } from './src/SonicAgent.js';
import { createToolsFromMCP, DateTimeTool, WeatherTool } from './src/tools/index.js';

async function createAgent() {
  try {
    // Load MCP tools
    const browserTools = await createToolsFromMCP({
      serverName: 'browser',
      debugMode: process.env.DEBUG === 'true',
      StdioClientTransport: {
        serverCommand: 'npx',
        serverArgs: ['@agent-infra/mcp-server-browser@latest']
      }
    });

    console.log(`Loaded ${browserTools.length} browser tools`);

    // Create agent with all tools
    const agent = new SonicAgent({
      clientConfig: {
        region: 'us-east-1',
        credentials: myCredentials
      },
      tools: [
        new DateTimeTool(),
        new WeatherTool(),
        ...browserTools
      ]
    });

    // Setup event handlers
    agent.on({
      onTextDelta: (text) => console.log('AI:', text),
      onError: (error) => console.error('Error:', error)
    });

    await agent.start();
    return agent;

  } catch (error) {
    console.error('Failed to create agent:', error);
    throw error;
  }
}

// Usage
const agent = await createAgent();
// ... use agent ...
await agent.stop();  // Cleanup
```

## Troubleshooting

**MCP server fails to start:**
- Check that the server command is correct
- Verify server is installed (`npx` will auto-install)
- Check environment variables and permissions

**Tools not appearing:**
- Enable `debugMode` to see tool listing
- Verify MCP server is responding to `listTools` request
- Check tool name sanitization (special characters removed)

**Tool invocation fails:**
- Check input parameter types match schema
- Verify MCP server is still running
- Review MCP server logs for errors

## Resources

- [MCP Specification](https://modelcontextprotocol.io/)
- [MCP SDK Documentation](https://github.com/modelcontextprotocol/sdk)
- [Available MCP Servers](https://github.com/modelcontextprotocol/servers)
