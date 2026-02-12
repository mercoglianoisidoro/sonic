# Sonic Server Configuration

This directory contains configuration files for the AWS Nova Sonic voice chat server.

## Directory Structure

- `default/` - Default configuration (used when NODE_ENV is not set)
- `development/` - Development environment configuration
- `production/` - Production environment configuration

Each directory contains:
- `config.json` - Server and model configuration
- `system-prompt.md` - AI behavior instructions

## Available Voices

Amazon Nova Sonic supports the following voices:

| Language | Feminine Voice | Masculine Voice |
|----------|---------------|-----------------|
| English (US) | `tiffany` | `matthew` |
| English (GB) | `amy` | - |
| French | `ambre` | `florian` |
| Italian | `beatrice` | `lorenzo` |
| German | `greta` | `lennart` |
| Spanish | `lupe` | `carlos` |

## Configuration Examples

### Basic English Configuration

```json
{
  "aws": {
    "profile": "bedrock-test",
    "region": "us-east-1"
  },
  "audio": {
    "output": {
      "voiceId": "tiffany"
    }
  },
  "tools": {
    "builtin": ["datetime"]
  }
}
```

### Spanish Voice Configuration

```json
{
  "aws": {
    "profile": "bedrock-test",
    "region": "us-east-1"
  },
  "audio": {
    "output": {
      "voiceId": "carlos"
    }
  },
  "tools": {
    "builtin": ["datetime"]
  }
}
```

### French Voice with Custom Settings

```json
{
  "aws": {
    "profile": "bedrock-test",
    "region": "us-east-1"
  },
  "model": {
    "inferenceConfig": {
      "maxTokens": 512,
      "temperature": 0.8,
      "topP": 0.9
    }
  },
  "audio": {
    "output": {
      "voiceId": "ambre"
    }
  },
  "tools": {
    "builtin": ["datetime", "weather"]
  }
}
```

### Configuration with MCP Server

```json
{
  "aws": {
    "profile": "bedrock-test",
    "region": "us-east-1"
  },
  "audio": {
    "output": {
      "voiceId": "matthew"
    }
  },
  "mcp": {
    "servers": [
      {
        "name": "browser-mcp",
        "command": "npx",
        "args": ["@agent-infra/mcp-server-browser@latest"],
        "env_from_os": true
      }
    ]
  },
  "tools": {
    "builtin": ["datetime"]
  }
}
```

## Full Configuration Options

```json
{
  "aws": {
    "profile": "bedrock-test",
    "region": "us-east-1"
  },
  "model": {
    "modelId": "amazon.nova-sonic-v1:0",
    "inferenceConfig": {
      "maxTokens": 1024,
      "temperature": 0.7,
      "topP": 0.9
    }
  },
  "audio": {
    "input": {
      "audioType": "SPEECH",
      "encoding": "base64",
      "mediaType": "audio/lpcm",
      "sampleRateHertz": 16000,
      "sampleSizeBits": 16,
      "channelCount": 1
    },
    "output": {
      "audioType": "SPEECH",
      "encoding": "base64",
      "mediaType": "audio/lpcm",
      "sampleRateHertz": 24000,
      "sampleSizeBits": 16,
      "channelCount": 1,
      "voiceId": "tiffany"
    }
  },
  "timeouts": {
    "request": 300000,
    "session": 300000
  },
  "http2": {
    "maxConcurrentStreams": 20
  },
  "queue": {
    "maxSize": 200,
    "chunksPerBatch": 5
  },
  "mcp": {
    "servers": []
  },
  "tools": {
    "builtin": ["datetime"],
    "datetime": {
      "timezone": "Europe/Paris",
      "locale": "en-US"
    }
  }
}
```

## Language Configuration

The model automatically detects and responds in the language you speak. To enforce a specific language, add instructions in the `system-prompt.md` file:

**For French:**
```markdown
You are a friendly voice assistant. Always respond in French.
```

**For Spanish:**
```markdown
You are a friendly voice assistant. Always respond in Spanish.
```

Make sure to use a matching voice ID for the language you want.

## Environment Variables

Set the environment to use different configurations:

```bash
# Use default configuration
npm start

# Use development configuration
NODE_ENV=development npm start

# Use production configuration
NODE_ENV=production npm start
```
