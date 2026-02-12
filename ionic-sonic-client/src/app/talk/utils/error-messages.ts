export type ErrorType = 'network' | 'audio' | 'session' | 'server';

export interface ErrorInfo {
  type: ErrorType;
  icon: string;
  message: string;
  canRetry: boolean;
}

export function categorizeError(error: string, context?: string): ErrorInfo {
  const errorLower = error.toLowerCase();
  const contextStr = context ? ` ${context}` : '';

  // Tool loop errors (non-retryable)
  if (errorLower.includes('tool loop')) {
    return {
      type: 'server',
      icon: '⚠️',
      message: `${error}. Click START to try again.`,
      canRetry: false
    };
  }

  // Network errors
  if (errorLower.includes('connection') || errorLower.includes('timeout') || 
      errorLower.includes('network') || errorLower.includes('disconnect')) {
    return {
      type: 'network',
      icon: '🔄',
      message: `Connection lost${contextStr}. Reconnecting...`,
      canRetry: true
    };
  }

  // Microphone permission errors
  if (errorLower.includes('notallowederror') || errorLower.includes('permission denied')) {
    return {
      type: 'audio',
      icon: '🎤',
      message: 'Microphone access denied. Please allow microphone access in your browser settings and click START.',
      canRetry: false
    };
  }

  // Microphone not found
  if (errorLower.includes('notfounderror') || errorLower.includes('no microphone')) {
    return {
      type: 'audio',
      icon: '🎤',
      message: 'No microphone detected. Please connect a microphone and click START.',
      canRetry: false
    };
  }

  // Microphone disconnected
  if (errorLower.includes('microphone') || errorLower.includes('audio')) {
    return {
      type: 'audio',
      icon: '🎤',
      message: `Microphone error${contextStr}. Please check your microphone and click START.`,
      canRetry: false
    };
  }

  // Session expired
  if (errorLower.includes('expired')) {
    return {
      type: 'session',
      icon: '⏱️',
      message: 'Session expired after 3 hours. Click START for a new conversation.',
      canRetry: false
    };
  }

  // Session not found
  if (errorLower.includes('session not found') || errorLower.includes('not found')) {
    return {
      type: 'session',
      icon: '❌',
      message: 'Session not found on server. Click START to begin a new conversation.',
      canRetry: false
    };
  }

  // Invalid session
  if (errorLower.includes('invalid session') || errorLower.includes('session invalid')) {
    return {
      type: 'session',
      icon: '❌',
      message: 'Session invalid. Click START to begin a new conversation.',
      canRetry: false
    };
  }

  // Server errors
  if (errorLower.includes('server')) {
    return {
      type: 'server',
      icon: '❌',
      message: `Server error: ${error}. Please try again in a moment.`,
      canRetry: true
    };
  }

  // Generic fallback
  return {
    type: 'server',
    icon: '⚠️',
    message: `${error}. Click START to try again.`,
    canRetry: false
  };
}

export function getReconnectionMessage(attempt: number, maxAttempts: number): string {
  if (attempt === 1) {
    return '🔄 Connection lost. Reconnecting...';
  } else if (attempt < maxAttempts) {
    return `🔄 Still trying to reconnect... (attempt ${attempt}/${maxAttempts})`;
  } else if (attempt === maxAttempts) {
    return `🔄 Final reconnection attempt... (${attempt}/${maxAttempts})`;
  } else {
    return `❌ Unable to reconnect after ${maxAttempts} attempts. Click START to try again.`;
  }
}

export function getSuccessMessage(restored: boolean): string {
  if (restored) {
    return '✅ Reconnected! Your conversation history has been restored.';
  }
  return '✅ Connected successfully.';
}
