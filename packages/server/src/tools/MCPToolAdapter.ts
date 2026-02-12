/**
 * @fileoverview MCP Tool Adapter for SonicAgent
 * Converts MCP tools to SonicTool interface
 */

import { SonicTool, ToolSpec, ToolResult } from "./ToolInterface.js";
import { MCPTools, MCPToolsConfig } from "./MCPTools.js";

/**
 * Adapter that converts MCP server tools to SonicTool interface
 * Allows MCP tools to be used seamlessly with SonicAgent
 */
export class MCPToolAdapter implements SonicTool {
  private mcpTools: MCPTools;
  private mcpToolDef: any;
  private sanitizedName: string;

  constructor(
    sharedMCPTools: MCPTools,
    mcpToolDef: any
  ) {
    this.mcpTools = sharedMCPTools;
    this.mcpToolDef = mcpToolDef;
    this.sanitizedName = this.sanitizeName(mcpToolDef.name);
  }

  /**
   * Get tool specification for AWS Bedrock
   */
  getToolSpec(): ToolSpec {
    return {
      name: this.sanitizedName,
      description: this.sanitizeDescription(this.mcpToolDef.description || 'MCP tool'),
      inputSchema: {
        json: JSON.stringify({
          type: this.mcpToolDef.inputSchema?.type || "object",
          properties: this.mcpToolDef.inputSchema?.properties || {},
          required: this.mcpToolDef.inputSchema?.required || []
        })
      }
    };
  }

  /**
   * Execute the MCP tool
   */
  async execute(input: any): Promise<ToolResult> {
    try {
      const result = await this.mcpTools.invokeTool(this.mcpToolDef.name, input);

      // Handle different MCP response formats
      if (result.content && Array.isArray(result.content)) {
        const firstContent = result.content[0];
        
        if (firstContent.type === 'text') {
          return { text: firstContent.text };
        }
        
        if (firstContent.type === 'image') {
          return {
            type: 'image',
            data: firstContent.data,
            mimeType: firstContent.mimeType
          };
        }
      }

      // Default: return as-is
      return result;
    } catch (error) {
      console.error(`Error executing MCP tool ${this.mcpToolDef.name}:`, error);
      throw error;
    }
  }

  /**
   * Cleanup MCP connection
   * Note: Only the last tool should call terminate on shared connection
   */
  async terminate(): Promise<void> {
    // Shared connection - don't terminate here
    // Will be terminated when agent stops
  }

  /**
   * Sanitize tool name for AWS Bedrock constraints
   * Pattern: ([0-9a-zA-Z][_-]?){1,100}
   */
  private sanitizeName(name: string): string {
    if (!name) return 'default_tool';

    const sanitized = name
      .replace(/[^a-zA-Z0-9\s_-]/g, '')
      .replace(/\s+/g, '_')
      .replace(/[-_]+/g, '_')
      .replace(/^[^a-zA-Z0-9]/, '')
      .substring(0, 100);

    return sanitized || 'default_tool';
  }

  /**
   * Sanitize description to meet AWS constraints (≤1200 chars)
   */
  private sanitizeDescription(description: string): string {
    if (!description) return 'Tool description not available';
    if (description.length <= 1200) return description;

    const truncated = description.substring(0, 1180);
    const lastPeriod = truncated.lastIndexOf('.');
    const lastSpace = truncated.lastIndexOf(' ');

    if (lastPeriod > 1100) {
      return truncated.substring(0, lastPeriod + 1);
    } else if (lastSpace > 1100) {
      return truncated.substring(0, lastSpace) + '...';
    } else {
      return truncated + '...';
    }
  }
}

/**
 * Factory function to create SonicTools from MCP server
 * 
 * @param config MCP server configuration
 * @returns Object with tools array and cleanup function
 * 
 * @example
 * const { tools: mcpTools, cleanup } = await createToolsFromMCP({
 *   StdioClientTransport: {
 *     serverCommand: 'npx',
 *     serverArgs: ['@agent-infra/mcp-server-browser@latest']
 *   }
 * });
 * 
 * const agent = new SonicAgent({
 *   clientConfig: { ... },
 *   tools: [...mcpTools, new DateTimeTool()]
 * });
 * 
 * // Later, cleanup MCP connection
 * await cleanup();
 */
export async function createToolsFromMCP(config: MCPToolsConfig): Promise<{
  tools: SonicTool[];
  cleanup: () => Promise<void>;
}> {
  // Create single shared MCP connection
  const sharedMCPTools = new MCPTools(config);
  await sharedMCPTools.init();

  const toolDefs = await sharedMCPTools.listTools();
  const sonicTools: SonicTool[] = [];

  // Create adapters that share the same MCP connection
  for (const toolDef of toolDefs) {
    const adapter = new MCPToolAdapter(sharedMCPTools, toolDef);
    sonicTools.push(adapter);
  }

  return {
    tools: sonicTools,
    cleanup: async () => await sharedMCPTools.terminate()
  };
}
