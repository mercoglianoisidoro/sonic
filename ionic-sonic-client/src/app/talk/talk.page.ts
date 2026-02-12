import { Component, OnInit, ViewChild, ElementRef, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonContent, IonHeader, IonTitle, IonToolbar, IonButtons, IonMenuButton, IonButton, IonCol, IonGrid, IonRow, IonCard, IonCardContent, IonSpinner, IonIcon, IonBadge, IonSelect, IonSelectOption, IonModal, IonList, IonItem, IonLabel, IonCheckbox, ModalController } from '@ionic/angular/standalone';
import { AudioManager, SocketManager } from '@sonic/client';
import { io, Socket } from 'socket.io-client';
import { environment } from '../../environments/environment';
import { addIcons } from 'ionicons';
import { checkmarkCircle, closeCircle, ellipse, volumeHigh, close, person, chatbubbles, pulseOutline } from 'ionicons/icons';
import { SessionService } from './services/session.service';
import { ReconnectionService } from './services/reconnection.service';
import { ConversationStateService } from './services/conversation-state.service';
import { ConversationState, STATE_METADATA } from './models/conversation-state';
import { categorizeError, getReconnectionMessage, getSuccessMessage } from './utils/error-messages';

interface Message {
  type: 'user' | 'assistant' | 'error';
  text: string;
  isInterrupted?: boolean;
  generationStage?: 'SPECULATIVE' | 'FINAL'; // Track which stage for visual distinction
}

@Component({
  selector: 'app-talk',
  templateUrl: './talk.page.html',
  styleUrls: ['./talk.page.scss'],
  standalone: true,
  imports: [IonContent, IonHeader, IonTitle, IonToolbar, IonButtons, IonMenuButton, IonButton, IonCol, IonGrid, IonRow, IonCard, IonCardContent, IonSpinner, IonIcon, IonBadge, IonSelect, IonSelectOption, IonModal, IonList, IonItem, IonLabel, IonCheckbox, CommonModule, FormsModule]
})
export class TalkPage implements OnInit, OnDestroy {
  @ViewChild('statusCard', { read: ElementRef }) statusCard?: ElementRef;
  @ViewChild('transcriptContent') transcriptContent?: IonContent;

  private audioManager: AudioManager;
  private socketManager?: SocketManager;
  private socket?: Socket;
  private currentSpeaker: 'user' | 'assistant' = 'assistant';
  private currentMessageElement: Message | null = null;
  private currentMessageText: string = '';
  private isStopping = false;
  private displayAssistantText = false; // Track if assistant text should be displayed
  private receivedSpeculativeText = false; // Track if we've seen SPECULATIVE for current message
  private currentGenerationStage: 'SPECULATIVE' | 'FINAL' | undefined; // Current generation stage
  private reconnectionTimeout?: ReturnType<typeof setTimeout>;

  statusText = 'Not connected';
  statusClass = 'disconnected';
  sessionId = '-';
  showSessionInfo = false;
  startDisabled = false;
  pauseDisabled = true;
  stopDisabled = true;
  pauseText = 'Pause';
  isInitializing = false;
  isAssistantSpeaking = false;
  isConnected = false;
  isReconnecting = false;
  reconnectionAttempt = 0;
  maxReconnectionAttempts = 3;

  messages: Message[] = [];
  logs: Array<{ text: string, type: string, timestamp: string }> = [];
  showSpeculative = true;

  // Configuration selection
  availableConfigs = environment.availableConfigs;
  selectedConfig = environment.availableConfigs[0];
  isLogsModalOpen = false;

  constructor(
    private modalController: ModalController,
    private sessionService: SessionService,
    private reconnectionService: ReconnectionService,
    private conversationState: ConversationStateService
  ) {
    addIcons({ checkmarkCircle, closeCircle, ellipse, volumeHigh, close, person, chatbubbles, pulseOutline });

    this.audioManager = new AudioManager({
      onAudioData: (base64Audio) => {
        if (this.socketManager) {
          this.socketManager.sendAudioInput(base64Audio);
        }
      },
      onRecordingStart: () => {
        this.addLog('Microphone recording started - listening for audio input', 'success');
      },
      onRecordingStop: () => {
        this.addLog('Microphone recording stopped', 'info');
      },
      onError: (message) => {
        this.addLog('Audio error: ' + message, 'error');
        this.statusText = 'Error: ' + message;
        this.statusClass = 'disconnected';
        this.startDisabled = false;
      }
      // Note: Barge-in is handled server-side by Nova Sonic via the 'interrupted'
      // stopReason in onContentEnd. This approach avoids false triggers from
      // speaker audio being captured by the microphone when not using a headset.
    });
  }

  /**
   * Component initialization with session restoration.
   * 
   * On app startup:
   * 1. Checks SessionService for previously stored session ID
   * 2. If found, loads it into component state for potential recovery
   * 3. Initializes WebSocket connection to server
   * 4. Subscribes to state machine for UI updates
   * 
   * Note: This only loads the session ID - actual session restoration
   * happens automatically via reconnectWithHistory() if an error occurs
   * during an active session. Users must manually click "Start" to begin
   * a new conversation or resume after app restart.
   */
  ngOnInit() {
    // Subscribe to state changes
    this.conversationState.state$.subscribe(state => {
      this.updateUIFromState(state);
    });

    // Try to restore previous session
    const storedSessionId = this.sessionService.getSessionId();
    if (storedSessionId) {
      this.sessionId = storedSessionId;
    }

    // Load speculative visibility preference
    const storedShowSpeculative = localStorage.getItem('showSpeculative');
    if (storedShowSpeculative !== null) {
      this.showSpeculative = storedShowSpeculative === 'true';
    }

    this.initializeSocket();
  }

  ngOnDestroy() {
    // Clear pending reconnection timeout
    if (this.reconnectionTimeout) {
      clearTimeout(this.reconnectionTimeout);
      this.reconnectionTimeout = undefined;
    }

    // Remove all socket event listeners
    if (this.socket) {
      this.socket.io.off('error');
      this.socket.io.off('packet');
      this.socket.off('connect_error');
      this.socket.off('connect_timeout');
      this.socket.off('error');
      this.socket.off('reconnect_attempt');
      this.socket.off('reconnect');
      this.socket.off('reconnect_failed');
      this.socket.disconnect();
    }

    this.audioManager.stop();
  }

  private initializeSocket() {
    // Prevent double initialization / echo
    if (this.socket) {
      this.socket.disconnect();
      this.socket = undefined;
    }

    this.addLog(`Attempting connection to: ${environment.serverUrl}`, 'info');
    this.addLog(`User agent: ${navigator.userAgent}`, 'info');

    this.socket = io(environment.serverUrl, {
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      reconnectionAttempts: 5,
      transports: ['polling', 'websocket'],
      upgrade: true,
      rememberUpgrade: true
    });

    // Add detailed connection debugging
    this.socket.io.on('error', (error) => {
      this.addLog(`Engine.IO error: ${JSON.stringify(error)}`, 'error');
    });

    // Valid packet logging removed to reduce noise
    // this.socket.io.on('packet', (packet) => {
    //   this.addLog(`Packet: ${packet.type}`, 'info');
    // });

    // Add connection error handlers
    this.socket.on('connect_error', (error: any) => {
      this.addLog(`Connection error: ${error.message}`, 'error');
      if (error.type) this.addLog(`Error type: ${error.type}`, 'error');
      if (error.description) this.addLog(`Error description: ${error.description}`, 'error');
      this.addLog(`Full error: ${JSON.stringify(error)}`, 'error');
      this.statusText = `Connection failed: ${error.message}`;
      this.statusClass = 'disconnected';
    });

    this.socket.on('connect_timeout', () => {
      this.addLog('Connection timeout', 'error');
      this.statusText = 'Connection timeout';
      this.statusClass = 'disconnected';
    });

    this.socket.on('error', (error) => {
      this.addLog(`Socket error: ${error}`, 'error');
    });

    this.socketManager = new SocketManager(this.socket, {
      onConnect: () => {
        this.isConnected = true;
        this.addLog(`✓ WebSocket connected to ${environment.serverUrl}`, 'success');
        const storedSession = this.sessionService.getSessionId();
        if (storedSession) {
          this.addLog(`Previous session found: ${storedSession}`, 'info');
        }
        this.conversationState.transitionTo(ConversationState.SERVER_CONNECTED);

        // Check for orphaned session (disconnect missed sessionEnded event)
        // Auto-recovery removed to prevent auto-start on page load
        // Users must explicitely click Start to resume
        if (storedSession &&
          this.conversationState.currentState === ConversationState.SERVER_CONNECTED &&
          !this.isReconnecting) {
          this.addLog('Previous session found - waiting for manual start', 'info');
        }
      },
      onDisconnect: () => {
        this.isConnected = false;
        this.addLog('✗ WebSocket disconnected - attempting to reconnect...', 'info');
        this.addLog(`Last session ID: ${this.sessionId}`, 'info');

        // If in conversation, go to RECOVERING, otherwise go to SERVER_NOT_CONNECTED
        const currentState = this.conversationState.currentState;
        if (currentState === ConversationState.CONVERSATION_ONGOING ||
          currentState === ConversationState.CONVERSATION_PAUSED) {
          // Don't transition here - let onSessionEnded handle it
          this.addLog('Conversation active during disconnect - waiting for session end event', 'info');
        } else {
          this.conversationState.transitionTo(ConversationState.SERVER_NOT_CONNECTED);
        }

        // Stop recording if active
        if (this.audioManager.isRecording) {
          this.audioManager.isRecording = false;
          this.conversationState.isRecording = false;
        }
      },
      onContentStart: (data) => {
        const role = data.role?.toUpperCase() || 'UNKNOWN';
        this.addLog(`${data.role} started sending ${data.type}`, 'info');
        this.currentSpeaker = role === 'USER' ? 'user' : 'assistant';

        // Reset message state for new content
        if (data.type === 'TEXT') {
          this.currentMessageText = '';
          this.currentMessageElement = null;
        }

        // Handle generation stage for assistant text (SPECULATIVE vs FINAL)
        if (this.currentSpeaker === 'assistant' && data.type === 'TEXT') {
          let generationStage = 'FINAL'; // Default

          if (data.additionalModelFields) {
            try {
              const fields = JSON.parse(data.additionalModelFields);
              if (fields.generationStage) generationStage = fields.generationStage;
            } catch (e) {
              // Ignore parsing error
            }
          }

          this.currentGenerationStage = generationStage as 'SPECULATIVE' | 'FINAL';

          // CHECK FOR MERGE: If previous message was SPECULATIVE and this is FINAL,
          // reuse the existing message bubble instead of creating a new one.
          const lastMsg = this.messages[this.messages.length - 1];
          if (generationStage === 'FINAL' &&
            lastMsg &&
            lastMsg.type === 'assistant' &&
            lastMsg.generationStage === 'SPECULATIVE') {

            this.addLog('Merging FINAL text into previous SPECULATIVE bubble', 'info');
            this.currentMessageElement = lastMsg;
            // Clear text to allow Final version to overwrite Speculative version
            this.currentMessageText = '';
            this.currentMessageElement.text = '';
            this.currentMessageElement.generationStage = 'FINAL';
            this.displayAssistantText = true;
          } else {
            // Standard handling
            if (generationStage === 'SPECULATIVE') {
              this.displayAssistantText = true;
              this.receivedSpeculativeText = true;
            } else {
              // FINAL without previous speculative merge
              // Only display if we haven't seen speculative (filtering duplicates)
              // OR if we are forcing display (safety fallback)
              if (!this.receivedSpeculativeText) {
                this.displayAssistantText = true;
              } else {
                this.displayAssistantText = false;
              }
            }
          }
        }

        if (this.currentSpeaker === 'assistant' && data.type === 'audio') {
          this.isAssistantSpeaking = true;
          this.conversationState.isAssistantSpeaking = true;
        } else if (this.currentSpeaker === 'user') {
          // If user starts speaking, interrupt any playing audio
          this.safeBargeIn();
          this.isAssistantSpeaking = false;
          this.conversationState.isAssistantSpeaking = false;
        }
      },
      onContentEnd: (data) => {
        this.addLog(`${data.type} transmission complete`, 'info');
        this.currentMessageElement = null;
        this.currentMessageText = '';

        // Reset SPECULATIVE tracking after text content ends
        if (data.type === 'TEXT') {
          this.receivedSpeculativeText = false;
        }

        if (data.type === 'audio') {
          this.isAssistantSpeaking = false;
          this.conversationState.isAssistantSpeaking = false;
          // Also reset SPECULATIVE tracking after audio (prepares for text after tool use)
          this.receivedSpeculativeText = false;
        }

        // Handle barge-in (interruption) - server-side detection by Nova Sonic
        // AWS sends stopReason: 'interrupt' (or 'interrupted') when user interrupts model
        if (data.stopReason === 'interrupt' || data.stopReason === 'interrupted') {
          this.addLog('Server detected interruption - stopping audio playback', 'info');
          console.log('[TalkPage] Server-side barge-in triggered');

          // Mark current assistant message as interrupted for visual feedback
          const lastMsg = this.messages[this.messages.length - 1];
          if (lastMsg && lastMsg.type === 'assistant') {
            lastMsg.isInterrupted = true;
          }

          this.safeBargeIn();
          this.isAssistantSpeaking = false;
          this.conversationState.isAssistantSpeaking = false;
          this.currentSpeaker = 'user';
        }
      },
      onTextOutput: (text) => {
        // For user messages, always display
        // For assistant messages, only display SPECULATIVE stage (not FINAL duplicates)
        if (this.currentSpeaker === 'user' || this.displayAssistantText) {
          this.appendToCurrentMessage(text);
        }
      },
      onAudioOutput: async (base64Audio) => {
        // Prevent playback of stale audio packets after interruption or when paused
        if (this.currentSpeaker === 'user' ||
          this.conversationState.currentState === ConversationState.CONVERSATION_PAUSED) {
          return;
        }
        await this.audioManager.playAudio(base64Audio);
      },
      /**
       * Error handler with automatic reconnection logic.
       * 
       * When an error occurs during an active session:
       * 1. Logs error details and current state (session ID, connection status)
       * 2. Stops audio recording to prevent further issues
       * 3. Displays error to user
       * 
       * Note: Reconnection is now handled by onSessionEnded event, which provides
       * more context about whether the session can be restored.
       */
      onError: (message) => {
        this.addLog(`ERROR: ${message}`, 'error');
        this.addLog(`Session ID: ${this.sessionId}`, 'info');
        this.addLog(`Connection status: ${this.isConnected ? 'Connected' : 'Disconnected'}`, 'info');

        // Stop audio recording
        this.audioManager.stop();
        this.audioManager.isRecording = false;
        this.conversationState.isRecording = false;
        this.isAssistantSpeaking = false;
        this.conversationState.isAssistantSpeaking = false;

        // Categorize error and show specific message
        const context = this.conversationState.currentState === ConversationState.CONVERSATION_ONGOING
          ? 'during recording'
          : this.conversationState.currentState === ConversationState.CONVERSATION_PAUSED
            ? 'while paused'
            : '';

        const errorInfo = categorizeError(message, context);
        this.addLog(`Error type: ${errorInfo.type}, Can retry: ${errorInfo.canRetry}`, 'info');
        this.addMessage(`${errorInfo.icon} ${errorInfo.message}`, 'error');

        // Reconnection will be handled by onSessionEnded if applicable
      },
      onStreamComplete: () => {
        this.addLog('Data stream completed successfully', 'success');
      },
      onSessionClosed: () => {
        this.addLog('Session closed by server', 'info');
        this.showSessionInfo = false;
      },
      onSessionEnded: (data: any) => {
        this.addLog(`Session ended: ${data.reason} - ${data.message || 'No message'}`, 'info');

        if (data.errorType) {
          this.addLog(`Error type: ${data.errorType} (retryable: ${data.isRetryable})`, 'info');
        }

        // Store session ID from server for recovery
        if (data.sessionId) {
          this.sessionId = data.sessionId;
          this.sessionService.setSessionId(data.sessionId);
          this.addLog(`Session ID for recovery: ${data.sessionId}`, 'info');
        }

        const isImmediateFailure = this.reconnectionService.isImmediateFailure();

        if (isImmediateFailure) {
          this.addLog('Session ended immediately after start - potential configuration issue', 'error');
        }

        // Don't reconnect on normal/user-initiated end
        if (data.reason === 'normal' || data.reason === 'user_stop') {
          this.addLog('Session ended normally - no reconnection needed', 'info');
          this.isReconnecting = false;

          // If we are currently paused, don't trigger full stop (which clears history)
          if (this.conversationState.currentState === ConversationState.CONVERSATION_PAUSED) {
            this.addLog('Session ended while paused - maintaining pause state', 'info');
            return;
          }

          this.stopConversation();
          return;
        }

        // Handle proactive restart (seamless, no error message)
        if (data.isProactiveRestart) {
          this.addLog('Proactive stream restart - maintaining conversation', 'info');

          // Stop audio immediately
          this.audioManager.stop();
          this.audioManager.isRecording = false;
          this.conversationState.isRecording = false;

          // Restart immediately without showing error to user
          // Note: Proactive restarts don't count toward reconnection limit
          // They're planned maintenance, not errors
          // Increased delay to 1200ms to ensure server cleanup (700ms) completes
          this.reconnectionTimeout = setTimeout(() => {
            this.reconnectionTimeout = undefined;
            this.reconnectWithHistory();
          }, 1200);  // Delay for server cleanup + safety margin
          return;
        }

        // For errors, check if retryable and if we can reconnect
        if (data.reason === 'error') {
          // Check if server requires new session (unclosed prompts during stream)
          if (data.requiresNewSession) {
            this.addLog('Server requires new session (unclosed prompts) - clearing stale session', 'info');
            this.sessionService.clearSession();
            this.sessionId = '';
          }

          // Don't retry non-retryable errors
          if (data.isRetryable === false) {
            this.addLog(`Non-retryable error (${data.errorType}) - manual restart required`, 'error');
            const errorInfo = categorizeError(data.message || data.errorType || 'Unknown error');
            this.addMessage(`${errorInfo.icon} ${errorInfo.message}`, 'error');
            this.isReconnecting = false;
            this.stopConversation();
            return;
          }

          // Check if we can restore
          if (data.canRestore && this.reconnectionService.canAttempt()) {
            // CRITICAL: Stop audio immediately to prevent sending to deleted session
            this.audioManager.stop();
            this.audioManager.isRecording = false;
            this.conversationState.isRecording = false;

            this.reconnectionService.recordAttempt();
            this.reconnectionAttempt = this.reconnectionService.getAttemptCount();
            this.maxReconnectionAttempts = this.reconnectionService.getMaxAttempts();
            this.isReconnecting = true;

            // Show progressive reconnection message
            const reconnectMsg = getReconnectionMessage(this.reconnectionAttempt, this.maxReconnectionAttempts);
            this.addMessage(reconnectMsg, 'error');

            this.addLog(`Scheduling reconnection attempt ${this.reconnectionAttempt}/${this.maxReconnectionAttempts}`, 'info');
            this.statusText = `Reconnecting... (${this.reconnectionAttempt}/${this.maxReconnectionAttempts})`;

            // Clear any existing timeout
            if (this.reconnectionTimeout) {
              clearTimeout(this.reconnectionTimeout);
            }

            this.reconnectionTimeout = setTimeout(() => {
              this.reconnectionTimeout = undefined;
              this.reconnectWithHistory();
            }, 2000);
          } else {
            if (!this.reconnectionService.canAttempt()) {
              this.addLog(`Max reconnection attempts (${this.reconnectionService.getMaxAttempts()}) reached`, 'error');
              this.addMessage(getReconnectionMessage(this.maxReconnectionAttempts + 1, this.maxReconnectionAttempts), 'error');
            } else {
              this.addLog('Session cannot be restored', 'error');
              this.addMessage('⚠️ Unable to maintain session. Please click START to try again.', 'error');
            }
            this.isReconnecting = false;
            this.stopConversation();
          }
        } else {
          this.addLog('Session ended without restore capability', 'info');
          this.isReconnecting = false;
          this.stopConversation();
        }
      }
    });

    // Additional reconnection event handlers
    this.socket.on('reconnect_attempt', (attempt) => {
      this.addLog(`Reconnection attempt ${attempt}...`, 'info');
    });

    this.socket.on('reconnect', (attempt) => {
      this.addLog(`Reconnected after ${attempt} attempts`, 'success');
      this.statusText = 'Connected';
      this.statusClass = 'connected';
    });

    this.socket.on('reconnect_failed', () => {
      this.addLog('Reconnection failed', 'error');
      this.statusText = 'Connection failed';
      this.statusClass = 'disconnected';
      this.startDisabled = false;
    });
  }

  /**
   * Starts a new conversation session.
   * 
   * Initializes audio recording and establishes a session with the server.
   * Uses the currently selected configuration and stores the session ID
   * for potential recovery.
   * 
   * @throws Error if not connected to server or audio initialization fails
   */
  async startConversation() {
    try {
      this.isInitializing = true;
      this.addLog('Initializing new conversation session...', 'info');
      this.addLog(`Server URL: ${environment.serverUrl}`, 'info');
      this.addLog(`Socket connected: ${this.socketManager?.connected}`, 'info');

      // Reset reconnection attempts on manual start
      this.reconnectionService.reset();

      if (!this.socketManager?.connected) {
        throw new Error('Not connected to server. Check server URL and network connection.');
      }

      await this.audioManager.initAudio();

      const storedSessionId = this.sessionService.getSessionId();
      if (storedSessionId) {
        this.addLog(`Attempting to resume session: ${storedSessionId}`, 'info');
      }

      this.socketManager.initializeConnection((response) => {
        // ALWAYS reset initialization flag when callback returns
        this.isInitializing = false;

        if (response.success) {
          this.audioManager.isRecording = true;
          this.conversationState.isRecording = true;
          this.addLog(`Session initialized: ${response.sessionId}`, 'success');
          this.addLog(`Configuration: ${this.selectedConfig}`, 'info');
          this.addLog(`WebSocket connected: ${this.isConnected}`, 'info');
          this.addLog(`Session stored in localStorage for recovery`, 'info');

          if (response.sessionId) {
            this.sessionId = response.sessionId;
            this.showSessionInfo = true;
            // Store sessionId for recovery
            this.sessionService.setSessionId(response.sessionId);
          }

          // Record successful session start
          this.reconnectionService.recordSessionStart();
          this.reconnectionService.recordSuccess();

          // Transition to CONVERSATION_ONGOING
          this.conversationState.transitionTo(ConversationState.CONVERSATION_ONGOING);

          // Keep conversation history between sessions
          if (response.restored) {
            this.addLog('Conversation history restored on server', 'success');

            // Restore messages to UI if provided
            if (response.history && response.history.length > 0) {
              this.messages = response.history.map(msg => ({
                type: msg.role === 'user' ? 'user' : 'assistant',
                text: msg.text,
                generationStage: 'FINAL' // Historical messages are always final
              }));
              this.addLog(`Restored ${response.history.length} messages to UI`, 'info');
              setTimeout(() => this.transcriptContent?.scrollToBottom(0), 100);
            }

            this.addMessage('Conversation restored.', 'assistant');
          } else {
            this.addMessage('Conversation started. You can speak now.', 'assistant');
          }
        } else {
          // Handle initialization failure directly instead of throwing
          const message = response.error || 'Failed to initialize';
          this.addLog('Failed to start: ' + message, 'error');

          // Show categorized error message
          const errorInfo = categorizeError(message);
          this.addMessage(`${errorInfo.icon} ${errorInfo.message}`, 'error');
        }
      }, this.selectedConfig, storedSessionId || undefined);
    } catch (error) {
      // Catch synchronous errors (like audio init failure)
      this.isInitializing = false;
      const message = error instanceof Error ? error.message : String(error);
      this.addLog('Failed to start: ' + message, 'error');

      // Show categorized error message
      const errorInfo = categorizeError(message);
      this.addMessage(`${errorInfo.icon} ${errorInfo.message}`, 'error');
    }
  }

  /**
   * Toggles between paused and recording states.
   *
   * Implements pause/resume by stopping and restarting the session while
   * preserving conversation history. This ensures a clean audio stream
   * and prevents Nova Sonic from getting confused about stream state.
   *
   * When paused: Stops the session but keeps history and session ID
   * When resumed: Starts a new session with the preserved history
   */
  async togglePause() {
    if (this.conversationState.currentState === ConversationState.CONVERSATION_ONGOING) {
      // PAUSE: Stop session but preserve history
      this.pauseText = 'Resume';
      this.addMessage('Conversation paused.', 'assistant');
      this.stopConversation(false); // clearHistory = false
      this.conversationState.transitionTo(ConversationState.CONVERSATION_PAUSED);

    } else if (this.conversationState.currentState === ConversationState.CONVERSATION_PAUSED) {
      // RESUME: Restart session with preserved history
      this.pauseText = 'Pause';
      this.addMessage('Conversation resumed.', 'assistant');

      // Wait a moment for stop to complete
      await new Promise(resolve => setTimeout(resolve, 500));

      // Restart conversation (will restore session with history)
      await this.startConversation();
    }
  }

  /**
   * Stops the current conversation.
   *
   * @param clearHistory - If true, clears session ID and chat history (full stop).
   *                       If false, preserves session for restart (pause behavior).
   *
   * Stops audio recording and ends the server session.
   * When clearHistory is true, removes stored session ID and clears transcript.
   * When clearHistory is false, keeps session ID for resume/restart.
   */
  stopConversation(clearHistory: boolean = true) {
    // Prevent re-entry
    if (this.isStopping) {
      return;
    }
    this.isStopping = true;

    // Clear pending reconnection timeout
    if (this.reconnectionTimeout) {
      clearTimeout(this.reconnectionTimeout);
      this.reconnectionTimeout = undefined;
    }

    this.audioManager.stop();
    this.socketManager?.stopAudio();

    this.pauseText = 'Pause';
    this.showSessionInfo = false;
    this.isReconnecting = false;

    // Only show message if leaving a conversation state
    const currentState = this.conversationState.currentState;
    if (currentState === ConversationState.CONVERSATION_ONGOING ||
      currentState === ConversationState.CONVERSATION_PAUSED ||
      currentState === ConversationState.RECOVERING) {

      if (clearHistory) {
        this.addLog('Conversation ended - history cleared', 'info');
        this.addMessage('Conversation ended.', 'assistant');
      } else {
        this.addLog('Conversation paused - restarting session', 'info');
      }
    }

    if (clearHistory) {
      // Full stop: Clear session ID and chat history
      this.sessionService.clearSession();
      this.sessionId = '-';
      this.clearTranscript();
    }
    // else: Keep session ID for restart (pause behavior)

    // Reset reconnection attempts
    this.reconnectionService.reset();

    // Transition to SERVER_CONNECTED only if not already there
    if (currentState !== ConversationState.SERVER_CONNECTED) {
      this.conversationState.transitionTo(ConversationState.SERVER_CONNECTED);
    }

    // Reset flag after transition
    setTimeout(() => {
      this.isStopping = false;
    }, 100);
  }

  /**
   * Handles configuration selection changes.
   * 
   * Updates the selected configuration for the next conversation session.
   * Changes only take effect when starting a new conversation.
   * 
   * @param event - Ionic select change event containing the selected config value
   */
  onConfigChange(event: any) {
    this.selectedConfig = event.detail.value;
    this.addLog(`Configuration selected: ${this.selectedConfig}`, 'info');
    this.addLog('Start a new conversation to apply this configuration', 'info');
  }

  onShowSpeculativeChange(event: any) {
    this.showSpeculative = event.detail.checked;
    localStorage.setItem('showSpeculative', String(this.showSpeculative));
    this.addLog(`Speculative speeches visibility: ${this.showSpeculative}`, 'info');

    // Smoothly scroll to bottom if visibility changed
    setTimeout(() => this.transcriptContent?.scrollToBottom(100), 100);
  }

  private addMessage(text: string, type: 'user' | 'assistant' | 'error') {
    this.messages.push({ text, type });
    setTimeout(() => this.transcriptContent?.scrollToBottom(0), 100);
  }

  /**
   * Safely attempts to call bargeIn on AudioManager.
   * Handles cases where the method might be missing due to version mismatch.
   */
  private safeBargeIn() {
    // DEBUG: Inspect AudioManager methods
    if (this.audioManager) {
      console.log('AudioManager methods:', Object.getOwnPropertyNames(Object.getPrototypeOf(this.audioManager)));
    }

    if (this.audioManager && typeof this.audioManager.bargeIn === 'function') {
      this.audioManager.bargeIn();
    } else {
      console.warn('AudioManager.bargeIn is missing. Client package might be outdated.');
      this.addLog('Warning: Audio interruption unavailable - Please rebuild client', 'error');
    }
  }

  /**
   * Append text to the current message.
   * Duplicate filtering is handled at a higher level by checking generationStage
   * (only SPECULATIVE text is displayed, FINAL stage duplicates are filtered).
   */
  private appendToCurrentMessage(text: string) {
    this.currentMessageText += text;

    if (!this.currentMessageElement) {
      this.messages.push({
        text: this.currentMessageText,
        type: this.currentSpeaker,
        generationStage: this.currentSpeaker === 'assistant' ? this.currentGenerationStage : undefined
      });
      this.currentMessageElement = this.messages[this.messages.length - 1];
    } else {
      this.currentMessageElement.text = this.currentMessageText;
      // Update generation stage if it's an assistant message
      if (this.currentSpeaker === 'assistant') {
        this.currentMessageElement.generationStage = this.currentGenerationStage;
      }
    }

    setTimeout(() => this.transcriptContent?.scrollToBottom(0), 0);
  }

  private clearTranscript() {
    this.messages = [];
    this.currentMessageElement = null;
    this.currentMessageText = '';
  }

  private addLog(text: string, type: string = 'info') {
    const timestamp = new Date().toLocaleTimeString();
    this.logs.push({ text, type, timestamp });
  }

  /**
   * Opens the logs modal to display session debug information.
   * 
   * Shows timestamped logs of connection events, session operations,
   * and errors for troubleshooting.
   */
  openLogsModal() {
    this.isLogsModalOpen = true;
  }

  /**
   * Attempts to restore a previous session with conversation history.
   * 
   * Session Recovery Flow:
   * 1. Retrieves stored session ID from SessionService (localStorage)
   * 2. Re-initializes audio manager for microphone access
   * 3. Sends session ID to server via SocketManager.initializeConnection()
   * 4. Server validates session and restores conversation context
   * 5. If successful, resumes recording and updates UI to active state
   * 6. If failed, displays error and requires manual restart
   * 
   * This allows users to continue conversations after temporary disconnections
   * without losing context. The server maintains session state and history.
   * 
   * Called automatically by onSessionEnded handler when conditions are met:
   * - Valid session ID exists
   * - WebSocket connection is active
   * - Reconnection attempts not exceeded
   */
  private async reconnectWithHistory() {
    try {
      this.conversationState.transitionTo(ConversationState.RECOVERING);
      this.addLog(`Restoring session: ${this.sessionId}`, 'info');
      this.addLog(`Configuration: ${this.selectedConfig}`, 'info');

      await this.audioManager.initAudio();

      // Pass stored session ID to server for recovery
      const storedSessionId = this.sessionService.getSessionId();
      this.addLog(`Using stored session ID: ${storedSessionId}`, 'info');

      this.socketManager?.initializeConnection((response) => {
        if (response.success) {
          this.isInitializing = false;
          this.isReconnecting = false;
          this.audioManager.isRecording = true;
          this.conversationState.isRecording = true;
          this.addLog('✓ Session restored with conversation history', 'success');
          this.addLog(`Restored session ID: ${response.sessionId}`, 'success');

          // Update session ID if server returned a different one
          if (response.sessionId) {
            this.sessionId = response.sessionId;
            this.sessionService.setSessionId(response.sessionId);
          }

          // Show success message with context
          this.addMessage(getSuccessMessage(true), 'assistant');

          // Record successful reconnection
          this.reconnectionService.recordSessionStart();
          this.reconnectionService.recordSuccess();

          // Transition to CONVERSATION_ONGOING
          this.conversationState.transitionTo(ConversationState.CONVERSATION_ONGOING);
        } else {
          // Check if server requires new session (unclosed prompts error)
          if ((response as any).requiresNewSession) {
            this.addLog('Server requires new session (unclosed prompts) - clearing stale session', 'info');
            this.sessionService.clearSession();
            this.sessionId = '-';
          }
          throw new Error(response.error || 'Failed to restore session');
        }
      }, this.selectedConfig, storedSessionId || undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.addLog(`✗ Reconnection failed: ${message}`, 'error');
      this.addLog(`Failed session ID: ${this.sessionId}`, 'error');

      // Show categorized error message
      const errorInfo = categorizeError(message);
      this.addMessage(`${errorInfo.icon} ${errorInfo.message}`, 'error');

      this.isReconnecting = false;

      // Transition back to SERVER_CONNECTED
      this.conversationState.transitionTo(ConversationState.SERVER_CONNECTED);
    }
  }

  /**
   * Updates UI based on current state
   */
  private updateUIFromState(state: ConversationState): void {
    const metadata = STATE_METADATA[state];

    this.statusText = metadata.label;
    this.statusClass = metadata.cssClass;
    this.startDisabled = !metadata.canStart;
    this.pauseDisabled = !metadata.canPause;
    this.stopDisabled = !metadata.canStop;

    // Update pause button text
    if (state === ConversationState.CONVERSATION_PAUSED) {
      this.pauseText = 'Resume';
    } else {
      this.pauseText = 'Pause';
    }

    // Show reconnection status
    if (state === ConversationState.RECOVERING) {
      this.statusText = `Reconnecting... (${this.reconnectionAttempt}/${this.maxReconnectionAttempts})`;
    }
  }
}
