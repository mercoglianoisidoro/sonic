import { expect } from 'chai';
import { SocketHandler } from '../src/SocketHandler.js';
import { SessionManager } from '../src/SessionManager.js';
import { SonicConfig } from '../src/SonicConfig.js';

describe('SocketHandler', () => {
  let handler: SocketHandler;
  let sessionManager: SessionManager;
  let mockSocket: any;
  let mockConfig: any;
  let callbacks: any;

  beforeEach(() => {
    sessionManager = new SessionManager();
    
    mockConfig = {
      configDir: '/test/config',
      getSystemPrompt: () => 'Test prompt',
      getConfig: () => ({})
    };
    
    callbacks = {
      onConnect: () => {},
      onDisconnect: () => {},
      onInitialize: () => {},
      onAudioInput: () => {},
      onStop: () => {},
      onError: () => {}
    };
    
    handler = new SocketHandler(sessionManager, mockConfig, callbacks);
    
    mockSocket = {
      id: 'socket-123',
      on: () => {},
      emit: () => {},
      disconnect: () => {}
    };
  });

  afterEach(() => {
    sessionManager.destroy();
  });

  describe('setupSocket', () => {
    it('should register socket event handlers', () => {
      const events: string[] = [];
      mockSocket.on = (event: string) => {
        events.push(event);
      };
      
      handler.setupSocket(mockSocket);
      
      expect(events).to.include('initializeConnection');
      expect(events).to.include('audioInput');
      expect(events).to.include('stopAudio');
      expect(events).to.include('disconnect');
    });

    it('should call onConnect callback', () => {
      let connectCalled = false;
      callbacks.onConnect = () => { connectCalled = true; };
      
      handler = new SocketHandler(sessionManager, mockConfig, callbacks);
      handler.setupSocket(mockSocket);
      
      expect(connectCalled).to.be.true;
    });
  });

  describe('event handling', () => {
    it('should handle initializeConnection event', () => {
      let initCalled = false;
      callbacks.onInitialize = () => { initCalled = true; };
      
      const handlers: any = {};
      mockSocket.on = (event: string, handler: Function) => {
        handlers[event] = handler;
      };
      
      handler = new SocketHandler(sessionManager, mockConfig, callbacks);
      handler.setupSocket(mockSocket);
      
      // Simulate event
      if (handlers.initializeConnection) {
        handlers.initializeConnection(() => {});
      }
      
      expect(initCalled).to.be.true;
    });

    it('should handle audioInput event', () => {
      let audioCalled = false;
      callbacks.onAudioInput = () => { audioCalled = true; };
      
      const handlers: any = {};
      mockSocket.on = (event: string, handler: Function) => {
        handlers[event] = handler;
      };
      
      handler = new SocketHandler(sessionManager, mockConfig, callbacks);
      handler.setupSocket(mockSocket);
      
      // Create session first
      const mockAgent: any = { sendAudio: async () => {} };
      sessionManager.createSession(mockSocket.id, mockAgent, mockSocket);
      
      // Simulate event
      if (handlers.audioInput) {
        handlers.audioInput(Buffer.from('test'));
      }
      
      expect(audioCalled).to.be.true;
    });

    it('should handle stopAudio event', () => {
      let stopCalled = false;
      callbacks.onStop = () => { stopCalled = true; };
      
      const handlers: any = {};
      mockSocket.on = (event: string, handler: Function) => {
        handlers[event] = handler;
      };
      
      handler = new SocketHandler(sessionManager, mockConfig, callbacks);
      handler.setupSocket(mockSocket);
      
      // Create session first
      const mockAgent: any = { stop: async () => {} };
      sessionManager.createSession(mockSocket.id, mockAgent, mockSocket);
      
      // Simulate event
      if (handlers.stopAudio) {
        handlers.stopAudio();
      }
      
      expect(stopCalled).to.be.true;
    });

    it('should handle disconnect event', () => {
      let disconnectCalled = false;
      callbacks.onDisconnect = () => { disconnectCalled = true; };
      
      const handlers: any = {};
      mockSocket.on = (event: string, handler: Function) => {
        handlers[event] = handler;
      };
      
      handler = new SocketHandler(sessionManager, mockConfig, callbacks);
      handler.setupSocket(mockSocket);
      
      // Simulate event
      if (handlers.disconnect) {
        handlers.disconnect();
      }
      
      expect(disconnectCalled).to.be.true;
    });
  });
});
