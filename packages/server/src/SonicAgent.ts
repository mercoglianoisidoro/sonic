/**
 * @fileoverview Self-contained AI agent for AWS Nova Sonic
 * Direct AWS Bedrock integration with embedded streaming logic
 */

import {
  BedrockRuntimeClient,
  BedrockRuntimeClientConfig,
  InvokeModelWithBidirectionalStreamCommand
} from "@aws-sdk/client-bedrock-runtime";
import { fromIni } from "@aws-sdk/credential-providers";
import { NodeHttp2Handler, NodeHttp2HandlerOptions } from "@smithy/node-http-handler";
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Subject, firstValueFrom, take } from "rxjs";
import { InferenceConfig } from "./types.js";
import {
  DefaultAudioInputConfiguration,
  DefaultAudioOutputConfiguration,
  DefaultSystemPrompt,
  DefaultTextConfiguration,
  DEFAULT_MODEL_ID,
  DEFAULT_REQUEST_TIMEOUT,
  DEFAULT_SESSION_TIMEOUT,
  DEFAULT_MAX_CONCURRENT_STREAMS,
  DEFAULT_MAX_QUEUE_SIZE,
  DEFAULT_CHUNKS_PER_BATCH,
  CONTENT_END_DELAY,
  PROMPT_END_DELAY,
  SESSION_END_DELAY,
  AWS_STREAM_MAX_DURATION,
} from "./consts.js";
import { SonicTool } from "./tools/index.js";

/** Event wrapper for AWS Sonic protocol */
interface SonicEvent {
  event: Record<string, any>;
}

/** Configuration for SonicAgent */
export interface SonicAgentConfig {
  /** AWS Bedrock client configuration (region, credentials) */
  clientConfig: Partial<BedrockRuntimeClientConfig>;
  /** HTTP/2 handler options (timeouts, streams) */
  requestHandlerConfig?: NodeHttp2HandlerOptions;
  /** AI model parameters (maxTokens, temperature, topP) */
  inferenceConfig?: InferenceConfig;
  /** AWS Bedrock model ID (defaults to Nova Sonic v1.0) */
  modelId?: string;
  /** System prompt for agent behavior (string or path to markdown file) */
  systemPrompt?: string;
  /** Path to markdown file containing system prompt */
  systemPromptFile?: string;
  /** Audio input configuration (sample rate, encoding) */
  audioConfig?: typeof DefaultAudioInputConfiguration;
  /** Audio output configuration (sample rate, encoding, voiceId) */
  audioOutputConfig?: typeof DefaultAudioOutputConfiguration;
  /** Text configuration (media type) */
  textConfig?: typeof DefaultTextConfiguration;
  /** Tools to register with the agent */
  tools?: SonicTool[];
}

/** SonicConfig interface for dependency injection */
export interface ISonicConfig {
  getSystemPrompt(): string;
  getSystemPromptWithHistory?(history: Array<{ role: 'user' | 'assistant'; text: string }>): string;
  createTools(): Promise<SonicTool[]>;
  getAWSConfig(): { profile?: string; region?: string };
  getAudioOutputConfig(): any;
  getAudioInputConfig(): any;
  getModelConfig(): { modelId?: string; inferenceConfig?: any };
  getTimeoutConfig(): { request?: number; session?: number };
  getHttp2Config(): { maxConcurrentStreams?: number };
  getQueueConfig(): { maxSize?: number; chunksPerBatch?: number };
}

/**
 * Event handlers for agent responses and lifecycle
 * 
 * @example
 * agent.on({
 *   onTextDelta: (text) => console.log('AI:', text),
 *   onAudioDelta: (audio) => playAudio(audio),
 *   onError: (error) => console.error(error)
 * });
 */
export interface SonicAgentEventHandlers {
  /**
   * Called when AI generates text response chunks
   * Fired multiple times as text streams in
   * @param text - Text chunk from AI response
   * @example
   * onTextDelta: (text) => {
   *   console.log('AI says:', text);
   *   document.getElementById('transcript').textContent += text;
   * }
   */
  onTextDelta?: (text: string) => void;

  /**
   * Called when AI generates audio response chunks
   * Fired multiple times as audio streams in
   * @param audio - PCM audio buffer (24kHz, 16-bit, mono, base64 encoded)
   * @example
   * onAudioDelta: (audio) => {
   *   audioPlayer.play(audio);
   * }
   */
  onAudioDelta?: (audio: Buffer) => void;

  /**
   * Called when AI needs to use a tool
   * Return tool result to send back to AI
   * If not provided, built-in tools (date/time, weather) are used
   * @param toolName - Name of the tool to invoke
   * @param toolInput - Input parameters for the tool
   * @param toolUseId - Unique ID for this tool use request
   * @returns Tool result object or undefined to use built-in tools
   * @example
   * onToolUse: async (toolName, toolInput, toolUseId) => {
   *   if (toolName === 'get_weather') {
   *     return await fetchWeather(toolInput.location);
   *   }
   *   // Return undefined to use built-in tools
   * }
   */
  onToolUse?: (toolName: string, toolInput: any, toolUseId: string) => Promise<any>;

  /**
   * Called when an error occurs
   * Agent automatically cleans up after errors
   * @param error - Error object with message and stack trace
   * @example
   * onError: (error) => {
   *   console.error('Agent error:', error.message);
   *   showErrorToUser(error.message);
   * }
   */
  onError?: (error: Error) => void;
  /**
   * Called when an interruption (user barge-in) is detected by AWS
   * @param data - Interruption event details
   */
  onInterruption?: (data: any) => void;

  /**
   * Called when agent session starts successfully
   * Fired after AWS Bedrock connection is established
   * @example
   * onSessionStart: () => {
   *   console.log('Agent ready');
   *   enableMicrophone();
   * }
   */
  onSessionStart?: () => void;

  /**
   * Called when agent session ends
   * Fired after cleanup is complete
   * @example
   * onSessionEnd: () => {
   *   console.log('Agent stopped');
   *   disableMicrophone();
   * }
   */
  onSessionEnd?: () => void;

  /**
   * Called when AWS stream is approaching maximum duration
   * Fired 30 seconds before proactive restart
   * Server should save history and prepare for seamless transition
   * @example
   * onStreamExpiring: () => {
   *   console.log('Stream expiring soon - preparing restart');
   *   saveConversationHistory();
   * }
   */
  onStreamExpiring?: () => void;

  /**
   * Called when AI starts generating a completion
   * Fired once per AI response
   * @param data - Completion metadata
   * @example
   * onCompletionStart: (data) => {
   *   console.log('AI is responding...');
   * }
   */
  onCompletionStart?: (data: any) => void;

  /**
   * Called when a new content block starts
   * Used to track speaker (USER vs ASSISTANT)
   * @param data - Content metadata including role ('USER' | 'ASSISTANT')
   * @example
   * onContentStart: (data) => {
   *   if (data.role === 'USER') {
   *     console.log('User transcription:');
   *   } else if (data.role === 'ASSISTANT') {
   *     console.log('AI response:');
   *   }
   * }
   */
  onContentStart?: (data: any) => void;

  /**
   * Called when a content block ends
   * Marks completion of a message from user or assistant
   * @param data - Content metadata
   * @example
   * onContentEnd: (data) => {
   *   console.log('Message complete');
   * }
   */
  onContentEnd?: (data: any) => void;

  /**
   * Called with token usage statistics
   * Fired periodically during conversation
   * @param data - Usage metrics (input tokens, output tokens)
   * @example
   * onUsageEvent: (data) => {
   *   console.log('Tokens used:', data.inputTokens + data.outputTokens);
   * }
   */
  onUsageEvent?: (data: any) => void;

  /**
   * Called when tool result is sent back to AI
   * Fired after tool execution completes
   * @param data - Tool result metadata
   * @example
   * onToolResult: (data) => {
   *   console.log('Tool result sent to AI');
   * }
   */
  onToolResult?: (data: any) => void;
}

/**
 * Self-contained AI agent for single-agent use cases
 * Handles AWS Bedrock bidirectional streaming, audio buffering, and tool use
 * 
 * What is a Session in SonicAgent?
 * A session represents an AWS Bedrock conversation context with Nova Sonic.
 * It includes:
 * - AI inference configuration (temperature, maxTokens, etc.)
 * - System prompt that defines AI behavior
 * - Tool configuration (date/time, weather tools)
 * - Audio/text input/output settings
 * - Conversation history and state
 * 
 * Session Lifecycle:
 * 1. setupSession() - Initialize AWS Bedrock conversation context
 * 2. Bidirectional streaming - Real-time audio/text exchange
 * 3. cleanup() - Terminate AWS connection and clear state
 * 
 * This is different from server-side session management - this session
 * exists purely within AWS Bedrock for maintaining conversation context.
 * 
 * @example
 * const agent = new SonicAgent({ clientConfig: { region: 'us-east-1', credentials } });
 * agent.on({ onTextDelta: (text) => console.log(text) });
 * await agent.start();  // Creates AWS Bedrock session
 * agent.streamAudio(audioBuffer);
 * await agent.stop();   // Destroys AWS Bedrock session
 */
export class SonicAgent {
  /** AWS Bedrock client for bidirectional streaming */
  private bedrockClient!: BedrockRuntimeClient;
  /** Unique session identifier for this SonicAgent instance (not AWS session ID) */
  private sessionId: string;
  /** Prompt name for AWS Sonic protocol */
  private promptName: string;
  /** Audio content identifier for streaming */
  private audioContentId: string;
  /** Agent active state flag */
  private isActive = false;
  /** Agent configuration */
  private config: SonicAgentConfig;
  /** Registered event handlers */
  private handlers: SonicAgentEventHandlers = {};
  /** Registered tools */
  private tools: Map<string, SonicTool> = new Map();
  /** Track tool calls with same input to detect loops (with timestamps) */
  private toolCallHistory: Map<string, Array<{ inputHash: string; timestamp: number }>> = new Map();
  private readonly MAX_SAME_TOOL_CALLS = 10;
  private readonly TOOL_LOOP_WINDOW_MS = 3000; // 3 seconds

  /** Event queue for AWS Sonic protocol */
  private eventQueue: SonicEvent[] = [];
  /** Signal for queue updates */
  private queueSignal = new Subject<void>();
  /** Signal for stream closure */
  private closeSignal = new Subject<void>();
  /** Audio buffer queue (max 200 chunks) */
  private audioBufferQueue: Buffer[] = [];
  /** Audio processing lock flag */
  private isProcessingAudio = false;
  /** Maximum audio queue size */
  private maxQueueSize = DEFAULT_MAX_QUEUE_SIZE;
  /** Last activity timestamp for watchdog */
  private lastActivityTime = Date.now();
  /** Track if AWS is actively generating content */
  private isGenerating = false;
  /** Track if tool is currently executing */
  private isToolExecuting = false;
  /** Track if we sent a tool result and are waiting for AI response */
  private isWaitingForToolResponse = false;
  /** Track if user initiated stop (not an error) */
  private isStopping = false;
  /** Watchdog timer */
  private watchdogTimer?: NodeJS.Timeout;
  /** Stream duration timer (proactive restart) */
  private streamDurationTimer?: NodeJS.Timeout;
  /** Stream start time for duration tracking */
  private streamStartTime = Date.now();
  /** Flag to track if we're in recovery */
  private isRecovering = false;
  /** Empty content block counter for stream degradation detection */
  private emptyContentBlockCount = 0;
  /** Track if current content block has content */
  private currentBlockHasContent = false;
  /** Track if we received text and are waiting for audio */
  private isWaitingForAudioAfterText = false;
  /** Timestamp when text was received (for audio timeout) */
  private textReceivedTime = 0;
  /** Count of tool calls in this session (for adaptive restart timing) */
  private sessionToolCallCount = 0;
  /** Track loop-breaking messages sent per tool */
  private loopBreakingMessagesSent = new Map<string, number>();
  /** Track if audio content was started (for cleanup) */
  private isAudioContentStartSent = false;
  /** Track if prompt was started (for cleanup) */
  private isPromptStartSent = false;
  /** Track if cleanup is in progress (prevent duplicate) */
  private isCleanupInProgress = false;
  /** Pending tool use (wait for contentEnd before processing) */
  private pendingToolUse: any = null;
  /** Track if a restart is pending completion of current response */
  private isRestartPending = false;

  private sonicConfig?: ISonicConfig;
  private conversationHistory?: Array<{ role: 'user' | 'assistant'; text: string }>;

  /**
   * Create a new AI agent instance
   * @param config Agent configuration or SonicConfig instance
   * @param conversationHistory Optional conversation history for context restoration
   */
  constructor(config: SonicAgentConfig | ISonicConfig, conversationHistory?: Array<{ role: 'user' | 'assistant'; text: string }>) {
    this.conversationHistory = conversationHistory;

    // Check if config is SonicConfig instance
    if ('createTools' in config && 'getSystemPrompt' in config) {
      this.sonicConfig = config;
      this.config = {} as SonicAgentConfig; // Will be populated in start()
    } else {
      this.config = config as SonicAgentConfig;

      // Load system prompt from file if specified
      if (this.config.systemPromptFile) {
        try {
          this.config.systemPrompt = readFileSync(this.config.systemPromptFile, 'utf-8');
        } catch (error) {
          throw new Error(`Failed to load system prompt from ${this.config.systemPromptFile}: ${error}`);
        }
      }
    }

    this.sessionId = 'agent-' + Date.now() + '-' + Math.random().toString(36).substring(7);
    this.promptName = randomUUID();
    this.audioContentId = randomUUID();

    // Only initialize Bedrock client if using direct config (not SonicConfig)
    if (!this.sonicConfig) {
      const nodeHttp2Handler = new NodeHttp2Handler({
        requestTimeout: DEFAULT_REQUEST_TIMEOUT,
        sessionTimeout: DEFAULT_SESSION_TIMEOUT,
        disableConcurrentStreams: false,
        maxConcurrentStreams: DEFAULT_MAX_CONCURRENT_STREAMS,
        ...this.config.requestHandlerConfig,
      });

      this.bedrockClient = new BedrockRuntimeClient({
        ...this.config.clientConfig,
        region: this.config.clientConfig.region || "us-east-1",
        requestHandler: nodeHttp2Handler
      });

      // Register tools
      if (this.config.tools) {
        this.config.tools.forEach(tool => {
          const spec = tool.getToolSpec();
          this.tools.set(spec.name.toLowerCase(), tool);
        });
      }
    }
  }

  /**
   * Register event handlers (chainable)
   * @param handlers Event callbacks for text, audio, tools, errors
   * @returns this for chaining
   */
  on(handlers: SonicAgentEventHandlers): SonicAgent {
    this.handlers = { ...this.handlers, ...handlers };
    return this;
  }

  /**
   * Start the agent and create AWS Bedrock session
   * 
   * Initializes the conversation context with AWS Nova Sonic by:
   * 1. Setting up the AWS Bedrock session (setupSession)
   * 2. Starting bidirectional streaming connection
   * 3. Preparing for real-time audio/text exchange
   * 
   * @throws Error if agent already started
   */
  async start(): Promise<void> {
    if (this.isActive) {
      throw new Error('Agent already started');
    }

    // Initialize from SonicConfig if provided
    if (this.sonicConfig) {
      const awsConfig = this.sonicConfig.getAWSConfig();
      const tools = await this.sonicConfig.createTools();
      const audioOutputConfig = this.sonicConfig.getAudioOutputConfig();
      const audioInputConfig = this.sonicConfig.getAudioInputConfig();
      const modelConfig = this.sonicConfig.getModelConfig();
      const timeoutConfig = this.sonicConfig.getTimeoutConfig();
      const http2Config = this.sonicConfig.getHttp2Config();
      const queueConfig = this.sonicConfig.getQueueConfig();

      // Get system prompt with history if available
      const systemPrompt = this.conversationHistory && this.conversationHistory.length > 0 && this.sonicConfig.getSystemPromptWithHistory
        ? this.sonicConfig.getSystemPromptWithHistory(this.conversationHistory)
        : this.sonicConfig.getSystemPrompt();

      this.config = {
        clientConfig: {
          region: awsConfig.region || 'us-east-1',
          credentials: awsConfig.profile ? fromIni({ profile: awsConfig.profile }) : undefined
        },
        systemPrompt,
        modelId: modelConfig.modelId,
        inferenceConfig: modelConfig.inferenceConfig,
        audioConfig: audioInputConfig ? { ...DefaultAudioInputConfiguration, ...audioInputConfig } : undefined,
        audioOutputConfig: audioOutputConfig ? { ...DefaultAudioOutputConfiguration, ...audioOutputConfig } : undefined,
        requestHandlerConfig: {
          requestTimeout: timeoutConfig.request,
          sessionTimeout: timeoutConfig.session,
          maxConcurrentStreams: http2Config.maxConcurrentStreams
        },
        tools
      };

      // Set queue config
      if (queueConfig.maxSize) this.maxQueueSize = queueConfig.maxSize;

      // Initialize Bedrock client
      const nodeHttp2Handler = new NodeHttp2Handler({
        requestTimeout: timeoutConfig.request || DEFAULT_REQUEST_TIMEOUT,
        sessionTimeout: timeoutConfig.session || DEFAULT_SESSION_TIMEOUT,
        disableConcurrentStreams: false,
        maxConcurrentStreams: http2Config.maxConcurrentStreams || DEFAULT_MAX_CONCURRENT_STREAMS
      });

      this.bedrockClient = new BedrockRuntimeClient({
        ...this.config.clientConfig,
        region: this.config.clientConfig.region || "us-east-1",
        requestHandler: nodeHttp2Handler
      });

      // Register tools
      tools.forEach(tool => {
        const spec = tool.getToolSpec();
        this.tools.set(spec.name.toLowerCase(), tool);
      });
    }

    this.isActive = true;
    this.lastActivityTime = Date.now();
    this.streamStartTime = Date.now();
    this.startWatchdog();
    this.startStreamDurationTimer();
    this.setupSession();
    this.initiateBidirectionalStream(); // Non-blocking
    this.handlers.onSessionStart?.();

    if (this.config.systemPrompt) {
      console.log(`[Context] System Prompt Length: ${this.config.systemPrompt.length} chars`);
      console.log(`[Context] System Prompt Preview: ${this.config.systemPrompt.substring(0, 200)}...`);
      const hasHistory = this.config.systemPrompt.includes('Previous Conversation Context');
      console.log(`[Context] Contains History Marker: ${hasHistory}`);
    }
  }

  /**
   * Start stream duration timer for proactive restart
   * AWS Bedrock has undocumented connection duration limit (~5-10 min)
   * Improvement #5: Shorter restart for tool-heavy sessions (2.5 min vs 3 min)
   */
  private startStreamDurationTimer(): void {
    // Improvement #5: Use shorter timeout for tool-heavy sessions
    const baseTimeout = AWS_STREAM_MAX_DURATION; // 3 minutes
    const toolHeavyTimeout = 150000; // 2.5 minutes for tool-heavy sessions
    
    // Check periodically if we should use shorter timeout
    const checkAndRestart = () => {
      const duration = Math.floor((Date.now() - this.streamStartTime) / 1000);
      const timeSinceActivity = Date.now() - this.lastActivityTime;
      const idleThreshold = 30000; // 30 seconds
      
      // Improvement #5: Tool-heavy sessions get shorter timeout
      const effectiveTimeout = this.sessionToolCallCount >= 3 ? toolHeavyTimeout : baseTimeout;
      const streamDuration = Date.now() - this.streamStartTime;
      
      if (streamDuration < effectiveTimeout) {
        // Not yet at timeout, schedule next check
        const remainingTime = effectiveTimeout - streamDuration;
        this.streamDurationTimer = setTimeout(checkAndRestart, Math.min(remainingTime, 10000));
        return;
      }

      console.log(`[Stream] Approaching AWS duration limit (${duration}s, toolCalls=${this.sessionToolCallCount}) - checking for restart. Idle: ${Math.floor(timeSinceActivity / 1000)}s`);

      // Notify handler to save history and prepare restart
      this.handlers.onStreamExpiring?.();

      // Only restart if conversation is idle (no activity for 30+ seconds)
      if (timeSinceActivity < idleThreshold || this.isGenerating || this.isToolExecuting || this.isWaitingForToolResponse) {
        console.log('[Stream] Conversation still active - delaying restart');
        // Re-check every 5 seconds until idle or hard limit
        const checkInterval = setInterval(() => {
          const newTimeSinceActivity = Date.now() - this.lastActivityTime;
          const newDuration = Math.floor((Date.now() - this.streamStartTime) / 1000);

          if (!this.isActive) {
            clearInterval(checkInterval);
            return;
          }

          if (newTimeSinceActivity >= idleThreshold && !this.isGenerating && !this.isToolExecuting && !this.isWaitingForToolResponse) {
            console.log(`[Stream] Conversation now idle (${Math.floor(newTimeSinceActivity / 1000)}s) - safe to restart`);
            clearInterval(checkInterval);
            this.triggerProactiveRestart(newDuration);
          } else if (newDuration > 300) { // Hard limit at 5 minutes
            console.log('[Stream] Hard limit reached (300s) - forcing restart');
            clearInterval(checkInterval);
            this.triggerProactiveRestart(newDuration);
          }
        }, 5000);
      } else {
        // Already idle, restart immediately
        console.log('[Stream] Conversation idle - safe to restart immediately');
        this.triggerProactiveRestart(duration);
      }
    };
    
    // Start initial check after base timeout
    this.streamDurationTimer = setTimeout(checkAndRestart, baseTimeout);
  }

  /** Trigger the actual restart sequence */
  private triggerProactiveRestart(duration: number): void {
    // Guard against duplicate restart attempts
    if (!this.isActive) {
      console.log(`[Stream] Restart already in progress or stream inactive - skipping duplicate restart`);
      return;
    }

    console.log(`[Stream] Triggering proactive restart (duration: ${duration}s)`);

    const restartError = new Error('Proactive stream restart - approaching AWS duration limit');
    (restartError as any).errorType = 'StreamRestartRequired';
    (restartError as any).isRetryable = true;
    (restartError as any).duration = duration;

    // USE STOP() to ensure sessionEnd is sent to AWS
    this.stop().catch(err => console.error('Error during proactive restart stop:', err));

    this.handlers.onError?.(restartError);
  }

  /**
   * Start watchdog timer to detect frozen streams
   * Uses adaptive timeouts based on current activity:
   * - Tool execution: 30s (tools may be slow)
   * - Generating content: 10s (AWS processing)
   * - Idle: 5s (fast detection)
   */
  private startWatchdog(): void {
    console.log('[Watchdog] Starting watchdog timer');
    let logCounter = 0; // Log state every N cycles
    this.watchdogTimer = setInterval(() => {
      if (!this.isActive) return; // Skip if agent stopped
      
      const timeSinceActivity = Date.now() - this.lastActivityTime;
      const streamAge = Math.floor((Date.now() - this.streamStartTime) / 1000);

      // Log state every 5 cycles (10 seconds) for debugging
      logCounter++;
      if (logCounter >= 5) {
        logCounter = 0;
        console.log(`[Watchdog] State: isToolExecuting=${this.isToolExecuting}, isWaitingForToolResponse=${this.isWaitingForToolResponse}, isGenerating=${this.isGenerating}, isWaitingForAudioAfterText=${this.isWaitingForAudioAfterText}, timeSinceActivity=${Math.floor(timeSinceActivity / 1000)}s, streamAge=${streamAge}s`);
      }

      // Text-without-audio detection DISABLED
      // AWS can legitimately take 30+ seconds to generate audio after text
      // The idle timeout (45s) will catch truly stuck streams
      // Keeping the tracking variables for potential future use with longer timeout

      // Adaptive timeout based on current state
      // Improvement #1: Reduced idle timeout from 120s to 45s
      const timeout = this.isToolExecuting ? 30000 :       // Tools need time (30s)
        this.isWaitingForToolResponse ? 20000 :            // Waiting for AI after tool (20s)
          this.isGenerating ? 25000 :                        // Generation moderate (25s)
            45000;                                            // Idle detection (45s) - reduced from 120s

      if (timeSinceActivity > timeout) {
        const state = this.isToolExecuting ? 'tool execution' :
          this.isWaitingForToolResponse ? 'waiting for AI after tool' :
            this.isGenerating ? 'generating' : 'idle';
        console.error(`[Watchdog] Stream stuck for ${Math.floor(timeSinceActivity / 1000)}s during ${state} (streamAge=${streamAge}s) - forcing cleanup`);
        this.triggerStuckStreamRecovery(state, streamAge);
      }
    }, 2000); // Check every 2 seconds
  }

  /** Improvement #6: Centralized stuck stream recovery with logging */
  private triggerStuckStreamRecovery(state: string, streamAge: number): void {
    console.log(`[Recovery] Triggering recovery - state: ${state}, streamAge: ${streamAge}s, toolCalls: ${this.sessionToolCallCount}`);
    
    // Stream is stuck - try graceful stop first to clear AWS state
    this.stop().catch(err => {
      console.error('Error stopping stuck stream:', err);
      this.cleanup(); // Fallback if stop fails
    });

    const timeoutError = new Error(`Stream timeout - ${state}`);
    (timeoutError as any).errorType = 'TimeoutException';
    (timeoutError as any).isRetryable = true;
    (timeoutError as any).streamAge = streamAge;
    (timeoutError as any).state = state;
    (timeoutError as any).toolCallCount = this.sessionToolCallCount;

    this.handlers.onError?.(timeoutError);
  }

  /**
   * Setup AWS Bedrock session with conversation context
   * 
   * Creates the initial conversation state by sending AWS Bedrock protocol events:
   * 1. sessionStart - Initialize AI with inference configuration
   * 2. promptStart - Configure tools and input/output formats
   * 3. System prompt - Send initial AI instructions (contentStart/textInput/contentEnd)
   * 4. Audio stream setup - Prepare for real-time voice input
   * 
   * This establishes the complete conversation context that AWS Nova Sonic
   * needs to provide intelligent voice responses with tool access.
   */
  private setupSession(): void {
    const inferenceConfig = this.config.inferenceConfig ?? {
      maxTokens: 1024,
      topP: 0.9,
      temperature: 0.7,
    };

    // Event 1: sessionStart - Initialize AWS Bedrock conversation with AI parameters
    // Required first event to establish session and configure model behavior (temperature, maxTokens, topP)
    this.addToQueue({ event: { sessionStart: { inferenceConfiguration: inferenceConfig } } });

    // Event 2: promptStart - Configure conversation capabilities and available tools
    // Defines what the AI can do: text output, audio output, tool use
    // Must come after sessionStart and before any content
    const toolSpecs = Array.from(this.tools.values()).map(tool => ({
      toolSpec: tool.getToolSpec()
    }));

    this.addToQueue({
      event: {
        promptStart: {
          promptName: this.promptName,
          textOutputConfiguration: { mediaType: "text/plain" },
          audioOutputConfiguration: this.config.audioOutputConfig || DefaultAudioOutputConfiguration,
          toolUseOutputConfiguration: { mediaType: "application/json" },
          toolConfiguration: {
            tools: toolSpecs
          },
        },
      }
    });
    this.isPromptStartSent = true;

    // Events 3-5: Send system prompt to define AI personality and behavior
    // System prompt is sent as a complete content block: contentStart → textInput → contentEnd
    const textPromptID = randomUUID();

    // Event 3: contentStart - Begin system prompt content block
    // Type TEXT, role SYSTEM, non-interactive (AI cannot respond to this directly)
    this.addToQueue({
      event: {
        contentStart: {
          promptName: this.promptName,
          contentName: textPromptID,
          type: "TEXT",
          interactive: false,
          role: "SYSTEM",
          textInputConfiguration: this.config.textConfig || DefaultTextConfiguration,
        },
      }
    });

    // Event 4: textInput - Send actual system prompt text
    // Contains instructions that define how the AI should behave (e.g., "You are a helpful assistant")
    this.addToQueue({
      event: {
        textInput: {
          promptName: this.promptName,
          contentName: textPromptID,
          content: this.config.systemPrompt || DefaultSystemPrompt,
        },
      }
    });

    // Event 5: contentEnd - Close system prompt content block
    // Signals that system prompt is complete and AI can process it
    this.addToQueue({
      event: {
        contentEnd: {
          promptName: this.promptName,
          contentName: textPromptID,
        },
      }
    });

    // Event 6: contentStart - Begin audio input stream for user voice
    // Type AUDIO, role USER, interactive (AI will respond to this)
    // This stream stays open for continuous audio input until explicitly closed
    this.addToQueue({
      event: {
        contentStart: {
          promptName: this.promptName,
          contentName: this.audioContentId,
          type: "AUDIO",
          interactive: true,
          role: "USER",
          audioInputConfiguration: this.config.audioConfig || DefaultAudioInputConfiguration,
        },
      }
    });
    this.isAudioContentStartSent = true;
  }

  /**
   * Add AWS Bedrock protocol event to queue and notify stream iterator
   * 
   * This is the core method for sending events to AWS Nova Sonic.
   * Events are queued and sent asynchronously via bidirectional stream.
   * 
   * Flow:
   * 1. Guard check - Skip if agent stopped
   * 2. Push event to queue - Store for async processing
   * 3. Signal iterator - Wake up stream to send event to AWS
   * 
   * Event Types:
   * - sessionStart: Initialize conversation with AI config
   * - promptStart: Configure tools and output formats
   * - contentStart: Begin content block (text/audio/tool)
   * - textInput: Send text content
   * - audioInput: Send audio chunk (base64 PCM)
   * - toolResult: Return tool execution result
   * - contentEnd: Close content block
   * - promptEnd: End prompt (before stopping)
   * - sessionEnd: Terminate AWS connection
   * 
   * @param event AWS Bedrock protocol event to send
   */
  private addToQueue(event: SonicEvent): void {
    if (!this.isActive) return;
    try {
      this.eventQueue.push(event);
      this.queueSignal.next();
    } catch (error) {
      console.error('Error adding event to queue:', error);
    }
  }

  /**
   * Create async iterable for bidirectional streaming with AWS Bedrock
   * 
   * This method implements the async iterator pattern that AWS SDK uses to pull
   * events from our queue and send them to AWS Bedrock Nova Sonic.
   * 
   * How It Works:
   * 1. AWS SDK calls next() repeatedly to get events
   * 2. If queue is empty, iterator waits (blocks) until signaled
   * 3. When event added, queueSignal wakes up iterator
   * 4. Iterator pulls event, converts to bytes, returns to AWS
   * 5. Loop continues until agent stops (returns done: true)
   * 
   * Why This Design?
   * 
   * Async Iterator Pattern:
   * - AWS SDK expects a stream it can pull from at its own pace
   * - Gives AWS control over backpressure (how fast it consumes events)
   * - Standard JavaScript async iteration protocol (for await...of compatible)
   * 
   * Blocking Wait (Efficient):
   * - Instead of polling queue constantly (CPU wasteful)
   * - Iterator sleeps until signaled by queueSignal.next()
   * - Responsive: wakes immediately when event available
   * 
   * Race Condition Handling:
   * - Waits on both queueSignal (new event) AND closeSignal (agent stopping)
   * - Ensures iterator wakes up for either condition
   * - Prevents hanging when agent stops with empty queue
   * 
   * @returns Async iterable object that AWS SDK consumes
   * 
   * @example
   * // AWS SDK internally does:
   * const iterable = this.createAsyncIterable();
   * for await (const chunk of iterable) {
   *   await sendToBedrockAPI(chunk.bytes);
   * }
   * // Iterator runs until done: true (agent stopped)
   */
  private createAsyncIterable() {
    return {
      [Symbol.asyncIterator]: () => ({
        next: async (): Promise<IteratorResult<any>> => {
          if (!this.isActive) {
            return { value: undefined, done: true };
          }

          if (this.eventQueue.length === 0) {
            try {
              await Promise.race([
                firstValueFrom(this.queueSignal.pipe(take(1))),
                firstValueFrom(this.closeSignal.pipe(take(1))).then(() => {
                  throw new Error("Stream closed");
                })
              ]);
            } catch {
              return { value: undefined, done: true };
            }
          }

          if (this.eventQueue.length === 0 || !this.isActive) {
            return { value: undefined, done: true };
          }

          const nextEvent = this.eventQueue.shift();



          return {
            value: {
              chunk: {
                bytes: new TextEncoder().encode(JSON.stringify(nextEvent))
              }
            },
            done: false
          };
        }
      })
    };
  }

  /** Initiate bidirectional stream with AWS Bedrock */
  private async initiateBidirectionalStream(): Promise<void> {
    try {
      console.log(`[Stream] Initiating bidirectional stream with model: ${this.config.modelId || DEFAULT_MODEL_ID}`);

      const response = await this.bedrockClient.send(
        new InvokeModelWithBidirectionalStreamCommand({
          modelId: this.config.modelId || DEFAULT_MODEL_ID,
          body: this.createAsyncIterable(),
        })
      );

      console.log('[Stream] Connection established, processing responses...');
      await this.processResponseStream(response);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const errorName = (error as any).name || 'UnknownError';

      // Enhanced logging with full error details
      console.error('[Stream] Failed to initiate or process stream:', {
        error: errorMessage,
        errorType: errorName,
        modelId: this.config.modelId || DEFAULT_MODEL_ID,
        isActive: this.isActive,
        isGenerating: this.isGenerating,
        isStopping: this.isStopping,
        queueLength: this.eventQueue.length,
        stack: error instanceof Error ? error.stack : undefined
      });

      // Detect specific AWS error types
      const isUnclosedPromptsError = errorMessage.includes('unclosed') ||
        errorMessage.includes('prompts were not closed') ||
        errorMessage.includes('has unclosed contents');

      if (isUnclosedPromptsError) {
        console.error('[Stream] AWS Bedrock rejected stream due to unclosed prompts from previous session');
      }

      this.handlers.onError?.(error as Error);
      this.cleanup();
    }
  }

  /** Clean up resources on error or stop */
  private cleanup(): void {
    this.isActive = false;
    this.isGenerating = false;
    this.isStopping = false;
    this.emptyContentBlockCount = 0;
    this.currentBlockHasContent = false;
    this.isWaitingForAudioAfterText = false;
    this.textReceivedTime = 0;
    this.sessionToolCallCount = 0;
    this.eventQueue = [];
    this.audioBufferQueue = [];
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = undefined;
    }
    if (this.streamDurationTimer) {
      clearTimeout(this.streamDurationTimer);
      this.streamDurationTimer = undefined;
    }
    this.queueSignal.complete();
    this.closeSignal.next();
    this.closeSignal.complete();
  }

  /**
   * Force cleanup without sending close events
   * Used when socket is disconnected and we can't send events to AWS
   */
  forceCleanup(): void {
    console.log('[Agent] Force cleanup (socket disconnected)');
    this.cleanup();
    this.handlers.onSessionEnd?.();
  }

  /** Process response stream from AWS Bedrock */
  private async processResponseStream(response: any): Promise<void> {
    try {
      for await (const event of response.body) {
        if (!this.isActive) break;

        // Log all event types for debugging
        const eventType = Object.keys(event).filter(k => k !== 'chunk')[0];
        if (eventType && eventType !== 'chunk') {
          console.log(`[Stream Event] ${eventType}`);
        }

        if (event.chunk?.bytes) {
          const textResponse = new TextDecoder().decode(event.chunk.bytes);
          try {
            const jsonResponse = JSON.parse(textResponse);

            // DEBUG: Log all event types from AWS
            if (jsonResponse.event) {
              const eventType = Object.keys(jsonResponse.event)[0];
              console.log(`[AWS Event] ${eventType}`);
            }

            if (jsonResponse.event?.textOutput) {
              // FIX 2: Update activity only for actual content
              this.lastActivityTime = Date.now();
              this.currentBlockHasContent = true;
              this.emptyContentBlockCount = 0; // Reset on actual content

              const content = jsonResponse.event.textOutput.content;
              // Filter out AWS interruption messages
              if (content && !content.includes('"interrupted"')) {
                this.handlers.onTextDelta?.(content);
                
                // Improvement #3: Track that we received text and expect audio to follow
                // Only for ASSISTANT text (not USER transcription)
                if (this.isGenerating) {
                  this.isWaitingForAudioAfterText = true;
                  this.textReceivedTime = Date.now();
                }
              }
            } else if (jsonResponse.event?.audioOutput) {
              // FIX 2: Update activity only for actual content
              this.lastActivityTime = Date.now();
              this.currentBlockHasContent = true;
              this.emptyContentBlockCount = 0; // Reset on actual content
              
              // Improvement #3: Audio received, clear the waiting flag
              this.isWaitingForAudioAfterText = false;
              this.textReceivedTime = 0;

              const audioBuffer = Buffer.from(jsonResponse.event.audioOutput.content, 'base64');
              this.handlers.onAudioDelta?.(audioBuffer);
              // Clear generating flag when we receive audio - generation complete
              this.isGenerating = false;
            } else if (jsonResponse.event?.toolUse) {
              // Store tool use info, wait for contentEnd before processing
              this.pendingToolUse = jsonResponse.event.toolUse;
            } else if (jsonResponse.event?.completionStart) {
              this.handlers.onCompletionStart?.(jsonResponse.event.completionStart);
            } else if (jsonResponse.event?.contentStart) {
              const contentStart = jsonResponse.event.contentStart;

              // Reset content tracking for new block
              this.currentBlockHasContent = false;

              // FIX 1: Set isGenerating for ANY ASSISTANT content (not just FINAL stage)
              if (contentStart.role === 'ASSISTANT') {
                this.isGenerating = true;
                // AWS responded after tool - clear the waiting flag
                if (this.isWaitingForToolResponse) {
                  console.log('[State] Cleared isWaitingForToolResponse - received ASSISTANT content');
                  this.isWaitingForToolResponse = false;
                }

                // Log generation stage for debugging
                if (contentStart.additionalModelFields) {
                  try {
                    const fields = JSON.parse(contentStart.additionalModelFields);
                    console.log(`[ContentStart] ASSISTANT - Stage: ${fields.generationStage}, Type: ${contentStart.type}`);
                  } catch {
                    console.log(`[ContentStart] ASSISTANT - Type: ${contentStart.type}`);
                  }
                }
              }
              this.handlers.onContentStart?.(contentStart);
            } else if (jsonResponse.event?.contentEnd) {
              const contentEnd = jsonResponse.event.contentEnd;

              // Detect empty content blocks (stream degradation indicator)
              if (contentEnd.type === 'TEXT' && !this.currentBlockHasContent) {
                this.emptyContentBlockCount++;
                console.warn(`[Stream] Empty content block detected (${this.emptyContentBlockCount}/3)`);
                
                if (this.emptyContentBlockCount >= 3) {
                  console.error('[Stream] Stream degradation detected - 3 consecutive empty blocks');
                  this.cleanup();
                  const degradationError = new Error('Stream degradation detected - empty content blocks');
                  (degradationError as any).errorType = 'StreamRestartRequired';
                  (degradationError as any).isRetryable = true;
                  this.handlers.onError?.(degradationError);
                  return;
                }
              }

              // Process tool AFTER contentEnd (AWS closes tool content block first)
              if (contentEnd.type === 'TOOL' && this.pendingToolUse) {
                console.log('[Tool] Processing tool after contentEnd');
                await this.handleToolUse(this.pendingToolUse);
                this.pendingToolUse = null;
              }

              this.handlers.onContentEnd?.(contentEnd);
              // Clear generating flag on content end (prevents stuck state if no audio follows)
              this.isGenerating = false;
              
              // Clear text-waiting-for-audio flag on content end
              // Audio should arrive before contentEnd, so if we're still waiting, it's not coming
              if (contentEnd.type === 'AUDIO') {
                this.isWaitingForAudioAfterText = false;
                this.textReceivedTime = 0;
              }

              // Check for pending restart (only trigger once)
              if (this.isRestartPending) {
                console.log('[Stream] Response complete - executing pending restart');
                this.isRestartPending = false; // Clear flag to prevent duplicate restarts
                const duration = Math.floor((Date.now() - this.streamStartTime) / 1000);
                this.triggerProactiveRestart(duration);
              }
            } else if (jsonResponse.event?.playbackInterruptionEvent) {
              console.log('[Stream] Interruption detected');
              this.isGenerating = false;
              this.isWaitingForAudioAfterText = false; // Clear on interruption
              this.handlers.onInterruption?.(jsonResponse.event.playbackInterruptionEvent);
            } else if (jsonResponse.event?.completionEnd) {
              // Improvement #2: Track completion end - response cycle finished
              console.log('[Stream] CompletionEnd received - response cycle complete');
              this.isGenerating = false;
              this.isWaitingForAudioAfterText = false;
              this.textReceivedTime = 0;
            } else if (jsonResponse.event?.usageEvent) {
              this.handlers.onUsageEvent?.(jsonResponse.event.usageEvent);
            }
          } catch (parseError) {
            console.error('[Stream] Failed to parse response:', {
              error: parseError instanceof Error ? parseError.message : String(parseError),
              rawResponse: textResponse.substring(0, 200), // First 200 chars
              timestamp: new Date().toISOString()
            });
          }
        } else if (event.modelStreamErrorException || event.internalServerException) {
          const errorEvent = event.modelStreamErrorException || event.internalServerException;
          const errorMessage = errorEvent.message || 'Stream error';
          const errorType = event.modelStreamErrorException ? 'ModelStreamError' : 'InternalServerError';

          console.error(`AWS Bedrock ${errorType}:`, {
            message: errorMessage,
            event: errorEvent,
            timestamp: new Date().toISOString()
          });

          // Create detailed error with type information
          const detailedError = new Error(`${errorType}: ${errorMessage}`);
          (detailedError as any).errorType = errorType;
          (detailedError as any).isRetryable = this.isRetryableError(errorType);
          (detailedError as any).timestamp = new Date().toISOString();

          this.handlers.onError?.(detailedError);
        }
      }

      // Stream ended - check if it was expected
      if (this.isActive && this.isGenerating && !this.isStopping) {
        console.error('[Stream] Stream closed unexpectedly while generating - AWS Bedrock bug');
        this.cleanup();

        const unexpectedCloseError = new Error('Stream closed unexpectedly during generation');
        (unexpectedCloseError as any).errorType = 'StreamClosedUnexpectedly';
        (unexpectedCloseError as any).isRetryable = true;

        this.handlers.onError?.(unexpectedCloseError);
      } else {
        console.log('[Stream] Response stream ended normally - connection closed by AWS');
        this.cleanup();

        // Treat server-side stream closure as a retryable error to trigger auto-reconnection
        // This prevents the "stuck" state where the agent thinks it's active but has no connection
        const streamClosedError = new Error('AWS Bedrock stream closed connection');
        (streamClosedError as any).errorType = 'StreamClosed';
        (streamClosedError as any).isRetryable = true;

        this.handlers.onError?.(streamClosedError);
      }
    } catch (error) {
      console.error('[Stream] Response stream error:', error);

      // Enhance error with context
      const enhancedError = error as Error;
      (enhancedError as any).errorType = 'StreamError';
      (enhancedError as any).isRetryable = true;

      this.handlers.onError?.(enhancedError);
      this.cleanup();
    }
  }

  /**
   * Determine if an error type is retryable
   */
  private isRetryableError(errorType: string): boolean {
    const retryableErrors = [
      'ThrottlingException',
      'ServiceUnavailableException',
      'InternalServerException',
      'InternalServerError',
      'TimeoutException',
      'NetworkError',
      'ModelStreamError'
    ];

    const nonRetryableErrors = [
      'ValidationException',
      'AccessDeniedException',
      'ResourceNotFoundException',
      'InvalidRequestException'
    ];

    if (nonRetryableErrors.includes(errorType)) {
      return false;
    }

    return retryableErrors.includes(errorType) || errorType.includes('Timeout');
  }

  /** Handle tool use request and send result back */
  private async handleToolUse(toolUseEvent: any): Promise<void> {
    const toolName = toolUseEvent.toolName;
    const toolUseId = toolUseEvent.toolUseId;
    const toolInput = JSON.parse(toolUseEvent.content);
    const inputHash = JSON.stringify(toolInput);
    const now = Date.now();
    
    // Improvement #5: Track tool calls for adaptive restart timing
    this.sessionToolCallCount++;
    
    // Clear text-waiting-for-audio flag - tool execution interrupts the text→audio flow
    this.isWaitingForAudioAfterText = false;
    this.textReceivedTime = 0;

    // Get call history and filter to only recent calls (within time window)
    const callHistory = this.toolCallHistory.get(toolName) || [];
    const recentCalls = callHistory.filter(call => now - call.timestamp < this.TOOL_LOOP_WINDOW_MS);

    // Count calls with same input in the time window
    const sameInputCount = recentCalls.filter(call => call.inputHash === inputHash).length;

    if (sameInputCount >= this.MAX_SAME_TOOL_CALLS) {
      console.error(`[Tool] Loop detected: ${toolName} called ${sameInputCount + 1} times with same input within ${this.TOOL_LOOP_WINDOW_MS}ms`);
      console.error(`[Tool] Input: ${inputHash}`);

      // Check if we've already sent loop-breaking messages
      const messageCount = this.loopBreakingMessagesSent.get(toolName) || 0;

      if (messageCount >= 2) {
        // AI ignored 2 loop-breaking messages, stop session
        console.error(`[Tool] AI ignored ${messageCount} loop-breaking messages, stopping session`);
        const error: any = new Error(`Tool loop persists after ${messageCount} warnings: ${toolName} with input: ${inputHash}`);
        error.isRetryable = false;
        error.errorType = 'ToolLoopError';
        error.toolName = toolName;
        error.toolInput = inputHash;
        this.handlers.onError?.(error);
        this.stop();
        return;
      }

      // Send loop-breaking message to AI
      this.loopBreakingMessagesSent.set(toolName, messageCount + 1);
      console.warn(`[Tool] Sending loop-breaking message #${messageCount + 1} for ${toolName}`);

      await this.sendLoopBreakingMessage(toolUseEvent, toolName, sameInputCount + 1);

      // Reset counter for this specific input only (allow different inputs)
      const filteredHistory = recentCalls.filter(call => call.inputHash !== inputHash);
      this.toolCallHistory.set(toolName, filteredHistory);

      return;
    }

    // Record this call with timestamp
    recentCalls.push({ inputHash, timestamp: now });
    this.toolCallHistory.set(toolName, recentCalls);

    try {
      console.log(`[Tool] Executing: ${toolName} (${sameInputCount + 1}/${this.MAX_SAME_TOOL_CALLS} with this input in last ${this.TOOL_LOOP_WINDOW_MS}ms)`, { toolUseId, input: toolInput });

      // Set flag for adaptive watchdog timeout
      this.isToolExecuting = true;

      let result: any;

      // If custom handler provided, use it
      if (this.handlers.onToolUse) {
        result = await this.handlers.onToolUse(
          toolName,
          toolInput,
          toolUseId
        );
      } else {
        // Use built-in tool processing
        result = await this.processToolUse(toolName, toolInput);
      }

      // Clear flag after tool completes
      this.isToolExecuting = false;

      console.log(`[Tool] ${toolName} completed successfully`);

      // Send tool result back to AI as a complete content block: contentStart → toolResult → contentEnd
      const contentId = randomUUID();

      // Event 1: contentStart - Begin tool result content block
      // Type TOOL, role TOOL, links to original tool request via toolUseId
      this.addToQueue({
        event: {
          contentStart: {
            promptName: this.promptName,
            contentName: contentId,
            interactive: false,
            type: "TOOL",
            role: "TOOL",
            toolResultInputConfiguration: {
              toolUseId: toolUseEvent.toolUseId,
              type: "TEXT",
              textInputConfiguration: { mediaType: "text/plain" }
            }
          }
        }
      });

      // Event 2: toolResult - Send actual tool execution result
      // Contains data AI requested (e.g., current time, weather data)
      this.addToQueue({
        event: {
          toolResult: {
            promptName: this.promptName,
            contentName: contentId,
            content: typeof result === 'string' ? result : JSON.stringify(result)
          }
        }
      });

      // Event 3: contentEnd - Close tool result content block
      // AI can now use this data to formulate response
      this.addToQueue({
        event: {
          contentEnd: {
            promptName: this.promptName,
            contentName: contentId
          }
        }
      });

      // We sent the result, now waiting for AI to respond
      console.log('[State] Set isWaitingForToolResponse=true - tool result sent, waiting for AWS')
      this.isWaitingForToolResponse = true;
      // NOTE: Do NOT reset lastActivityTime here - let watchdog detect if AWS doesn't respond
    } catch (error) {
      // Clear flag on error
      this.isToolExecuting = false;

      console.error(`[Tool] Error executing ${toolName}:`, {
        error: error instanceof Error ? error.message : String(error),
        toolUseId,
        stack: error instanceof Error ? error.stack : undefined
      });
      this.handlers.onError?.(error as Error);
    }
  }

  /** Send loop-breaking message to AI as tool result */
  private async sendLoopBreakingMessage(
    toolUseEvent: any,
    toolName: string,
    callCount: number
  ): Promise<void> {
    const contentId = randomUUID();

    const loopBreakingMessage = `ERROR: Tool Loop Detected

You have called the tool "${toolName}" ${callCount} times with identical input. This indicates a logic loop.

IMPORTANT INSTRUCTIONS:
1. Review the previous ${callCount - 1} responses from this tool in the conversation history
2. The information you need is already available in those responses
3. DO NOT call "${toolName}" again with the same input
4. Use the information already provided to continue the conversation
5. If you need different information, call the tool with DIFFERENT input parameters

Please proceed with the conversation using the data you already have.`;

    // Event 1: contentStart - Begin tool result content block
    this.addToQueue({
      event: {
        contentStart: {
          promptName: this.promptName,
          contentName: contentId,
          interactive: false,
          type: "TOOL",
          role: "TOOL",
          toolResultInputConfiguration: {
            toolUseId: toolUseEvent.toolUseId,
            type: "TEXT",
            textInputConfiguration: { mediaType: "text/plain" }
          }
        }
      }
    });

    // Event 2: toolResult - Send loop-breaking message
    this.addToQueue({
      event: {
        toolResult: {
          promptName: this.promptName,
          contentName: contentId,
          content: loopBreakingMessage
        }
      }
    });

    // Event 3: contentEnd - Close tool result content block
    this.addToQueue({
      event: {
        contentEnd: {
          promptName: this.promptName,
          contentName: contentId
        }
      }
    });
  }

  /** Built-in tool processing using registered tools */
  private async processToolUse(toolName: string, toolInput: any): Promise<any> {
    const tool = this.tools.get(toolName.toLowerCase());

    if (!tool) {
      throw new Error(`Tool ${toolName} not registered`);
    }

    return await tool.execute(toolInput);
  }

  /**
   * Stream audio data to the agent
   * Audio is queued and processed in batches (max 200 chunks)
   * @param audioData PCM audio buffer
   * @throws Error if agent not started
   */
  async streamAudio(audioData: Buffer): Promise<void> {
    if (!this.isActive) {
      throw new Error('Agent not started. Call start() first.');
    }

    if (this.audioBufferQueue.length >= this.maxQueueSize) {
      this.audioBufferQueue.shift();
    }

    this.audioBufferQueue.push(audioData);
    this.processAudioQueue();
  }

  /** Process audio queue in batches (5 chunks per cycle) */
  private async processAudioQueue(): Promise<void> {
    if (this.isProcessingAudio || this.audioBufferQueue.length === 0 || !this.isActive) return;

    this.isProcessingAudio = true;
    try {
      let processedChunks = 0;
      const maxChunksPerBatch = DEFAULT_CHUNKS_PER_BATCH;

      while (this.audioBufferQueue.length > 0 && processedChunks < maxChunksPerBatch && this.isActive) {
        const audioChunk = this.audioBufferQueue.shift();
        if (audioChunk) {
          const base64Data = audioChunk.toString('base64');

          // NOTE: Do NOT update lastActivityTime here - only update on content RECEIVED from AWS
          // Updating on audio sent keeps watchdog alive even when AWS is stuck

          // Event: audioInput - Send user voice data chunk to AWS
          // Sent within the audio content block opened in setupSession()
          // Base64-encoded PCM audio (16kHz, 16-bit, mono)
          this.addToQueue({
            event: {
              audioInput: {
                promptName: this.promptName,
                contentName: this.audioContentId,
                content: base64Data,
              },
            }
          });
          processedChunks++;
        }
      }
    } finally {
      this.isProcessingAudio = false;
      if (this.audioBufferQueue.length > 0 && this.isActive) {
        setTimeout(() => this.processAudioQueue(), 0);
      }
    }
  }

  /**
   * Signal end of audio input
   * Sends contentEnd event to AWS
   */
  async endAudio(): Promise<void> {
    if (!this.isActive || !this.isAudioContentStartSent) return;

    // Event: contentEnd - Close audio input stream
    // Tells AI that user has stopped speaking and to process the complete audio
    this.addToQueue({
      event: {
        contentEnd: {
          promptName: this.promptName,
          contentName: this.audioContentId,
        }
      }
    });
    await new Promise(resolve => setTimeout(resolve, 500));
  }

  /**
   * Stop the agent and cleanup resources
   * Sends promptEnd and sessionEnd events
   */
  async stop(): Promise<void> {
    if (!this.isActive || this.isCleanupInProgress) return;

    // Mark as intentional stop to prevent error reporting
    this.isStopping = true;
    this.isCleanupInProgress = true;

    this.audioBufferQueue = [];

    // Reset tool call history
    this.toolCallHistory.clear();

    // Terminate tools if they have cleanup logic
    for (const tool of this.tools.values()) {
      if (tool.terminate) {
        await tool.terminate();
      }
    }

    try {
      // Event 1: contentEnd - Close any active audio content stream (only if started)
      // Ensures audio input is properly terminated before ending session
      if (this.isAudioContentStartSent) {
        this.addToQueue({
          event: {
            contentEnd: {
              promptName: this.promptName,
              contentName: this.audioContentId,
            }
          }
        });
        await new Promise(resolve => setTimeout(resolve, CONTENT_END_DELAY));
      }

      // Event 2: promptEnd - Signal end of current prompt/conversation (only if started)
      // Must come after all content blocks are closed
      if (this.isPromptStartSent) {
        this.addToQueue({
          event: {
            promptEnd: {
              promptName: this.promptName
            }
          }
        });
        await new Promise(resolve => setTimeout(resolve, PROMPT_END_DELAY));
      }

      // Event 3: sessionEnd - Terminate AWS Bedrock connection
      // Final event that closes the entire session and releases resources
      this.addToQueue({
        event: {
          sessionEnd: {}
        }
      });
      await new Promise(resolve => setTimeout(resolve, SESSION_END_DELAY));
    } catch (error) {
      console.error('Error during graceful stop, forcing cleanup:', error);
    } finally {
      this.cleanup();
      this.isCleanupInProgress = false;
      this.handlers.onSessionEnd?.();
    }
  }

  /** Check if agent is active */
  get active(): boolean {
    return this.isActive;
  }

  /** Get agent session ID */
  get id(): string {
    return this.sessionId;
  }
}
