/**
 * @fileoverview Tool interface for SonicAgent
 * Defines the contract for registering and executing tools with AWS Bedrock Nova Sonic
 */

/**
 * Tool specification for AWS Bedrock protocol
 * Defines the tool's name, description, and input schema
 */
export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: {
    json: string;  // JSON string, not object
  };
}

/**
 * Result returned by tool execution
 */
export interface ToolResult {
  [key: string]: any;
}

/**
 * Tool to register with SonicAgent
 * Each tool must provide its specification and execution logic
 */
export interface SonicTool {
  /** Tool specification for AWS Bedrock */
  getToolSpec(): ToolSpec;
  
  /** Execute the tool with given input */
  execute(input: any): Promise<ToolResult>;
  
  /** Optional cleanup logic when agent stops */
  terminate?(): Promise<void>;
}
