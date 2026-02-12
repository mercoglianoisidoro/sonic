# SonicAgent Tools

Tools extend AWS Nova Sonic's capabilities by allowing the AI to execute specific functions during conversations.

## Overview

Tools enable the AI to:
- Access real-time information (weather, time, etc.)
- Perform calculations
- Query external APIs
- Execute system commands
- Integrate with MCP servers

```mermaid
graph TB
    subgraph "Conversation Flow"
        USER[User asks question]
        AI[AI decides to use tool]
        TOOL[Tool executes]
        RESULT[AI uses result]
        RESPONSE[AI responds to user]
    end
    
    USER --> AI
    AI --> TOOL
    TOOL --> RESULT
    RESULT --> RESPONSE
    
    style TOOL fill:#ffeb3b
```

## Architecture

### Tool Interface

Each tool implements the `SonicTool` interface:

```typescript
interface SonicTool {
  getToolSpec(): ToolSpec;                    // Tool definition for AWS Bedrock
  execute(input: any): Promise<ToolResult>;   // Tool execution logic
  terminate?(): Promise<void>;                // Optional cleanup
}
```

### Tool Execution Flow

```mermaid
sequenceDiagram
    participant User
    participant AI as AWS Bedrock
    participant Agent as SonicAgent
    participant Tool

    User->>AI: "What's the weather in Seattle?"
    AI->>AI: Analyze question
    AI->>Agent: toolUse(getWeatherTool)
    Agent->>Tool: execute({latitude: "47.6", longitude: "-122.3"})
    Tool->>Tool: Fetch weather data
    Tool->>Agent: {temperature: 15, conditions: "cloudy"}
    Agent->>AI: toolResult({temperature: 15, ...})
    AI->>AI: Incorporate result
    AI->>User: "It's 15°C and cloudy in Seattle"
```

## Built-in Tools

### DateTimeTool

Provides current date and time information.

**Tool Spec:**
```json
{
  "name": "getDateTimeTool",
  "description": "Get the current date and time",
  "inputSchema": {
    "type": "object",
    "properties": {}
  }
}
```

**Usage:**
```typescript
import { DateTimeTool } from '@sonic/server';

const agent = new SonicAgent({
  clientConfig: { region: 'us-east-1' },
  tools: [new DateTimeTool()]
});
```

**Example Conversation:**
```
User: "What time is it?"
AI: Uses getDateTimeTool
Tool returns: {date: "2025-12-09", time: "22:00:00", timezone: "UTC"}
AI: "It's 10:00 PM UTC on December 9th, 2025"
```

### WeatherTool

Fetches weather data from Open-Meteo API based on coordinates.

**Tool Spec:**
```json
{
  "name": "getWeatherTool",
  "description": "Get current weather for a location",
  "inputSchema": {
    "type": "object",
    "properties": {
      "latitude": {"type": "string"},
      "longitude": {"type": "string"}
    },
    "required": ["latitude", "longitude"]
  }
}
```

**Usage:**
```typescript
import { WeatherTool } from '@sonic/server';

const agent = new SonicAgent({
  clientConfig: { region: 'us-east-1' },
  tools: [new WeatherTool()]
});
```

**Example Conversation:**
```
User: "What's the weather in New York?"
AI: Determines coordinates (40.7, -74.0)
AI: Uses getWeatherTool
Tool returns: {temperature: 18, conditions: "partly cloudy"}
AI: "It's 18°C and partly cloudy in New York"
```

### MCPToolAdapter

Integrates Model Context Protocol (MCP) servers as tools.

See [MCP_INTEGRATION.md](./MCP_INTEGRATION.md) for details.

## Tool Registration

Tools are registered when creating a SonicAgent:

```typescript
import { SonicAgent, DateTimeTool, WeatherTool } from '@sonic/server';

const agent = new SonicAgent({
  clientConfig: { region: 'us-east-1', credentials },
  tools: [
    new DateTimeTool(),
    new WeatherTool(),
    new MyCustomTool()
  ]
});
```

**Registration Flow:**

```mermaid
graph LR
    subgraph "Agent Creation"
        CREATE[new SonicAgent]
        REG[Register Tools]
        SPEC[Get Tool Specs]
        SEND[Send to Bedrock]
    end
    
    CREATE --> REG
    REG --> SPEC
    SPEC --> SEND
    
    style REG fill:#ffeb3b
```

## Tool Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Registered: Agent created
    Registered --> Ready: Specs sent to Bedrock
    Ready --> Executing: AI calls tool
    Executing --> Ready: Result returned
    Ready --> Terminated: Agent stopped
    Terminated --> [*]
    
    note right of Executing
        Tool.execute() called
        Returns result to AI
    end note
    
    note right of Terminated
        Tool.terminate() called
        Cleanup resources
    end note
```

## Creating Custom Tools

### Step-by-Step Guide

1. **Create tool file** in this directory
2. **Implement SonicTool interface**
3. **Export from index.ts**
4. **Register with agent**

### Complete Example: Calculator Tool

**1. Create `CalculatorTool.ts`:**

```typescript
import { SonicTool, ToolSpec, ToolResult } from "./ToolInterface.js";

export class CalculatorTool implements SonicTool {
  /**
   * Define tool specification for AWS Bedrock
   */
  getToolSpec(): ToolSpec {
    return {
      name: "calculator",
      description: "Perform basic math calculations (add, subtract, multiply, divide)",
      inputSchema: {
        json: JSON.stringify({
          type: "object",
          properties: {
            operation: {
              type: "string",
              enum: ["add", "subtract", "multiply", "divide"],
              description: "The mathematical operation to perform"
            },
            a: {
              type: "number",
              description: "First number"
            },
            b: {
              type: "number",
              description: "Second number"
            }
          },
          required: ["operation", "a", "b"]
        })
      }
    };
  }

  /**
   * Execute the calculation
   */
  async execute(input: any): Promise<ToolResult> {
    const { operation, a, b } = input;
    
    // Validate input
    if (typeof a !== 'number' || typeof b !== 'number') {
      throw new Error('Both a and b must be numbers');
    }
    
    // Perform calculation
    let result: number;
    switch (operation) {
      case 'add':
        result = a + b;
        break;
      case 'subtract':
        result = a - b;
        break;
      case 'multiply':
        result = a * b;
        break;
      case 'divide':
        if (b === 0) {
          throw new Error('Cannot divide by zero');
        }
        result = a / b;
        break;
      default:
        throw new Error(`Unknown operation: ${operation}`);
    }
    
    return {
      result,
      operation,
      a,
      b
    };
  }
}
```

**2. Export from `index.ts`:**

```typescript
export { CalculatorTool } from './CalculatorTool.js';
```

**3. Register with agent:**

```typescript
import { SonicAgent } from '@sonic/server';
import { CalculatorTool } from './tools/CalculatorTool.js';

const agent = new SonicAgent({
  clientConfig: { region: 'us-east-1' },
  tools: [new CalculatorTool()]
});
```

**4. Test conversation:**

```
User: "What's 25 times 17?"
AI: Uses calculator tool
Tool input: {operation: "multiply", a: 25, b: 17}
Tool output: {result: 425, operation: "multiply", a: 25, b: 17}
AI: "25 times 17 equals 425"
```

### Advanced Example: API Tool

```typescript
import { SonicTool, ToolSpec, ToolResult } from "./ToolInterface.js";

export class CurrencyConverterTool implements SonicTool {
  private apiKey: string;
  
  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }
  
  getToolSpec(): ToolSpec {
    return {
      name: "convertCurrency",
      description: "Convert amount from one currency to another",
      inputSchema: {
        json: JSON.stringify({
          type: "object",
          properties: {
            amount: {
              type: "number",
              description: "Amount to convert"
            },
            from: {
              type: "string",
              description: "Source currency code (e.g., USD)"
            },
            to: {
              type: "string",
              description: "Target currency code (e.g., EUR)"
            }
          },
          required: ["amount", "from", "to"]
        })
      }
    };
  }
  
  async execute(input: any): Promise<ToolResult> {
    const { amount, from, to } = input;
    
    // Call external API
    const response = await fetch(
      `https://api.exchangerate.com/convert?from=${from}&to=${to}&amount=${amount}&apikey=${this.apiKey}`
    );
    
    if (!response.ok) {
      throw new Error(`API error: ${response.statusText}`);
    }
    
    const data = await response.json();
    
    return {
      amount,
      from,
      to,
      converted: data.result,
      rate: data.rate
    };
  }
  
  async terminate(): Promise<void> {
    // Cleanup if needed (close connections, etc.)
    console.log('Currency converter tool terminated');
  }
}
```

### Tool with State

```typescript
export class CounterTool implements SonicTool {
  private count: number = 0;
  
  getToolSpec(): ToolSpec {
    return {
      name: "counter",
      description: "Increment, decrement, or get counter value",
      inputSchema: {
        json: JSON.stringify({
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: ["increment", "decrement", "get", "reset"]
            }
          },
          required: ["action"]
        })
      }
    };
  }
  
  async execute(input: any): Promise<ToolResult> {
    const { action } = input;
    
    switch (action) {
      case 'increment':
        this.count++;
        break;
      case 'decrement':
        this.count--;
        break;
      case 'reset':
        this.count = 0;
        break;
    }
    
    return { count: this.count };
  }
  
  async terminate(): Promise<void> {
    this.count = 0;
  }
}
```

## Best Practices

- **Keep tools focused**: Each tool should do one thing well
- **Validate input**: Check input parameters before execution
- **Handle errors**: Throw descriptive errors for invalid inputs
- **Document schemas**: Provide clear descriptions in inputSchema
- **Cleanup resources**: Implement `terminate()` if tool holds resources
- **Async operations**: All execute methods must return Promises
