/**
 * @fileoverview MCP Tools integration for SonicAgent
 * Connects to MCP servers and exposes their tools to AWS Bedrock Nova Sonic
 */

import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { StdioClientTransport as StdioClientTransportType } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Client as MCPClient } from "@modelcontextprotocol/sdk/client/index.js";

/**
 * Configuration for MCP server connection
 */
export interface MCPToolsConfig {
  serverName?: string;
  debugMode?: boolean;
  StdioClientTransport?: {
    serverCommand: string;
    serverArgs: string[];
    env?: Record<string, string>;
  };
  StreamableHTTPClientTransport?: {
    baseUrl: string;
  };
}

/**
 * Class to handle MCP server connections and tool invocations
 * Supports both stdio (local) and HTTP (remote) transports
 */
export class MCPTools {
  private debugMode = false;
  private mcpClient: MCPClient | undefined;
  private mcpTransport: StdioClientTransportType | StreamableHTTPClientTransport | undefined;
  private connectedOrConnecting = false;
  public serverName: string;

  constructor(private config: MCPToolsConfig) {
    this.debugMode = config.debugMode || false;
    this.serverName = this.deriveServerName();
  }

  /**
   * Derives server name from configuration
   */
  private deriveServerName(): string {
    if (this.config.serverName) {
      return this.config.serverName;
    }
    
    if (this.config.StdioClientTransport) {
      const command = this.config.StdioClientTransport.serverCommand;
      const fileName = command.split('/').pop() || command;
      const argsSuffix = this.config.StdioClientTransport.serverArgs.length > 0
        ? `-${this.config.StdioClientTransport.serverArgs.join('-').replace(/[^a-zA-Z0-9-]/g, '')}`
        : '';
      return `local-${fileName.replace(/\.[^/.]+$/, "")}-${argsSuffix}`;
    }

    if (this.config.StreamableHTTPClientTransport) {
      try {
        const url = new URL(this.config.StreamableHTTPClientTransport.baseUrl);
        return `remote-${url.hostname}`;
      } catch {
        return `remote-${Math.random().toString(36).substring(7)}`;
      }
    }

    return `unknown-${Math.random().toString(36).substring(7)}`;
  }

  /**
   * Initialize connection to MCP server
   */
  async init(): Promise<void> {
    if (this.connectedOrConnecting) {
      if (this.debugMode) {
        console.warn(`Already connected to MCP server: ${this.serverName}`);
      }
      return;
    }

    this.connectedOrConnecting = true;

    if (this.config.StdioClientTransport) {
      await this.connectToLocalMCPServer(
        this.config.StdioClientTransport.serverCommand,
        this.config.StdioClientTransport.serverArgs,
        this.config.StdioClientTransport.env
      );
    } else if (this.config.StreamableHTTPClientTransport) {
      await this.connectToRemoteMCPServer(this.config.StreamableHTTPClientTransport.baseUrl);
    } else {
      throw new Error("No valid MCP transport configuration provided");
    }
  }

  /**
   * Connect to local MCP server via stdio
   */
  private async connectToLocalMCPServer(
    serverCommand: string,
    serverArgs: string[],
    env?: Record<string, string>
  ): Promise<void> {
    if (this.debugMode) {
      console.log(`Connecting to local MCP server "${this.serverName}" with command:`, serverCommand, serverArgs);
    }

    const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
    this.mcpTransport = new StdioClientTransport({ command: serverCommand, args: serverArgs, env });
    this.mcpClient = new MCPClient({ name: `SonicAgent-MCP-${this.serverName}`, version: "1.0.0" });
    await this.mcpClient.connect(this.mcpTransport);

    if (this.debugMode) {
      console.log(`Successfully connected to local MCP server: ${this.serverName}`);
    }
  }

  /**
   * Connect to remote MCP server via HTTP
   */
  private async connectToRemoteMCPServer(url: string): Promise<void> {
    if (this.debugMode) {
      console.log(`Connecting to remote MCP server "${this.serverName}" with URL:`, url);
    }

    this.mcpTransport = new StreamableHTTPClientTransport(new URL(url));
    this.mcpClient = new MCPClient({ name: `SonicAgent-MCP-${this.serverName}`, version: "1.0.0" });
    await this.mcpClient.connect(this.mcpTransport);

    if (this.debugMode) {
      console.log(`Successfully connected to remote MCP server: ${this.serverName}`);
    }
  }

  /**
   * List available tools from MCP server
   */
  async listTools(): Promise<any[]> {
    if (!this.connectedOrConnecting) {
      await this.init();
    }

    if (!this.mcpClient) {
      throw new Error("Not connected to MCP server");
    }

    const result = await this.mcpClient.listTools();
    return result.tools;
  }

  /**
   * Invoke an MCP tool
   */
  async invokeTool(toolName: string, toolArguments: Record<string, any>): Promise<any> {
    if (!this.connectedOrConnecting) {
      await this.init();
    }

    if (!this.mcpClient) {
      throw new Error("Not connected to MCP server");
    }

    if (this.debugMode) {
      console.log(`Invoking MCP tool: ${toolName}`, toolArguments);
    }

    const callResult = await this.mcpClient.callTool({ name: toolName, arguments: toolArguments });
    const result = callResult["toolCallId"] ? callResult["output"] : callResult;

    if (this.debugMode) {
      console.log(`MCP tool result:`, result);
    }

    return result;
  }

  /**
   * Cleanup and close connections
   */
  async terminate(): Promise<void> {
    if (this.debugMode) {
      console.log(`Terminating MCP server: ${this.serverName}`);
    }

    this.connectedOrConnecting = false;

    if (this.mcpClient) {
      try {
        await this.mcpClient.close();
      } catch (error) {
        console.warn(`Failed to close MCP client for ${this.serverName}:`, error);
      }
      this.mcpClient = undefined;
    }

    if (this.mcpTransport) {
      try {
        await this.cleanupTransport();
      } catch (error) {
        console.warn(`Failed to close MCP transport for ${this.serverName}:`, error);
      }
      this.mcpTransport = undefined;
    }
  }

  /**
   * Cleanup transport resources
   */
  private async cleanupTransport(): Promise<void> {
    if (!this.mcpTransport) return;

    if (this.config.StdioClientTransport) {
      const stdioTransport = this.mcpTransport as any;
      if (stdioTransport.child) {
        stdioTransport.child.kill('SIGTERM');
      }
    }

    if (typeof (this.mcpTransport as any).close === 'function') {
      await (this.mcpTransport as any).close();
    }
  }
}
