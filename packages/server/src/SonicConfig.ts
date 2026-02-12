/**
 * SonicConfig - Configuration for SonicAgent
 * 
 * Reads configuration from a directory containing:
 * - config.json: Configuration data
 * - system-prompt.md: AI behavior instructions
 * 
 * Usage:
 * const config = new SonicConfig('/path/to/config');
 * const agent = await config.createAgent();
 */
import { readFileSync } from 'fs';
import { join } from 'path';

export interface MCPServerConfig {
    name: string;
    command: string;
    args: string[];
    env?: Record<string, string>;
    env_from_os?: boolean;
}

export interface ConfigData {
    aws?: {
        profile?: string;
        region?: string;
    };
    mcp?: {
        servers?: MCPServerConfig[];
    };
    tools?: {
        builtin?: string[];
    };
    [key: string]: any;
}

export class SonicConfig {
    private config: ConfigData;
    private systemPrompt: string;
    private _configDir: string;

    /**
     * Create a SonicConfig from a directory path
     * @param configDir - Path to directory containing config.json and system-prompt.md
     */
    constructor(configDir: string) {
        this._configDir = configDir;
        this.config = this.loadConfig();
        this.systemPrompt = this.loadSystemPrompt();
    }

    private loadConfig(): ConfigData {
        const configPath = join(this._configDir, 'config.json');
        try {
            const configData = readFileSync(configPath, 'utf-8');
            return JSON.parse(configData);
        } catch (error) {
            throw new Error(`Failed to load config from ${configPath}: ${error}`);
        }
    }

    private loadSystemPrompt(): string {
        const promptPath = join(this._configDir, 'system-prompt.md');
        try {
            return readFileSync(promptPath, 'utf-8');
        } catch (error) {
            throw new Error(`Failed to load system prompt from ${promptPath}: ${error}`);
        }
    }

    /**
     * Get raw configuration data
     */
    getConfig(): ConfigData {
        return this.config;
    }

    /**
     * Get system prompt text
     */
    getSystemPrompt(): string {
        return this.systemPrompt;
    }

    /**
     * Get system prompt with conversation history appended
     */
    getSystemPromptWithHistory(history: Array<{ role: 'user' | 'assistant'; text: string }>): string {
        if (history.length === 0) return this.systemPrompt;
        
        const historyText = '\n\n## Previous Conversation Context\n\n' +
            'Continue from where we left off. Here\'s what we discussed:\n\n' +
            history.map(msg => `${msg.role === 'user' ? 'User' : 'Assistant'}: ${msg.text}`).join('\n');
        
        return this.systemPrompt + historyText;
    }

    /**
     * Get config directory path
     */
    get configDir(): string {
        return this._configDir;
    }

    /**
     * Create tools array from configuration
     */
    async createTools(): Promise<any[]> {
        const { DateTimeTool, WeatherTool, createToolsFromMCP } = await import('./tools/index.js');
        
        const tools: any[] = [];

        // Load built-in tools
        const builtinTools = this.config.tools?.builtin || [];
        if (builtinTools.includes('datetime')) tools.push(new DateTimeTool());
        if (builtinTools.includes('weather')) tools.push(new WeatherTool());

        // Load MCP tools
        const mcpServers = this.config.mcp?.servers || [];
        if (mcpServers.length > 0) {
            const mcpToolsArrays = await Promise.all(
                mcpServers.map(server => {
                    const env = server.env_from_os 
                        ? { ...process.env as Record<string, string>, ...server.env }
                        : server.env;
                    
                    return createToolsFromMCP({
                        serverName: server.name,
                        debugMode: true,
                        StdioClientTransport: {
                            serverCommand: server.command,
                            serverArgs: server.args,
                            env
                        }
                    });
                })
            );
            const mcpTools = mcpToolsArrays.flatMap(result => result.tools);
            tools.push(...mcpTools);
        }

        return tools;
    }

    /**
     * Get AWS configuration for SonicAgent
     */
    getAWSConfig(): { profile?: string; region?: string } {
        return {
            profile: this.config.aws?.profile,
            region: this.config.aws?.region
        };
    }

    /**
     * Get audio output configuration
     */
    getAudioOutputConfig(): any {
        return this.config.audio?.output;
    }

    /**
     * Get audio input configuration
     */
    getAudioInputConfig(): any {
        return this.config.audio?.input;
    }

    /**
     * Get model configuration
     */
    getModelConfig(): { modelId?: string; inferenceConfig?: any } {
        return {
            modelId: this.config.model?.modelId,
            inferenceConfig: this.config.model?.inferenceConfig
        };
    }

    /**
     * Get timeout configuration
     */
    getTimeoutConfig(): { request?: number; session?: number } {
        return {
            request: this.config.timeouts?.request,
            session: this.config.timeouts?.session
        };
    }

    /**
     * Get HTTP/2 configuration
     */
    getHttp2Config(): { maxConcurrentStreams?: number } {
        return {
            maxConcurrentStreams: this.config.http2?.maxConcurrentStreams
        };
    }

    /**
     * Get queue configuration
     */
    getQueueConfig(): { maxSize?: number; chunksPerBatch?: number } {
        return {
            maxSize: this.config.queue?.maxSize,
            chunksPerBatch: this.config.queue?.chunksPerBatch
        };
    }
}
